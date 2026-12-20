import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ON_DEVICE_CONFIG,
  HYBRID_FALLBACK_TOAST_MESSAGE,
  formatModelSizeLabel,
  formatOnDeviceStatusChip,
  resolveAiExecutionDecision,
  validateLocalModelFileName,
} from './localLlmEngine';

test('validateLocalModelFileName accepts .bin and .task and rejects others', () => {
  assert.equal(validateLocalModelFileName('gemma-2b-it-gpu-int4.bin').valid, true);
  assert.equal(validateLocalModelFileName('gemma2-2b-it-cpu-int4.TASK').valid, true);
  assert.equal(validateLocalModelFileName('notes.txt').valid, false);
  assert.equal(validateLocalModelFileName('').valid, false);
});

test('formatModelSizeLabel formats KB, MB, and GB cleanly', () => {
  assert.equal(formatModelSizeLabel(1288490189), '1.20 GB');
  assert.equal(formatModelSizeLabel(512 * 1024 * 1024), '512 MB');
  assert.equal(formatModelSizeLabel(0), '');
});

test('formatOnDeviceStatusChip returns exact UI state strings', () => {
  assert.equal(
    formatOnDeviceStatusChip(DEFAULT_ON_DEVICE_CONFIG).text,
    '⚪ No offline model loaded (Download Gemma-2B .bin file)',
  );

  assert.equal(
    formatOnDeviceStatusChip({
      ...DEFAULT_ON_DEVICE_CONFIG,
      loadState: 'loading',
      modelName: 'gemma-2b-it-gpu-int4.bin',
    }).text,
    '🟡 Loading model into memory (approx. 1.2 GB)...',
  );

  assert.equal(
    formatOnDeviceStatusChip({
      ...DEFAULT_ON_DEVICE_CONFIG,
      loadState: 'ready',
      modelName: 'gemma-2b-it-gpu-int4.bin',
    }).text,
    '🟢 Model Ready: gemma-2b-it-gpu-int4.bin • MediaPipe Tasks GenAI active',
  );
});

test('resolveAiExecutionDecision preserves Cloud Gemini when cloud mode is selected', () => {
  const decision = resolveAiExecutionDecision({
    mode: 'cloud',
    loadState: 'unloaded',
    hasModel: false,
    hasNativeRuntime: false,
    isOnline: true,
    offlineModeForced: false,
  });
  assert.equal(decision.target, 'cloud_gemini');
  assert.equal(decision.fallbackToCloud, false);
  assert.equal(decision.toastMessage, null);
});

test('resolveAiExecutionDecision routes to local_on_device when model ready on Android', () => {
  const decision = resolveAiExecutionDecision({
    mode: 'offline_on_device',
    loadState: 'ready',
    hasModel: true,
    hasNativeRuntime: true,
    isOnline: false,
    offlineModeForced: false,
  });
  assert.equal(decision.target, 'local_on_device');
  assert.equal(decision.fallbackToCloud, false);
  assert.equal(decision.toastMessage, null);
});

test('resolveAiExecutionDecision triggers Hybrid Auto-Fallback toast when local model unavailable while online', () => {
  const decision = resolveAiExecutionDecision({
    mode: 'offline_on_device',
    loadState: 'unloaded',
    hasModel: false,
    hasNativeRuntime: true,
    isOnline: true,
    offlineModeForced: false,
  });
  assert.equal(decision.target, 'cloud_gemini');
  assert.equal(decision.fallbackToCloud, true);
  assert.equal(decision.toastMessage, HYBRID_FALLBACK_TOAST_MESSAGE);
});

test('resolveAiExecutionDecision falls back to offline_rules when both local model and internet are unavailable', () => {
  const decision = resolveAiExecutionDecision({
    mode: 'offline_on_device',
    loadState: 'error',
    hasModel: false,
    hasNativeRuntime: true,
    isOnline: false,
    offlineModeForced: false,
  });
  assert.equal(decision.target, 'offline_rules');
  assert.equal(decision.fallbackToCloud, false);
});
