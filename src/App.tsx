import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AlertCircle, BellRing, ExternalLink, X } from 'lucide-react';
import {
  clearGoogleAccessToken,
  formatGoogleAuthError,
  getGoogleAccessToken,
  logOut,
  signInWithGoogle,
  subscribeGoogleAuth,
} from './lib/firebase';
import {
  pushAlarmToGoogleCalendar,
  pushEventToGoogleCalendar,
  pushTaskToGoogleTasks,
  syncGoogleCalendarAndTasks,
} from './lib/googleWorkspace';
import { resolveApiUrl } from './lib/api';
import {
  adjustNativeVolume,
  cancelNativeAlarm,
  collectHardwareSnapshot,
  getIncomingNativeNotifications,
  hasNativeContactsPermission,
  isNativeAndroid,
  launchInstalledApp,
  markIncomingNativeNotificationRead,
  openExternalUrl,
  openNativeSystemPanel,
  placeNativePhoneCall,
  requestNativeContactsPermission,
  scheduleNativeAlarm,
  searchNativeContacts,
  setNativeFlashlight,
  setNativeMicrophoneMute,
  setNativeSpeakerphone,
  speakNativeOrWeb,
  startNativeAlarmSound,
  stopNativeAlarmSound,
} from './lib/nativeBridge';
import {
  deleteCloudItem,
  loadCloudWorkspace,
  saveCloudItem,
  upsertJarvisUserProfile,
} from './lib/jarvisStore';
import { INITIAL_WORKSPACE_STATE } from './data/jarvisSeed';
import type {
  ActiveCallSession,
  ChatMessage,
  ContactMatch,
  DeviceHardwareSnapshot,
  GoogleSyncStatus,
  JarvisActionPlan,
  JarvisAlarm,
  JarvisCalendarEvent,
  JarvisWorkspaceState,
  PendingConfirmation,
  RoutinePeriod,
  TaskPriority,
  WorkspaceTab,
} from './types/jarvis';
import {
  ALARM_MIN_DURATION_MS,
  ALARM_RING_INTERVAL_MS,
  advanceWorkflowStep,
  buildOfflineFallbackPlan,
  findMatchingAlarm,
  formatAlarmTime,
  formatJarvisResponse,
  formatTimerCountdown,
  mergeIncomingNotifications,
  normalizeInternationalPhone,
  parseLocalCommand,
} from './utils/jarvisCommands';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopBar } from './components/TopBar';
import { CommandCenterView } from './components/CommandCenterView';
import { ProductivityView } from './components/ProductivityView';
import { CommsView } from './components/CommsView';
import { AutomationView } from './components/AutomationView';
import { DesktopCodeView } from './components/DesktopCodeView';
import { ConfirmationDialog } from './components/ConfirmationDialog';

const STORAGE_KEY = 'jarvis_workspace_state_v1';

function loadLocalWorkspace(): JarvisWorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_WORKSPACE_STATE;
    const parsed = JSON.parse(raw) as Partial<JarvisWorkspaceState>;
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : INITIAL_WORKSPACE_STATE.tasks,
      routines: Array.isArray(parsed.routines)
        ? parsed.routines
        : INITIAL_WORKSPACE_STATE.routines,
      notes: Array.isArray(parsed.notes) ? parsed.notes : INITIAL_WORKSPACE_STATE.notes,
      alarms: Array.isArray(parsed.alarms) ? parsed.alarms : INITIAL_WORKSPACE_STATE.alarms,
      timers: Array.isArray(parsed.timers) ? parsed.timers : INITIAL_WORKSPACE_STATE.timers,
      events: Array.isArray(parsed.events) ? parsed.events : INITIAL_WORKSPACE_STATE.events,
      preferences: Array.isArray(parsed.preferences)
        ? parsed.preferences
        : INITIAL_WORKSPACE_STATE.preferences,
      workflows: Array.isArray(parsed.workflows)
        ? parsed.workflows
        : INITIAL_WORKSPACE_STATE.workflows,
      notifications: Array.isArray(parsed.notifications)
        ? parsed.notifications
        : INITIAL_WORKSPACE_STATE.notifications,
      messages:
        Array.isArray(parsed.messages) && parsed.messages.length > 0
          ? parsed.messages
          : INITIAL_WORKSPACE_STATE.messages,
    };
  } catch {
    return INITIAL_WORKSPACE_STATE;
  }
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function playGentleChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const tones = [
      { freq: 587.33, start: 0, duration: 0.35 },
      { freq: 783.99, start: 0.38, duration: 0.45 },
    ];
    for (const tone of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.freq, ctx.currentTime + tone.start);
      gain.gain.setValueAtTime(0.18, ctx.currentTime + tone.start);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + tone.start + tone.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + tone.start);
      osc.stop(ctx.currentTime + tone.start + tone.duration);
    }
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1000);
  } catch {
    // Audio playback blocked or unavailable
  }
}

