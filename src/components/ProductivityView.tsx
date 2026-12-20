import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Coffee,
  ExternalLink,
  FileText,
  Flag,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Timer,
  Trash2,
} from 'lucide-react';
import type {
  GoogleSyncStatus,
  JarvisAlarm,
  JarvisCalendarEvent,
  JarvisNote,
  JarvisRoutineItem,
  JarvisTask,
  JarvisTimer,
  RoutinePeriod,
  TaskPriority,
} from '../types/jarvis';
import {
  formatAlarmTime,
  formatDigitalTimeInput,
  formatEventDateLabel,
  formatRelativeAlarmCountdown,
  formatStopwatchTime,
  formatTimerCountdown,
  getNextAlarmDate,
  getOneYearDateBounds,
  parseDigitalTimeInput,
} from '../utils/jarvisCommands';
import { resolveApiUrl } from '../lib/api';
import {
  canScheduleNativeExactAlarms,
  isNativeAndroid,
  openNativeExactAlarmSettings,
} from '../lib/nativeBridge';
import { VoiceDictationButton } from './VoiceDictationButton';
import { getActivePersonaPayload } from '../utils/voicePersona';

type ProductivitySubTab = 'tasks' | 'clock' | 'schedule' | 'notes' | 'summarizer';
type ClockSubTab = 'time' | 'alarm' | 'timer' | 'stopwatch';

interface ProductivityViewProps {
  tasks: JarvisTask[];
  routines: JarvisRoutineItem[];
  notes: JarvisNote[];
  alarms: JarvisAlarm[];
  timers: JarvisTimer[];
  events: JarvisCalendarEvent[];
  googleSignedIn: boolean;
  googleSyncStatus: GoogleSyncStatus;
  onSyncGoogle: () => void;
  onAddTask: (
    text: string,
    priority: TaskPriority,
    dueLabel: string,
    syncToGoogle?: boolean,
  ) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onRequestClearTasks: () => void;
  onAddRoutine: (text: string, period: RoutinePeriod) => void;
  onToggleRoutine: (id: string) => void;
  onDeleteRoutine: (id: string) => void;
  onResetRoutines: () => void;
  onAddNote: (title: string, text: string, category: string) => void;
  onDeleteNote: (id: string) => void;
  onAddAlarm: (
    label: string,
    hour: number,
    minute: number,
    daysLabel: string,
    syncToGoogle?: boolean,
  ) => void;
  onToggleAlarm: (id: string) => void;
  onDeleteAlarm: (id: string) => void;
  onSyncAlarmToGoogle: (alarm: JarvisAlarm) => void;
  onAddTimer: (label: string, durationSeconds: number) => void;
  onToggleTimer: (id: string) => void;
  onDeleteTimer: (id: string) => void;
  onAddEvent: (
    title: string,
    timeRange: string,
    dateLabel: string,
    location: string,
    notes: string,
    dateIso?: string,
    syncToGoogle?: boolean,
  ) => void;
  onDeleteEvent: (id: string) => void;
  onSyncEventToGoogle: (ev: JarvisCalendarEvent) => void;
}

const ROUTINE_SECTIONS: Array<{
  period: RoutinePeriod;
  title: string;
  windowLabel: string;
  icon: typeof Sun;
}> = [
  { period: 'morning', title: 'Morning', windowLabel: '6:00 AM – 12:00 PM', icon: Sun },
  { period: 'afternoon', title: 'Afternoon', windowLabel: '12:00 PM – 5:00 PM', icon: Coffee },
  { period: 'evening', title: 'Evening', windowLabel: '5:00 PM – 10:00 PM', icon: Moon },
];

