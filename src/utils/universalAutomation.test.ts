import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EMERGENCY_STOP_NOTICE,
  UniversalAdapterRegistry,
  executeUniversalAppAction,
  isSensitiveAutomationTarget,
  parseUniversalAppCommand,
} from './universalAutomation';

test('UniversalAdapterRegistry resolves Hindi/Hinglish/English aliases and supports dynamic registration', () => {
  const registry = new UniversalAdapterRegistry();

  assert.equal(registry.resolveAppByAlias('Maps kholo')?.packageName, 'com.google.android.apps.maps');
  assert.equal(
    registry.resolveAppByAlias('Chrome mein search karo quantum physics')?.packageName,
    'com.android.chrome',
  );
  assert.equal(registry.resolveAppByAlias('alarm lagao')?.packageName, 'com.google.android.deskclock');
  assert.equal(registry.resolveAppByAlias('Spotify chalao')?.packageName, 'com.spotify.music');
  assert.equal(registry.resolveAppByAlias('Calculator kholo')?.packageName, 'com.google.android.calculator');
  assert.equal(registry.resolveAppByAlias('Notes mein grocery list likho')?.packageName, 'com.google.android.keep');

  // Register custom third-party app dynamically
  registry.registerAdapter({
    id: 'swiggy',
    displayName: 'Swiggy',
    packageName: 'in.swiggy.android',
    aliases: ['swiggy', 'food delivery', 'खाना मंगाओ'],
    launchIntent: {
      packageName: 'in.swiggy.android',
      deepLinkUrl: 'https://www.swiggy.com',
    },
    supportedActions: ['open', 'search', 'purchase'],
    riskTier: 'LOW',
  });

  const parsed = parseUniversalAppCommand('Swiggy pe masala dosa order karo', registry);
  assert.ok(parsed);
  assert.equal(parsed.appId, 'swiggy');
  assert.equal(parsed.packageName, 'in.swiggy.android');
  assert.equal(parsed.action, 'purchase');
  assert.match(parsed.query || '', /masala dosa/i);

  assert.equal(registry.unregisterAdapter('swiggy'), true);
  assert.equal(registry.resolveAppByAlias('Swiggy kholo'), null);
});

test('Tier 1 official intent / deep link executes first and short-circuits lower tiers', () => {
  const registry = new UniversalAdapterRegistry();
  let tier2Called = false;
  let tier3Called = false;
  let tier4Called = false;
  let openedUrl = '';

  const parsed = parseUniversalAppCommand('Maps pe India Gate navigate karo', registry);
  assert.ok(parsed);
  assert.equal(parsed.action, 'navigate');

  const res = executeUniversalAppAction(
    parsed,
    {
      isNativeAndroid: () => true,
      openExternalUrl: (url) => {
        openedUrl = url;
        return true;
      },
      isAccessibilityEnabled: () => true,
      invokeNativeHandler: () => {
        tier2Called = true;
        return { ok: true, message: 'tier2' };
      },
      runAccessibilityAction: () => {
        tier3Called = true;
        return { ok: true, message: 'tier3' };
      },
      runVisualNodeFallback: () => {
        tier4Called = true;
        return { ok: true, message: 'tier4' };
      },
    },
    registry,
  );

  assert.equal(res.ok, true);
  assert.equal(res.tier, 'official_intent');
  assert.equal(res.statusLabel, 'Executed');
  assert.match(openedUrl, /google\.com\/maps\/dir\/\?api=1&destination=India%20Gate/i);
  assert.equal(tier2Called, false);
  assert.equal(tier3Called, false);
  assert.equal(tier4Called, false);
});