export function AppContent() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('command');
  const [workspace, setWorkspace] = useState<JarvisWorkspaceState>(loadLocalWorkspace);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [googleSyncStatus, setGoogleSyncStatus] = useState<GoogleSyncStatus>({
    state: 'idle',
    message: null,
    lastSyncedAt: null,
    calendarPermission: 'unknown',
    tasksPermission: 'unknown',
  });

  const [isProcessing, setIsProcessing] = useState(false);
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(true);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [launchAction, setLaunchAction] = useState<{ label: string; url: string } | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [ringingAlarm, setRingingAlarm] = useState<JarvisAlarm | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [hardware, setHardware] = useState<DeviceHardwareSnapshot>(() => ({
    platform: typeof navigator !== 'undefined' ? navigator.platform : 'Web',
    cpuModel: 'Host CPU',
    cpuCores: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4,
    cpuUsageLabel: 'Checking...',
    gpuRenderer: 'Detecting...',
    ramTotalMb: null,
    ramFreeMb: null,
    storageTotalGb: null,
    storageFreeGb: null,
    batteryLevel: null,
    batteryCharging: false,
    batteryTempC: null,
    camerasCount: 0,
    microphonesCount: 0,
    usbDevices: [],
    bluetoothEnabled: null,
    bluetoothDevices: [],
    wifiEnabled: typeof navigator !== 'undefined' ? navigator.onLine : null,
    wifiSsid: null,
    wifiSignalDbm: null,
    hotspotEnabled: null,
    networkInterfaces: [],
    flashlightOn: false,
    volumePercent: 60,
    notificationsPaused: false,
  }));

  const lastTriggeredMinuteRef = useRef<string>('');
  const hardwareRef = useRef(hardware);
  hardwareRef.current = hardware;

  // Persist locally on every workspace change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    } catch {
      // Storage quota error ignored
    }
  }, [workspace]);

  // Sync enabled alarms to Android AlarmManager on launch / updates
  useEffect(() => {
    if (!isNativeAndroid()) return;
    for (const alarm of workspace.alarms) {
      if (alarm.enabled) {
        scheduleNativeAlarm(alarm.id, alarm.label, alarm.hour, alarm.minute, alarm.daysLabel);
      } else {
        cancelNativeAlarm(alarm.id);
      }
    }
  }, [workspace.alarms]);

  const runGoogleWorkspaceSync = useCallback(async (accessToken: string) => {
    setGoogleSyncStatus((prev) => ({
      ...prev,
      state: 'syncing',
      message: 'Syncing Google Calendar events & Google Tasks...',
    }));

    try {
      const result = await syncGoogleCalendarAndTasks(accessToken);
      setWorkspace((prev) => {
        const existingGoogleEventIds = new Set(
          prev.events.map((ev) => ev.googleEventId).filter(Boolean),
        );
        const newCalEvents = result.calendarEvents.filter(
          (ev) => !ev.googleEventId || !existingGoogleEventIds.has(ev.googleEventId),
        );

        const existingTaskIds = new Set(prev.tasks.map((t) => t.id));
        const newGoogleTasks = result.googleTasks.filter((t) => !existingTaskIds.has(t.id));

        return {
          ...prev,
          events: newCalEvents.length > 0 ? [...newCalEvents, ...prev.events] : prev.events,
          tasks: newGoogleTasks.length > 0 ? [...newGoogleTasks, ...prev.tasks] : prev.tasks,
        };
      });

      if (!result.ok) {
        if (result.needsReauth) {
          clearGoogleAccessToken();
        }
        const errMsg =
          result.error || 'Google Calendar or Tasks permission is missing. Reconnect to grant access.';
        setGoogleSyncStatus({
          state: 'error',
          message: errMsg,
          lastSyncedAt: null,
          calendarPermission: result.calendarPermission,
          tasksPermission: result.tasksPermission,
          needsReauth: result.needsReauth,
        });
        setBannerError(errMsg);
        return;
      }

      setGoogleSyncStatus({
        state: 'synced',
        message: `Synced ${result.calendarEvents.length} Calendar events and ${result.googleTasks.length} Google Tasks.`,
        lastSyncedAt: nowTimeLabel(),
        calendarPermission: result.calendarPermission,
        tasksPermission: result.tasksPermission,
        needsReauth: false,
      });
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Google Calendar & Tasks sync failed due to a network or permission error.';
      setGoogleSyncStatus({
        state: 'error',
        message: errMsg,
        lastSyncedAt: null,
        calendarPermission: 'denied',
        tasksPermission: 'denied',
        needsReauth: true,
      });
      setBannerError(errMsg);
    }
  }, []);

  // Auth listener + Cloud Sync
  useEffect(() => {
    const unsubscribe = subscribeGoogleAuth(
      async (nextUser, token) => {
        setUser(nextUser);
        setAuthReady(true);
        try {
          await upsertJarvisUserProfile(nextUser);
          const cloud = await loadCloudWorkspace(nextUser.uid);
          if (
            cloud.tasks.length > 0 ||
            cloud.routines.length > 0 ||
            cloud.notes.length > 0 ||
            cloud.alarms.length > 0 ||
            cloud.events.length > 0 ||
            cloud.preferences.length > 0
          ) {
            setWorkspace((prev) => ({
              ...prev,
              tasks: cloud.tasks.length > 0 ? cloud.tasks : prev.tasks,
              routines: cloud.routines.length > 0 ? cloud.routines : prev.routines,
              notes: cloud.notes.length > 0 ? cloud.notes : prev.notes,
              alarms: cloud.alarms.length > 0 ? cloud.alarms : prev.alarms,
              events: cloud.events.length > 0 ? cloud.events : prev.events,
              preferences: cloud.preferences.length > 0 ? cloud.preferences : prev.preferences,
            }));
          }

          if (token) {
            await runGoogleWorkspaceSync(token);
          } else {
            setGoogleSyncStatus((prev) =>
              prev.state === 'synced'
                ? prev
                : {
                    ...prev,
                    state: 'idle',
                    message:
                      'Signed in to Firebase. Click "Sync Calendar & Tasks" to grant or refresh Google Calendar & Tasks access.',
                    needsReauth: true,
                  },
            );
          }
        } catch (err: unknown) {
          const msg = formatGoogleAuthError(err);
          setBannerError(msg);
          setGoogleSyncStatus((prev) => ({
            ...prev,
            state: 'error',
            message: msg,
          }));
        }
      },
      () => {
        setUser(null);
        setAuthReady(true);
        setGoogleSyncStatus({
          state: 'idle',
          message: null,
          lastSyncedAt: null,
          calendarPermission: 'unknown',
          tasksPermission: 'unknown',
        });
      },
    );
    return unsubscribe;
  }, [runGoogleWorkspaceSync]);

  const handleSyncGoogle = useCallback(async () => {
    setBannerError(null);
    setGoogleSyncStatus((prev) => ({
      ...prev,
      state: 'syncing',
      message: 'Checking Google Sign-In, Calendar API, and Tasks API permissions...',
    }));
    try {
      const existingToken = getGoogleAccessToken();
      if (existingToken && !googleSyncStatus.needsReauth) {
        await runGoogleWorkspaceSync(existingToken);
        return;
      }
      const { accessToken } = await signInWithGoogle();
      await runGoogleWorkspaceSync(accessToken);
    } catch (err: unknown) {
      const msg = formatGoogleAuthError(err);
      setBannerError(msg);
      setGoogleSyncStatus({
        state: 'error',
        message: msg,
        lastSyncedAt: null,
        calendarPermission: 'denied',
        tasksPermission: 'denied',
        needsReauth: true,
      });
    }
  }, [googleSyncStatus.needsReauth, runGoogleWorkspaceSync]);

  // Live incoming Android WhatsApp notifications sync
  useEffect(() => {
    const syncFromNative = () => {
      if (!isNativeAndroid()) return;
      const incoming = getIncomingNativeNotifications();
      if (incoming.length > 0) {
        setWorkspace((prev) => ({
          ...prev,
          notifications: mergeIncomingNotifications(prev.notifications, incoming),
        }));
      }
    };

    const handleLiveNotification = (event: Event) => {
      const detail = (event as CustomEvent<JarvisWorkspaceState['notifications'][number]>).detail;
      if (detail && detail.sender && detail.preview) {
        setWorkspace((prev) => ({
          ...prev,
          notifications: mergeIncomingNotifications(prev.notifications, [detail]),
        }));
      }
    };

    syncFromNative();
    window.addEventListener('jarvis-whatsapp-notification', handleLiveNotification);
    window.addEventListener('focus', syncFromNative);
    document.addEventListener('visibilitychange', syncFromNative);
    return () => {
      window.removeEventListener('jarvis-whatsapp-notification', handleLiveNotification);
      window.removeEventListener('focus', syncFromNative);
      document.removeEventListener('visibilitychange', syncFromNative);
    };
  }, []);

  const speakText = useCallback(
    (text: string) => {
      speakNativeOrWeb(text, voiceOutputEnabled);
    },
    [voiceOutputEnabled],
  );

  const refreshHardwareSnapshot = useCallback(async () => {
    const snap = await collectHardwareSnapshot({
      flashlightOn: hardwareRef.current.flashlightOn,
      volumePercent: hardwareRef.current.volumePercent,
      notificationsPaused: hardwareRef.current.notificationsPaused,
    });
    setHardware(snap);
    return snap;
  }, []);

  useEffect(() => {
    void refreshHardwareSnapshot();
  }, [refreshHardwareSnapshot]);

  // Live Alarm + Countdown Timer checker
  useEffect(() => {
    const interval = setInterval(() => {
      const result = findMatchingAlarm(
        workspace.alarms,
        new Date(),
        lastTriggeredMinuteRef.current,
      );
      if (result) {
        lastTriggeredMinuteRef.current = result.minuteKey;
        setRingingAlarm(result.alarm);
        speakText(
          `Alarm. ${result.alarm.label}. It is ${formatAlarmTime(result.alarm.hour, result.alarm.minute)}.`,
        );
      }

      setWorkspace((prev) => {
        const hasRunning = prev.timers.some((t) => t.running && !t.completed);
        if (!hasRunning) return prev;
        let finishedLabel: string | null = null;
        const nextTimers = prev.timers.map((t) => {
          if (!t.running || t.completed) return t;
          const nextRem = Math.max(0, t.remainingSeconds - 1);
          if (nextRem === 0) {
            finishedLabel = t.label;
            return { ...t, remainingSeconds: 0, running: false, completed: true };
          }
          return { ...t, remainingSeconds: nextRem };
        });
        if (finishedLabel) {
          playGentleChime();
          speakText(`Timer completed: ${finishedLabel}.`);
        }
        return { ...prev, timers: nextTimers };
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [workspace.alarms, speakText]);

  // Continuous alarm sound for at least 1 minute until dismissed
  useEffect(() => {
    if (!ringingAlarm) {
      stopNativeAlarmSound();
      return;
    }

    const startedNative = startNativeAlarmSound();
    if (!startedNative) {
      playGentleChime();
    }

    const chimeInterval = !startedNative
      ? setInterval(() => {
          playGentleChime();
        }, ALARM_RING_INTERVAL_MS)
      : null;

    const autoStopTimer = setTimeout(() => {
      if (chimeInterval) {
        clearInterval(chimeInterval);
      }
      stopNativeAlarmSound();
      setRingingAlarm(null);
    }, ALARM_MIN_DURATION_MS);

    return () => {
      if (chimeInterval) {
        clearInterval(chimeInterval);
      }
      clearTimeout(autoStopTimer);
      stopNativeAlarmSound();
    };
  }, [ringingAlarm]);

  const appendMessage = useCallback((msg: Omit<ChatMessage, 'id' | 'timestamp'>) => {
    const fullMsg: ChatMessage = {
      ...msg,
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowTimeLabel(),
    };
    setWorkspace((prev) => ({
      ...prev,
      messages: [...prev.messages, fullMsg],
    }));
  }, []);

  const syncItemIfSignedIn = useCallback(
    async (
      id: string,
      kind: 'task' | 'note' | 'alarm' | 'event' | 'preference',
      fields: Parameters<typeof saveCloudItem>[3],
    ) => {
      if (!user) return;
      try {
        await saveCloudItem(user.uid, id, kind, fields);
      } catch (err: unknown) {
        setBannerError(err instanceof Error ? err.message : 'Cloud sync error.');
      }
    },
    [user],
  );

  const deleteItemIfSignedIn = useCallback(
    async (id: string) => {
      if (!user) return;
      try {
        await deleteCloudItem(user.uid, id);
      } catch (err: unknown) {
        setBannerError(err instanceof Error ? err.message : 'Cloud delete error.');
      }
    },
    [user],
  );

  // Direct CRUD handlers
  const handleAddTask = useCallback(
    (
      text: string,
      priority: TaskPriority = 'medium',
      dueLabel = 'Today',
      syncToGoogle = false,
    ) => {
      const id = `task_${Date.now()}`;
      const newTask = {
        id,
        text,
        completed: false,
        priority,
        dueLabel,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({ ...prev, tasks: [newTask, ...prev.tasks] }));
      void syncItemIfSignedIn(id, 'task', {
        title: text,
        completed: false,
        priority,
        scheduleLabel: dueLabel,
      });

      if (syncToGoogle) {
        const token = getGoogleAccessToken();
        if (!token) {
          const msg = 'Google Tasks token expired. Click "Sync Calendar & Tasks" to reconnect.';
          setBannerError(msg);
          setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
          return;
        }
        void pushTaskToGoogleTasks(token, text).catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Failed to push task to Google Tasks.';
          setBannerError(msg);
          setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
        });
      }
    },
    [syncItemIfSignedIn],
  );

  const handleToggleTask = useCallback(
    (id: string) => {
      setWorkspace((prev) => {
        const updated = prev.tasks.map((t) =>
          t.id === id ? { ...t, completed: !t.completed } : t,
        );
        const target = updated.find((t) => t.id === id);
        if (target) {
          void syncItemIfSignedIn(id, 'task', {
            title: target.text,
            completed: target.completed,
            priority: target.priority,
            scheduleLabel: target.dueLabel,
          });
        }
        return { ...prev, tasks: updated };
      });
    },
    [syncItemIfSignedIn],
  );

  const handleDeleteTask = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => t.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleAddRoutine = useCallback(
    (text: string, period: RoutinePeriod) => {
      const id = `routine_${Date.now()}`;
      const newRoutine = {
        id,
        text,
        period,
        completed: false,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({ ...prev, routines: [...prev.routines, newRoutine] }));
      void syncItemIfSignedIn(id, 'task', {
        title: text,
        completed: false,
        category: `routine:${period}`,
        scheduleLabel: period,
      });
    },
    [syncItemIfSignedIn],
  );

  const handleToggleRoutine = useCallback(
    (id: string) => {
      setWorkspace((prev) => {
        const updated = prev.routines.map((r) =>
          r.id === id ? { ...r, completed: !r.completed } : r,
        );
        const target = updated.find((r) => r.id === id);
        if (target) {
          void syncItemIfSignedIn(id, 'task', {
            title: target.text,
            completed: target.completed,
            category: `routine:${target.period}`,
            scheduleLabel: target.period,
          });
        }
        return { ...prev, routines: updated };
      });
    },
    [syncItemIfSignedIn],
  );

  const handleDeleteRoutine = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        routines: prev.routines.filter((r) => r.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleResetRoutines = useCallback(() => {
    setWorkspace((prev) => {
      const reset = prev.routines.map((r) => ({ ...r, completed: false }));
      reset.forEach((r) => {
        void syncItemIfSignedIn(r.id, 'task', {
          title: r.text,
          completed: false,
          category: `routine:${r.period}`,
          scheduleLabel: r.period,
        });
      });
      return { ...prev, routines: reset };
    });
  }, [syncItemIfSignedIn]);

  const handleAddNote = useCallback(
    (title: string, text: string, category = 'General') => {
      const id = `note_${Date.now()}`;
      const newNote = {
        id,
        title,
        text,
        category,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({ ...prev, notes: [newNote, ...prev.notes] }));
      void syncItemIfSignedIn(id, 'note', {
        title,
        body: text,
        category,
      });
    },
    [syncItemIfSignedIn],
  );

  const handleDeleteNote = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        notes: prev.notes.filter((n) => n.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleSyncAlarmToGoogle = useCallback(async (alarm: JarvisAlarm) => {
    let token = getGoogleAccessToken();
    if (!token) {
      try {
        const res = await signInWithGoogle();
        token = res.accessToken;
      } catch (err: unknown) {
        const msg = formatGoogleAuthError(err);
        setBannerError(msg);
        setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
        return;
      }
    }
    try {
      const { googleEventId } = await pushAlarmToGoogleCalendar(token, alarm);
      setWorkspace((prev) => ({
        ...prev,
        alarms: prev.alarms.map((a) =>
          a.id === alarm.id ? { ...a, syncToGoogle: true, googleEventId } : a,
        ),
      }));
      setGoogleSyncStatus((prev) => ({
        ...prev,
        state: 'synced',
        message: `Alarm "${alarm.label}" synced to Google Calendar.`,
        lastSyncedAt: nowTimeLabel(),
        calendarPermission: 'granted',
      }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to sync alarm to Google Calendar.';
      setBannerError(msg);
      setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
    }
  }, []);

  const handleAddAlarm = useCallback(
    (
      label: string,
      hour: number,
      minute: number,
      daysLabel = 'Daily',
      syncToGoogle = false,
    ) => {
      const id = `alarm_${Date.now()}`;
      const newAlarm: JarvisAlarm = {
        id,
        label,
        hour,
        minute,
        enabled: true,
        daysLabel,
        syncToGoogle,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({ ...prev, alarms: [newAlarm, ...prev.alarms] }));
      scheduleNativeAlarm(id, label, hour, minute, daysLabel);
      void syncItemIfSignedIn(id, 'alarm', {
        title: label,
        hour,
        minute,
        completed: true,
        scheduleLabel: daysLabel,
      });
      if (syncToGoogle) {
        void handleSyncAlarmToGoogle(newAlarm);
      }
    },
    [handleSyncAlarmToGoogle, syncItemIfSignedIn],
  );

  const handleToggleAlarm = useCallback(
    (id: string) => {
      setWorkspace((prev) => {
        const updated = prev.alarms.map((a) =>
          a.id === id ? { ...a, enabled: !a.enabled } : a,
        );
        const target = updated.find((a) => a.id === id);
        if (target) {
          if (target.enabled) {
            scheduleNativeAlarm(target.id, target.label, target.hour, target.minute, target.daysLabel);
          } else {
            cancelNativeAlarm(target.id);
          }
          void syncItemIfSignedIn(id, 'alarm', {
            title: target.label,
            hour: target.hour,
            minute: target.minute,
            completed: target.enabled,
            scheduleLabel: target.daysLabel,
          });
        }
        return { ...prev, alarms: updated };
      });
    },
    [syncItemIfSignedIn],
  );

  const handleDeleteAlarm = useCallback(
    (id: string) => {
      cancelNativeAlarm(id);
      setWorkspace((prev) => ({
        ...prev,
        alarms: prev.alarms.filter((a) => a.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleSyncEventToGoogle = useCallback(async (ev: JarvisCalendarEvent) => {
    let token = getGoogleAccessToken();
    if (!token) {
      try {
        const res = await signInWithGoogle();
        token = res.accessToken;
      } catch (err: unknown) {
        const msg = formatGoogleAuthError(err);
        setBannerError(msg);
        setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
        return;
      }
    }
    try {
      const { googleEventId } = await pushEventToGoogleCalendar(token, ev);
      setWorkspace((prev) => ({
        ...prev,
        events: prev.events.map((item) =>
          item.id === ev.id ? { ...item, googleEventId } : item,
        ),
      }));
      setGoogleSyncStatus((prev) => ({
        ...prev,
        state: 'synced',
        message: `Event "${ev.title}" synced to Google Calendar.`,
        lastSyncedAt: nowTimeLabel(),
        calendarPermission: 'granted',
      }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to sync event to Google Calendar.';
      setBannerError(msg);
      setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
    }
  }, []);

  const handleAddEvent = useCallback(
    (
      title: string,
      timeRange: string,
      dateLabel: string,
      location: string,
      notes: string,
      dateIso?: string,
      syncToGoogle = false,
    ) => {
      const id = `event_${Date.now()}`;
      const newEvent: JarvisCalendarEvent = {
        id,
        title,
        timeRange,
        dateLabel,
        dateIso,
        location,
        notes,
      };
      setWorkspace((prev) => ({
        ...prev,
        events: [newEvent, ...prev.events],
      }));
      void syncItemIfSignedIn(id, 'event', {
        title,
        body: notes,
        category: dateIso || dateLabel,
        scheduleLabel: timeRange,
      });
      if (syncToGoogle) {
        void handleSyncEventToGoogle(newEvent);
      }
    },
    [handleSyncEventToGoogle, syncItemIfSignedIn],
  );

  const handleDeleteEvent = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        events: prev.events.filter((e) => e.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleAddPreference = useCallback(
    (key: string, value: string) => {
      const id = `pref_${Date.now()}`;
      setWorkspace((prev) => ({
        ...prev,
        preferences: [{ id, key, value, createdAt: new Date().toISOString() }, ...prev.preferences],
      }));
      void syncItemIfSignedIn(id, 'preference', {
        title: key,
        body: value,
      });
    },
    [syncItemIfSignedIn],
  );

  const handleDeletePreference = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        preferences: prev.preferences.filter((p) => p.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleCreateWorkflow = useCallback(
    (title: string, goal: string, steps: Array<{ title: string; detail: string }>) => {
      const newWorkflow = {
        id: `wf_${Date.now()}`,
        title,
        goal,
        status: 'idle' as const,
        createdAt: new Date().toISOString(),
        steps: steps.map((s, idx) => ({
          id: `step_${Date.now()}_${idx}`,
          title: s.title,
          detail: s.detail,
          status: (idx === 0 ? 'running' : 'pending') as 'running' | 'pending',
        })),
      };
      setWorkspace((prev) => ({
        ...prev,
        workflows: [newWorkflow, ...prev.workflows],
      }));
    },
    [],
  );

  const handleAddTimer = useCallback((label: string, durationSeconds: number) => {
    const id = `timer_${Date.now()}`;
    setWorkspace((prev) => ({
      ...prev,
      timers: [
        {
          id,
          label,
          durationSeconds,
          remainingSeconds: durationSeconds,
          running: true,
          completed: false,
          createdAt: new Date().toISOString(),
        },
        ...prev.timers,
      ],
    }));
  }, []);

  const handleToggleTimer = useCallback((id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      timers: prev.timers.map((t) =>
        t.id === id && !t.completed ? { ...t, running: !t.running } : t,
      ),
    }));
  }, []);

  const handleDeleteTimer = useCallback((id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      timers: prev.timers.filter((t) => t.id !== id),
    }));
  }, []);

  const handleToggleFlashlight = useCallback(
    (nextOn: boolean) => {
      const ok = setNativeFlashlight(nextOn);
      if (ok || !isNativeAndroid()) {
        setHardware((prev) => ({ ...prev, flashlightOn: nextOn }));
      }
      return ok;
    },
    [],
  );

  const handleSetVolumePercent = useCallback((percent: number) => {
    const clamped = Math.max(0, Math.min(100, percent));
    const nativeRes = adjustNativeVolume('set', clamped);
    setHardware((prev) => ({
      ...prev,
      volumePercent: nativeRes !== null ? nativeRes : clamped,
    }));
  }, []);

  const handleOpenDevicePanel = useCallback(
    (panel: 'wifi' | 'bluetooth' | 'hotspot' | 'brightness' | 'mobile_data') => {
      if (isNativeAndroid()) {
        openNativeSystemPanel(panel);
      }
    },
    [],
  );

  const handleCallControl = useCallback(
    (action: 'mute' | 'unmute' | 'hold' | 'resume' | 'speaker_on' | 'speaker_off' | 'end') => {
      if (action === 'mute') {
        setNativeMicrophoneMute(true);
        setActiveCall((prev) => (prev ? { ...prev, muted: true } : null));
      } else if (action === 'unmute') {
        setNativeMicrophoneMute(false);
        setActiveCall((prev) => (prev ? { ...prev, muted: false } : null));
      } else if (action === 'hold') {
        setActiveCall((prev) => (prev ? { ...prev, onHold: true } : null));
      } else if (action === 'resume') {
        setActiveCall((prev) => (prev ? { ...prev, onHold: false } : null));
      } else if (action === 'speaker_on') {
        setNativeSpeakerphone(true);
        setActiveCall((prev) => (prev ? { ...prev, speakerOn: true } : null));
      } else if (action === 'speaker_off') {
        setNativeSpeakerphone(false);
        setActiveCall((prev) => (prev ? { ...prev, speakerOn: false } : null));
      } else if (action === 'end') {
        setNativeMicrophoneMute(false);
        setNativeSpeakerphone(false);
        setActiveCall(null);
      }
    },
    [],
  );

  const handleStartWorkMode = useCallback(() => {
    const workSteps = [
      { title: 'Open Outlook', detail: 'Launch Outlook mail and calendar workspace' },
      { title: 'Open Microsoft Teams', detail: 'Launch Teams communication hub' },
      { title: 'Open Google / Chrome', detail: 'Launch primary web workspace' },
      { title: 'Disable notifications', detail: 'Pause non-critical notifications in JARVIS' },
      { title: 'Set volume to 20%', detail: 'Lower media volume for focused work' },
    ];
    const id = `wf_${Date.now()}`;
    setWorkspace((prev) => ({
      ...prev,
      workflows: [
        {
          id,
          title: 'Work Mode Sequence',
          goal: 'Prepare Outlook, Teams, Chrome, quiet notifications, and 20% volume',
          status: 'completed',
          createdAt: new Date().toISOString(),
          steps: workSteps.map((s, idx) => ({
            id: `work_${Date.now()}_${idx}`,
            title: s.title,
            detail: s.detail,
            status: 'completed',
          })),
        },
        ...prev.workflows,
      ],
    }));

    const nativeVol = adjustNativeVolume('set', 20);
    setHardware((prev) => ({
      ...prev,
      notificationsPaused: true,
      volumePercent: nativeVol !== null ? nativeVol : 20,
    }));

    if (isNativeAndroid()) {
      launchInstalledApp('outlook');
      launchInstalledApp('teams');
      launchInstalledApp('chrome');
    } else {
      setLaunchAction({ label: 'Open Outlook', url: 'https://outlook.live.com' });
    }
  }, []);

  const executePlan = useCallback(
    (plan: JarvisActionPlan, source: 'local' | 'gemini') => {
      let spoken = formatJarvisResponse(plan);
      const p = plan.payload;

      if (plan.requiresConfirmation) {
        if (plan.actionType === 'CONFIRM_SHUTDOWN') {
          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: 'Confirm Power Action',
            description:
              plan.confirmationPrompt ||
              'Power actions end the active session. Confirm to continue or cancel.',
            actionType: 'CONFIRM_SHUTDOWN',
          });
        } else if (plan.actionType === 'CONFIRM_CLEAR_TASKS') {
          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: 'Clear All Tasks',
            description:
              plan.confirmationPrompt ||
              'This will permanently delete all tasks in your list. Confirm to continue.',
            actionType: 'CONFIRM_CLEAR_TASKS',
          });
        } else if (plan.actionType === 'CONFIRM_CLEAR_NOTES') {
          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: 'Clear All Notes',
            description:
              plan.confirmationPrompt ||
              'This will permanently delete all saved notes. Confirm to continue.',
            actionType: 'CONFIRM_CLEAR_NOTES',
          });
        } else if (plan.actionType === 'CONFIRM_DANGEROUS_ACTION') {
          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: 'Confirm Protected Operation',
            description:
              plan.confirmationPrompt ||
              'Deleting files, formatting storage, removing contacts, or financial transfers require explicit confirmation.',
            actionType: 'CONFIRM_DANGEROUS_ACTION',
          });
        } else if (
          plan.actionType === 'CALL_CONTACT' ||
          plan.actionType === 'WHATSAPP_CALL' ||
          plan.actionType === 'WHATSAPP_VIDEO_CALL'
        ) {
          const query = p?.contactQuery?.trim() || p?.recipient?.trim() || '';
          const directPhone = p?.phoneNumber ? normalizeInternationalPhone(p.phoneNumber) : '';
          let matches: ContactMatch[] = [];
          if (directPhone) {
            matches = [{ name: query || directPhone, phone: directPhone }];
          } else if (query && isNativeAndroid()) {
            if (!hasNativeContactsPermission()) {
              requestNativeContactsPermission();
            }
            matches = searchNativeContacts(query);
          }

          if (matches.length === 0 && query) {
            matches = [{ name: query, phone: 'Enter or pick number in Comms if unavailable' }];
          }

          const isVideo = plan.actionType === 'WHATSAPP_VIDEO_CALL';
          const isWhatsApp = plan.actionType === 'WHATSAPP_CALL' || isVideo;
          const actionLabel = isVideo
            ? 'WhatsApp Video Call'
            : isWhatsApp
              ? 'WhatsApp Call'
              : 'Phone Call';

          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: `Confirm ${actionLabel}`,
            description:
              matches.length > 0 && matches[0].phone.startsWith('+')
                ? `Found contact below. Confirm ${actionLabel.toLowerCase()}?`
                : plan.confirmationPrompt || `Confirm ${actionLabel.toLowerCase()} to ${query || 'contact'}?`,
            actionType: isVideo
              ? 'CONFIRM_WHATSAPP_VIDEO_CALL'
              : isWhatsApp
                ? 'CONFIRM_WHATSAPP_CALL'
                : 'CONFIRM_CALL',
            contacts: matches,
            selectedContactIndex: 0,
            metadata: {
              contactName: matches[0]?.name || query,
              phoneNumber: matches[0]?.phone,
              channel: isVideo ? 'whatsapp_video' : isWhatsApp ? 'whatsapp_voice' : 'phone',
            },
          });
        } else if (plan.actionType === 'DRAFT_MESSAGE') {
          const body = p?.messageBody?.trim() || '';
          const query = p?.contactQuery?.trim() || p?.recipient?.trim() || '';
          const directPhone = p?.phoneNumber ? normalizeInternationalPhone(p.phoneNumber) : '';
          let matches: ContactMatch[] = [];
          if (directPhone) {
            matches = [{ name: query || directPhone, phone: directPhone }];
          } else if (query && isNativeAndroid()) {
            matches = searchNativeContacts(query);
          }
          const resolvedPhone = matches[0]?.phone || '';
          const digits = resolvedPhone.replace(/[^\d]/g, '');
          const platform = p?.platform || 'whatsapp';
          const url =
            platform === 'whatsapp'
              ? digits
                ? `https://wa.me/${digits}?text=${encodeURIComponent(body)}`
                : `https://wa.me/?text=${encodeURIComponent(body)}`
              : platform === 'telegram'
                ? `https://t.me/share/url?url=&text=${encodeURIComponent(body)}`
                : `mailto:${encodeURIComponent(query)}?body=${encodeURIComponent(body)}`;

          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: `Confirm: Send ${platform.toUpperCase()} Message`,
            description: `Message: "${body}"`,
            actionType: 'LAUNCH_EXTERNAL_MESSAGE',
            contacts: matches,
            selectedContactIndex: 0,
            metadata: {
              label: `Open ${platform === 'email' ? 'Email Client' : platform === 'telegram' ? 'Telegram' : 'WhatsApp'}`,
              url,
              messageBody: body,
            },
          });
        }
      } else {
        switch (plan.actionType) {
          case 'ADD_TASK':
            if (p?.taskText) handleAddTask(p.taskText);
            break;
          case 'COMPLETE_TASK':
            if (typeof p?.taskNumber === 'number') {
              const pending = workspace.tasks.filter((t) => !t.completed);
              const target = pending[p.taskNumber - 1];
              if (target) handleToggleTask(target.id);
            }
            break;
          case 'ADD_NOTE':
            if (p?.noteText) handleAddNote(p.noteTitle || p.noteText.slice(0, 36), p.noteText);
            break;
          case 'SET_ALARM':
            if (typeof p?.alarmHour === 'number' && typeof p?.alarmMinute === 'number') {
              handleAddAlarm(
                p.alarmLabel || `Alarm · ${formatAlarmTime(p.alarmHour, p.alarmMinute)}`,
                p.alarmHour,
                p.alarmMinute,
              );
            }
            break;
          case 'SET_TIMER':
            if (typeof p?.timerSeconds === 'number' && p.timerSeconds > 0) {
              handleAddTimer(
                p.timerLabel || `Timer · ${formatTimerCountdown(p.timerSeconds)}`,
                p.timerSeconds,
              );
            }
            break;
          case 'ADD_EVENT':
            if (p?.eventTitle) {
              handleAddEvent(p.eventTitle, p.eventTime || 'Today', 'Today', 'Workspace', '');
            }
            break;
          case 'SAVE_PREFERENCE':
            if (p?.preferenceKey && p?.preferenceValue) {
              handleAddPreference(p.preferenceKey, p.preferenceValue);
            }
            break;
          case 'FORGET_MEMORY': {
            const target = p?.forgetTarget?.trim().toLowerCase();
            if (workspace.preferences.length === 0) {
              spoken = 'Understood. Memory check complete. There are no saved memory entries to remove.';
              break;
            }
            const toRemove = target
              ? workspace.preferences.filter(
                  (pref) =>
                    pref.key.toLowerCase().includes(target) ||
                    pref.value.toLowerCase().includes(target),
                )
              : [workspace.preferences[0]];
            if (toRemove.length === 0) {
              spoken = `Checked. I could not find a saved memory matching "${p?.forgetTarget}".`;
              break;
            }
            toRemove.forEach((item) => handleDeletePreference(item.id));
            spoken = `Understood. Safely removed ${toRemove.length} memory ${toRemove.length === 1 ? 'entry' : 'entries'} (${toRemove.map((i) => i.key).join(', ')}).`;
            break;
          }
          case 'START_WORK_MODE':
            handleStartWorkMode();
            spoken =
              'Certainly. Executing Work Mode sequence: Outlook, Teams, and Chrome queued, notifications paused, and volume set to 20%.';
            break;
          case 'CREATE_WORKFLOW':
            if (Array.isArray(p?.workflowSteps) && p.workflowSteps.length > 0) {
              handleCreateWorkflow(
                (p.workflowGoal || 'Custom Automation').slice(0, 52),
                p.workflowGoal || 'AI-generated multi-step workflow',
                p.workflowSteps,
              );
            }
            break;
          case 'DEVICE_CONTROL': {
            const target = p?.deviceControlTarget;
            const action = p?.deviceControlAction;
            if (target === 'flashlight') {
              const enable = action === 'on';
              const ok = handleToggleFlashlight(enable);
              spoken = ok
                ? `Certainly. ${enable ? 'Turning on' : 'Turning off'} the flashlight. Flashlight ${enable ? 'enabled' : 'disabled'} successfully.`
                : `Certainly. Toggled flashlight state to ${enable ? 'On' : 'Off'}. Hardware torch requires running the JARVIS Android APK on a physical phone.`;
            } else if (target === 'volume') {
              const cur = hardwareRef.current.volumePercent;
              if (action === 'mute') {
                const res = adjustNativeVolume('mute', 0);
                setHardware((prev) => ({ ...prev, volumePercent: res !== null ? res : 0 }));
                spoken = 'Right away. Muting volume. Device volume muted.';
              } else if (action === 'unmute') {
                const res = adjustNativeVolume('unmute', 50);
                setHardware((prev) => ({ ...prev, volumePercent: res !== null ? res : 50 }));
                spoken = 'Right away. Unmuting volume. Volume restored.';
              } else if (action === 'up') {
                const res = adjustNativeVolume('up', Math.min(100, cur + 15));
                const next = res !== null ? res : Math.min(100, cur + 15);
                setHardware((prev) => ({ ...prev, volumePercent: next }));
                spoken = `Right away. Increasing volume. Volume is now at ${next}%.`;
              } else if (action === 'down') {
                const res = adjustNativeVolume('down', Math.max(0, cur - 15));
                const next = res !== null ? res : Math.max(0, cur - 15);
                setHardware((prev) => ({ ...prev, volumePercent: next }));
                spoken = `Right away. Decreasing volume. Volume is now at ${next}%.`;
              } else if (action === 'set' && p?.deviceControlValue) {
                const val = Number.parseInt(p.deviceControlValue, 10) || 50;
                handleSetVolumePercent(val);
                spoken = `Certainly. Setting volume to ${val}%. Volume updated to ${val}%.`;
              }
            } else if (target === 'notifications') {
              const paused = action === 'off';
              setHardware((prev) => ({ ...prev, notificationsPaused: paused }));
              spoken = `Certainly. ${paused ? 'Pausing' : 'Resuming'} JARVIS workspace notifications. Notifications are now ${paused ? 'paused' : 'active'}.`;
            } else if (
              target === 'wifi' ||
              target === 'bluetooth' ||
              target === 'hotspot' ||
              target === 'brightness' ||
              target === 'mobile_data'
            ) {
              if (isNativeAndroid()) {
                openNativeSystemPanel(target);
                spoken = `Certainly. Opening Android ${target.replace('_', ' ')} control panel${p?.deviceControlValue ? ` for "${p.deviceControlValue}"` : ''}.`;
              } else {
                spoken = `Understood. Browser sandboxes cannot directly toggle OS ${target.replace('_', ' ')} settings. Use the JARVIS Android APK on phone or the Desktop Python Companion on PC.`;
              }
            }
            break;
          }
          case 'HARDWARE_STATUS': {
            const hw = hardwareRef.current;
            const topic = p?.hardwareTopic ?? 'all';
            if (topic === 'battery') {
              spoken =
                hw.batteryLevel !== null
                  ? `Checking battery telemetry. Battery is at ${hw.batteryLevel}%${hw.batteryCharging ? ' (charging)' : ''}${hw.batteryTempC ? `, temperature ${hw.batteryTempC}°C` : ''}.`
                  : 'Checking battery telemetry. Running on AC / browser runtime without a battery sensor.';
            } else if (topic === 'wifi') {
              spoken = hw.wifiSsid
                ? `WiFi diagnostics: Connected to "${hw.wifiSsid}"${hw.wifiSignalDbm ? ` (${hw.wifiSignalDbm} dBm)` : ''}.`
                : `WiFi status: ${hw.wifiEnabled ? 'Online' : 'Offline'}. Interfaces: ${hw.networkInterfaces.map((n) => `${n.name} ${n.address}`).join(', ') || 'Browser managed'}.`;
            } else if (topic === 'hotspot') {
              spoken = `Hotspot diagnostics: ${hw.hotspotEnabled ? 'Active' : 'Inactive / unknown in sandbox'}. Active network interfaces: ${hw.networkInterfaces.map((n) => `${n.name} (${n.address})`).join(', ') || 'None exposed'}. Open Hotspot Panel on Android to inspect or disconnect unknown clients.`;
            } else if (topic === 'bluetooth') {
              spoken = `Bluetooth status: ${hw.bluetoothEnabled === null ? 'Unavailable in browser sandbox' : hw.bluetoothEnabled ? 'Enabled' : 'Disabled'}. Paired devices detected: ${hw.bluetoothDevices.length > 0 ? hw.bluetoothDevices.join(', ') : 'None'}.`;
            } else if (topic === 'usb') {
              spoken = `USB peripherals detected: ${hw.usbDevices.length > 0 ? hw.usbDevices.join(', ') : 'None authorized in current browser session'}.`;
            } else {
              const ramStr = hw.ramTotalMb
                ? `${Math.round((hw.ramTotalMb / 1024) * 10) / 10} GB RAM${hw.ramFreeMb ? ` (${Math.round((hw.ramFreeMb / 1024) * 10) / 10} GB free)` : ''}`
                : 'Browser RAM';
              const batStr = hw.batteryLevel !== null ? `${hw.batteryLevel}%` : 'AC/Browser';
              const storageStr = hw.storageFreeGb !== null ? `${hw.storageFreeGb}/${hw.storageTotalGb} GB free` : 'Browser quota';
              spoken = `Hardware diagnostics (${hw.platform}): ${hw.cpuCores} CPU cores (${hw.cpuUsageLabel}), GPU: ${hw.gpuRenderer}, Memory: ${ramStr}, Storage: ${storageStr}, Battery: ${batStr}, Cameras/Mics: ${hw.camerasCount}/${hw.microphonesCount}.`;
            }
            void refreshHardwareSnapshot();
            break;
          }
          case 'CALL_CONTROL': {
            const act = p?.callControlAction;
            if (act && act !== 'dial') {
              handleCallControl(act);
            }
            break;
          }
          case 'OPEN_APP': {
            const appName = p?.appName?.trim();
            if (isNativeAndroid() && appName) {
              const nativeLaunch = launchInstalledApp(appName);
              if (nativeLaunch.launched) {
                const label = nativeLaunch.appLabel || appName;
                spoken = `Right away. Opening ${label} on your phone now.`;
                setLaunchAction(null);
                break;
              }
            }
            if (p?.url) {
              const label = appName ? `Launch ${appName}` : 'Open Link';
              setLaunchAction({ label, url: p.url });
              if (isNativeAndroid()) {
                openExternalUrl(p.url);
              }
            } else if (appName) {
              spoken = isNativeAndroid()
                ? `I could not find "${appName}" installed on this phone. Please check the app name.`
                : `Browser sandboxes cannot launch installed phone apps like "${appName}" directly. Use the JARVIS Android APK on your phone or open Google, YouTube, Gmail, WhatsApp, Telegram, Teams, Outlook, or GitHub.`;
            }
            break;
          }
          case 'SEARCH_WEB':
          case 'PLAY_MUSIC':
            if (p?.url) {
              const label = p.appName
                ? `Launch ${p.appName}`
                : p.searchQuery
                  ? `Open "${p.searchQuery}"`
                  : 'Open Link';
              setLaunchAction({
                label,
                url: p.url,
              });
              if (isNativeAndroid()) {
                openExternalUrl(p.url);
              }
            }
            break;
          default:
            break;
        }
      }

      appendMessage({
        role: 'jarvis',
        text: spoken,
        actionSummary: plan.actionType !== 'SPEAK_ONLY' && plan.actionType !== 'NONE'
          ? plan.actionType.replace(/_/g, ' ').toLowerCase()
          : undefined,
        source,
      });
      speakText(spoken);
    },
    [
      appendMessage,
      handleAddAlarm,
      handleAddEvent,
      handleAddNote,
      handleAddPreference,
      handleAddTask,
      handleAddTimer,
      handleCallControl,
      handleCreateWorkflow,
      handleDeletePreference,
      handleSetVolumePercent,
      handleStartWorkMode,
      handleToggleFlashlight,
      handleToggleTask,
      refreshHardwareSnapshot,
      speakText,
      workspace.preferences,
      workspace.tasks,
    ],
  );

  const handleSendCommand = useCallback(
    async (rawCommand: string) => {
      setBannerError(null);
      setLaunchAction(null);
      appendMessage({
        role: 'user',
        text: rawCommand,
        source: 'local',
      });

      const localPlan = parseLocalCommand(rawCommand, {
        tasks: workspace.tasks,
        notes: workspace.notes,
        alarms: workspace.alarms,
        notifications: workspace.notifications,
      });

      if (localPlan) {
        executePlan(localPlan, 'local');
        return;
      }

      setIsProcessing(true);
      try {
        const res = await fetch(resolveApiUrl('/api/jarvis/chat'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            command: rawCommand,
            history: workspace.messages.slice(-8).map((m) => ({
              role: m.role,
              text: m.text,
            })),
            context: {
              pendingTasks: workspace.tasks.filter((t) => !t.completed).map((t) => t.text),
              notesCount: workspace.notes.length,
              alarms: workspace.alarms.map((a) => ({
                label: a.label,
                time: formatAlarmTime(a.hour, a.minute),
                enabled: a.enabled,
              })),
              events: workspace.events.map((e) => `${e.title} (${e.timeRange})`),
              preferences: workspace.preferences.map((p) => `${p.key}: ${p.value}`),
            },
          }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          throw new Error('Cloud AI endpoint returned a non-JSON response.');
        }
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'JARVIS AI brain failed to respond.');
        }
        executePlan(data.plan as JarvisActionPlan, 'gemini');
      } catch {
        const fallback = buildOfflineFallbackPlan(rawCommand, {
          tasks: workspace.tasks,
          notes: workspace.notes,
          alarms: workspace.alarms,
          notifications: workspace.notifications,
        });
        executePlan(fallback, 'local');
      } finally {
        setIsProcessing(false);
      }
    },
    [appendMessage, executePlan, workspace],
  );

  const handleConfirmPending = () => {
    if (!pendingConfirmation) return;
    if (pendingConfirmation.actionType === 'CONFIRM_CLEAR_TASKS') {
      const ids = workspace.tasks.map((t) => t.id);
      setWorkspace((prev) => ({ ...prev, tasks: [] }));
      ids.forEach((id) => void deleteItemIfSignedIn(id));
      appendMessage({
        role: 'jarvis',
        text: 'Confirmed. All tasks have been cleared from your workspace.',
        source: 'system',
      });
    } else if (pendingConfirmation.actionType === 'CONFIRM_CLEAR_NOTES') {
      const ids = workspace.notes.map((n) => n.id);
      setWorkspace((prev) => ({ ...prev, notes: [] }));
      ids.forEach((id) => void deleteItemIfSignedIn(id));
      appendMessage({
        role: 'jarvis',
        text: 'Confirmed. All saved notes have been removed.',
        source: 'system',
      });
    } else if (pendingConfirmation.actionType === 'CONFIRM_SHUTDOWN') {
      appendMessage({
        role: 'jarvis',
        text: 'Confirmed. Browser and mobile sandboxes restrict OS power-off; use the Desktop Python Companion on PC or physical power controls on Android.',
        source: 'system',
      });
    } else if (pendingConfirmation.actionType === 'CONFIRM_DANGEROUS_ACTION') {
      appendMessage({
        role: 'jarvis',
        text: 'Confirmed request logged. Destructive file deletion, storage formatting, factory resets, or financial transfers must be executed manually or via authorized Desktop Companion scripts.',
        source: 'system',
      });
    } else if (pendingConfirmation.actionType === 'CONFIRM_CALL') {
      const selected =
        pendingConfirmation.contacts?.[pendingConfirmation.selectedContactIndex ?? 0];
      const phone = selected?.phone?.startsWith('+')
        ? selected.phone
        : pendingConfirmation.metadata?.phoneNumber;
      const contactName = selected?.name || pendingConfirmation.metadata?.contactName || 'Contact';
      if (phone && phone.startsWith('+')) {
        setActiveCall({
          contactName,
          phoneNumber: phone,
          channel: 'phone',
          muted: false,
          onHold: false,
          speakerOn: false,
          startedAt: nowTimeLabel(),
        });
        if (!placeNativePhoneCall(phone)) {
          openExternalUrl(`tel:${phone}`);
        }
        appendMessage({
          role: 'jarvis',
          text: `Confirmed. Placing phone call to ${contactName} (${phone}).`,
          source: 'system',
        });
      } else {
        setActiveTab('comms');
        appendMessage({
          role: 'jarvis',
          text: `Could not find a saved phone number for ${contactName}. Pick the contact or enter the number in Comms.`,
          source: 'system',
        });
      }
    } else if (
      pendingConfirmation.actionType === 'CONFIRM_WHATSAPP_CALL' ||
      pendingConfirmation.actionType === 'CONFIRM_WHATSAPP_VIDEO_CALL'
    ) {
      const selected =
        pendingConfirmation.contacts?.[pendingConfirmation.selectedContactIndex ?? 0];
      const phone = selected?.phone?.startsWith('+')
        ? selected.phone
        : pendingConfirmation.metadata?.phoneNumber;
      const contactName = selected?.name || pendingConfirmation.metadata?.contactName || 'Contact';
      const digits = (phone || '').replace(/[^\d]/g, '');
      const url = digits ? `https://wa.me/${digits}` : 'https://web.whatsapp.com';
      const isVideo = pendingConfirmation.actionType === 'CONFIRM_WHATSAPP_VIDEO_CALL';
      if (digits) {
        setActiveCall({
          contactName,
          phoneNumber: phone || digits,
          channel: isVideo ? 'whatsapp_video' : 'whatsapp_voice',
          muted: false,
          onHold: false,
          speakerOn: false,
          startedAt: nowTimeLabel(),
        });
      }
      setLaunchAction({ label: `Open WhatsApp (${contactName})`, url });
      openExternalUrl(url);
      appendMessage({
        role: 'jarvis',
        text: `Confirmed. Opening WhatsApp for ${isVideo ? 'video ' : ''}call with ${contactName}.`,
        source: 'system',
      });
    } else if (pendingConfirmation.actionType === 'LAUNCH_EXTERNAL_MESSAGE') {
      const selected =
        pendingConfirmation.contacts?.[pendingConfirmation.selectedContactIndex ?? 0];
      let targetUrl = pendingConfirmation.metadata?.url || '';
      if (selected?.phone?.startsWith('+') && pendingConfirmation.metadata?.messageBody) {
        const digits = selected.phone.replace(/[^\d]/g, '');
        targetUrl = `https://wa.me/${digits}?text=${encodeURIComponent(pendingConfirmation.metadata.messageBody)}`;
      }
      if (targetUrl) {
        setLaunchAction({
          label: pendingConfirmation.metadata?.label || 'Open Messaging App',
          url: targetUrl,
        });
        openExternalUrl(targetUrl);
      }
    }
    setPendingConfirmation(null);
  };

  const handleCancelPending = () => {
    setPendingConfirmation(null);
    appendMessage({
      role: 'jarvis',
      text: 'Action cancelled. No changes were made.',
      source: 'system',
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={user}
        authReady={authReady}
        isSyncing={googleSyncStatus.state === 'syncing'}
        onSignIn={() => void handleSyncGoogle()}
        onSignOut={() =>
          void logOut().catch((e: unknown) =>
            setBannerError(e instanceof Error ? e.message : 'Sign-out failed.'),
          )
        }
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 space-y-4">
        {/* Active Ringing Alarm Banner */}
        {ringingAlarm && (
          <div
            role="alert"
            className="flex items-center justify-between gap-4 p-4 bg-sky-50 border border-sky-200 rounded-xl"
          >
            <div className="flex items-center gap-3">
              <BellRing className="w-5 h-5 text-sky-700 shrink-0" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Alarm: {ringingAlarm.label}
                </p>
                <p className="text-xs text-slate-600 font-mono tabular-nums">
                  {formatAlarmTime(ringingAlarm.hour, ringingAlarm.minute)} · Ringing for 1 min
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                stopNativeAlarmSound();
                setRingingAlarm(null);
              }}
              className="px-4 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors cursor-pointer"
            >
              Dismiss Alarm
            </button>
          </div>
        )}

        {/* Quick External Launch Banner (safe inside iframes & Android APK) */}
        {launchAction && (
          <div className="flex items-center justify-between gap-4 p-3.5 bg-white border border-sky-200 rounded-xl">
            <p className="text-sm text-slate-700">
              Ready to open external destination: <span className="font-medium text-slate-900">{launchAction.label}</span>
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={launchAction.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (isNativeAndroid()) {
                    e.preventDefault();
                    openExternalUrl(launchAction.url);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors"
              >
                {launchAction.label}
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => setLaunchAction(null)}
                aria-label="Dismiss launch bar"
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {bannerError && !(activeTab === 'productivity' && googleSyncStatus.state === 'error' && googleSyncStatus.message === bannerError) && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{bannerError}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              aria-label="Dismiss error banner"
              className="p-0.5 text-red-600 hover:text-red-800 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {activeTab === 'command' && (
          <CommandCenterView
            messages={workspace.messages}
            tasks={workspace.tasks}
            alarms={workspace.alarms}
            preferences={workspace.preferences}
            hardware={hardware}
            activeCall={activeCall}
            isProcessing={isProcessing}
            voiceOutputEnabled={voiceOutputEnabled}
            launchAction={launchAction}
            onDismissLaunchAction={() => setLaunchAction(null)}
            onToggleVoiceOutput={() => setVoiceOutputEnabled((v) => !v)}
            onSendCommand={handleSendCommand}
            onAddPreference={handleAddPreference}
            onDeletePreference={handleDeletePreference}
            onRefreshHardware={() => void refreshHardwareSnapshot()}
            onToggleFlashlight={(nextOn) => {
              const ok = handleToggleFlashlight(nextOn);
              appendMessage({
                role: 'jarvis',
                text: ok
                  ? `Certainly. ${nextOn ? 'Turning on' : 'Turning off'} the flashlight. Flashlight ${nextOn ? 'enabled' : 'disabled'} successfully.`
                  : `Certainly. Flashlight set to ${nextOn ? 'On' : 'Off'}. Physical torch control activates on Android phone APK.`,
                source: 'system',
              });
            }}
            onSetVolumePercent={handleSetVolumePercent}
            onOpenDevicePanel={handleOpenDevicePanel}
            onCallControl={handleCallControl}
          />
        )}

        {activeTab === 'productivity' && (
          <ProductivityView
            tasks={workspace.tasks}
            routines={workspace.routines}
            notes={workspace.notes}
            alarms={workspace.alarms}
            timers={workspace.timers}
            events={workspace.events}
            googleSignedIn={Boolean(user)}
            googleSyncStatus={googleSyncStatus}
            onSyncGoogle={() => void handleSyncGoogle()}
            onAddTask={handleAddTask}
            onToggleTask={handleToggleTask}
            onDeleteTask={handleDeleteTask}
            onRequestClearTasks={() =>
              setPendingConfirmation({
                id: `conf_${Date.now()}`,
                title: 'Clear All Tasks',
                description:
                  'This will permanently remove every task from your list. Confirm to proceed.',
                actionType: 'CONFIRM_CLEAR_TASKS',
              })
            }
            onAddRoutine={handleAddRoutine}
            onToggleRoutine={handleToggleRoutine}
            onDeleteRoutine={handleDeleteRoutine}
            onResetRoutines={handleResetRoutines}
            onAddNote={handleAddNote}
            onDeleteNote={handleDeleteNote}
            onAddAlarm={handleAddAlarm}
            onToggleAlarm={handleToggleAlarm}
            onDeleteAlarm={handleDeleteAlarm}
            onSyncAlarmToGoogle={(alarm) => void handleSyncAlarmToGoogle(alarm)}
            onAddTimer={handleAddTimer}
            onToggleTimer={handleToggleTimer}
            onDeleteTimer={handleDeleteTimer}
            onAddEvent={handleAddEvent}
            onDeleteEvent={handleDeleteEvent}
            onSyncEventToGoogle={(ev) => void handleSyncEventToGoogle(ev)}
          />
        )}

        {activeTab === 'comms' && (
          <CommsView
            notifications={workspace.notifications}
            onMarkNotificationRead={(id) => {
              markIncomingNativeNotificationRead(id);
              setWorkspace((prev) => ({
                ...prev,
                notifications: prev.notifications.map((n) =>
                  n.id === id ? { ...n, unread: false } : n,
                ),
              }));
            }}
            onReadNotificationsAloud={() => {
              void handleSendCommand('Jarvis, read notifications');
              setActiveTab('command');
            }}
            onOpenWhatsAppDirect={(label, url) => {
              setLaunchAction({ label, url });
              openExternalUrl(url);
            }}
            onRequestExternalLaunch={(label, url) => {
              setPendingConfirmation({
                id: `conf_${Date.now()}`,
                title: `Confirm: ${label}`,
                description:
                  'Review your composed message before opening WhatsApp with your draft pre-filled.',
                actionType: 'LAUNCH_EXTERNAL_MESSAGE',
                metadata: { label, url },
              });
            }}
          />
        )}

        {activeTab === 'automation' && (
          <AutomationView
            workflows={workspace.workflows}
            onStartWorkMode={handleStartWorkMode}
            onCreateWorkflow={handleCreateWorkflow}
            onAdvanceWorkflow={(id) =>
              setWorkspace((prev) => ({
                ...prev,
                workflows: prev.workflows.map((wf) =>
                  wf.id === id ? advanceWorkflowStep(wf) : wf,
                ),
              }))
            }
            onResetWorkflow={(id) =>
              setWorkspace((prev) => ({
                ...prev,
                workflows: prev.workflows.map((wf) =>
                  wf.id === id
                    ? {
                        ...wf,
                        status: 'idle',
                        steps: wf.steps.map((s) => ({ ...s, status: 'pending' })),
                      }
                    : wf,
                ),
              }))
            }
            onDeleteWorkflow={(id) =>
              setWorkspace((prev) => ({
                ...prev,
                workflows: prev.workflows.filter((wf) => wf.id !== id),
              }))
            }
          />
        )}

        {activeTab === 'code' && <DesktopCodeView />}
      </main>

      <ConfirmationDialog
        confirmation={pendingConfirmation}
        onSelectContact={(idx) =>
          setPendingConfirmation((prev) =>
            prev ? { ...prev, selectedContactIndex: idx } : null,
          )
        }
        onConfirm={handleConfirmPending}
        onCancel={handleCancelPending}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
