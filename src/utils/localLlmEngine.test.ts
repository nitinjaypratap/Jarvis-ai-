import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ON_DEVICE_CONFIG,
  ERR_INVALID_MODEL_MESSAGE,
  ERR_LOW_RAM_MESSAGE,
  HYBRID_FALLBACK_TOAST_MESSAGE,
  formatFreeRamBadge,
  formatModelSizeLabel,
  formatOnDeviceStatusChip,
  resolveAiExecutionDecision,
  validateLocalModelFileName,
} from './localLlmEngine';

test('validateLocalModelFileName enforces CPU .bin/.task/.litertlm models and rejects GPU variants', () => {
  assert.equal(validateLocalModelFileName('gemma-2b-it-cpu-int4.bin').valid, true);
  assert.equal(validateLocalModelFileName('gemma2-2b-it-cpu-int4.TASK').valid, true);
  assert.equal(validateLocalModelFileName('gemma3-1b-cpu-int4.litertlm').valid, true);

  const gpuRes = validateLocalModelFileName('gemma-2b-it-gpu-int4.bin');
  assert.equal(gpuRes.valid, false);
  assert.equal(gpuRes.reason, ERR_INVALID_MODEL_MESSAGE);

  const txtRes = validateLocalModelFileName('notes.txt');
  assert.equal(txtRes.valid, false);
  assert.equal(txtRes.reason, ERR_INVALID_MODEL_MESSAGE);
});

test('formatModelSizeLabel formats KB, MB, and GB cleanly', () => {
  assert.equal(formatModelSizeLabel(1288490189), '1.20 GB');
  assert.equal(formatModelSizeLabel(512 * 1024 * 1024), '512 MB');
  assert.equal(formatModelSizeLabel(0), '');
});

test('formatFreeRamBadge formats live Android RAM warning and healthy states', () => {
  const lowRam = formatFreeRamBadge(1126, null);
  assert.equal(lowRam.tone, 'warning');
  assert.equal(lowRam.text, 'Available RAM: 1.1 GB (Recommend ≥ 1.5 GB)');

  const highRam = formatFreeRamBadge(2048, null);
  assert.equal(highRam.tone, 'healthy');
  assert.equal(highRam.text, 'Available RAM: 2.0 GB (Recommend ≥ 1.5 GB)');
});

test('formatOnDeviceStatusChip returns exact copy progress, CPU active, OOM, and Invalid Model messages', () => {
  assert.match(
    formatOnDeviceStatusChip({
      ...DEFAULT_ON_DEVICE_CONFIG,
      loadState: 'loading',
      phase: 'copying',
      copyProgress: 42,
      copiedBytes: 512 * 1024 * 1024,
      totalBytes: 1200 * 1024 * 1024,
    }).text,
    /Copying model to private storage \(42%/,
  );

  assert.equal(
    formatOnDeviceStatusChip({
      ...DEFAULT_ON_DEVICE_CONFIG,
      loadState: 'ready',
      modelName: 'gemma-2b-it-cpu-int4.bin',
    }).text,
    '🟢 Model Active: gemma-2b-it-cpu-int4.bin • CPU Engine Ready (Offline Safe)',
  );

  assert.equal(
    formatOnDeviceStatusChip({
      ...DEFAULT_ON_DEVICE_CONFIG,
      loadState: 'error',
      errorCode: 'OOM',
    }).text,
    ERR_LOW_RAM_MESSAGE,
  );

  assert.equal(
    formatOnDeviceStatusChip({
      ...DEFAULT_ON_DEVICE_CONFIG,
      loadState: 'error',
      errorCode: 'INVALID_MODEL',
    }).text,
    ERR_INVALID_MODEL_MESSAGE,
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

test('resolveAiExecutionDecision routes to local_on_device when CPU model ready on Android', () => {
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