test('Tier 2 native handler executes before Accessibility and Visual fallback when Tier 1 does not handle', () => {
  const registry = new UniversalAdapterRegistry();
  registry.registerAdapter({
    id: 'custom_yt_like',
    displayName: 'YouTube Custom',
    packageName: 'com.example.yt',
    aliases: ['ytcustom'],
    launchIntent: { packageName: 'com.example.yt' },
    supportedActions: ['open', 'play'],
    riskTier: 'LOW',
    nativeHandlerKey: 'youtube',
  });

  let tier3Called = false;
  const res = executeUniversalAppAction(
    { appId: 'custom_yt_like', action: 'play', query: 'lo-fi' },
    {
      isNativeAndroid: () => true,
      isAccessibilityEnabled: () => true,
      invokeNativeHandler: (key) => {
        assert.equal(key, 'youtube');
        return { ok: true, message: 'Native YouTube handler started playback.' };
      },
      runAccessibilityAction: () => {
        tier3Called = true;
        return { ok: true, message: 'tier3' };
      },
    },
    registry,
  );

  assert.equal(res.ok, true);
  assert.equal(res.tier, 'native_handler');
  assert.deepEqual(res.attemptedTiers, ['official_intent', 'native_handler']);
  assert.equal(tier3Called, false);
});

test('Tier 3 Accessibility UI runs with emergency-stop notice and Tier 4 Visual fallback runs only when Tier 3 cannot', () => {
  const registry = new UniversalAdapterRegistry();

  // Tier 3 succeeds
  let visualCalled = false;
  const accRes = executeUniversalAppAction(
    { appId: 'clock', action: 'set_alarm', query: '7:00 AM', rawCommand: 'Clock mein 7 AM alarm lagao' },
    {
      isNativeAndroid: () => true,
      isAccessibilityEnabled: () => true,
      runAccessibilityAction: () => ({ ok: true, message: 'Set 7:00 AM alarm in Clock.' }),
      runVisualNodeFallback: () => {
        visualCalled = true;
        return { ok: true, message: 'visual' };
      },
    },
    registry,
  );

  assert.equal(accRes.ok, true);
  assert.equal(accRes.tier, 'accessibility_ui');
  assert.equal(accRes.statusLabel, 'Automated');
  assert.equal(accRes.emergencyStopNotice, EMERGENCY_STOP_NOTICE);
  assert.match(accRes.message, /double-press Back|Volume key/i);
  assert.equal(visualCalled, false);

  // Tier 3 cannot complete -> falls through strictly to Tier 4 Visual Node Fallback
  let visualLabels: string[] = [];
  const visRes = executeUniversalAppAction(
    { appId: 'notes', action: 'create_note', query: 'Buy milk', rawCommand: 'Notes mein Buy milk likho' },
    {
      isNativeAndroid: () => true,
      isAccessibilityEnabled: () => true,
      runAccessibilityAction: () => ({ ok: false, message: 'Semantic action unavailable.' }),
      runVisualNodeFallback: (_req, _adapter, labels) => {
        visualLabels = labels;
        return { ok: true, message: 'Tapped "Take a note" node.' };
      },
    },
    registry,
  );

  assert.equal(visRes.ok, true);
  assert.equal(visRes.tier, 'visual_node_fallback');
  assert.equal(visRes.statusLabel, 'Visual Fallback');
  assert.equal(visRes.emergencyStopNotice, EMERGENCY_STOP_NOTICE);
  assert.deepEqual(visRes.attemptedTiers, ['official_intent', 'accessibility_ui', 'visual_node_fallback']);
  assert.ok(visualLabels.includes('Take a note'));
});

test('Tier 5 reports honest Permission Required or Unsupported and NEVER fakes success when Accessibility is off', () => {
  const registry = new UniversalAdapterRegistry();
  let accCalled = false;

  const permRes = executeUniversalAppAction(
    { appId: 'clock', action: 'set_alarm', query: '6 AM', rawCommand: 'Clock mein 6 AM alarm lagao' },
    {
      isNativeAndroid: () => true,
      isAccessibilityEnabled: () => false,
      runAccessibilityAction: () => {
        accCalled = true;
        return { ok: true, message: 'should not run' };
      },
    },
    registry,
  );

  assert.equal(permRes.ok, false);
  assert.equal(permRes.tier, 'permission_required');
  assert.equal(permRes.statusLabel, 'Permission Required');
  assert.equal(permRes.requiresAccessibilityPermission, true);
  assert.equal(accCalled, false);

  const unsupportedOpen = executeUniversalAppAction(
    { appId: 'calculator', action: 'open', rawCommand: 'Calculator kholo' },
    {
      isNativeAndroid: () => true,
      launchInstalledApp: () => ({ launched: false, error: 'Not installed' }),
      isAccessibilityEnabled: () => false,
    },
    registry,
  );

  assert.equal(unsupportedOpen.ok, false);
  assert.equal(unsupportedOpen.tier, 'unsupported');
  assert.equal(unsupportedOpen.statusLabel, 'Unsupported');
});

