import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  ActivityCategory,
  ActivityLogEntry,
  JarvisAlarm,
  JarvisCalendarEvent,
  JarvisContact,
  JarvisNote,
  JarvisPreference,
  JarvisRoutineItem,
  JarvisSettingsState,
  JarvisTask,
  JarvisWorkflow,
  MemoryCategory,
  MemoryEntry,
  MemoryLayer,
  RoutinePeriod,
  TaskPriority,
} from '../types/jarvis';
import { formatEventDateLabel } from '../utils/jarvisCommands';

export type JarvisItemKind =
  | 'task'
  | 'note'
  | 'alarm'
  | 'event'
  | 'preference'
  | 'memory'
  | 'activity'
  | 'workflow';

export interface CloudWorkspaceSnapshot {
  tasks: JarvisTask[];
  routines: JarvisRoutineItem[];
  notes: JarvisNote[];
  alarms: JarvisAlarm[];
  events: JarvisCalendarEvent[];
  preferences: JarvisPreference[];
  memories: MemoryEntry[];
  activities: ActivityLogEntry[];
  workflows: JarvisWorkflow[];
  contacts: JarvisContact[];
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `item_${Date.now()}`;
}

function scopedItemId(uid: string, rawItemId: string): string {
  const safeId = sanitizeId(rawItemId);
  if (/^(task|note|alarm|event|pref|routine|mem|act|wf|contact)-[a-zA-Z0-9_-]+$/.test(safeId)) {
    return `${uid}_${safeId}`.slice(0, 128);
  }
  return safeId;
}

