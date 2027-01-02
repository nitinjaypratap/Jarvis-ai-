import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ActionExecutor } from '../../appAware/automation/actionExecutor';
import { HybridCommandRouter } from '../../appAware/automation/hybridRouter';
import type { KeyValueStorageLike } from '../../appAware/data/appChatStore';
import { SkillLibraryStore, STARTER_SKILL_CARDS } from '../../appAware/skills/skillStore';

const ROOT = process.cwd();

function createMemoryStorage(): KeyValueStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

test('App launches directly in WhatsApp mode and removes App-Aware Chat from sidebar', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /useState<WorkspaceTab>\('whatsapp'\)/);
  assert.match(appSrc, /<WhatsAppModeWorkspace/);
  assert.doesNotMatch(appSrc, /useState<WorkspaceTab>\('app_chat'\)/);

  const sidebarSrc = fs.readFileSync(path.join(ROOT, 'src/components/SidebarNav.tsx'), 'utf8');
  assert.doesNotMatch(sidebarSrc, /App-Aware Chat/);
  assert.doesNotMatch(sidebarSrc, /id:\s*'app_chat'/);
  // Sidebar trimmed by request: WhatsApp is launched from its App Centre tile, so it
  // is no longer a top-level shortcut. App Centre + Automation Engine v2 stay.
  assert.doesNotMatch(sidebarSrc, /label:\s*'WhatsApp'/);
  assert.doesNotMatch(sidebarSrc, /label:\s*'Productivity Suite'/);
  assert.doesNotMatch(sidebarSrc, /label:\s*'Contacts Database'/);
  assert.match(sidebarSrc, /label:\s*'App Centre'/);
  assert.match(sidebarSrc, /label:\s*'Automation Engine v2'/);

  // Unmounted screen remains intact (not deleted)
  assert.equal(
    fs.existsSync(path.join(ROOT, 'src/appAware/ui/AppAwareChatScreen.tsx')),
    true,
  );
});

test('AppCentreView exposes Settings Skill Library drawer and new WhatsApp/YouTube workspaces', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/AppCentreView.tsx'), 'utf8');
  const settingsBtnMatches = src.match(/data-testid="app-centre-settings-btn"/g) || [];
  assert.ok(settingsBtnMatches.length >= 2, 'Settings button should appear on grid and open workspace headers');
  assert.match(src, /<SkillLibraryDrawer/);
  assert.match(src, /<WhatsAppWorkspacePanel/);
  assert.match(src, /<YouTubeWorkspacePanel/);
});

test('WhatsApp & YouTube workspaces define expected tabs, Ask JARVIS bar, and mobile clamping', () => {
  const waSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/appCentre/WhatsAppWorkspacePanel.tsx'),
    'utf8',
  );
  assert.match(waSrc, /Current Chat/);
  assert.match(waSrc, /Scheduled Messages/);
  assert.match(waSrc, /Calls/);
  assert.match(waSrc, /data-testid="whatsapp-confirm-modal"/);
  assert.match(waSrc, /createPortal\(/);
  assert.match(waSrc, /<AskJarvisBar/);
  assert.match(waSrc, /overflow-x-hidden/);
  assert.match(waSrc, /m\.status === 'scheduled'/);

  const ytSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/appCentre/YouTubeWorkspacePanel.tsx'),
    'utf8',
  );
  assert.match(ytSrc, /Search & Play/);
  assert.match(ytSrc, /Playback Controls/);
  assert.match(ytSrc, /Playlists/);
  assert.match(ytSrc, /Visual-Fallback Guidance/);
  assert.match(ytSrc, /<AskJarvisBar/);
  assert.match(ytSrc, /overflow-x-hidden/);
  assert.match(ytSrc, /jarvis_yt_saved_playlists_v1/);

  const barSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/appCentre/AskJarvisBar.tsx'),
    'utf8',
  );
  assert.match(barSrc, /w-full max-w-full min-w-0 overflow-x-hidden/);
  assert.match(barSrc, /<VoiceDictationButton/);
});

test('WhatsApp HybridCommandRouter + ActionExecutor enforce SAFE, CONFIRM, and BLOCKED rules', () => {
  const store = new SkillLibraryStore(createMemoryStorage());
  const router = new HybridCommandRouter({ skillStore: store });
  const executor = new ActionExecutor();

  // SAFE: open chat
  const openRes = router.route({
    appId: 'com.whatsapp',
    packageName: 'com.whatsapp',
    inputText: 'open chat with Mom',
    source: 'TEXT',
    history: [],
  });
  assert.equal(openRes.routeDecision, 'SKILL_DOC');
  assert.equal(openRes.matchedActionId, 'whatsapp_open_chat');

  const openAction = store
    .getSkillById(openRes.matchedSkillId!)!
    .actions.find((a) => a.id === openRes.matchedActionId)!;
  const openExec = executor.execute({
    appId: 'com.whatsapp',
    action: openAction,
    inputText: 'open chat with Mom',
    mode: 'DRY_RUN',
    confirmedByUser: false,
  });
  assert.equal(openExec.ok, true);
  assert.equal(openExec.mode, 'DRY_RUN');

  // CONFIRM: send message (must never auto-execute without user confirmation)
  const sendRes = router.route({
    appId: 'com.whatsapp',
    packageName: 'com.whatsapp',
    inputText: 'send message to Mom saying hi',
    source: 'TEXT',
    history: [],
  });
  assert.equal(sendRes.routeDecision, 'NEEDS_CONFIRMATION');
  assert.ok(sendRes.pendingAction);

  const sendAction = store
    .getSkillById(sendRes.matchedSkillId!)!
    .actions.find((a) => a.id === sendRes.matchedActionId)!;
  const blockedWithoutConfirm = executor.execute({
    appId: 'com.whatsapp',
    action: sendAction,
    inputText: 'send message to Mom saying hi',
    mode: 'DRY_RUN',
    confirmedByUser: false,
  });
  assert.equal(blockedWithoutConfirm.ok, false);

  const okWithConfirm = executor.execute({
    appId: 'com.whatsapp',
    action: sendAction,
    inputText: 'send message to Mom saying hi',
    mode: 'DRY_RUN',
    confirmedByUser: true,
  });
  assert.equal(okWithConfirm.ok, true);

  // BLOCKED: delete chat
  const delRes = router.route({
    appId: 'com.whatsapp',
    packageName: 'com.whatsapp',
    inputText: 'delete chat',
    source: 'TEXT',
    history: [],
  });
  assert.equal(delRes.routeDecision, 'BLOCKED');
  assert.equal(delRes.pendingAction, undefined);
});

