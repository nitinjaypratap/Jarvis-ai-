import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Home,
  ListMusic,
  Play,
  Plus,
  Search,
  Trash2,
  VolumeX,
} from 'lucide-react';
import { ActionExecutor } from '../../appAware/automation/actionExecutor';
import { HybridCommandRouter } from '../../appAware/automation/hybridRouter';
import { defaultScreenControlAdapter } from '../../appAware/automation/screenControlAdapter';
import type { ExecutionMode } from '../../appAware/automation/types';
import { defaultSkillLibraryStore, type SkillLibraryStore } from '../../appAware/skills/skillStore';
import { buildYouTubeAutoPlayUrls, extractYouTubeQuery } from '../../utils/commandRoutines';
import { openExternalUrl } from '../../lib/nativeBridge';
import { AskJarvisBar, type AskJarvisFeedback } from './AskJarvisBar';

export type YouTubeWorkspaceTab = 'search' | 'playback' | 'playlists';

export const YOUTUBE_PACKAGE = 'com.google.android.youtube';
export const YOUTUBE_PLAYLISTS_STORAGE_KEY = 'jarvis_yt_saved_playlists_v1';

const YOUTUBE_TABS: readonly { id: YouTubeWorkspaceTab; label: string }[] = [
  { id: 'search', label: 'Search & Play' },
  { id: 'playback', label: 'Playback Controls' },
  { id: 'playlists', label: 'Playlists' },
];

const TOPIC_CHIPS: readonly string[] = [
  'Lo-Fi Beats',
  'Coding Tutorials',
  'Tech News',
  'Workout Mix',
  'Hindi Hits',
  'Podcasts',
];

export interface SavedYouTubePlaylist {
  readonly id: string;
  readonly title: string;
  readonly query: string;
}

const DEFAULT_PLAYLISTS: readonly SavedYouTubePlaylist[] = [
  { id: 'pl_lofi', title: 'Lo-Fi Focus', query: 'lofi hip hop focus beats playlist' },
  { id: 'pl_tech', title: 'Tech Deep Dives', query: 'software engineering tech talks playlist' },
  { id: 'pl_morning', title: 'Morning Energy', query: 'morning upbeat music mix playlist' },
];

