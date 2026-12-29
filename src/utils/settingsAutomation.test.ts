import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clampSettingPercent,
  executeSettingsCommand,
  parseSettingsIntent,
} from './settingsAutomation';

test('parseSettingsIntent handles Wi-Fi, Bluetooth, Brightness, Volume, DND, Battery, Hotspot, Airplane, and Settings in Hindi/Hinglish/English', () => {
  const wifiOn = parseSettingsIntent('Wi-Fi on karo');
  assert.ok(wifiOn);
  assert.equal(wifiOn.target, 'wifi');
  assert.equal(wifiOn.direction, 'on');
  assert.equal(wifiOn.riskTier, 'MEDIUM');

  const wifiOff = parseSettingsIntent('Wi-Fi off');
  assert.ok(wifiOff);
  assert.equal(wifiOff.target, 'wifi');
  assert.equal(wifiOff.direction, 'off');

  const wifiPanel = parseSettingsIntent('open wifi settings');
  assert.ok(wifiPanel);
  assert.equal(wifiPanel.target, 'wifi');
  assert.equal(wifiPanel.intentKind, 'open_panel');
  assert.equal(wifiPanel.riskTier, 'LOW');

  const btOn = parseSettingsIntent('Bluetooth chalu karo');
  assert.ok(btOn);
  assert.equal(btOn.target, 'bluetooth');
  assert.equal(btOn.direction, 'on');

  const btPanel = parseSettingsIntent('Bluetooth settings kholo');
  assert.ok(btPanel);
  assert.equal(btPanel.target, 'bluetooth');
  assert.equal(btPanel.intentKind, 'open_panel');
  assert.equal(btPanel.riskTier, 'LOW');

  const brightDown = parseSettingsIntent('brightness kam karo');
  assert.ok(brightDown);
  assert.equal(brightDown.target, 'brightness');
  assert.equal(brightDown.direction, 'down');

  const brightPct = parseSettingsIntent('brightness 70% karo');
  assert.ok(brightPct);
  assert.equal(brightPct.target, 'brightness');
  assert.equal(brightPct.direction, 'set');
  assert.equal(brightPct.valuePercent, 70);

  const displayPanel = parseSettingsIntent('display settings');
  assert.ok(displayPanel);
  assert.equal(displayPanel.target, 'brightness');
  assert.equal(displayPanel.intentKind, 'open_panel');
  assert.equal(displayPanel.riskTier, 'LOW');

  const volUp = parseSettingsIntent('volume badhao');
  assert.ok(volUp);
  assert.equal(volUp.target, 'volume');
  assert.equal(volUp.direction, 'up');

  const ringVol = parseSettingsIntent('ring volume 50%');
  assert.ok(ringVol);
  assert.equal(ringVol.target, 'volume');
  assert.equal(ringVol.volumeStream, 'ring');
  assert.equal(ringVol.valuePercent, 50);

  const awaazMute = parseSettingsIntent('awaaz band karo');
  assert.ok(awaazMute);
  assert.equal(awaazMute.target, 'volume');
  assert.equal(awaazMute.direction, 'mute');
  assert.equal(awaazMute.valuePercent, 0);

  const dndOn = parseSettingsIntent('DND on karo');
  assert.ok(dndOn);
  assert.equal(dndOn.target, 'dnd');
  assert.equal(dndOn.direction, 'on');

  const silentMode = parseSettingsIntent('silent mode');
  assert.ok(silentMode);
  assert.equal(silentMode.target, 'dnd');
  assert.equal(silentMode.direction, 'on');

  const battery = parseSettingsIntent('battery saver kholo');
  assert.ok(battery);
  assert.equal(battery.target, 'battery');
  assert.equal(battery.intentKind, 'open_panel');
  assert.equal(battery.riskTier, 'LOW');

  const hotspot = parseSettingsIntent('hotspot kholo');
  assert.ok(hotspot);
  assert.equal(hotspot.target, 'hotspot');
  assert.equal(hotspot.intentKind, 'open_panel');

  const airplane = parseSettingsIntent('airplane mode');
  assert.ok(airplane);
  assert.equal(airplane.target, 'airplane');

  const settingsHome = parseSettingsIntent('settings kholo');
  assert.ok(settingsHome);
  assert.equal(settingsHome.target, 'settings');
  assert.equal(settingsHome.riskTier, 'LOW');
});

test('clampSettingPercent and percent parsing safely enforce 0..100 bounds', () => {
  assert.equal(clampSettingPercent(145), 100);
  assert.equal(clampSettingPercent(-20), 0);
  assert.equal(clampSettingPercent(68.4), 68);

  const highBrightness = parseSettingsIntent('brightness 180% karo');
  assert.equal(highBrightness?.valuePercent, 100);

  const negVolume = parseSettingsIntent('ring volume -15%');
  assert.equal(negVolume?.valuePercent, 0);
});

test('parseSettingsIntent leaves YouTube, WhatsApp, call controls, and telemetry queries untouched', () => {
  assert.equal(parseSettingsIntent('YouTube pe lofi chalao'), null);
  assert.equal(parseSettingsIntent('YouTube volume 50%'), null);
  assert.equal(parseSettingsIntent('WhatsApp pe Rohit ko message bhejo'), null);
  assert.equal(parseSettingsIntent('mute call'), null);
  assert.equal(parseSettingsIntent('how much battery left'), null);
  assert.equal(parseSettingsIntent('wifi status'), null);
  assert.equal(parseSettingsIntent('hotspot status'), null);
  assert.equal(parseSettingsIntent('open voice settings'), null);
});

