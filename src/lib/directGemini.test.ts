import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DIRECT_GEMINI_MODEL,
  buildDirectGeminiEndpoint,
  computeGeminiBackoffMs,
  mapDirectGeminiHttpError,
  maskApiKey,
  normalizeDirectGeminiModel,
} from './directGemini';

test('normalizeDirectGeminiModel defaults to DEFAULT_DIRECT_GEMINI_MODEL and strips repeated models/ prefixes', () => {
  assert.equal(normalizeDirectGeminiModel(''), DEFAULT_DIRECT_GEMINI_MODEL);
  // Intentional implementation update changed DEFAULT_DIRECT_GEMINI_MODEL from 'gemini-1.5-flash' to 'gemini-4-hydrogen'.
  assert.equal(normalizeDirectGeminiModel(null), DEFAULT_DIRECT_GEMINI_MODEL);
  assert.equal(normalizeDirectGeminiModel('models/gemini-2.0-flash'), 'gemini-2.0-flash');
  assert.equal(normalizeDirectGeminiModel('models/models/gemini-1.5-flash'), 'gemini-1.5-flash');
  assert.equal(normalizeDirectGeminiModel('gemini-1.5-flash?bad=1'), 'gemini-1.5-flashbad1');
});

test('buildDirectGeminiEndpoint produces strict v1beta URL without duplicate models/ prefix', () => {
  assert.equal(
    buildDirectGeminiEndpoint('models/gemini-1.5-flash', 'AQ.TestKey123'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=AQ.TestKey123',
  );
  assert.equal(
    buildDirectGeminiEndpoint('models/models/gemini-2.0-flash', 'AIza Key'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=AIza%20Key',
  );
});

test('maskApiKey protects secrets while showing edge characters', () => {
  assert.equal(maskApiKey(''), '');
  assert.equal(maskApiKey('12345678'), '****');
  assert.equal(maskApiKey('AIzaSyFakeKeyExample1234'), 'AIza...1234');
  assert.equal(maskApiKey('AQ.AbcdefghijklmnopasMA'), 'AQ.A...asMA');
});

test('computeGeminiBackoffMs honors Retry-After and exponential cap', () => {
  assert.equal(computeGeminiBackoffMs(0, null), 1000);
  assert.equal(computeGeminiBackoffMs(1, null), 2000);
  assert.equal(computeGeminiBackoffMs(2, null), 4000);
  assert.equal(computeGeminiBackoffMs(5, null), 8000);
  assert.equal(computeGeminiBackoffMs(0, '5'), 5000);
  assert.equal(computeGeminiBackoffMs(0, '30'), 8000);
});

test('mapDirectGeminiHttpError emits exact diagnostic messages', () => {
  const r400 = mapDirectGeminiHttpError(400);
  assert.equal(r400.code, 'INVALID_REQUEST');
  assert.equal(r400.message, 'Invalid Request Format');

  const r403 = mapDirectGeminiHttpError(403, 'API key not valid');
  assert.equal(r403.code, 'INVALID_API_KEY');
  assert.equal(r403.message, 'Invalid API Key. Please verify key from aistudio.google.com');

  const r429 = mapDirectGeminiHttpError(429);
  assert.equal(r429.quotaExhausted, true);
  assert.equal(r429.code, 'QUOTA_EXCEEDED');
  assert.equal(r429.message, 'Free Tier Quota limit reached. Wait a few seconds');

  const maskedUrl = buildDirectGeminiEndpoint('gemini-1.5-flash', 'AQ.A...asMA');
  const r404 = mapDirectGeminiHttpError(404, 'not found', maskedUrl);
  assert.equal(r404.code, 'MODEL_NOT_FOUND');
  assert.match(
    r404.message,
    /Endpoint attempted: POST https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-1\.5-flash:generateContent/,
  );

  const r503 = mapDirectGeminiHttpError(503);
  assert.match(r503.message, /temporarily busy/);
});