function loadSavedPlaylists(): SavedYouTubePlaylist[] {
  if (typeof window === 'undefined') return [...DEFAULT_PLAYLISTS];
  try {
    const raw = window.localStorage.getItem(YOUTUBE_PLAYLISTS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_PLAYLISTS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [...DEFAULT_PLAYLISTS];
    return parsed.filter(
      (item): item is SavedYouTubePlaylist =>
        item &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.query === 'string',
    );
  } catch {
    return [...DEFAULT_PLAYLISTS];
  }
}

function savePlaylists(items: SavedYouTubePlaylist[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(YOUTUBE_PLAYLISTS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

interface YouTubeWorkspacePanelProps {
  skillStore?: SkillLibraryStore;
  skillsVersion?: number;
  onSpeakFeedback: (text: string) => void;
}

/**
 * Matching tabbed/swipeable YouTube Workspace powered by HybridCommandRouter + ActionExecutor
 * with Search & Play, Playback Controls (+ visual-fallback guidance), Playlists, and
 * fixed bottom "Ask JARVIS" bar scoped to com.google.android.youtube.
 */
export function YouTubeWorkspacePanel({
  skillStore = defaultSkillLibraryStore,
  skillsVersion = 0,
  onSpeakFeedback,
}: YouTubeWorkspacePanelProps) {
  const [activeTab, setActiveTab] = useState<YouTubeWorkspaceTab>('search');
  const [searchInput, setSearchInput] = useState('');
  const [askInput, setAskInput] = useState('');
  const [embedUrl, setEmbedUrl] = useState<string | null>(null);
  const [activeQueryLabel, setActiveQueryLabel] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<AskJarvisFeedback | null>(null);

  const [playlists, setPlaylists] = useState<SavedYouTubePlaylist[]>(() => loadSavedPlaylists());
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [newPlaylistQuery, setNewPlaylistQuery] = useState('');

  useEffect(() => {
    savePlaylists(playlists);
  }, [playlists]);

  const router = useMemo(
    () => new HybridCommandRouter({ skillStore, screenControl: defaultScreenControlAdapter }),
    [skillStore],
  );
  const executor = useMemo(
    () => new ActionExecutor({ screenControl: defaultScreenControlAdapter }),
    [],
  );
  const liveBridgeAvailable = executor.isLiveBridgeAvailable();
  const [executionMode, setExecutionMode] = useState<ExecutionMode>(() =>
    liveBridgeAvailable ? 'LIVE' : 'DRY_RUN',
  );

  // Axis-locked horizontal touch swipe between Search & Play | Playback Controls | Playlists
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, button, a, iframe')) {
      touchStartRef.current = null;
      return;
    }
    if (e.touches.length !== 1) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    const idx = YOUTUBE_TABS.findIndex((t) => t.id === activeTab);
    if (dx < 0 && idx < YOUTUBE_TABS.length - 1) {
      setActiveTab(YOUTUBE_TABS[idx + 1].id);
    } else if (dx > 0 && idx > 0) {
      setActiveTab(YOUTUBE_TABS[idx - 1].id);
    }
  };

  const runYouTubeCommand = (rawCommand: string, options?: { openBrowserPreview?: boolean }) => {
    const clean = rawCommand.trim();
    if (!clean) return;
    void skillsVersion;

    const routed = router.route({
      appId: YOUTUBE_PACKAGE,
      packageName: YOUTUBE_PACKAGE,
      inputText: clean,
      source: 'TEXT',
      history: [],
    });

    if (
      (routed.routeDecision === 'FAST_INTENT' || routed.routeDecision === 'SKILL_DOC') &&
      routed.matchedSkillId &&
      routed.matchedActionId
    ) {
      const card = skillStore.getSkillById(routed.matchedSkillId);
      const action = card?.actions.find((a) => a.id === routed.matchedActionId);
      if (action && action.safetyLevel === 'SAFE') {
        const summary = executor.execute({
          appId: YOUTUBE_PACKAGE,
          action,
          inputText: clean,
          mode: executionMode,
          confirmedByUser: false,
        });

        setFeedback({
          id: `yt_fb_${Date.now()}`,
          commandText: clean,
          routeDecision: routed.routeDecision,
          message: summary.summaryText,
          mode: summary.mode,
          steps: summary.steps,
          fallbackNeeded: summary.fallbackNeeded,
        });
        onSpeakFeedback(summary.summaryText);

        // Stage auto-play preview and open URL only for search/playlist queries in LIVE mode
        if (action.id === 'youtube_search' || action.id === 'youtube_playlists') {
          const q = summary.params.query || extractYouTubeQuery(clean) || clean;
          const yt = buildYouTubeAutoPlayUrls(q);
          setEmbedUrl(yt.embedAutoPlayUrl);
          setActiveQueryLabel(yt.query);
          if (options?.openBrowserPreview && executionMode === 'LIVE') {
            openExternalUrl(yt.searchUrl);
          }
        } else if (action.id === 'youtube_open_home' && executionMode === 'LIVE') {
          openExternalUrl('https://www.youtube.com/');
        }
        return;
      }
    }

    // Fallback: treat arbitrary query in Search & Play as a safe YouTube search
    const fallbackQuery = extractYouTubeQuery(clean) || clean;
    const yt = buildYouTubeAutoPlayUrls(fallbackQuery);
    setEmbedUrl(yt.embedAutoPlayUrl);
    setActiveQueryLabel(yt.query);
    setFeedback({
      id: `yt_fb_${Date.now()}`,
      commandText: clean,
      routeDecision: routed.routeDecision,
      message:
        executionMode === 'LIVE' && liveBridgeAvailable
          ? `Prepared YouTube search for "${yt.query}".`
          : `[DRY_RUN] Previewed YouTube search for "${yt.query}".`,
      mode: executionMode,
    });
    onSpeakFeedback(`Searching YouTube for ${yt.query}.`);
    if (options?.openBrowserPreview && executionMode === 'LIVE') {
      openExternalUrl(yt.searchUrl);
    }
  };

  const handleAddPlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newPlaylistTitle.trim();
    const query = newPlaylistQuery.trim() || title;
    if (!title) return;
    setPlaylists((prev) => [{ id: `pl_${Date.now()}`, title, query }, ...prev]);
    setNewPlaylistTitle('');
    setNewPlaylistQuery('');
  };

  return (
    <div
      data-testid="youtube-workspace-panel"
      className="w-full max-w-full min-w-0 overflow-x-hidden flex flex-col gap-3.5"
    >
      {/* YouTube-Style Segmented Top Tab Bar */}
      <nav
        aria-label="YouTube Workspace Tabs"
        className="w-full max-w-full min-w-0 overflow-x-hidden rounded-xl border border-rose-500/25 bg-[#190a10]/90 p-1 grid grid-cols-3 gap-1"
      >
        {YOUTUBE_TABS.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-testid={`yt-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`min-w-0 px-2 py-2 rounded-lg text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-all cursor-pointer ${
                isSelected
                  ? 'bg-rose-500 text-white shadow-[0_0_14px_rgba(244,63,94,0.32)]'
                  : 'text-slate-300 hover:text-white hover:bg-slate-900/60'
              }`}
            >
              {tab.id === 'search' && <Search className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />}
              {tab.id === 'playback' && <Play className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />}
              {tab.id === 'playlists' && <ListMusic className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />}
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Tab Content (axis-locked horizontal swipe, clamped inside phone width) */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="w-full max-w-full min-w-0 overflow-x-hidden space-y-4"
      >
        {/* TAB 1: SEARCH & PLAY */}
        {activeTab === 'search' && (
          <section
            data-testid="yt-panel-search"
            className="glass-panel rounded-xl p-4 sm:p-5 space-y-4 w-full max-w-full min-w-0 overflow-x-hidden"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!searchInput.trim()) return;
                runYouTubeCommand(`search video ${searchInput.trim()}`, {
                  openBrowserPreview: true,
                });
              }}
              className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0"
            >
              <div className="relative flex-1 min-w-0 w-full">
                <Search
                  className="w-4 h-4 text-rose-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  data-testid="yt-search-input"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search songs, tutorials, podcasts…"
                  className="w-full min-w-0 pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-950/90 border border-slate-700 rounded-xl focus:outline-none focus:border-rose-400"
                />
              </div>
              <button
                type="submit"
                disabled={!searchInput.trim()}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-white bg-rose-500 hover:bg-rose-400 disabled:bg-slate-800 disabled:text-slate-500 shrink-0 cursor-pointer"
              >
                Search &amp; Play
              </button>
            </form>

            <div className="space-y-2">
              <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                Quick Topic Chips
              </p>
              <div className="flex flex-wrap gap-1.5">
                {TOPIC_CHIPS.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    data-testid={`yt-chip-${topic.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                    onClick={() => {
                      setSearchInput(topic);
                      runYouTubeCommand(`search video ${topic}`, {
                        openBrowserPreview: true,
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900/90 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-400/50 text-slate-200 cursor-pointer transition-colors"
                  >
                    {topic}
                  </button>
                ))}
              </div>
            </div>

            {embedUrl && (
              <div className="space-y-2 pt-1 border-t border-slate-800/80">
                <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                  <span className="font-semibold text-slate-100 truncate">
                    Preview: {activeQueryLabel || 'YouTube'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {activeQueryLabel && (
                      <button
                        type="button"
                        onClick={() =>
                          openExternalUrl(buildYouTubeAutoPlayUrls(activeQueryLabel).searchUrl)
                        }
                        className="inline-flex items-center gap-1 text-rose-300 hover:underline cursor-pointer"
                      >
                        <span>Open App</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEmbedUrl(null)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      Hide
                    </button>
                  </div>
                </div>
                <div className="aspect-video w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-800">
                  <iframe
                    src={embedUrl}
                    title="YouTube Preview Player"
                    allow="autoplay; encrypted-media; picture-in-picture"
                    allowFullScreen
                    className="w-full h-full"
                  />
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 2: PLAYBACK CONTROLS */}
        {activeTab === 'playback' && (
          <section
            data-testid="yt-panel-playback"
            className="glass-panel rounded-xl p-4 sm:p-5 space-y-4 w-full max-w-full min-w-0 overflow-x-hidden"
          >
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Predefined Playback Actions</h2>
              <p className="text-xs text-slate-400">
                One-tap controls routed via <span className="font-mono text-cyan-300">HybridCommandRouter</span> and <span className="font-mono text-emerald-300">{executionMode}</span> mode.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                data-testid="yt-ctrl-play-pause"
                onClick={() => runYouTubeCommand('pause video')}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/45 text-sm font-semibold text-rose-100 cursor-pointer transition-colors"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                <span>Play / Pause</span>
              </button>

              <button
                type="button"
                data-testid="yt-ctrl-mute"
                onClick={() => runYouTubeCommand('mute audio')}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-cyan-400/45 text-sm font-semibold text-slate-100 cursor-pointer transition-colors"
              >
                <VolumeX className="w-4 h-4 text-cyan-300" aria-hidden="true" />
                <span>Mute / Unmute</span>
              </button>

              <button
                type="button"
                data-testid="yt-ctrl-home"
                onClick={() => runYouTubeCommand('open youtube home')}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-rose-400/45 text-sm font-semibold text-slate-100 cursor-pointer transition-colors"
              >
                <Home className="w-4 h-4 text-rose-300" aria-hidden="true" />
                <span>Open YouTube Home</span>
              </button>
            </div>

            <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-3.5 space-y-1.5 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Visual-Fallback Guidance (OS-Restricted Controls)</span>
              </div>
              <p className="text-xs text-amber-100/90 leading-relaxed break-words">
                Android OS restricts third-party apps from directly clicking <strong>Skip Ad</strong>, scrubbing the <strong>seek bar</strong>, changing <strong>playback speed</strong>, or toggling <strong>fullscreen/PiP</strong>. Enable Screen Coach in <strong>Screencasting Guide</strong> whenever you want visual highlight guidance inside YouTube.
              </p>
            </div>
          </section>
        )}

        {/* TAB 3: PLAYLISTS */}
        {activeTab === 'playlists' && (
          <section
            data-testid="yt-panel-playlists"
            className="glass-panel rounded-xl p-4 sm:p-5 space-y-4 w-full max-w-full min-w-0 overflow-x-hidden"
          >
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Saved Playlist Shortcuts</h2>
              <p className="text-xs text-slate-400">
                Stored locally in <span className="font-mono text-slate-300">localStorage</span>. Tap any shortcut to search and play.
              </p>
            </div>

            <form
              onSubmit={handleAddPlaylist}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 min-w-0"
            >
              <input
                type="text"
                value={newPlaylistTitle}
                onChange={(e) => setNewPlaylistTitle(e.target.value)}
                placeholder="Shortcut name (e.g., Study Mix)"
                className="sm:col-span-5 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-950/90 border border-slate-700 rounded-lg focus:outline-none focus:border-rose-400"
              />
              <input
                type="text"
                value={newPlaylistQuery}
                onChange={(e) => setNewPlaylistQuery(e.target.value)}
                placeholder="Search query (optional)"
                className="sm:col-span-5 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-950/90 border border-slate-700 rounded-lg focus:outline-none focus:border-rose-400"
              />
              <button
                type="submit"
                disabled={!newPlaylistTitle.trim()}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold text-white bg-rose-500 hover:bg-rose-400 disabled:bg-slate-800 disabled:text-slate-500 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add</span>
              </button>
            </form>

            {playlists.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                No saved playlist shortcuts yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800/80">
                {playlists.map((pl) => (
                  <li
                    key={pl.id}
                    className="py-2.5 flex items-center justify-between gap-2 min-w-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('search');
                        setSearchInput(pl.query);
                        runYouTubeCommand(`open playlist ${pl.query}`, {
                          openBrowserPreview: true,
                        });
                      }}
                      className="text-left min-w-0 flex-1 group cursor-pointer"
                    >
                      <p className="text-sm font-semibold text-slate-100 group-hover:text-rose-300 truncate">
                        {pl.title}
                      </p>
                      <p className="text-xs text-slate-400 truncate">{pl.query}</p>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('search');
                          setSearchInput(pl.query);
                          runYouTubeCommand(`open playlist ${pl.query}`, {
                            openBrowserPreview: true,
                          });
                        }}
                        aria-label={`Play playlist ${pl.title}`}
                        className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPlaylists((prev) => prev.filter((item) => item.id !== pl.id))
                        }
                        aria-label={`Remove playlist ${pl.title}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {/* Fixed/Sticky Bottom "Ask JARVIS" Bar scoped to com.google.android.youtube */}
      <AskJarvisBar
        appLabel="YouTube"
        testIdPrefix="yt"
        value={askInput}
        onChangeValue={setAskInput}
        onSubmit={(cmd) => {
          setAskInput('');
          runYouTubeCommand(cmd, { openBrowserPreview: true });
        }}
        executionMode={executionMode}
        liveBridgeAvailable={liveBridgeAvailable}
        onToggleMode={() =>
          setExecutionMode((m) => (m === 'DRY_RUN' ? 'LIVE' : 'DRY_RUN'))
        }
        feedback={feedback}
        onDismissFeedback={() => setFeedback(null)}
        placeholder='Ask JARVIS: "play lo-fi", "pause video", "mute"…'
      />
    </div>
  );
}
