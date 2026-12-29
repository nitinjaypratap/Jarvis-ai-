import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');

function walkFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

test('index.html enforces mobile viewport scaling and interactive-widget resizing', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /maximum-scale=1\.0/);
  assert.match(html, /interactive-widget=resizes-content/);
});

test('src/index.css defines global anti-overflow rules and shared modal/drawer classes', () => {
  const css = fs.readFileSync(path.join(SRC_DIR, 'index.css'), 'utf8');
  assert.match(css, /box-sizing:\s*border-box/);
  assert.match(css, /overflow-x:\s*clip/);
  assert.match(css, /overscroll-behavior-x:\s*none/);
  assert.match(css, /\.jarvis-modal-backdrop\s*\{/);
  assert.match(css, /\.jarvis-modal-card\s*\{/);
  assert.match(css, /\.jarvis-drawer\s*\{/);
});

test('MainActivity.java disables wide-viewport desktop scaling on WebView', () => {
  const java = fs.readFileSync(
    path.join(ROOT, 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
    'utf8',
  );
  assert.match(java, /setUseWideViewPort\(false\)/);
  assert.match(java, /setLoadWithOverviewMode\(false\)/);
});

test('All fixed dialogs/drawers rendered inside HorizontalModeDeck escape via createPortal', () => {
  const mustPortal = [
    'src/components/ConfirmationDialog.tsx',
    'src/components/SidebarNav.tsx',
    'src/components/JarvisTerminalDrawer.tsx',
    'src/appAware/ui/SkillLibraryDrawer.tsx',
    'src/components/MacroCatalogView.tsx',
    'src/components/ai/JarvisAiShell.tsx',
    'src/components/ai/CameraCaptureModal.tsx',
    'src/components/VoicePresetBottomSheet.tsx',
    'src/components/appCentre/WhatsAppWorkspacePanel.tsx',
    'src/components/whatsapp/DualModeCameraModal.tsx',
    'src/components/whatsapp/SmartAlbumSheet.tsx',
    'src/components/whatsapp/MediaSendPreviewModal.tsx',
    'src/components/whatsapp/WhatsAppCallModal.tsx',
    'src/components/whatsapp/FloatingJarvisOrb.tsx',
    'src/components/whatsapp/WhatsAppModeWorkspace.tsx',
  ];

  for (const rel of mustPortal) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src, /createPortal\(/, `${rel} must portal fixed overlays to document.body`);
  }
});

test('Zero top-level h-screen / min-h-screen or unguarded wide fixed-pixel modals/drawers in src/', () => {
  const files = walkFiles(SRC_DIR, ['.tsx', '.ts', '.css']).filter(
    (f) => !f.endsWith('.test.ts'),
  );

  const violations: string[] = [];

  for (const file of files) {
    const rel = path.relative(ROOT, file);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];

      if (/\b(?:min-)?h-screen\b/.test(line)) {
        violations.push(`${rel}:${i + 1} uses h-screen/min-h-screen instead of 100dvh`);
      }

      const isOverlayContainer =
        /role="(?:dialog|alertdialog)"|jarvis-modal-card|jarvis-drawer/.test(line);
      if (isOverlayContainer) {
        const pxMatches = [...line.matchAll(/\b(?:min-)?w-\[(\d+)px\]/g)];
        for (const m of pxMatches) {
          const px = Number(m[1]);
          const hasGuard = /max-w-full|max-w-\[(?:calc|min)\(|max-w-\[\d+vw\]/.test(line);
          if (px > 360 && !hasGuard) {
            violations.push(`${rel}:${i + 1} has unguarded fixed width ${m[0]}`);
          }
        }
        if (/\bw-96\b/.test(line) && !/max-w-/.test(line)) {
          violations.push(`${rel}:${i + 1} has unguarded w-96 on overlay container`);
        }
      }
    }
  }

  assert.deepEqual(violations, [], `Mobile layout violations found:\n${violations.join('\n')}`);
});
