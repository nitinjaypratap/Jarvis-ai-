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
  JarvisAlarm,
  JarvisCalendarEvent,
  JarvisNote,
  JarvisPreference,
  JarvisRoutineItem,
  JarvisTask,
  RoutinePeriod,
  TaskPriority,
} from '../types/jarvis';
import { formatEventDateLabel } from '../utils/jarvisCommands';

export type JarvisItemKind = 'task' | 'note' | 'alarm' | 'event' | 'preference';

export interface CloudWorkspaceSnapshot {
  tasks: JarvisTask[];
  routines: JarvisRoutineItem[];
  notes: JarvisNote[];
  alarms: JarvisAlarm[];
  events: JarvisCalendarEvent[];
  preferences: JarvisPreference[];
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `item_${Date.now()}`;
}

function scopedItemId(uid: string, rawItemId: string): string {
  const safeId = sanitizeId(rawItemId);
  if (/^(task|note|alarm|event|pref|routine)-[0-9]+$/.test(safeId)) {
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
  const path = 'jarvisItems';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(150));
    const snap = await getDocs(q);

    const tasks: JarvisTask[] = [];
    const routines: JarvisRoutineItem[] = [];
    const notes: JarvisNote[] = [];
    const alarms: JarvisAlarm[] = [];
    const events: JarvisCalendarEvent[] = [];
    const preferences: JarvisPreference[] = [];

    for (const d of snap.docs) {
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
      }
    }

    return { tasks, routines, notes, alarms, events, preferences };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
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
