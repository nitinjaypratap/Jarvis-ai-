export type IntentCategory =
  | 'PREDEFINED_MACRO'
  | 'UI_AUTOMATION'
  | 'SYSTEM_CONTROL'
  | 'QUERY_RESPONSE'
  | 'AMBIGUOUS_PROMPT';

export type ActionPrimitive =
  | 'TAP'
  | 'DOUBLE_TAP'
  | 'LONG_PRESS'
  | 'SWIPE'
  | 'TYPE_TEXT'
  | 'PRESS_KEY'
  | 'GLOBAL_ACTION'
  | 'LAUNCH_APP'
  | 'WAIT'
  | 'CALL_PREDEFINED'
  | 'SPEAK';

export interface CoordinatePoint {
  x: number;
  y: number;
}

export interface NodeBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface UiNodeSummary {
  id: string;
  text: string | null;
  content_desc: string | null;
  class: string;
  bounds: NodeBounds;
  center: CoordinatePoint;
  clickable: boolean;
  editable: boolean;
}

export interface DeviceContext {
  battery_pct: number;
  is_charging: boolean;
  network: string;
  time: string;
}

export interface AltoInputPayload {
  user_command: string;
  current_app_package: string;
  focused_activity: string;
  ui_tree_summary: UiNodeSummary[];
  device_context: DeviceContext;
  execution_history: string[];
}

export interface SwipePath {
  start: CoordinatePoint;
  end: CoordinatePoint;
  duration_ms: number;
}

export interface AltoActionStep {
  step: number;
  action: ActionPrimitive;
  target_node_id?: string | null;
  target_node_text?: string | null;
  coordinates?: CoordinatePoint | null;
  swipe_path?: SwipePath | null;
  text_payload?: string | null;
  key_code?: string | null;
  global_action?: string | null;
  package_name?: string | null;
  predefined_id?: number | null;
  predefined_args?: Record<string, unknown> | null;
  delay_after_ms: number;
}

export interface AltoActionPlan {
  thought_process: string;
  intent_category: IntentCategory;
  spoken_response: string | null;
  is_terminal_step: boolean;
  action_sequence: AltoActionStep[];
}

export interface PredefinedMacro {
  id: number;
  slot: number;
  slotLabel: string;
  group: string;
  command: string;
  packageName: string;
  thoughtProcess: string;
  intentCategory: IntentCategory;
  spokenResponse: string | null;
  args: Record<string, string | number | boolean>;
  delayAfterMs: number;
  globalAction?: string;
  isCustom?: boolean;
  firestoreDocId?: string;
}

export interface ExecutionRunRecord {
  id: string;
  ownerId: string;
  userCommand: string;
  currentAppPackage: string;
  focusedActivity: string;
  intentCategory: IntentCategory;
  thoughtProcess: string;
  spokenResponse: string;
  isTerminalStep: boolean;
  actionSequence: AltoActionStep[];
  latencyMs: number;
  modelUsed: string;
  createdAtMs: number;
}

export interface CustomMacroInput {
  predefinedId: number;
  slot: number;
  commandTemplate: string;
  appPackage: string;
  thoughtProcess: string;
  intentCategory: IntentCategory;
  spokenResponse: string;
  delayAfterMs: number;
}
