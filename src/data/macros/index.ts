import type { PredefinedMacro } from '../../types/alto';
import { SLOT1_MACROS } from './slot1';
import { SLOT2_MACROS } from './slot2';
import { SLOT3_MACROS } from './slot3';
import { SLOT4_MACROS } from './slot4';
import { SLOT5_MACROS } from './slot5';
import { SLOT6_MACROS } from './slot6';
import { SLOT7_MACROS } from './slot7';
import { SLOT8_MACROS } from './slot8';
import { SLOT9_MACROS } from './slot9';
import { SLOT10_MACROS } from './slot10';

export const BUILTIN_MACROS: PredefinedMacro[] = [
  ...SLOT1_MACROS,
  ...SLOT2_MACROS,
  ...SLOT3_MACROS,
  ...SLOT4_MACROS,
  ...SLOT5_MACROS,
  ...SLOT6_MACROS,
  ...SLOT7_MACROS,
  ...SLOT8_MACROS,
  ...SLOT9_MACROS,
  ...SLOT10_MACROS,
];

export const SLOT_DEFINITIONS = [
  { slot: 1, label: 'Slot 1: WhatsApp & Messaging', range: '1–100', count: SLOT1_MACROS.length },
  { slot: 2, label: 'Slot 2: YouTube & YT Music', range: '101–200', count: SLOT2_MACROS.length },
  { slot: 3, label: 'Slot 3: System & Funtouch OS', range: '201–300', count: SLOT3_MACROS.length },
  { slot: 4, label: 'Slot 4: Dialer, Contacts & SMS', range: '301–400', count: SLOT4_MACROS.length },
  { slot: 5, label: 'Slot 5: Poshan Tracker Portal', range: '401–500', count: SLOT5_MACROS.length },
  { slot: 6, label: 'Slot 6: Chess.com Vision', range: '501–600', count: SLOT6_MACROS.length },
  { slot: 7, label: 'Slot 7: Free Fire Combat', range: '601–700', count: SLOT7_MACROS.length },
  { slot: 8, label: 'Slot 8: Instagram', range: '701–800', count: SLOT8_MACROS.length },
  { slot: 9, label: 'Slot 9: Facebook & Messenger', range: '801–900', count: SLOT9_MACROS.length },
  { slot: 10, label: 'Slot 10: Cross-App Pipelines', range: '901–1000', count: SLOT10_MACROS.length },
] as const;
