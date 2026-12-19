import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PHONE_APPS,
  buildWaMeUrl,
  formatScheduledCountdown,
  getAppCommandChips,
  getDueScheduledMessages,
  isSafeAppUrl,
  normalizeAppLaunchTarget,
  routeAppCommand,
} from './appCentre';

test('DEFAULT_PHONE_APPS includes all 18 requested phone apps with safe links', () => {
  const names = DEFAULT_PHONE_APPS.map((a) => a.name);
  for (const required of [
    'WhatsApp',
    'YouTube',
    'Chrome',
    'Gmail',
    'Google Maps',
    'Phone',
    'Camera',
    'Settings',
    'Instagram',
    'Telegram',
    'Spotify',
    'Google Pay',
    'PhonePe',
    'Files',
    'Clock',
    'Calculator',
    'Play Store',
    'Photos',
  ]) {
    assert.ok(names.includes(required), `Missing default app: ${required}`);
  }
  assert.equal(DEFAULT_PHONE_APPS.length, 18);
});

test('isSafeAppUrl blocks javascript/data schemes and normalizes packages and domains', () => {
  assert.equal(isSafeAppUrl('javascript:alert(1)'), false);
  assert.equal(isSafeAppUrl('data:text/html,hi'), false);
  assert.equal(isSafeAppUrl('https://example.com'), true);
  assert.equal(isSafeAppUrl('com.spotify.music'), true);

  const pkg = normalizeAppLaunchTarget('com.example.myapp');
  assert.ok(pkg);
  assert.match(pkg.deepLink, /package=com\.example\.myapp/);
  assert.match(pkg.fallbackUrl, /play\.google\.com\/store\/apps\/details\?id=com\.example\.myapp/);
});

test('routeAppCommand strictly routes to selectedApp when an app is selected', () => {
  const yt = DEFAULT_PHONE_APPS.find((a) => a.id === 'youtube')!;
  const routed = routeAppCommand('funny cat videos', yt, DEFAULT_PHONE_APPS);
  assert.ok(routed);
  assert.equal(routed.appId, 'youtube');
  assert.equal(routed.launchUrl, 'https://www.youtube.com/results?search_query=funny%20cat%20videos');
  assert.ok(getAppCommandChips('youtube').includes('Trending'));
});

test('routeAppCommand auto-detects mentioned app when no app is selected and supports Hinglish', () => {
  const ytRoute = routeAppCommand('youtube par gaana chalao', null, DEFAULT_PHONE_APPS);
  assert.ok(ytRoute);
  assert.equal(ytRoute.appId, 'youtube');
  assert.match(ytRoute.launchUrl || '', /youtube\.com\/results/);

  const waRoute = routeAppCommand('mom ko msg bhejo', null, DEFAULT_PHONE_APPS);
  assert.ok(waRoute);
  assert.equal(waRoute.appId, 'whatsapp');
  assert.equal(waRoute.delegateAction, 'whatsapp_send');
  assert.equal(waRoute.requiresConfirmation, true);

  const noneRoute = routeAppCommand('explain photosynthesis', null, DEFAULT_PHONE_APPS);
  assert.equal(noneRoute, null);
});

test('scheduled WhatsApp helpers format countdown, detect due items, and build wa.me URL', () => {
  const now = new Date('2026-12-19T10:00:00.000Z');
  const due = new Date('2026-12-19T09:59:00.000Z').toISOString();
  const future = new Date('2026-12-19T12:30:00.000Z').toISOString();

  const items = [
    { id: '1', contactName: 'Mom', phone: '9876543210', message: 'Hi', scheduledAtIso: due, status: 'scheduled' as const, createdAtIso: now.toISOString() },
    { id: '2', contactName: 'Dad', phone: '9876543211', message: 'Hey', scheduledAtIso: future, status: 'scheduled' as const, createdAtIso: now.toISOString() },
  ];

  assert.equal(getDueScheduledMessages(items, now).length, 1);
  assert.equal(getDueScheduledMessages(items, now)[0].id, '1');
  assert.equal(formatScheduledCountdown(future, now), 'In 2h 30m');
  assert.equal(buildWaMeUrl('9876543210', 'Hello Mom'), 'https://wa.me/919876543210?text=Hello%20Mom');
});