test('YouTube HybridCommandRouter matches search, pause, mute, home, and playlist actions', () => {
  const store = new SkillLibraryStore(createMemoryStorage());
  const router = new HybridCommandRouter({ skillStore: store });
  const executor = new ActionExecutor();

  const cases: Array<{
    input: string;
    expectedRoute: 'FAST_INTENT' | 'SKILL_DOC';
    expectedActionId: string;
  }> = [
    { input: 'search video lofi', expectedRoute: 'SKILL_DOC', expectedActionId: 'youtube_search' },
    { input: 'pause video', expectedRoute: 'FAST_INTENT', expectedActionId: 'youtube_pause_play' },
    { input: 'mute audio', expectedRoute: 'FAST_INTENT', expectedActionId: 'youtube_mute' },
    { input: 'open youtube home', expectedRoute: 'FAST_INTENT', expectedActionId: 'youtube_open_home' },
    { input: 'open playlist study mix', expectedRoute: 'SKILL_DOC', expectedActionId: 'youtube_playlists' },
  ];

  for (const tc of cases) {
    const res = router.route({
      appId: 'com.google.android.youtube',
      packageName: 'com.google.android.youtube',
      inputText: tc.input,
      source: 'TEXT',
      history: [],
    });
    assert.equal(res.routeDecision, tc.expectedRoute, `Route mismatch for "${tc.input}"`);
    assert.equal(res.matchedActionId, tc.expectedActionId, `Action mismatch for "${tc.input}"`);

    const action = store
      .getSkillById(res.matchedSkillId!)!
      .actions.find((a) => a.id === res.matchedActionId)!;
    const summary = executor.execute({
      appId: 'com.google.android.youtube',
      action,
      inputText: tc.input,
      mode: 'DRY_RUN',
      confirmedByUser: false,
    });
    assert.equal(summary.ok, true, `Dry-run execution failed for "${tc.input}"`);
  }
});

test('Existing seeded starter_youtube upgrades idempotently without overwriting enabled state or custom cards', () => {
  const storage = createMemoryStorage();
  const baseStarter = STARTER_SKILL_CARDS.find((c) => c.id === 'starter_youtube')!;
  const legacyYoutube = {
    ...baseStarter,
    enabled: false,
    actions: baseStarter.actions.filter(
      (a) => a.id !== 'youtube_open_home' && a.id !== 'youtube_playlists',
    ),
  };
  const customCard = {
    id: 'custom_test_card',
    appId: 'com.example.demo',
    packageName: 'com.example.demo',
    displayName: 'Custom Demo Skill',
    version: '1.0.0',
    enabled: true,
    sourceFormat: 'JSON' as const,
    updatedAt: 1_735_000_000_000,
    isStarter: false,
    actions: [
      {
        id: 'demo_ping',
        name: 'Demo Ping',
        description: 'Open demo app.',
        triggers: ['demo ping'],
        routeHint: 'FAST_INTENT' as const,
        safetyLevel: 'SAFE' as const,
        steps: [{ type: 'OPEN_INTENT' as const, target: 'com.example.demo' }],
      },
    ],
  };

  storage.setItem('jarvis_app_aware_skills_seeded_v1', '1');
  storage.setItem(
    'jarvis_app_aware_skills_v1',
    JSON.stringify([legacyYoutube, customCard]),
  );

  const store = new SkillLibraryStore(storage);
  const yt = store.getSkillById('starter_youtube');
  assert.ok(yt);
  assert.equal(yt.enabled, false, 'Must preserve user disabled toggle');
  assert.ok(yt.actions.some((a) => a.id === 'youtube_open_home'));
  assert.ok(yt.actions.some((a) => a.id === 'youtube_playlists'));
  assert.ok(store.getSkillById('custom_test_card'), 'Must preserve custom user cards');

  // Second init is idempotent (no duplicate actions)
  const storeAgain = new SkillLibraryStore(storage);
  const ytAgain = storeAgain.getSkillById('starter_youtube')!;
  const ids = ytAgain.actions.map((a) => a.id);
  assert.equal(ids.length, new Set(ids).size);
});