test('executeSettingsCommand enforces honest reporting across panel_opened, applied, permission_required, and web_fallback', () => {
  const wifiIntent = parseSettingsIntent('Wi-Fi on karo')!;
  let capturedPayloadJson = '';
  const wifiReport = executeSettingsCommand(wifiIntent, {
    isNativeAvailable: () => true,
    executeNative: (json) => {
      capturedPayloadJson = json;
      return JSON.stringify({
        ok: true,
        status: 'OK',
        action: 'wifi',
        target: 'wifi',
        mode: 'panel_opened',
        message: 'Opened Wi-Fi Settings.',
        fallbackNeeded: false,
      });
    },
  });
  const capturedPayload = JSON.parse(capturedPayloadJson) as Record<string, unknown>;
  assert.equal(capturedPayload.appId, 'com.android.settings');
  assert.equal(capturedPayload.action, 'wifi');
  assert.equal(wifiReport.mode, 'panel_opened');
  assert.equal(wifiReport.statusLabel, 'Panel Opened');
  assert.ok(!/toggled on/i.test(wifiReport.message));

  // Even if native mock wrongly reports "applied" on restricted radio, honesty guard keeps it panel_opened
  const forcedHonest = executeSettingsCommand(wifiIntent, {
    isNativeAvailable: () => true,
    executeNative: () =>
      JSON.stringify({
        ok: true,
        status: 'OK',
        action: 'wifi',
        target: 'wifi',
        mode: 'applied',
        message: 'Opened Wi-Fi panel.',
        fallbackNeeded: false,
      }),
  });
  assert.equal(forcedHonest.mode, 'panel_opened');
  assert.equal(forcedHonest.statusLabel, 'Panel Opened');

  // Native volume change applied honestly + syncs UI telemetry
  let syncedVolume: number | null = null;
  const ringIntent = parseSettingsIntent('ring volume 50%')!;
  const volReport = executeSettingsCommand(ringIntent, {
    isNativeAvailable: () => true,
    executeNative: () =>
      JSON.stringify({
        ok: true,
        status: 'OK',
        action: 'volume',
        target: 'volume',
        mode: 'applied',
        message: 'Ring volume updated to 50%.',
        fallbackNeeded: false,
        valuePercent: 50,
      }),
    applyWebHardwareState: ({ valuePercent }) => {
      syncedVolume = valuePercent ?? null;
      return syncedVolume;
    },
  });
  assert.equal(volReport.mode, 'applied');
  assert.equal(volReport.statusLabel, 'Applied');
  assert.equal(volReport.valuePercent, 50);
  assert.equal(syncedVolume, 50);

  // DND without policy access returns permission_required instead of false success
  const dndIntent = parseSettingsIntent('DND on karo')!;
  const dndReport = executeSettingsCommand(dndIntent, {
    isNativeAvailable: () => true,
    executeNative: () =>
      JSON.stringify({
        ok: false,
        status: 'PERMISSION_REQUIRED',
        action: 'dnd',
        target: 'dnd',
        mode: 'permission_required',
        message:
          'Do Not Disturb access is not granted yet. Opened Android Notification Policy settings so you can enable JARVIS.',
        fallbackNeeded: false,
      }),
  });
  assert.equal(dndReport.ok, false);
  assert.equal(dndReport.mode, 'permission_required');
  assert.equal(dndReport.statusLabel, 'Permission Required');

  // Web fallback reports honestly without faking Android toggles
  const brightIntent = parseSettingsIntent('brightness 70% karo')!;
  let webBright: number | null = null;
  const webReport = executeSettingsCommand(brightIntent, {
    isNativeAvailable: () => false,
    applyWebHardwareState: ({ valuePercent }) => {
      webBright = valuePercent ?? null;
      return webBright;
    },
  });
  assert.equal(webReport.mode, 'web_fallback');
  assert.equal(webReport.statusLabel, 'Web Fallback');
  assert.equal(webReport.valuePercent, 70);
  assert.equal(webBright, 70);
  assert.match(webReport.message, /Web preview|Android APK/i);
});

test('AppActionExecutor.java implements official Android Settings intents and DND/AudioManager policy checks', () => {
  const javaPath = path.resolve(
    process.cwd(),
    'android/app/src/main/java/com/jarvis/assistant/AppActionExecutor.java',
  );
  const javaSrc = fs.readFileSync(javaPath, 'utf8');

  assert.match(javaSrc, /Settings\.Panel\.ACTION_WIFI/);
  assert.match(javaSrc, /Settings\.ACTION_BLUETOOTH_SETTINGS/);
  assert.match(javaSrc, /Settings\.ACTION_DISPLAY_SETTINGS/);
  assert.match(javaSrc, /Settings\.Panel\.ACTION_VOLUME/);
  assert.match(javaSrc, /NotificationManager/);
  assert.match(javaSrc, /isNotificationPolicyAccessGranted/);
  assert.match(javaSrc, /ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS/);
  assert.match(javaSrc, /Settings\.ACTION_BATTERY_SAVER_SETTINGS/);
  assert.match(javaSrc, /TetherSettings/);
  assert.match(javaSrc, /Settings\.ACTION_AIRPLANE_MODE_SETTINGS/);
  assert.match(javaSrc, /Settings\.ACTION_SETTINGS/);
  assert.match(javaSrc, /buildSettingsResult/);
});
