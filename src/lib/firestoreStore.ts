import type { User } from 'firebase/auth';
import {
  addDoc,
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
import type {
  AltoActionPlan,
  AltoInputPayload,
  CustomMacroInput,
  ExecutionRunRecord,
  PredefinedMacro,
} from '../types/alto';
import { db, handleFirestoreError, OperationType } from './firebase';

function clampString(value: string, maxLen: number, fallback = ''): string {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

export async function upsertUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const existingSnap = await getDoc(userRef);
    const displayName = clampString(user.displayName ?? user.email ?? 'Operator', 100, 'Operator');
    const email = clampString(user.email ?? 'operator@altoai.local', 200, 'operator@altoai.local');

    if (existingSnap.exists()) {
      await updateDoc(userRef, {
        displayName,
        deviceTarget: 'Vivo T3x 5G (1080x2408)',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        email,
        deviceTarget: 'Vivo T3x 5G (1080x2408)',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listExecutionRuns(uid: string): Promise<ExecutionRunRecord[]> {
  const path = 'executionRuns';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(40),
    );
    const snapshot = await getDocs(q);
    const records: ExecutionRunRecord[] = snapshot.docs.map((d) => {
      const data = d.data();
      const createdAtMs =
        data.createdAt && typeof data.createdAt.toMillis === 'function'
          ? data.createdAt.toMillis()
          : Date.now();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        userCommand: String(data.userCommand ?? ''),
        currentAppPackage: String(data.currentAppPackage ?? ''),
        focusedActivity: String(data.focusedActivity ?? ''),
        intentCategory: data.intentCategory,
        thoughtProcess: String(data.thoughtProcess ?? ''),
        spokenResponse: String(data.spokenResponse ?? ''),
        isTerminalStep: Boolean(data.isTerminalStep),
        actionSequence: Array.isArray(data.actionSequence) ? data.actionSequence : [],
        latencyMs: Number(data.latencyMs ?? 0),
        modelUsed: String(data.modelUsed ?? 'gemini-4-hydrogen'),
        createdAtMs,
      };
    });
    return records.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveExecutionRun(
  uid: string,
  payload: AltoInputPayload,
  plan: AltoActionPlan,
  latencyMs: number,
  modelUsed: string,
): Promise<string> {
  const path = 'executionRuns';
  try {
    const cleanSteps = plan.action_sequence.slice(0, 20).map((step, idx) => ({
      step: Number.isInteger(step.step) ? step.step : idx + 1,
      action: step.action,
      delay_after_ms: Math.max(0, Math.round(step.delay_after_ms ?? 100)),
      ...(step.target_node_id ? { target_node_id: clampString(step.target_node_id, 200) } : {}),
      ...(step.target_node_text ? { target_node_text: clampString(step.target_node_text, 200) } : {}),
      ...(step.coordinates ? { coordinates: { x: Math.round(step.coordinates.x), y: Math.round(step.coordinates.y) } } : {}),
      ...(step.swipe_path ? { swipe_path: step.swipe_path } : {}),
      ...(step.text_payload ? { text_payload: clampString(step.text_payload, 500) } : {}),
      ...(step.key_code ? { key_code: clampString(step.key_code, 64) } : {}),
      ...(step.global_action ? { global_action: clampString(step.global_action, 64) } : {}),
      ...(step.package_name ? { package_name: clampString(step.package_name, 160) } : {}),
      ...(typeof step.predefined_id === 'number' ? { predefined_id: Math.round(step.predefined_id) } : {}),
      ...(step.predefined_args ? { predefined_args: step.predefined_args } : {}),
    }));

    if (cleanSteps.length === 0) {
      throw new Error('Action sequence must contain at least one step before saving.');
    }

    const docRef = await addDoc(collection(db, path), {
      ownerId: uid,
      userCommand: clampString(payload.user_command, 500, 'Untitled command'),
      currentAppPackage: clampString(payload.current_app_package, 160, 'com.altoai.agent'),
      focusedActivity: clampString(payload.focused_activity, 160, 'MainActivity'),
      intentCategory: plan.intent_category,
      thoughtProcess: clampString(plan.thought_process, 1000, 'Action plan generated.'),
      spokenResponse: clampString(plan.spoken_response ?? '', 500, ''),
      isTerminalStep: Boolean(plan.is_terminal_step),
      actionSequence: cleanSteps,
      latencyMs: Math.max(0, Math.min(120000, Math.round(latencyMs))),
      modelUsed: clampString(modelUsed, 80, 'gemini-4-hydrogen'),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteExecutionRun(runId: string): Promise<void> {
  const path = `executionRuns/${runId}`;
  try {
    await deleteDoc(doc(db, 'executionRuns', runId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listCustomMacros(uid: string): Promise<PredefinedMacro[]> {
  const path = 'customMacros';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snapshot = await getDocs(q);
    const macros: PredefinedMacro[] = snapshot.docs.map((d) => {
      const data = d.data();
      const slotNum = Number(data.slot ?? 6);
      return {
        id: Number(data.predefinedId ?? 501),
        slot: slotNum,
        slotLabel: `Slot ${slotNum}: Custom Macros`,
        group: 'User-Defined Automations',
        command: String(data.commandTemplate ?? ''),
        packageName: String(data.appPackage ?? 'com.altoai.agent'),
        thoughtProcess: String(data.thoughtProcess ?? ''),
        intentCategory: data.intentCategory,
        spokenResponse: data.spokenResponse ? String(data.spokenResponse) : null,
        args: {},
        delayAfterMs: Number(data.delayAfterMs ?? 150),
        isCustom: true,
        firestoreDocId: d.id,
      };
    });
    return macros.sort((a, b) => a.id - b.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCustomMacro(
  uid: string,
  input: CustomMacroInput,
): Promise<string> {
  const path = 'customMacros';
  try {
    const docRef = await addDoc(collection(db, path), {
      ownerId: uid,
      predefinedId: Math.max(501, Math.min(9999, Math.round(input.predefinedId))),
      slot: Math.max(6, Math.min(20, Math.round(input.slot))),
      commandTemplate: clampString(input.commandTemplate, 300, 'Custom command'),
      appPackage: clampString(input.appPackage, 160, 'com.altoai.agent'),
      thoughtProcess: clampString(input.thoughtProcess, 600, 'Execute custom macro.'),
      intentCategory: input.intentCategory,
      spokenResponse: clampString(input.spokenResponse, 300, ''),
      delayAfterMs: Math.max(0, Math.min(10000, Math.round(input.delayAfterMs))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCustomMacro(
  macroDocId: string,
  input: CustomMacroInput,
): Promise<void> {
  const path = `customMacros/${macroDocId}`;
  try {
    await updateDoc(doc(db, 'customMacros', macroDocId), {
      slot: Math.max(6, Math.min(20, Math.round(input.slot))),
      commandTemplate: clampString(input.commandTemplate, 300, 'Custom command'),
      appPackage: clampString(input.appPackage, 160, 'com.altoai.agent'),
      thoughtProcess: clampString(input.thoughtProcess, 600, 'Execute custom macro.'),
      intentCategory: input.intentCategory,
      spokenResponse: clampString(input.spokenResponse, 300, ''),
      delayAfterMs: Math.max(0, Math.min(10000, Math.round(input.delayAfterMs))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCustomMacro(macroDocId: string): Promise<void> {
  const path = `customMacros/${macroDocId}`;
  try {
    await deleteDoc(doc(db, 'customMacros', macroDocId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
