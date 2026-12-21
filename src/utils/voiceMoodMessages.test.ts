import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VOICE_MOOD_EFFECTS,
  buildSyntheticWaveform,
  detectMoodLocallyFromTranscript,
  downsampleWaveform,
  formatVoiceDuration,
  getVoiceMoodEffect,
  isValidVoiceMoodId,
} from './voiceMoodMessages';

test('VOICE_MOOD_EFFECTS includes all 9 required live voice mood themes', () => {
  const ids = VOICE_MOOD_EFFECTS.map((m) => m.id);
  assert.equal(ids.length, 9);
  assert.deepEqual(ids, [
    'happy',
    'laughing',
    'excited',
    'surprised',
    'calm',
    'focused',
    'sad',
    'angry',
    'thinking',
  ]);
  for (const id of ids) {
    assert.equal(isValidVoiceMoodId(id), true);
  }
  assert.equal(isValidVoiceMoodId('unknown-mood'), false);
  assert.equal(getVoiceMoodEffect('missing').id, 'focused');
});

test('detectMoodLocallyFromTranscript classifies emotional speech cues cleanly', () => {
  assert.equal(detectMoodLocallyFromTranscript('haha that joke was hilarious lol'), 'laughing');
  assert.equal(detectMoodLocallyFromTranscript('Woohoo we won, so excited to celebrate!'), 'excited');
  assert.equal(detectMoodLocallyFromTranscript('Thank you so much, I love this!'), 'happy');
  assert.equal(detectMoodLocallyFromTranscript('Whoa no way, really?'), 'surprised');
  assert.equal(detectMoodLocallyFromTranscript('I feel so sad and upset today'), 'sad');
  assert.equal(detectMoodLocallyFromTranscript('I am so angry and frustrated right now'), 'angry');
  assert.equal(detectMoodLocallyFromTranscript('Hmm maybe we should compare options'), 'thinking');
  assert.equal(detectMoodLocallyFromTranscript('Deploy the code build before meeting'), 'focused');
  assert.equal(detectMoodLocallyFromTranscript(''), 'calm');
});

test('formatVoiceDuration and downsampleWaveform format and clamp values reliably', () => {
  assert.equal(formatVoiceDuration(0), '0:00');
  assert.equal(formatVoiceDuration(12400), '0:12');
  assert.equal(formatVoiceDuration(65000), '1:05');

  const bars = downsampleWaveform([0.05, 0.9, 1.5, 0.4, 0.6, 0.8], 4);
  assert.equal(bars.length, 4);
  for (const v of bars) {
    assert.ok(v >= 0.18 && v <= 1);
  }

  const synthetic = buildSyntheticWaveform(28, 'jarvis');
  assert.equal(synthetic.length, 28);
});
