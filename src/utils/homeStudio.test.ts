import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HOME_STUDIO_CONFIG,
  DEFAULT_QUICK_ACTIONS,
  DEFAULT_WIDGETS,
  HOME_THEMES,
  OFFLINE_QUOTES,
  OPERATOR_STORAGE_KEY,
  OPERATOR_TITLE_STORAGE_KEY,
  buildBossGreeting,
  buildSmartRecommendations,
  formatPersonalizedGreeting,
  getDailyQuote,
  getGreetingTimeSlot,
  isValidCustomWallpaperUrl,
  loadOperatorIdentity,
  reorderList,
  saveOperatorIdentity,
} from './homeStudio';
import type { DeviceHardwareSnapshot } from '../types/jarvis';

const BASE_HARDWARE: DeviceHardwareSnapshot = {
  platform: 'Android',
  cpuModel: 'Test CPU',
  cpuCores: 8,
  cpuUsageLabel: 'Nominal',
  gpuRenderer: 'Test GPU',
  ramTotalMb: 8192,
  ramFreeMb: 4096,
  storageTotalGb: 128,
  storageFreeGb: 64,
  batteryLevel: 79,
  batteryCharging: false,
  batteryTempC: null,
  camerasCount: 2,
  microphonesCount: 1,
  usbDevices: [],
  bluetoothEnabled: false,
  bluetoothDevices: [],
  wifiEnabled: true,
  wifiSsid: null,
  wifiSignalDbm: null,
  hotspotEnabled: false,
  networkInterfaces: [],
  flashlightOn: false,
  volumePercent: 50,
  notificationsPaused: false,
};

test('getGreetingTimeSlot matches exact requested hour ranges (04-11, 12-16, 17-21, 22-03)', () => {
  assert.equal(getGreetingTimeSlot(new Date(2026, 11, 19, 4, 0)), 'morning');
  assert.equal(getGreetingTimeSlot(new Date(2026, 11, 19, 11, 59)), 'morning');
  assert.equal(getGreetingTimeSlot(new Date(2026, 11, 19, 12, 0)), 'afternoon');
  assert.equal(getGreetingTimeSlot(new Date(2026, 11, 19, 16, 59)), 'afternoon');
  assert.equal(getGreetingTimeSlot(new Date(2026, 11, 19, 17, 0)), 'evening');
  assert.equal(getGreetingTimeSlot(new Date(2026, 11, 19, 21, 59)), 'evening');
  assert.equal(getGreetingTimeSlot(new Date(2026, 11, 19, 22, 0)), 'night');
  assert.equal(getGreetingTimeSlot(new Date(2026, 11, 19, 3, 59)), 'night');
});

test('buildBossGreeting formats card label and voice launch greeting cleanly', () => {
  const m = buildBossGreeting(new Date(2026, 11, 19, 8, 15));
  assert.equal(m.slot, 'morning');
  assert.equal(m.cardLabel, 'Good Morning, Boss');
  assert.equal(m.speechGreeting, 'Good morning, Boss. All systems online. How can I help you today?');

  const personalized = buildBossGreeting(new Date(2026, 11, 19, 6, 45), 'Boss', 'Nitinjay Pratap');
  assert.equal(personalized.cardLabel, 'Good Morning, Boss Nitinjay Pratap');
  assert.equal(
    personalized.speechGreeting,
    'Good morning, Boss Nitinjay Pratap. All systems online. How can I help you today?',
  );

  const n = buildBossGreeting(new Date(2026, 11, 19, 22, 30));
  assert.equal(n.slot, 'night');
  assert.equal(n.cardLabel, 'Good Night, Boss');
  assert.equal(n.speechGreeting, 'Good night, Boss. All systems online. How can I help you today?');
});

test('loadOperatorIdentity and saveOperatorIdentity support dedicated title/name keys and legacy JSON', () => {
  const store = new Map<string, string>();
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Partial<Storage> }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  try {
    saveOperatorIdentity('Commander', 'Nitinjay Pratap');
    assert.equal(store.get(OPERATOR_TITLE_STORAGE_KEY), 'Commander');
    assert.equal(store.get(OPERATOR_STORAGE_KEY), 'Nitinjay Pratap');
    assert.deepEqual(loadOperatorIdentity(), { title: 'Commander', name: 'Nitinjay Pratap' });

    store.clear();
    store.set(OPERATOR_STORAGE_KEY, JSON.stringify({ title: 'King', name: 'Nitinjay Pratap' }));
    assert.deepEqual(loadOperatorIdentity(), { title: 'King', name: 'Nitinjay Pratap' });
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  }
});