export async function upsertJarvisUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const nextDisplayName = (user.displayName || user.email?.split('@')[0] || 'Operator').slice(0, 100);
  const nextEmail = (user.email || 'user@example.com').slice(0, 200);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: nextDisplayName,
        email: nextEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.displayName !== nextDisplayName) {
      await updateDoc(ref, {
        displayName: nextDisplayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudWorkspace(uid: string): Promise<CloudWorkspaceSnapshot> {
  const itemsPath = 'jarvisItems';
  const contactsPath = 'jarvisContacts';
  try {
    const [itemsSnap, contactsSnap] = await Promise.all([
      getDocs(query(collection(db, itemsPath), where('ownerId', '==', uid), limit(200))),
      getDocs(query(collection(db, contactsPath), where('ownerId', '==', uid), limit(150))),
    ]);

    const tasks: JarvisTask[] = [];
    const routines: JarvisRoutineItem[] = [];
    const notes: JarvisNote[] = [];
    const alarms: JarvisAlarm[] = [];
    const events: JarvisCalendarEvent[] = [];
    const preferences: JarvisPreference[] = [];
    const memories: MemoryEntry[] = [];
    const activities: ActivityLogEntry[] = [];
    const workflows: JarvisWorkflow[] = [];

    for (const d of itemsSnap.docs) {
      const data = d.data();
      const createdAt =
        typeof data.createdAt?.toDate === 'function'
          ? data.createdAt.toDate().toISOString()
          : new Date().toISOString();

      switch (data.kind) {
        case 'task': {
          const cat = String(data.category ?? '');
          if (cat.startsWith('routine:')) {
            const rawPeriod = cat.slice('routine:'.length);
            const period: RoutinePeriod =
              rawPeriod === 'morning' || rawPeriod === 'afternoon' || rawPeriod === 'evening'
                ? rawPeriod
                : 'morning';
            routines.push({
              id: d.id,
              text: String(data.title ?? ''),
              period,
              completed: Boolean(data.completed),
              createdAt,
            });
          } else {
            tasks.push({
              id: d.id,
              text: String(data.title ?? ''),
              completed: Boolean(data.completed),
              priority: (['high', 'medium', 'low'].includes(data.priority)
                ? data.priority
                : 'medium') as TaskPriority,
              dueLabel: String(data.scheduleLabel ?? 'Today'),
              createdAt,
            });
          }
          break;
        }
        case 'note':
          notes.push({
            id: d.id,
            title: String(data.title ?? 'Note'),
            text: String(data.body ?? ''),
            category: String(data.category ?? 'General'),
            createdAt,
          });
          break;
        case 'alarm':
          alarms.push({
            id: d.id,
            label: String(data.title ?? 'Alarm'),
            hour: Number(data.hour ?? 6),
            minute: Number(data.minute ?? 0),
            enabled: Boolean(data.completed),
            daysLabel: String(data.scheduleLabel ?? 'Daily'),
            createdAt,
          });
          break;
        case 'event': {
          const rawCat = String(data.category ?? 'Today');
          const isIso = /^\d{4}-\d{2}-\d{2}$/.test(rawCat);
          events.push({
            id: d.id,
            title: String(data.title ?? 'Event'),
            timeRange: String(data.scheduleLabel ?? 'Today'),
            dateIso: isIso ? rawCat : undefined,
            dateLabel: isIso ? formatEventDateLabel(rawCat) : rawCat,
            location: 'Workspace',
            notes: String(data.body ?? ''),
          });
          break;
        }
        case 'preference':
          preferences.push({
            id: d.id,
            key: String(data.title ?? 'Preference'),
            value: String(data.body ?? ''),
            createdAt,
          });
          break;
        case 'memory': {
          const rawCat = String(data.category ?? 'long_term:preference');
          const [rawLayer, rawSubCat] = rawCat.split(':');
          const layer: MemoryLayer =
            rawLayer === 'short_term' || rawLayer === 'ai_context' ? rawLayer : 'long_term';
          const category = (rawSubCat || 'preference') as MemoryCategory;
          memories.push({
            id: d.id,
            layer,
            category,
            key: String(data.title ?? 'Memory'),
            value: String(data.body ?? ''),
            usageCount: Math.max(1, Number(data.hour ?? 1)),
            createdAt,
            updatedAt: createdAt,
          });
          break;
        }
        case 'activity': {
          const cat = (['system', 'voice', 'automation', 'comms', 'brain'].includes(String(data.category))
            ? String(data.category)
            : 'system') as ActivityCategory;
          activities.push({
            id: d.id,
            title: String(data.title ?? 'Action'),
            detail: String(data.body ?? ''),
            category: cat,
            status: 'info',
            timeLabel: String(data.scheduleLabel ?? ''),
            createdAt,
          });
          break;
        }
        case 'workflow':
          workflows.push({
            id: d.id,
            title: String(data.title ?? 'Workflow'),
            goal: String(data.body ?? ''),
            status: data.completed ? 'completed' : 'idle',
            aiGenerated: String(data.category) === 'ai',
            steps: [],
            createdAt,
          });
          break;
      }
    }

    const contacts: JarvisContact[] = contactsSnap.docs.map((d) => {
      const data = d.data();
      const createdAt =
        typeof data.createdAt?.toDate === 'function'
          ? data.createdAt.toDate().toISOString()
          : new Date().toISOString();
      return {
        id: d.id,
        name: String(data.name ?? 'Contact'),
        phone: String(data.phone ?? ''),
        email: data.email ? String(data.email) : undefined,
        label: data.label ? String(data.label) : undefined,
        whatsappAvailable: Boolean(data.whatsappAvailable),
        telegramHandle: data.telegramHandle ? String(data.telegramHandle) : undefined,
        favorite: Boolean(data.favorite),
        lastContacted: data.lastContacted ? String(data.lastContacted) : undefined,
        createdAt,
      };
    });

    return { tasks, routines, notes, alarms, events, preferences, memories, activities, workflows, contacts };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${itemsPath}/${contactsPath}`);
  }
}

export async function saveCloudItem(
  uid: string,
  itemId: string,
  kind: JarvisItemKind,
  fields: {
    title: string;
    body?: string;
    completed?: boolean;
    priority?: TaskPriority;
    category?: string;
    hour?: number;
    minute?: number;
    scheduleLabel?: string;
  },
): Promise<void> {
  const safeId = scopedItemId(uid, itemId);
  const path = `jarvisItems/${safeId}`;
  const ref = doc(db, 'jarvisItems', safeId);

  const payload = {
    ownerId: uid,
    kind,
    title: fields.title.slice(0, 200) || 'Untitled',
    body: (fields.body ?? '').slice(0, 2000),
    completed: Boolean(fields.completed),
    priority: fields.priority ?? 'medium',
    category: (fields.category ?? 'General').slice(0, 80),
    hour: Math.min(23, Math.max(0, Math.trunc(fields.hour ?? 0))),
    minute: Math.min(59, Math.max(0, Math.trunc(fields.minute ?? 0))),
    scheduleLabel: (fields.scheduleLabel ?? 'Today').slice(0, 120),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title: payload.title,
        body: payload.body,
        completed: payload.completed,
        priority: payload.priority,
        category: payload.category,
        hour: payload.hour,
        minute: payload.minute,
        scheduleLabel: payload.scheduleLabel,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudItem(uid: string, itemId: string): Promise<void> {
  const safeId = scopedItemId(uid, itemId);
  const path = `jarvisItems/${safeId}`;
  const ref = doc(db, 'jarvisItems', safeId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCloudContact(uid: string, contact: JarvisContact): Promise<void> {
  const safeId = scopedItemId(uid, contact.id);
  const path = `jarvisContacts/${safeId}`;
  const ref = doc(db, 'jarvisContacts', safeId);

  const payload = {
    ownerId: uid,
    name: contact.name.slice(0, 120) || 'Contact',
    phone: contact.phone.slice(0, 40) || '+910000000000',
    whatsappAvailable: Boolean(contact.whatsappAvailable),
    favorite: Boolean(contact.favorite),
    ...(contact.email ? { email: contact.email.slice(0, 200) } : {}),
    ...(contact.label ? { label: contact.label.slice(0, 60) } : {}),
    ...(contact.telegramHandle ? { telegramHandle: contact.telegramHandle.slice(0, 80) } : {}),
    ...(contact.lastContacted ? { lastContacted: contact.lastContacted.slice(0, 80) } : {}),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: payload.name,
        phone: payload.phone,
        whatsappAvailable: payload.whatsappAvailable,
        favorite: payload.favorite,
        ...(payload.email ? { email: payload.email } : {}),
        ...(payload.label ? { label: payload.label } : {}),
        ...(payload.telegramHandle ? { telegramHandle: payload.telegramHandle } : {}),
        ...(payload.lastContacted ? { lastContacted: payload.lastContacted } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudContact(uid: string, contactId: string): Promise<void> {
  const safeId = scopedItemId(uid, contactId);
  const path = `jarvisContacts/${safeId}`;
  const ref = doc(db, 'jarvisContacts', safeId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCloudSettings(uid: string, settings: JarvisSettingsState): Promise<void> {
  const path = `jarvisSettings/${uid}`;
  const ref = doc(db, 'jarvisSettings', uid);
  const payload = {
    uid,
    operatorName: settings.operatorName.slice(0, 100) || 'Operator',
    primaryBrain: settings.brain.primaryBrain,
    fallbackBrain: settings.brain.fallbackBrain,
    reasoningMode: settings.brain.reasoningMode,
    sttEngine: settings.voice.sttEngine,
    ttsEngine: settings.voice.ttsEngine,
    offlineFirst: Boolean(settings.voice.offlineFirst),
    developerMode: Boolean(settings.developerMode),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudSettings(uid: string): Promise<Partial<JarvisSettingsState> | null> {
  const path = `jarvisSettings/${uid}`;
  const ref = doc(db, 'jarvisSettings', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      operatorName: String(d.operatorName || 'Operator'),
      developerMode: Boolean(d.developerMode),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}
