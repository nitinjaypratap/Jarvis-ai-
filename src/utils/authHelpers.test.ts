import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectAuthEnvironment,
  extractAuthErrorCode,
  formatGoogleAuthErrorMessage,
  isWebViewBlockedAuthError,
  resolveSignInOutcome,
  shouldFallbackFromWorkspaceError,
  shouldFallbackToRedirect,
} from './authHelpers';

test('extractAuthErrorCode reads Firebase error code safely', () => {
  assert.equal(extractAuthErrorCode({ code: 'auth/popup-blocked' }), 'auth/popup-blocked');
  assert.equal(extractAuthErrorCode(new Error('plain error')), '');
  assert.equal(extractAuthErrorCode(null), '');
});

test('detectAuthEnvironment detects desktop browser, iframe, and Android WebView', () => {
  const desktop = detectAuthEnvironment({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.0.0 Safari/537.36',
    isNativeAndroid: false,
    isIframe: false,
    protocol: 'https:',
    hostname: 'ais-pre-example.run.app',
    port: '',
  });
  assert.equal(desktop.isAndroidWebView, false);
  assert.equal(desktop.isIframe, false);
  assert.equal(desktop.recommendedFlow, 'popup');

  const iframe = detectAuthEnvironment({
    userAgent: 'Mozilla/5.0 Chrome/130.0.0.0',
    isNativeAndroid: false,
    isIframe: true,
    protocol: 'https:',
    hostname: 'ais-dev-example.run.app',
    port: '',
  });
  assert.equal(iframe.isIframe, true);
  assert.equal(iframe.isAndroidWebView, false);
  assert.equal(iframe.recommendedFlow, 'popup');

  const capacitor = detectAuthEnvironment({
    userAgent: 'Mozilla/5.0 (Linux; Android 15; SM-S918B; wv) AppleWebKit/537.36',
    isNativeAndroid: true,
    isIframe: false,
    protocol: 'https:',
    hostname: 'localhost',
    port: '',
  });
  assert.equal(capacitor.isAndroidWebView, true);
  assert.equal(capacitor.recommendedFlow, 'external_browser');

  const uaWebView = detectAuthEnvironment({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Version/4.0 Chrome/128.0',
    isNativeAndroid: false,
    isIframe: false,
    protocol: 'https:',
    hostname: 'example.com',
    port: '',
  });
  assert.equal(uaWebView.isAndroidWebView, true);
  assert.equal(uaWebView.recommendedFlow, 'external_browser');
});

test('shouldFallbackToRedirect allows redirect only outside iframe and WebView', () => {
  const desktop = detectAuthEnvironment({
    userAgent: 'Mozilla/5.0 Chrome/130.0',
    isNativeAndroid: false,
    isIframe: false,
    protocol: 'https:',
    hostname: 'example.com',
    port: '',
  });
  const iframe = { ...desktop, isIframe: true };
  const webview = { ...desktop, isAndroidWebView: true, recommendedFlow: 'external_browser' as const };

  assert.equal(shouldFallbackToRedirect({ code: 'auth/popup-blocked' }, desktop), true);
  assert.equal(
    shouldFallbackToRedirect({ code: 'auth/operation-not-supported-in-this-environment' }, desktop),
    true,
  );
  assert.equal(shouldFallbackToRedirect({ code: 'auth/popup-closed-by-user' }, desktop), false);
  assert.equal(shouldFallbackToRedirect({ code: 'auth/popup-blocked' }, iframe), false);
  assert.equal(shouldFallbackToRedirect({ code: 'auth/popup-blocked' }, webview), false);
});

test('shouldFallbackFromWorkspaceError identifies scope and unverified consent errors', () => {
  assert.equal(shouldFallbackFromWorkspaceError({ code: 'auth/access-denied' }), true);
  assert.equal(shouldFallbackFromWorkspaceError(new Error('OAuth Error: access_denied')), true);
  assert.equal(shouldFallbackFromWorkspaceError(new Error('App is unverified')), true);
  assert.equal(shouldFallbackFromWorkspaceError({ code: 'auth/popup-closed-by-user' }), false);
});

test('isWebViewBlockedAuthError detects Google disallowed_useragent errors', () => {
  assert.equal(isWebViewBlockedAuthError({ code: 'auth/disallowed-useragent' }), true);
  assert.equal(
    isWebViewBlockedAuthError(new Error('Error 403: disallowed_useragent')),
    true,
  );
  assert.equal(isWebViewBlockedAuthError({ code: 'auth/popup-blocked' }), false);
});

test('formatGoogleAuthErrorMessage explains every real failure clearly', () => {
  assert.match(
    formatGoogleAuthErrorMessage({ code: 'auth/unauthorized-domain' }, { hostname: 'foo.app' }),
    /foo\.app/,
  );
  assert.match(
    formatGoogleAuthErrorMessage({ code: 'auth/disallowed-useragent' }, { isAndroidWebView: true }),
    /Open in Chrome/,
  );
  assert.match(
    formatGoogleAuthErrorMessage(new Error('missing initial state')),
    /storage/i,
  );
  assert.match(
    formatGoogleAuthErrorMessage(new Error('access_denied')),
    /Calendar\/Tasks/,
  );
  assert.match(
    formatGoogleAuthErrorMessage({ code: 'auth/network-request-failed' }),
    /Network error/i,
  );
  assert.match(
    formatGoogleAuthErrorMessage(new Error('Missing or insufficient permissions')),
    /Signed in, but cloud sync/,
  );
});

test('resolveSignInOutcome never fails login when Workspace access token is missing', () => {
  const user = { uid: 'u1', email: 'test@example.com' };
  const basic = resolveSignInOutcome(user, null, { requestedWorkspaceScopes: false });
  assert.equal(basic.user, user);
  assert.equal(basic.accessToken, null);
  assert.equal(basic.workspaceNotice, null);

  const denied = resolveSignInOutcome(user, null, {
    requestedWorkspaceScopes: true,
    usedFallbackBasic: true,
  });
  assert.equal(denied.user, user);
  assert.equal(denied.accessToken, null);
  assert.match(denied.workspaceNotice || '', /Signed in to JARVIS/);

  const granted = resolveSignInOutcome(user, 'ya29.token', { requestedWorkspaceScopes: true });
  assert.equal(granted.accessToken, 'ya29.token');
  assert.equal(granted.workspaceNotice, null);
});