export function ProductivityView({
  tasks,
  routines,
  notes,
  alarms,
  timers,
  events,
  googleSignedIn,
  googleSyncStatus,
  onSyncGoogle,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onRequestClearTasks,
  onAddRoutine,
  onToggleRoutine,
  onDeleteRoutine,
  onResetRoutines,
  onAddNote,
  onDeleteNote,
  onAddAlarm,
  onToggleAlarm,
  onDeleteAlarm,
  onSyncAlarmToGoogle,
  onAddTimer,
  onToggleTimer,
  onDeleteTimer,
  onAddEvent,
  onDeleteEvent,
  onSyncEventToGoogle,
}: ProductivityViewProps) {
  const [subTab, setSubTab] = useState<ProductivitySubTab>('tasks');
  const [clockTab, setClockTab] = useState<ClockSubTab>('time');

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const [swRunning, setSwRunning] = useState(false);
  const [swElapsedMs, setSwElapsedMs] = useState(0);
  const [swLaps, setSwLaps] = useState<Array<{ lap: number; splitMs: number; totalMs: number }>>([]);
  const swStartRef = useRef<number | null>(null);
  const swBaseMsRef = useRef<number>(0);

  useEffect(() => {
    if (!swRunning) return;
    swStartRef.current = performance.now();
    const id = setInterval(() => {
      if (swStartRef.current !== null) {
        setSwElapsedMs(swBaseMsRef.current + (performance.now() - swStartRef.current));
      }
    }, 45);
    return () => {
      clearInterval(id);
      if (swStartRef.current !== null) {
        swBaseMsRef.current += performance.now() - swStartRef.current;
        swStartRef.current = null;
      }
    };
  }, [swRunning]);

  const handleStopwatchToggle = () => setSwRunning((prev) => !prev);

  const handleStopwatchLap = () => {
    const prevTotal = swLaps.length > 0 ? swLaps[0].totalMs : 0;
    const splitMs = Math.max(0, swElapsedMs - prevTotal);
    setSwLaps((prev) => [{ lap: prev.length + 1, splitMs, totalMs: swElapsedMs }, ...prev]);
  };

  const handleStopwatchReset = () => {
    setSwRunning(false);
    swStartRef.current = null;
    swBaseMsRef.current = 0;
    setSwElapsedMs(0);
    setSwLaps([]);
  };

  const [taskText, setTaskText] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskDue, setTaskDue] = useState('Today');
  const [taskFilter, setTaskFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [syncTaskToGoogle, setSyncTaskToGoogle] = useState(false);

  const [routineText, setRoutineText] = useState('');
  const [routinePeriod, setRoutinePeriod] = useState<RoutinePeriod>('morning');

  const [noteTitle, setNoteTitle] = useState('');
  const [noteCategory, setNoteCategory] = useState('Work');
  const [noteBody, setNoteBody] = useState('');
  const [noteQuery, setNoteQuery] = useState('');

  const [alarmTimeText, setAlarmTimeText] = useState('06:00');
  const [alarmPeriod, setAlarmPeriod] = useState<'24H' | 'AM' | 'PM'>('AM');
  const [alarmTimeError, setAlarmTimeError] = useState<string | null>(null);
  const [alarmLabel, setAlarmLabel] = useState('Morning Alarm');
  const [alarmDays, setAlarmDays] = useState('Daily');
  const [syncAlarmToGoogle, setSyncAlarmToGoogle] = useState(false);
  const [alarmFeedback, setAlarmFeedback] = useState<string | null>(null);
  const [timerMinutes, setTimerMinutes] = useState('5');
  const [timerLabel, setTimerLabel] = useState('Focus Timer');

  const dateBounds = useMemo(() => getOneYearDateBounds(now), [now.getFullYear(), now.getMonth(), now.getDate()]);
  const [eventTitle, setEventTitle] = useState('');
  const [eventStartTime, setEventStartTime] = useState('16:00');
  const [eventEndTime, setEventEndTime] = useState('16:45');
  const [eventTimeError, setEventTimeError] = useState<string | null>(null);
  const [eventDateIso, setEventDateIso] = useState(() => getOneYearDateBounds().minIso);
  const [eventLocation, setEventLocation] = useState('Workspace');
  const [syncEventToGoogle, setSyncEventToGoogle] = useState(false);

  const [summaryMode, setSummaryMode] = useState<'document' | 'email' | 'conversation'>('document');
  const [sourceText, setSourceText] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryResult, setSummaryResult] = useState<{
    summary: string;
    keyPoints: string[];
    suggestedNextStep: string;
  } | null>(null);

  const todaysPendingTasks = useMemo(() => {
    const todayIso = dateBounds.minIso;
    return tasks.filter((t) => {
      if (t.completed) return false;
      const dueLower = t.dueLabel.trim().toLowerCase();
      return (
        dueLower.includes('today') ||
        t.dueLabel.includes(todayIso) ||
        dueLower.includes('urgent')
      );
    });
  }, [tasks, dateBounds.minIso]);

  const filteredTasks = tasks.filter((t) => {
    if (taskFilter === 'pending') return !t.completed;
    if (taskFilter === 'completed') return t.completed;
    return true;
  });

  const filteredNotes = notes.filter((n) => {
    const q = noteQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.text.toLowerCase().includes(q) ||
      n.category.toLowerCase().includes(q)
    );
  });

  const upcomingAlarms = useMemo(() => {
    return [...alarms].sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      const aNext = getNextAlarmDate(a.hour, a.minute, a.daysLabel, now).getTime();
      const bNext = getNextAlarmDate(b.hour, b.minute, b.daysLabel, now).getTime();
      return aNext - bNext;
    });
  }, [alarms, now]);

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskText.trim()) return;
    onAddTask(
      taskText.trim(),
      taskPriority,
      taskDue.trim() || 'Today',
      googleSignedIn && syncTaskToGoogle,
    );
    setTaskText('');
  };

  const handleRoutineSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!routineText.trim()) return;
    onAddRoutine(routineText.trim(), routinePeriod);
    setRoutineText('');
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    onAddNote(
      noteTitle.trim() || noteBody.trim().slice(0, 36),
      noteBody.trim(),
      noteCategory.trim() || 'General',
    );
    setNoteTitle('');
    setNoteBody('');
  };

  const handleAlarmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = alarmTimeText.trim();
    const hasInlinePeriod = /\b(am|pm)\b/i.test(raw);
    const inputForParse = hasInlinePeriod || alarmPeriod === '24H' ? raw : `${raw} ${alarmPeriod}`;
    const parsed = parseDigitalTimeInput(inputForParse);
    if (!parsed) {
      setAlarmTimeError(
        alarmPeriod === '24H'
          ? 'Enter a valid 24-hour time (00:00 to 23:59), e.g., 18:30.'
          : 'Enter a valid 12-hour time (1:00 to 12:59) with AM or PM selected.',
      );
      return;
    }
    setAlarmTimeError(null);
    onAddAlarm(
      alarmLabel.trim() || 'Alarm',
      parsed.hour,
      parsed.minute,
      alarmDays,
      googleSignedIn && syncAlarmToGoogle,
    );
    const countdown = formatRelativeAlarmCountdown(parsed.hour, parsed.minute, alarmDays, new Date());
    const hh24 = String(parsed.hour).padStart(2, '0');
    const mm24 = String(parsed.minute).padStart(2, '0');
    setAlarmFeedback(
      `${countdown} · Scheduled for ${formatAlarmTime(parsed.hour, parsed.minute)} (${hh24}:${mm24} · ${alarmDays}).`,
    );
  };

  const handleTimerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number.parseInt(timerMinutes, 10);
    if (Number.isNaN(mins) || mins <= 0) return;
    onAddTimer(timerLabel.trim() || `${mins} min Timer`, mins * 60);
  };

  const handleEventSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim()) return;
    const startParsed = parseDigitalTimeInput(eventStartTime);
    const endParsed = parseDigitalTimeInput(eventEndTime);
    if (!startParsed || !endParsed) {
      setEventTimeError('Enter valid 24-hour Start and End times (e.g., type 1445 for 14:45).');
      return;
    }
    setEventTimeError(null);
    const timeRange = `${formatAlarmTime(startParsed.hour, startParsed.minute)} – ${formatAlarmTime(endParsed.hour, endParsed.minute)}`;
    const dateLabel = formatEventDateLabel(eventDateIso, now);
    onAddEvent(
      eventTitle.trim(),
      timeRange,
      dateLabel,
      eventLocation.trim() || 'Workspace',
      '',
      eventDateIso,
      googleSignedIn && syncEventToGoogle,
    );
    setEventTitle('');
  };

  const handleSummarize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceText.trim()) return;
    setSummarizing(true);
    setSummaryError(null);
    try {
      const res = await fetch(resolveApiUrl('/api/jarvis/summarize'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sourceText.trim(),
          mode: summaryMode,
          ...getActivePersonaPayload(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to summarize text.');
      }
      setSummaryResult(data);
    } catch (err: unknown) {
      setSummaryError(err instanceof Error ? err.message : 'Summarization failed.');
    } finally {
      setSummarizing(false);
    }
  };

  const liveClockFormatted = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const liveDateFormatted = now.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local Time';
  const showAndroidExactAlarmHint = isNativeAndroid() && !canScheduleNativeExactAlarms();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Productivity Suite</h1>
          <p className="text-sm text-slate-400">
            Manage tasks, daily routines, clock &amp; background alarms, 1-year schedule, and Google sync.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Productivity sections"
          className="inline-flex items-center gap-1 p-1 bg-slate-900/90 border border-slate-800 rounded-lg overflow-x-auto max-w-full"
        >
          {(
            [
              { id: 'tasks', label: 'Tasks & Routine' },
              { id: 'clock', label: 'Clock' },
              { id: 'schedule', label: 'Schedule' },
              { id: 'notes', label: 'Notes' },
              { id: 'summarizer', label: 'Summarizer' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={subTab === tab.id}
              onClick={() => setSubTab(tab.id)}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === tab.id
                  ? 'bg-sky-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* GOOGLE SYNC DIAGNOSTIC & ACTION BAR */}
      <section
        aria-label="Google Sync Status"
        className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
          googleSyncStatus.state === 'error'
            ? 'bg-rose-500/10 border-rose-500/30'
            : 'glass-panel'
        }`}
      >
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-100">Google Calendar &amp; Tasks Sync</span>
            <span className="text-xs text-slate-400">
              {googleSyncStatus.state === 'syncing'
                ? '· Syncing...'
                : googleSyncStatus.state === 'synced' && googleSyncStatus.lastSyncedAt
                  ? `· Synced at ${googleSyncStatus.lastSyncedAt}`
                  : googleSignedIn
                    ? '· Signed in'
                    : '· Local workspace'}
            </span>
          </div>

          {googleSyncStatus.message ? (
            <p
              role={googleSyncStatus.state === 'error' ? 'alert' : 'status'}
              className={`text-xs flex items-start gap-1.5 ${
                googleSyncStatus.state === 'error' ? 'text-rose-300 font-medium' : 'text-slate-300'
              }`}
            >
              {googleSyncStatus.state === 'error' && (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{googleSyncStatus.message}</span>
            </p>
          ) : (
            <p className="text-xs text-slate-400">
              Calendar API: {googleSyncStatus.calendarPermission} · Tasks API: {googleSyncStatus.tasksPermission}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={onSyncGoogle}
          disabled={googleSyncStatus.state === 'syncing'}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${googleSyncStatus.state === 'syncing' ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {googleSyncStatus.state === 'syncing'
            ? 'Syncing...'
            : !googleSignedIn
              ? 'Sign In & Sync'
              : googleSyncStatus.needsReauth
                ? 'Connect Calendar & Tasks'
                : 'Sync Calendar & Tasks'}
        </button>
      </section>

      {/* TASKS & DAILY ROUTINE TAB */}
      {subTab === 'tasks' && (
        <div className="space-y-6">
          <section className="glass-panel rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-100">Today&apos;s Pending Tasks</h2>
                <p className="text-xs text-slate-400">
                  {todaysPendingTasks.length === 0
                    ? 'Everything scheduled for today is complete.'
                    : `${todaysPendingTasks.length} pending ${todaysPendingTasks.length === 1 ? 'task' : 'tasks'} remaining today`}
                </p>
              </div>
              <span className="font-mono text-sm font-semibold text-sky-300 tabular-nums whitespace-nowrap shrink-0">
                {todaysPendingTasks.length} pending
              </span>
            </div>

            {todaysPendingTasks.length > 0 && (
              <ul className="divide-y divide-slate-800/80 border-t border-slate-800/80">
                {todaysPendingTasks.map((task) => (
                  <li key={`today-${task.id}`} className="py-2.5 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onToggleTask(task.id)}
                      className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer group"
                    >
                      <Circle
                        className="w-4 h-4 text-slate-500 group-hover:text-sky-400 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-sm text-slate-100 truncate">{task.text}</span>
                    </button>
                    <span className="text-xs text-slate-400 capitalize shrink-0">{task.priority}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="glass-panel rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-100">To-Do List</h2>
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                {tasks.filter((t) => !t.completed).length} open · {tasks.filter((t) => t.completed).length} done
              </span>
            </div>

            <form onSubmit={handleTaskSubmit} className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-6">
                  <label htmlFor="new-task-text" className="sr-only">
                    New task description
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="new-task-text"
                      type="text"
                      value={taskText}
                      onChange={(e) => setTaskText(e.target.value)}
                      placeholder="Add a task (e.g., Prepare sprint review slides)..."
                      className="flex-1 min-w-0 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    />
                    <VoiceDictationButton value={taskText} onChangeValue={setTaskText} size="xs" label="Dictate task" />
                  </div>
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="new-task-priority" className="sr-only">
                    Priority
                  </label>
                  <select
                    id="new-task-priority"
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                    className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  >
                    <option value="high">High priority</option>
                    <option value="medium">Medium priority</option>
                    <option value="low">Low priority</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="new-task-due" className="sr-only">
                    Due time
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="new-task-due"
                      type="text"
                      value={taskDue}
                      onChange={(e) => setTaskDue(e.target.value)}
                      placeholder="Due label"
                      className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    />
                    <VoiceDictationButton value={taskDue} onChangeValue={setTaskDue} size="xs" label="Dictate due label" />
                  </div>
                </div>
                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={!taskText.trim()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    Add Task
                  </button>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncTaskToGoogle}
                  onChange={(e) => setSyncTaskToGoogle(e.target.checked)}
                  disabled={!googleSignedIn}
                  className="rounded border-slate-600 bg-slate-900 text-sky-400 focus:ring-sky-400"
                />
                <span>
                  Also add to Google Tasks{!googleSignedIn ? ' (connect Google above to enable)' : ''}
                </span>
              </label>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
              <div className="flex items-center gap-1 p-1 bg-slate-900/90 border border-slate-800 rounded-lg">
                {(['all', 'pending', 'completed'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setTaskFilter(f)}
                    className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                      taskFilter === f
                        ? 'bg-sky-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              {tasks.length > 0 && (
                <button
                  type="button"
                  onClick={onRequestClearTasks}
                  className="text-xs font-medium text-rose-400 hover:text-rose-300 cursor-pointer"
                >
                  Clear All Tasks
                </button>
              )}
            </div>

            {filteredTasks.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-400">
                No tasks match this view. Add a task above or ask JARVIS in the Console.
              </div>
            ) : (
              <ul className="divide-y divide-slate-800/80">
                {filteredTasks.map((task) => (
                  <li key={task.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onToggleTask(task.id)}
                        aria-label={
                          task.completed
                            ? `Mark task "${task.text}" pending`
                            : `Complete task "${task.text}"`
                        }
                        className="mt-0.5 text-slate-500 hover:text-sky-400 transition-colors cursor-pointer shrink-0"
                      >
                        {task.completed ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Circle className="w-5 h-5" aria-hidden="true" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-medium ${
                            task.completed ? 'line-through text-slate-500' : 'text-slate-100'
                          }`}
                        >
                          {task.text}
                        </p>
                        <p className="text-xs text-slate-400">
                          <span className="capitalize">{task.priority} priority</span>
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">{task.dueLabel}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{task.completed ? 'Completed' : 'Pending'}</span>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteTask(task.id)}
                      aria-label={`Delete task "${task.text}"`}
                      className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="glass-panel rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-100">Daily Routine</h2>
                <p className="text-xs text-slate-400">
                  Morning, Afternoon, and Evening recurring habits.
                </p>
              </div>
              {routines.some((r) => r.completed) && (
                <button
                  type="button"
                  onClick={onResetRoutines}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Reset Today
                </button>
              )}
            </div>

            <form onSubmit={handleRoutineSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-6">
                <label htmlFor="routine-item-text" className="sr-only">
                  Routine task description
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="routine-item-text"
                    type="text"
                    value={routineText}
                    onChange={(e) => setRoutineText(e.target.value)}
                    placeholder="Add routine habit (e.g., 20-minute evening walk)..."
                    className="flex-1 min-w-0 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                  <VoiceDictationButton value={routineText} onChangeValue={setRoutineText} size="xs" label="Dictate routine item" />
                </div>
              </div>
              <div className="md:col-span-3">
                <label htmlFor="routine-period-select" className="sr-only">
                  Routine time of day
                </label>
                <select
                  id="routine-period-select"
                  value={routinePeriod}
                  onChange={(e) => setRoutinePeriod(e.target.value as RoutinePeriod)}
                  className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  <option value="morning">Morning</option>
                  <option value="afternoon">Afternoon</option>
                  <option value="evening">Evening</option>
                </select>
              </div>
              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={!routineText.trim()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Add Routine
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-800/80">
              {ROUTINE_SECTIONS.map(({ period, title, windowLabel, icon: Icon }) => {
                const items = routines.filter((r) => r.period === period);
                const doneCount = items.filter((r) => r.completed).length;
                return (
                  <div
                    key={period}
                    className="rounded-lg border border-slate-800 bg-slate-950/65 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                        <div>
                          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
                          <p className="text-[11px] text-slate-400">{windowLabel}</p>
                        </div>
                      </div>
                      <span className="text-xs font-mono text-slate-300 tabular-nums">
                        {doneCount}/{items.length}
                      </span>
                    </div>

                    {items.length === 0 ? (
                      <p className="text-xs text-slate-500 py-3">No {title.toLowerCase()} habits yet.</p>
                    ) : (
                      <ul className="space-y-2">
                        {items.map((item) => (
                          <li key={item.id} className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onToggleRoutine(item.id)}
                              aria-label={
                                item.completed
                                  ? `Uncheck routine "${item.text}"`
                                  : `Complete routine "${item.text}"`
                              }
                              className="flex items-start gap-2 text-left min-w-0 cursor-pointer"
                            >
                              {item.completed ? (
                                <CheckCircle2
                                  className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Circle
                                  className="w-4 h-4 text-slate-500 shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                              )}
                              <span
                                className={`text-xs leading-relaxed ${
                                  item.completed ? 'line-through text-slate-500' : 'text-slate-200'
                                }`}
                              >
                                {item.text}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteRoutine(item.id)}
                              aria-label={`Delete routine "${item.text}"`}
                              className="p-1 text-slate-500 hover:text-rose-400 shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* CLOCK TAB */}
      {subTab === 'clock' && (
        <div className="space-y-6">
          <div
            role="tablist"
            aria-label="Clock tools"
            className="inline-flex items-center gap-1 p-1 bg-slate-900/90 border border-slate-800 rounded-lg overflow-x-auto"
          >
            {(
              [
                { id: 'time', label: 'Time' },
                { id: 'alarm', label: 'Alarm' },
                { id: 'timer', label: 'Timer' },
                { id: 'stopwatch', label: 'Stopwatch' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={clockTab === t.id}
                onClick={() => setClockTab(t.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  clockTab === t.id
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {clockTab === 'time' && (
            <section className="glass-panel rounded-xl p-6 space-y-5">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">Current Time &amp; Date</h2>
              </div>

              <div className="py-6 text-center space-y-2 border-y border-slate-800/80">
                <p
                  data-testid="live-clock-time"
                  className="font-mono text-4xl sm:text-5xl font-bold tracking-tight text-sky-300 tabular-nums"
                >
                  {liveClockFormatted}
                </p>
                <p className="text-sm font-medium text-slate-200">{liveDateFormatted}</p>
                <p className="text-xs text-slate-400">{localTimezone}</p>
              </div>

              {upcomingAlarms.some((a) => a.enabled) && (
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Next active alarm:</span>
                  <span className="font-medium text-sky-300">
                    {(() => {
                      const next = upcomingAlarms.find((a) => a.enabled);
                      return next
                        ? `${formatAlarmTime(next.hour, next.minute)} · ${formatRelativeAlarmCountdown(next.hour, next.minute, next.daysLabel, now)}`
                        : 'None';
                    })()}
                  </span>
                </div>
              )}
            </section>
          )}

          {clockTab === 'alarm' && (
            <section className="glass-panel rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-sky-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-100">Alarms &amp; Background Alerts</h2>
                </div>
                <span className="text-xs text-slate-400">
                  Stored in 24h format · supports AM, PM &amp; 24H
                </span>
              </div>

              {showAndroidExactAlarmHint && (
                <div className="p-3.5 bg-amber-500/15 border border-amber-400/30 rounded-lg flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-amber-200">
                    Allow exact alarms in Android Settings so alarms ring on time when JARVIS is closed.
                  </p>
                  <button
                    type="button"
                    onClick={() => openNativeExactAlarmSettings()}
                    className="px-3 py-1.5 text-xs font-medium text-amber-200 bg-slate-900 border border-amber-400/40 rounded-lg cursor-pointer"
                  >
                    Allow Exact Alarms
                  </button>
                </div>
              )}

              <form onSubmit={handleAlarmSubmit} className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-4">
                    <label htmlFor="alarm-time-input" className="block text-xs font-medium text-slate-400 mb-1">
                      Alarm Time ({alarmPeriod})
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="alarm-time-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={8}
                        value={alarmTimeText}
                        onChange={(e) => {
                          setAlarmTimeText(formatDigitalTimeInput(e.target.value));
                          if (alarmTimeError) setAlarmTimeError(null);
                        }}
                        placeholder="06:30"
                        className="flex-1 min-w-0 px-3 py-2 text-base font-mono font-semibold tracking-wider text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      />
                      <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 shrink-0" role="group" aria-label="AM PM mode">
                        {(['AM', 'PM', '24H'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => {
                              setAlarmPeriod(mode);
                              if (alarmTimeError) setAlarmTimeError(null);
                            }}
                            aria-pressed={alarmPeriod === mode}
                            className={`px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                              alarmPeriod === mode
                                ? 'bg-sky-400 text-slate-950'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {mode}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="md:col-span-3">
                    <label htmlFor="alarm-label-input" className="block text-xs font-medium text-slate-400 mb-1">
                      Label
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="alarm-label-input"
                        type="text"
                        value={alarmLabel}
                        onChange={(e) => setAlarmLabel(e.target.value)}
                        placeholder="Morning Briefing"
                        className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      />
                      <VoiceDictationButton value={alarmLabel} onChangeValue={setAlarmLabel} size="xs" label="Dictate alarm label" />
                    </div>
                  </div>
                  <div className="md:col-span-3">
                    <label htmlFor="alarm-days-select" className="block text-xs font-medium text-slate-400 mb-1">
                      Repeat
                    </label>
                    <select
                      id="alarm-days-select"
                      value={alarmDays}
                      onChange={(e) => setAlarmDays(e.target.value)}
                      className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    >
                      <option value="Daily">Daily</option>
                      <option value="Weekdays">Weekdays</option>
                      <option value="Weekends">Weekends</option>
                      <option value="Once">Once</option>
                    </select>
                  </div>
                  <div className="md:col-span-2 flex items-end">
                    <button
                      type="submit"
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Bell className="w-4 h-4" aria-hidden="true" />
                      Set Alarm
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: '6:00 AM', time: '06:00', period: 'AM' as const },
                      { label: '8:30 AM', time: '08:30', period: 'AM' as const },
                      { label: '12:30 PM', time: '12:30', period: 'PM' as const },
                      { label: '2:45 PM', time: '02:45', period: 'PM' as const },
                      { label: '9:00 PM', time: '09:00', period: 'PM' as const },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setAlarmTimeText(preset.time);
                          setAlarmPeriod(preset.period);
                          setAlarmTimeError(null);
                        }}
                        className="px-2.5 py-1 text-xs font-mono text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncAlarmToGoogle}
                      onChange={(e) => setSyncAlarmToGoogle(e.target.checked)}
                      disabled={!googleSignedIn}
                      className="rounded border-slate-600 bg-slate-900 text-sky-400 focus:ring-sky-400"
                    />
                    <span>
                      Sync alarm to Google Calendar{!googleSignedIn ? ' (sign in required)' : ''}
                    </span>
                  </label>
                </div>
              </form>

              {alarmTimeError && (
                <p role="alert" className="text-xs font-medium text-rose-300">
                  {alarmTimeError}
                </p>
              )}

              {alarmFeedback && (
                <p
                  role="status"
                  className="text-xs font-medium text-sky-300 bg-sky-500/10 border border-sky-400/30 rounded-lg px-3 py-2"
                >
                  {alarmFeedback}
                </p>
              )}

              <div className="space-y-2 pt-2 border-t border-slate-800/80">
                <h3 className="text-xs font-semibold text-slate-400">Upcoming Alarms</h3>
                {upcomingAlarms.length === 0 ? (
                  <div className="py-8 text-center text-sm text-slate-400">
                    No alarms scheduled. Set an alarm above or say &ldquo;Jarvis, set an alarm for 6:00 AM&rdquo;.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-800/80">
                    {upcomingAlarms.map((alarm) => {
                      const countdownLabel = alarm.enabled
                        ? formatRelativeAlarmCountdown(alarm.hour, alarm.minute, alarm.daysLabel, now)
                        : 'Paused';
                      return (
                        <li
                          key={alarm.id}
                          className="py-3.5 flex flex-wrap items-center justify-between gap-4"
                        >
                          <div>
                            <p className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
                              {formatAlarmTime(alarm.hour, alarm.minute)}
                            </p>
                            <p className="text-xs text-slate-400">
                              <span>{alarm.label}</span>
                              <span aria-hidden="true"> · </span>
                              <span>{alarm.daysLabel}</span>
                              <span aria-hidden="true"> · </span>
                              <span className={alarm.enabled ? 'text-sky-300 font-medium' : ''}>
                                {countdownLabel}
                              </span>
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {googleSignedIn && !alarm.googleEventId && (
                              <button
                                type="button"
                                onClick={() => onSyncAlarmToGoogle(alarm)}
                                aria-label={`Sync alarm ${alarm.label} to Google Calendar`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-lg cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                Calendar
                              </button>
                            )}
                            {alarm.googleEventId && (
                              <span className="text-[11px] font-medium text-emerald-300">
                                In Calendar
                              </span>
                            )}
                            <button
                              type="button"
                              role="switch"
                              aria-checked={alarm.enabled}
                              aria-label={`Toggle alarm ${alarm.label}`}
                              onClick={() => onToggleAlarm(alarm.id)}
                              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                                alarm.enabled
                                  ? 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                                  : 'bg-slate-900 text-slate-400 border-slate-700'
                              }`}
                            >
                              {alarm.enabled ? 'Enabled' : 'Disabled'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteAlarm(alarm.id)}
                              aria-label={`Delete alarm ${alarm.label}`}
                              className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          )}

          {clockTab === 'timer' && (
            <section className="glass-panel rounded-xl p-6 space-y-5">
              <div className="flex items-center gap-2">
                <Timer className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">Countdown Timers</h2>
              </div>

              <form onSubmit={handleTimerSubmit} className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-3">
                    <label htmlFor="timer-minutes-input" className="block text-xs font-medium text-slate-400 mb-1">
                      Minutes
                    </label>
                    <input
                      id="timer-minutes-input"
                      type="number"
                      min={1}
                      max={360}
                      value={timerMinutes}
                      onChange={(e) => setTimerMinutes(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    />
                  </div>
                  <div className="md:col-span-6">
                    <label htmlFor="timer-label-input" className="block text-xs font-medium text-slate-400 mb-1">
                      Label
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="timer-label-input"
                        type="text"
                        value={timerLabel}
                        onChange={(e) => setTimerLabel(e.target.value)}
                        placeholder="Focus Timer"
                        className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      />
                      <VoiceDictationButton value={timerLabel} onChangeValue={setTimerLabel} size="xs" label="Dictate timer label" />
                    </div>
                  </div>
                  <div className="md:col-span-3 flex items-end">
                    <button
                      type="submit"
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Timer className="w-4 h-4" aria-hidden="true" />
                      Start Timer
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {[1, 5, 15, 25, 45].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setTimerMinutes(String(mins))}
                      className="px-2.5 py-1 text-xs font-mono text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md cursor-pointer"
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
              </form>

              {timers.length === 0 ? (
                <div className="py-6 text-center text-sm text-slate-400">
                  No active timers. Start one above or say &ldquo;Jarvis, set a timer for 5 minutes&rdquo;.
                </div>
              ) : (
                <ul className="divide-y divide-slate-800/80 border-t border-slate-800/80">
                  {timers.map((timer) => (
                    <li key={timer.id} className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
                          {formatTimerCountdown(timer.remainingSeconds)}
                        </p>
                        <p className="text-xs text-slate-400">
                          <span>{timer.label}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{timer.completed ? 'Completed' : timer.running ? 'Running' : 'Paused'}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {!timer.completed && (
                          <button
                            type="button"
                            onClick={() => onToggleTimer(timer.id)}
                            aria-label={
                              timer.running
                                ? `Pause timer ${timer.label}`
                                : `Resume timer ${timer.label}`
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                          >
                            {timer.running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            {timer.running ? 'Pause' : 'Resume'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteTimer(timer.id)}
                          aria-label={`Delete timer ${timer.label}`}
                          className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {clockTab === 'stopwatch' && (
            <section className="glass-panel rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-sky-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-100">Stopwatch</h2>
                </div>
                <span className="text-xs text-slate-400 font-mono tabular-nums">
                  {swLaps.length} {swLaps.length === 1 ? 'lap' : 'laps'}
                </span>
              </div>

              <div className="py-6 text-center border-y border-slate-800/80 space-y-4">
                <p
                  data-testid="stopwatch-display"
                  className="font-mono text-4xl sm:text-5xl font-bold tracking-tight text-sky-300 tabular-nums"
                >
                  {formatStopwatchTime(swElapsedMs)}
                </p>
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleStopwatchToggle}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors cursor-pointer"
                  >
                    {swRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    {swRunning ? 'Pause' : swElapsedMs > 0 ? 'Resume' : 'Start'}
                  </button>
                  <button
                    type="button"
                    onClick={handleStopwatchLap}
                    disabled={!swRunning && swElapsedMs === 0}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                  >
                    <Flag className="w-4 h-4" aria-hidden="true" />
                    Lap
                  </button>
                  <button
                    type="button"
                    onClick={handleStopwatchReset}
                    disabled={swElapsedMs === 0 && swLaps.length === 0}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    Reset
                  </button>
                </div>
              </div>

              {swLaps.length > 0 && (
                <ul className="divide-y divide-slate-800/80 max-h-56 overflow-y-auto">
                  {swLaps.map((item) => (
                    <li
                      key={item.lap}
                      className="py-2.5 flex items-center justify-between text-xs font-mono tabular-nums"
                    >
                      <span className="text-slate-400">Lap {item.lap}</span>
                      <span className="text-slate-300">+{formatStopwatchTime(item.splitMs)}</span>
                      <span className="font-semibold text-slate-100">
                        {formatStopwatchTime(item.totalMs)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}

      {/* SCHEDULE TAB */}
      {subTab === 'schedule' && (
        <section className="glass-panel rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Schedule &amp; 1-Year Planner</h2>
            <p className="text-xs text-slate-400">
              Select any date up to 1 year ahead ({dateBounds.minIso} to {dateBounds.maxIso}).
            </p>
          </div>

          <form onSubmit={handleEventSubmit} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-4">
                <label htmlFor="event-title" className="block text-xs font-medium text-slate-400 mb-1">
                  Event Title
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="event-title"
                    type="text"
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    placeholder="Project milestone review"
                    className="flex-1 min-w-0 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                  <VoiceDictationButton value={eventTitle} onChangeValue={setEventTitle} size="xs" label="Dictate event title" />
                </div>
              </div>
              <div className="md:col-span-2">
                <label htmlFor="event-start-time" className="block text-xs font-medium text-slate-400 mb-1">
                  Start (HH:MM)
                </label>
                <input
                  id="event-start-time"
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  value={eventStartTime}
                  onChange={(e) => {
                    setEventStartTime(formatDigitalTimeInput(e.target.value));
                    if (eventTimeError) setEventTimeError(null);
                  }}
                  placeholder="14:45"
                  className="w-full px-3 py-2 text-sm font-mono font-semibold text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="event-end-time" className="block text-xs font-medium text-slate-400 mb-1">
                  End (HH:MM)
                </label>
                <input
                  id="event-end-time"
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  value={eventEndTime}
                  onChange={(e) => {
                    setEventEndTime(formatDigitalTimeInput(e.target.value));
                    if (eventTimeError) setEventTimeError(null);
                  }}
                  placeholder="15:30"
                  className="w-full px-3 py-2 text-sm font-mono font-semibold text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="event-date" className="block text-xs font-medium text-slate-400 mb-1">
                  Date (Next 1 Year)
                </label>
                <input
                  id="event-date"
                  type="date"
                  min={dateBounds.minIso}
                  max={dateBounds.maxIso}
                  value={eventDateIso}
                  onChange={(e) => setEventDateIso(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>
              <div className="md:col-span-2 flex items-end">
                <button
                  type="submit"
                  disabled={!eventTitle.trim()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Calendar className="w-4 h-4" aria-hidden="true" />
                  Add Event
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-4">
                <label htmlFor="event-location" className="sr-only">
                  Location
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="event-location"
                    type="text"
                    value={eventLocation}
                    onChange={(e) => setEventLocation(e.target.value)}
                    placeholder="Location (e.g., Google Meet / Office)"
                    className="flex-1 min-w-0 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                  <VoiceDictationButton value={eventLocation} onChangeValue={setEventLocation} size="xs" label="Dictate event location" />
                </div>
              </div>
              <div className="md:col-span-8">
                <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncEventToGoogle}
                    onChange={(e) => setSyncEventToGoogle(e.target.checked)}
                    disabled={!googleSignedIn}
                    className="rounded border-slate-600 bg-slate-900 text-sky-400 focus:ring-sky-400"
                  />
                  <span>
                    Sync event to Google Calendar{!googleSignedIn ? ' (sign in required)' : ''}
                  </span>
                </label>
              </div>
            </div>
          </form>

          {eventTimeError && (
            <p role="alert" className="text-xs font-medium text-rose-300">
              {eventTimeError}
            </p>
          )}

          {events.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              Your calendar is open. Add an event above.
            </div>
          ) : (
            <ul className="divide-y divide-slate-800/80 border-t border-slate-800/80">
              {events.map((ev) => (
                <li key={ev.id} className="py-3.5 flex items-start justify-between gap-4">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-slate-100">{ev.title}</h3>
                    <p className="text-xs text-slate-400">
                      <span>{ev.dateLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">{ev.timeRange}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{ev.location}</span>
                    </p>
                    {ev.notes && <p className="text-xs text-slate-300 pt-1">{ev.notes}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {googleSignedIn && !ev.googleEventId && (
                      <button
                        type="button"
                        onClick={() => onSyncEventToGoogle(ev)}
                        aria-label={`Sync event "${ev.title}" to Google Calendar`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-lg cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        Sync
                      </button>
                    )}
                    {ev.googleEventId && (
                      <span className="text-[11px] font-medium text-emerald-300">Synced</span>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteEvent(ev.id)}
                      aria-label={`Delete event "${ev.title}"`}
                      className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* NOTES TAB */}
      {subTab === 'notes' && (
        <section className="glass-panel rounded-xl p-6 space-y-5">
          <form onSubmit={handleNoteSubmit} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <label htmlFor="note-title" className="sr-only">
                  Note title
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="note-title"
                    type="text"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Note title"
                    className="flex-1 min-w-0 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                  <VoiceDictationButton value={noteTitle} onChangeValue={setNoteTitle} size="xs" label="Dictate note title" />
                </div>
              </div>
              <div>
                <label htmlFor="note-category" className="sr-only">
                  Note category
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="note-category"
                    type="text"
                    value={noteCategory}
                    onChange={(e) => setNoteCategory(e.target.value)}
                    placeholder="Category (e.g., Work)"
                    className="flex-1 min-w-0 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                  <VoiceDictationButton value={noteCategory} onChangeValue={setNoteCategory} size="xs" label="Dictate note category" />
                </div>
              </div>
            </div>
            <div>
              <label htmlFor="note-body" className="sr-only">
                Note details
              </label>
              <div className="flex items-start gap-2">
                <textarea
                  id="note-body"
                  rows={3}
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Write down ideas, snippets, or reminders..."
                  className="flex-1 min-w-0 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
                <VoiceDictationButton value={noteBody} onChangeValue={setNoteBody} size="sm" label="Dictate note body" />
              </div>
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-1.5 flex-1 max-w-sm">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <label htmlFor="note-search" className="sr-only">
                    Search notes
                  </label>
                  <input
                    id="note-search"
                    type="search"
                    value={noteQuery}
                    onChange={(e) => setNoteQuery(e.target.value)}
                    placeholder="Filter notes..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
                <VoiceDictationButton value={noteQuery} onChangeValue={setNoteQuery} size="xs" label="Search notes by voice" />
              </div>
              <button
                type="submit"
                disabled={!noteBody.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Save Note
              </button>
            </div>
          </form>

          {filteredNotes.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">No saved notes found.</div>
          ) : (
            <div className="divide-y divide-slate-800/80 border-t border-slate-800/80">
              {filteredNotes.map((note) => (
                <article key={note.id} className="py-4 flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="text-sky-300">{note.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {new Date(note.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-100">{note.title}</h3>
                    <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {note.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteNote(note.id)}
                    aria-label={`Delete note "${note.title}"`}
                    className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SUMMARIZER TAB */}
      {subTab === 'summarizer' && (
        <section className="glass-panel rounded-xl p-6 space-y-5">
          <form onSubmit={(e) => void handleSummarize(e)} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Document &amp; Conversation Summarizer
                </h2>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-900/90 border border-slate-800 rounded-lg">
                {(['document', 'email', 'conversation'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSummaryMode(m)}
                    className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                      summaryMode === m
                        ? 'bg-sky-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-start gap-2">
              <label htmlFor="summarize-input" className="sr-only">
                Paste document, email, or conversation text
              </label>
              <textarea
                id="summarize-input"
                rows={5}
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                placeholder="Paste a long email thread, meeting transcript, or document here..."
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
              <VoiceDictationButton value={sourceText} onChangeValue={setSourceText} size="sm" label="Dictate text to summarize" />
            </div>

            <button
              type="submit"
              disabled={summarizing || !sourceText.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              {summarizing ? 'Summarizing...' : 'Summarize with JARVIS'}
            </button>
          </form>

          {summaryError && (
            <p role="alert" className="text-xs text-rose-300">
              {summaryError}
            </p>
          )}

          {summaryResult && (
            <div className="pt-4 border-t border-slate-800/80 space-y-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-400">Summary</h3>
                <p className="mt-1 text-sm text-slate-200 leading-relaxed">{summaryResult.summary}</p>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-400">Key Points</h3>
                <ul className="mt-1 list-disc list-inside space-y-1 text-sm text-slate-300">
                  {summaryResult.keyPoints.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-400">Suggested Next Step</h3>
                <p className="mt-1 text-sm font-medium text-sky-300">
                  {summaryResult.suggestedNextStep}
                </p>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