test('formatPersonalizedGreeting formats Boss Nitinjay Pratap across English, Hindi, and Hinglish', () => {
  const morning = new Date(2026, 11, 19, 8, 30);
  const en = formatPersonalizedGreeting(
    {
      displayName: 'Nitinjay Pratap',
      preferredTitle: 'Boss',
      greetingLanguage: 'en',
      greetingStyle: 'executive',
    },
    morning,
  );
  assert.equal(en.headline, 'Good Morning, Boss Nitinjay Pratap!');

  const hi = formatPersonalizedGreeting(
    {
      displayName: 'Nitinjay Pratap',
      preferredTitle: 'Boss',
      greetingLanguage: 'hi',
      greetingStyle: 'executive',
    },
    new Date(2026, 11, 19, 22, 0),
  );
  assert.equal(hi.slot, 'night');
  assert.match(hi.headline, /Nitinjay Pratap/);

  const minimal = formatPersonalizedGreeting(
    {
      displayName: 'Nitinjay Pratap',
      preferredTitle: 'Boss',
      greetingLanguage: 'en',
      greetingStyle: 'minimal',
    },
    new Date(2026, 11, 19, 14, 0),
  );
  assert.equal(minimal.headline, 'Good Afternoon, Nitinjay Pratap');
});

test('OFFLINE_QUOTES provides bilingual quotes with no author attribution field', () => {
  assert.ok(OFFLINE_QUOTES.length >= 10);
  for (const q of OFFLINE_QUOTES) {
    assert.ok(q.en.trim().length > 10);
    assert.ok(q.hi.trim().length > 5);
    assert.equal('author' in q, false);
  }
  const base = getDailyQuote(new Date(2026, 11, 19), 0);
  const next = getDailyQuote(new Date(2026, 11, 19), 1);
  assert.notEqual(base.id, next.id);
});

test('HOME_THEMES includes all 5 required themes and defaults match compact mobile spec', () => {
  const ids = HOME_THEMES.map((t) => t.id);
  assert.deepEqual(ids, ['classic_jarvis', 'cyberpunk', 'minimal_dark', 'aurora', 'amoled']);
  assert.equal(DEFAULT_HOME_STUDIO_CONFIG.displayName, 'Nitinjay Pratap');
  assert.equal(DEFAULT_HOME_STUDIO_CONFIG.preferredTitle, 'Boss');
  assert.equal(DEFAULT_HOME_STUDIO_CONFIG.orbSize, 'compact');
  assert.equal(DEFAULT_HOME_STUDIO_CONFIG.density, 'compact');
  assert.equal(DEFAULT_QUICK_ACTIONS.length, 5);
  assert.equal(DEFAULT_WIDGETS.length, 12);
});

test('reorderList moves items cleanly without mutation', () => {
  const src = ['a', 'b', 'c', 'd'];
  const moved = reorderList(src, 0, 2);
  assert.deepEqual(moved, ['b', 'c', 'a', 'd']);
  assert.deepEqual(src, ['a', 'b', 'c', 'd']);
  assert.deepEqual(reorderList(src, -1, 2), src);
});

test('buildSmartRecommendations emits only real data recommendations', () => {
  const empty = buildSmartRecommendations({
    tasks: [],
    alarms: [],
    events: [],
    notifications: [],
    hardware: BASE_HARDWARE,
  });
  assert.equal(empty.length, 0);

  const real = buildSmartRecommendations({
    tasks: [
      { id: '1', text: 'Send report', completed: false, priority: 'high', dueLabel: 'Today', createdAt: '' },
      { id: '2', text: 'Done task', completed: true, priority: 'low', dueLabel: 'Today', createdAt: '' },
    ],
    alarms: [
      { id: 'a1', label: 'Wake', hour: 6, minute: 0, enabled: true, daysLabel: 'Daily', createdAt: '' },
    ],
    events: [],
    notifications: [],
    hardware: { ...BASE_HARDWARE, batteryLevel: 15, batteryCharging: false },
  });
  assert.ok(real.some((r) => r.text.includes('15%')));
  assert.ok(real.some((r) => r.text.includes('1 pending task')));
  assert.ok(real.some((r) => r.text.includes('6 AM')));
});

test('isValidCustomWallpaperUrl allows data:image and https, blocks javascript:', () => {
  assert.equal(isValidCustomWallpaperUrl(''), true);
  assert.equal(isValidCustomWallpaperUrl('https://example.com/wall.jpg'), true);
  assert.equal(isValidCustomWallpaperUrl('data:image/png;base64,abc'), true);
  assert.equal(isValidCustomWallpaperUrl('javascript:alert(1)'), false);
});