test('Security Shield unconditionally blocks password, OTP, MPIN, UPI PIN, and CVV automation', () => {
  const registry = new UniversalAdapterRegistry();

  assert.equal(isSensitiveAutomationTarget({ isPasswordNode: true }), true);
  assert.equal(isSensitiveAutomationTarget({ targetField: 'upi_pin' }), true);
  assert.equal(isSensitiveAutomationTarget({ rawCommand: 'Chrome mein OTP enter karo' }), true);
  assert.equal(isSensitiveAutomationTarget({ rawCommand: 'CVV daalo' }), true);
  assert.equal(isSensitiveAutomationTarget({ rawCommand: 'MPIN fill karo' }), true);

  for (const cmd of [
    'Chrome mein password enter karo',
    'OTP enter karo',
    'UPI PIN daalo',
    'CVV fill karo',
    'MPIN enter karo',
  ]) {
    const parsed = parseUniversalAppCommand(cmd, registry);
    assert.ok(parsed, `Expected security interceptor to catch "${cmd}"`);
    const res = executeUniversalAppAction(
      { ...parsed, confirmedByUser: true },
      {
        isNativeAndroid: () => true,
        isAccessibilityEnabled: () => true,
        runAccessibilityAction: () => {
          throw new Error('Accessibility must NEVER execute on sensitive fields');
        },
      },
      registry,
    );
    assert.equal(res.ok, false);
    assert.equal(res.tier, 'security_blocked');
    assert.equal(res.statusLabel, 'Blocked');
  }
});

test('High-risk third-party actions require confirmation gate and proceed once confirmedByUser is true', () => {
  const registry = new UniversalAdapterRegistry();
  registry.registerAdapter({
    id: 'notion',
    displayName: 'Notion',
    packageName: 'notion.id',
    aliases: ['notion'],
    launchIntent: { packageName: 'notion.id', deepLinkUrl: 'https://www.notion.so' },
    supportedActions: ['open', 'search', 'delete'],
    riskTier: 'LOW',
  });

  const parsed = parseUniversalAppCommand('Notion mein sprint notes delete karo', registry);
  assert.ok(parsed);
  assert.equal(parsed.action, 'delete');

  let accExecuted = false;
  const gateRes = executeUniversalAppAction(
    parsed,
    {
      isNativeAndroid: () => true,
      isAccessibilityEnabled: () => true,
      runAccessibilityAction: () => {
        accExecuted = true;
        return { ok: true, message: 'Deleted.' };
      },
    },
    registry,
  );

  assert.equal(gateRes.ok, false);
  assert.equal(gateRes.tier, 'needs_confirmation');
  assert.equal(gateRes.statusLabel, 'Confirmation Required');
  assert.equal(gateRes.needsConfirmation, true);
  assert.equal(accExecuted, false);

  const confirmedRes = executeUniversalAppAction(
    { ...parsed, confirmedByUser: true },
    {
      isNativeAndroid: () => true,
      isAccessibilityEnabled: () => true,
      runAccessibilityAction: () => {
        accExecuted = true;
        return { ok: true, message: 'Deleted sprint notes in Notion.' };
      },
    },
    registry,
  );

  assert.equal(confirmedRes.ok, true);
  assert.equal(confirmedRes.tier, 'accessibility_ui');
  assert.equal(accExecuted, true);
});
