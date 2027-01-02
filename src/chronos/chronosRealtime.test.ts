/**
 * Source guards for the CHRONOS real-time fix.
 *
 * The bug this locks out: a countdown/stopwatch/alarm that only advanced while the
 * suite was mounted (per-tick decrementing + `performance.now()`), so switching app
 * or rebooting the phone lost the count. The fix anchors everything to epoch
 * milliseconds (utils/timekeeping) and mirrors alarms into Android's AlarmManager.
 *
 * These assertions read the shipped source, matching the convention used by the
 * other src/utils/*.test.ts guards in this repo.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const suite = read('src/chronos/ChronosQuantumSuite.tsx');
const sidebar = read('src/components/SidebarNav.tsx');
const appSrc = read('src/App.tsx');

test('CHRONOS imports the wall-clock anchors and persists them', () => {
  assert.match(suite, /from '\.\.\/utils\/timekeeping'/, 'suite must use utils/timekeeping');
  for (const fn of ['stopwatchElapsedMs', 'timerRemainingMs', 'reconcileTimer', 'nextAlarmAtMs', 'resolveMissedAlarm']) {
    assert.ok(suite.includes(fn), `suite must call ${fn}()`);
  }
  assert.ok(
    suite.includes('CHRONOS_TIME_KEYS.stopwatch') && suite.includes('CHRONOS_TIME_KEYS.timer'),
    'anchors must be written to localStorage so a count outlives the component',
  );
});

test('stopwatch is no longer driven by performance.now() deltas', () => {
  assert.ok(!suite.includes('performance.now()'), 'stopwatch must not accumulate a monotonic clock');
  assert.ok(!suite.includes('requestAnimationFrame'), 'no RAF-only elapsed computation should remain');
});

test('countdowns are derived from absolute deadlines, never tick decrements', () => {
  assert.ok(!suite.includes('remainingSec - 1') && !suite.includes('remainingSeconds - 1'));
  assert.match(suite, /Date\.now\(\)[\s\S]{0,80}endsAtMs|endsAtMs[\s\S]{0,120}Date\.now\(\)/);
  // resync when the WebView returns from the background
  assert.match(suite, /addEventListener\('visibilitychange'/);
});

test('alarms are mirrored into Android AlarmManager and missed ones are caught up', () => {
  assert.match(suite, /scheduleNativeAlarm\(/);
  assert.match(suite, /cancelNativeAlarm\(/);
  assert.match(suite, /startNativeAlarmSound|stopNativeAlarmSound/);
  assert.ok(suite.includes('resolveMissedAlarm'), 'a firing missed while closed must be resolved on reopen');
});

test('CHRONOS Clock and QUANTUM Calc are separate apps with no cross-switch toggle', () => {
  assert.ok(!suite.includes('suite-module-quantum'), 'the module switcher must be gone');
  assert.ok(!suite.includes('suite-module-chronos'), 'the module switcher must be gone');
  assert.ok(suite.includes('suite-active-module'), 'each app labels only itself');
  assert.ok(suite.includes('activeModuleLabel'), 'module label derives from the launch target');
  // the launch target still pins whichever app was opened
  assert.match(suite, /activeModule: initialModule \?\? p\.activeModule/);
});

test('App Centre grid and voice keep their own ids for the two apps', () => {
  const apps = read('src/utils/appCentre.ts');
  assert.match(apps, /id: 'chronos',\s*\n\s*name: 'CHRONOS'/);
  assert.match(apps, /id: 'quantum',\s*\n\s*name: 'QUANTUM'/);
});

test('sidebar drops WhatsApp, Productivity Suite and Contacts Database', () => {
  assert.ok(!sidebar.includes("label: 'WhatsApp'"), 'WhatsApp shortcut must not be in the menu');
  assert.ok(!sidebar.includes("label: 'Productivity Suite'"));
  assert.ok(!sidebar.includes("label: 'Contacts Database'"));
  // the two that must remain
  assert.ok(sidebar.includes("label: 'App Centre'"));
  assert.ok(sidebar.includes("label: 'Automation Engine v2'"));
});

test('WhatsApp stays reachable from App Centre, and the top bar opens the grid', () => {
  const centre = read('src/components/AppCentreView.tsx');
  assert.ok(centre.includes('WhatsAppWorkspacePanel'), 'App Centre must render the WhatsApp workspace');
  assert.ok(centre.includes("selectedApp.id === 'whatsapp'"));
  assert.match(appSrc, /setShowAppCentreGrid\(tab === 'whatsapp'\)/, "'App Centre' nav lands on the grid");
});

test('voice timers also derive from an absolute deadline', () => {
  assert.match(appSrc, /endsAtMs: Date\.now\(\) \+ durationSeconds \* 1000/);
  assert.match(appSrc, /t\.endsAtMs[\s\S]{0,120}Math\.ceil\(\(t\.endsAtMs - nowMs\) \/ 1000\)/);
});

test('alarms tab warns when Android has not granted exact alarms', () => {
  assert.match(suite, /data-testid="cq-exact-alarm-permission"/);
  assert.match(suite, /canScheduleNativeExactAlarms\(\)/);
  assert.match(suite, /openNativeExactAlarmSettings\(\)/);
});
