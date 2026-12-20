import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DIRECT_GEMINI_MODEL,
  computeGeminiBackoffMs,
  mapDirectGeminiHttpError,
  maskApiKey,
  normalizeDirectGeminiModel,
} from './directGemini';

test('normalizeDirectGeminiModel defaults to gemini-1.5-flash and strips models/ prefix', () => {
  assert.equal(normalizeDirectGeminiModel(''), DEFAULT_DIRECT_GEMINI_MODEL);
  assert.equal(normalizeDirectGeminiModel(null), 'gemini-1.5-flash');
  assert.equal(normalizeDirectGeminiModel('models/gemini-2.0-flash'), 'gemini-2.0-flash');
  assert.equal(normalizeDirectGeminiModel('gemini-1.5-flash?bad=1'), 'gemini-1.5-flashbad1');
});

test('maskApiKey protects secrets while showing edge characters', () => {
  assert.equal(maskApiKey(''), '');
  assert.equal(maskApiKey('12345678'), '****');
  assert.equal(maskApiKey('AIzaSyFakeKeyExample1234'), 'AIza...1234');
});

test('computeGeminiBackoffMs honors Retry-After and exponential cap', () => {
  assert.equal(computeGeminiBackoffMs(0, null), 1000);
  assert.equal(computeGeminiBackoffMs(1, null), 2000);
  assert.equal(computeGeminiBackoffMs(2, null), 4000);
  assert.equal(computeGeminiBackoffMs(5, null), 8000);
  assert.equal(computeGeminiBackoffMs(0, '5'), 5000);
  assert.equal(computeGeminiBackoffMs(0, '30'), 8000);
});

test('mapDirectGeminiHttpError emits clear human-readable diagnostics', () => {
  const r429 = mapDirectGeminiHttpError(429);
  assert.equal(r429.quotaExhausted, true);
  assert.equal(r429.code, 'QUOTA_EXCEEDED');
  assert.match(r429.message, /429/);

  const r400Key = mapDirectGeminiHttpError(400, 'API key not valid. Please pass a valid API key.');
  assert.equal(r400Key.code, 'INVALID_API_KEY');
  assert.match(r400Key.message, /Invalid Gemini API key/);

  const r404 = mapDirectGeminiHttpError(404);
  assert.equal(r404.code, 'MODEL_NOT_FOUND');
  assert.match(r404.message, /gemini-1\.5-flash/);

  const r503 = mapDirectGeminiHttpError(503);
  assert.match(r503.message, /temporarily busy/);
});
