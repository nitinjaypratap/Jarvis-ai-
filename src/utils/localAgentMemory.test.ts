import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LOCAL_AGENT_CONTEXT,
  PRESET_LOCAL_AGENT_SKILLS,
  addAgentPreference,
  clearAgentContextMemory,
  evaluateSkillApproval,
  matchPresetSkillByVoice,
  recordAgentSkillExecution,
  setLocalAgentMemoryActive,
  type LocalAgentContextMemory,
} from './localAgentMemory';

test('PRESET_LOCAL_AGENT_SKILLS defines all three Local Agent skills', () => {
  const titles = PRESET_LOCAL_AGENT_SKILLS.map((s) => s.title);
  assert.deepEqual(titles, [
    'Morning Brief',
    'Open Chess & Start Screen Coach',
    'Summarize Screen & Speak',
  ]);
});

test('evaluateSkillApproval gates multi-step chains, app launches, overlays, memory clears, and deletes', () => {
  const chessSkill = PRESET_LOCAL_AGENT_SKILLS[1];
  const chessEval = evaluateSkillApproval({ title: chessSkill.title, steps: chessSkill.steps });
  assert.equal(chessEval.requiresApproval, true);
  assert.ok(chessEval.risks.some((r) => /external app/i.test(r)));
  assert.ok(chessEval.risks.some((r) => /Screen Coach overlay/i.test(r)));
  assert.ok(chessEval.risks.some((r) => /2-step/i.test(r)));

  const singleSafeEval = evaluateSkillApproval({
    title: 'Screen Speak',
    steps: PRESET_LOCAL_AGENT_SKILLS[2].steps,
  });
  assert.equal(singleSafeEval.requiresApproval, false);

  const clearMemEval = evaluateSkillApproval({ title: 'Memory', kind: 'clear_memory' });
  assert.equal(clearMemEval.requiresApproval, true);

  const deleteEval = evaluateSkillApproval({ title: 'My Skill', kind: 'delete_skill' });
  assert.equal(deleteEval.requiresApproval, true);
});

test('matchPresetSkillByVoice recognizes spoken commands for preset skills', () => {
  assert.equal(matchPresetSkillByVoice('Run Morning Brief')?.id, 'skill-morning-brief');
  assert.equal(
    matchPresetSkillByVoice('Open Chess and start screen coach')?.id,
    'skill-chess-coach',
  );
  assert.equal(matchPresetSkillByVoice('Summarize screen and speak'), null);
  assert.equal(
    matchPresetSkillByVoice('Summarize screen and speak', { allowScreenSummary: true })?.id,
    'skill-summarize-screen',
  );
  assert.equal(matchPresetSkillByVoice('Play some music'), null);
});

test('persistent context memory tracks habits only when active and clears cleanly', () => {
  let mem: LocalAgentContextMemory = { ...DEFAULT_LOCAL_AGENT_CONTEXT, recentHabits: [] };
  mem = recordAgentSkillExecution(mem, 'skill-morning-brief', 'Morning Brief', '2026-12-20T08:00:00Z');
  mem = recordAgentSkillExecution(mem, 'skill-morning-brief', 'Morning Brief', '2026-12-21T08:00:00Z');
  assert.equal(mem.recentHabits.length, 1);
  assert.equal(mem.recentHabits[0].count, 2);

  mem = setLocalAgentMemoryActive(mem, false);
  const frozen = recordAgentSkillExecution(mem, 'skill-chess-coach', 'Open Chess & Start Screen Coach');
  assert.equal(frozen.recentHabits.length, 1);

  const withPref = addAgentPreference(frozen, 'Keep Screen Coach concise');
  assert.equal(withPref.preferences[0], 'Keep Screen Coach concise');

  const cleared = clearAgentContextMemory(withPref);
  assert.equal(cleared.preferences.length, 0);
  assert.equal(cleared.recentHabits.length, 0);
  assert.equal(cleared.enabled, false);
});
