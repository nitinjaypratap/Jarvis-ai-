import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bluetooth,
  Calendar,
  Camera,
  Check,
  Eye,
  EyeOff,
  Flashlight,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Mail,
  MapPin,
  MessageCircle,
  Music,
  Palette,
  Phone,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wifi,
  Zap,
} from 'lucide-react';
import type {
  GreetingLanguage,
  GreetingStyle,
  GreetingTimeSlot,
  HomeQuickAction,
  HomeStudioConfig,
  QuickActionIconId,
  QuickActionType,
  WallpaperMode,
  WidgetSize,
} from '../utils/homeStudio';
import {
  DEFAULT_HOME_STUDIO_CONFIG,
  DEFAULT_QUICK_ACTIONS,
  DEFAULT_WIDGETS,
  HOME_THEMES,
  WALLPAPER_ASSETS,
  WALLPAPER_GRADIENTS,
  isValidCustomWallpaperUrl,
  reorderList,
} from '../utils/homeStudio';
import { SmartJarvisOrb } from './SmartJarvisOrb';
import { VoiceDictationButton } from './VoiceDictationButton';

interface HomeStudioViewProps {
  config: HomeStudioConfig;
  onUpdateConfig: (next: HomeStudioConfig) => void;
  onBackToHome: () => void;
  onOpenVoiceStudio: () => void;
}

type StudioSectionId =
  | 'themes'
  | 'appearance'
  | 'greeting'
  | 'wallpapers'
  | 'widgets'
  | 'quick_actions'
  | 'orb'
  | 'animations'
  | 'layout';

const STUDIO_SECTIONS: Array<{ id: StudioSectionId; label: string; icon: typeof Palette }> = [
  { id: 'themes', label: 'Themes', icon: Palette },
  { id: 'appearance', label: 'Appearance', icon: Sliders },
  { id: 'greeting', label: 'Greeting', icon: Type },
  { id: 'wallpapers', label: 'Wallpapers', icon: ImageIcon },
  { id: 'widgets', label: 'Widgets', icon: Layers },
  { id: 'quick_actions', label: 'Quick Actions', icon: LayoutGrid },
  { id: 'orb', label: 'Orb Style', icon: Sparkles },
  { id: 'animations', label: 'Animations', icon: Zap },
  { id: 'layout', label: 'Layout', icon: Settings },
];

export const QUICK_ACTION_ICONS: Record<QuickActionIconId, typeof Flashlight> = {
  flashlight: Flashlight,
  wifi: Wifi,
  bluetooth: Bluetooth,
  whatsapp: MessageCircle,
  music: Music,
  camera: Camera,
  phone: Phone,
  map: MapPin,
  calendar: Calendar,
  mail: Mail,
  globe: Globe,
  youtube: Play,
  settings: Settings,
  sparkles: Sparkles,
};

const ICON_OPTIONS = Object.keys(QUICK_ACTION_ICONS) as QuickActionIconId[];

export function HomeStudioView({
  config,
  onUpdateConfig,
  onBackToHome,
  onOpenVoiceStudio,
}: HomeStudioViewProps) {
  const [section, setSection] = useState<StudioSectionId>('themes');
  const [notice, setNotice] = useState<string | null>(null);

  // Custom wallpaper URL state
  const [wallpaperUrlDraft, setWallpaperUrlDraft] = useState(config.customWallpaperUrl);
  const wallpaperUrlRef = useRef<HTMLInputElement | null>(null);

  // Greeting refs for dictation
  const nameRef = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);

  // Quick Action add/edit state
  const [newActionLabel, setNewActionLabel] = useState('');
  const [newActionIcon, setNewActionIcon] = useState<QuickActionIconId>('globe');
  const [newActionType, setNewActionType] = useState<QuickActionType>('url');
  const [newActionTarget, setNewActionTarget] = useState('https://');
  const newLabelRef = useRef<HTMLInputElement | null>(null);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);

  const update = (patch: Partial<HomeStudioConfig>) => {
    onUpdateConfig({ ...config, ...patch });
  };

  const handleUploadWallpaper = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2_500_000) {
      setNotice('Image exceeds 2.5 MB local storage limit. Choose a smaller optimized image.');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result || '');
      if (isValidCustomWallpaperUrl(dataUrl)) {
        update({ wallpaperMode: 'custom', customWallpaperUrl: dataUrl });
        setWallpaperUrlDraft(dataUrl);
        setNotice('Custom wallpaper saved locally.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleApplyWallpaperUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidCustomWallpaperUrl(wallpaperUrlDraft)) {
      setNotice('Enter a valid https:// image URL or upload a local file.');
      return;
    }
    update({ wallpaperMode: 'custom', customWallpaperUrl: wallpaperUrlDraft.trim() });
    setNotice('Wallpaper URL applied.');
  };

  const handleAddQuickAction = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newActionLabel.trim();
    if (!label) {
      setNotice('Shortcut label is required.');
      return;
    }
    const next: HomeQuickAction = {
      id: `qa_${Date.now()}`,
      label,
      icon: newActionIcon,
      actionType: newActionType,
      target: newActionTarget.trim() || undefined,
    };
    update({ quickActions: [...config.quickActions, next] });
    setNewActionLabel('');
    setNewActionTarget('https://');
    setNotice(`Added "${label}" quick action.`);
  };

  const handleMoveWidget = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= config.widgets.length) return;
    const reordered = reorderList(config.widgets, idx, target).map((w, i) => ({
      ...w,
      order: i,
    }));
    update({ widgets: reordered });
  };

  const handleResetAll = () => {
    onUpdateConfig(DEFAULT_HOME_STUDIO_CONFIG);
    setWallpaperUrlDraft('');
    setNotice('Home Studio reset to default V3 settings.');
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Home
          </button>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
            JARVIS Home Studio
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Customize themes, greeting, cinematic wallpapers, widgets, quick actions, and orb behavior.
          </p>
        </div>

        <button
          type="button"
          onClick={handleResetAll}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Reset All
        </button>
      </div>

      {notice && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-xl bg-sky-500/15 border border-sky-400/35 text-xs text-sky-200 flex items-center justify-between gap-2"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-sky-300 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 9-Section Navigation Bar */}
      <nav
        aria-label="Home Studio sections"
        className="flex items-center gap-1.5 overflow-x-auto pb-1"
      >
        {STUDIO_SECTIONS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer transition-colors min-h-[40px] ${
                active
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                  : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-600'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Active Section Card */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
        {section === 'themes' && (
          <div className="space-y-4">
            <h2 className="text-base font-semibold text-slate-100">Themes</h2>
            <p className="text-xs text-slate-400">
              Select a theme for instant live preview across the Home dashboard.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {HOME_THEMES.map((theme) => {
                const selected = config.themeId === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    data-testid={`studio-theme-${theme.id}`}
                    onClick={() => {
                      update({ themeId: theme.id });
                      setNotice(`Applied "${theme.name}" theme.`);
                    }}
                    className={`p-4 rounded-xl border text-left space-y-3 cursor-pointer transition-all ${
                      selected
                        ? 'border-sky-400 bg-sky-500/12'
                        : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100">{theme.name}</span>
                      {selected && <Check className="w-4 h-4 text-sky-300" aria-hidden="true" />}
                    </div>
                    <div className="flex items-center gap-2">
                      {theme.previewSwatches.map((hex, i) => (
                        <span
                          key={i}
                          className="h-6 flex-1 rounded-md border border-white/10"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{theme.description}</p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {section === 'appearance' && (
          <div className="space-y-5 max-w-xl">
            <h2 className="text-base font-semibold text-slate-100">Appearance</h2>
            <label className="block space-y-2 text-xs text-slate-300">
              <span className="flex justify-between">
                <span>Readability Overlay Darkness</span>
                <span className="font-mono tabular-nums text-sky-300">
                  {Math.round(config.overlayOpacity * 100)}%
                </span>
              </span>
              <input
                type="range"
                min={0.3}
                max={0.92}
                step={0.02}
                value={config.overlayOpacity}
                onChange={(e) => update({ overlayOpacity: Number(e.target.value) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-2 text-xs text-slate-300">
              <span className="flex justify-between">
                <span>Background Blur</span>
                <span className="font-mono tabular-nums text-sky-300">
                  {config.wallpaperBlur}px
                </span>
              </span>
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={config.wallpaperBlur}
                onChange={(e) => update({ wallpaperBlur: Number(e.target.value) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-2 text-xs text-slate-300">
              <span className="flex justify-between">
                <span>Background Brightness</span>
                <span className="font-mono tabular-nums text-sky-300">
                  {Math.round(config.wallpaperBrightness * 100)}%
                </span>
              </span>
              <input
                type="range"
                min={0.25}
                max={1.2}
                step={0.05}
                value={config.wallpaperBrightness}
                onChange={(e) => update({ wallpaperBrightness: Number(e.target.value) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </label>
          </div>
        )}

        {section === 'greeting' && (
          <div className="space-y-4 max-w-xl">
            <h2 className="text-base font-semibold text-slate-100">Greeting</h2>
            <div className="space-y-1.5">
              <label htmlFor="studio-display-name" className="text-xs font-medium text-slate-300">
                Display Name
              </label>
              <div className="flex items-center gap-2">
                <input
                  ref={nameRef}
                  id="studio-display-name"
                  type="text"
                  value={config.displayName}
                  onChange={(e) => update({ displayName: e.target.value })}
                  className="flex-1 min-w-0 px-3 py-2.5 text-sm text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                />
                <VoiceDictationButton
                  value={config.displayName}
                  onChangeValue={(v) => update({ displayName: v })}
                  inputRef={nameRef}
                  size="xs"
                  label="Dictate display name"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="studio-preferred-title" className="text-xs font-medium text-slate-300">
                Preferred Title
              </label>
              <div className="flex items-center gap-2">
                <input
                  ref={titleRef}
                  id="studio-preferred-title"
                  type="text"
                  value={config.preferredTitle}
                  onChange={(e) => update({ preferredTitle: e.target.value })}
                  placeholder="Boss, Commander, Sir…"
                  className="flex-1 min-w-0 px-3 py-2.5 text-sm text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                />
                <VoiceDictationButton
                  value={config.preferredTitle}
                  onChangeValue={(v) => update({ preferredTitle: v })}
                  inputRef={titleRef}
                  size="xs"
                  label="Dictate preferred title"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="studio-greeting-lang" className="text-xs font-medium text-slate-300">
                  Greeting Language
                </label>
                <select
                  id="studio-greeting-lang"
                  value={config.greetingLanguage}
                  onChange={(e) => update({ greetingLanguage: e.target.value as GreetingLanguage })}
                  className="w-full px-3 py-2.5 text-sm text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                >
                  <option value="en">English</option>
                  <option value="hinglish">Hinglish</option>
                  <option value="hi">Hindi</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="studio-greeting-style" className="text-xs font-medium text-slate-300">
                  Greeting Style
                </label>
                <select
                  id="studio-greeting-style"
                  value={config.greetingStyle}
                  onChange={(e) => update({ greetingStyle: e.target.value as GreetingStyle })}
                  className="w-full px-3 py-2.5 text-sm text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                >
                  <option value="executive">Executive</option>
                  <option value="friendly">Friendly</option>
                  <option value="minimal">Minimal</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-3 pt-2">
              <label className="flex items-center justify-between gap-4 text-xs text-slate-200 cursor-pointer">
                <span>Show Live Local Time & Date</span>
                <input
                  type="checkbox"
                  checked={config.showGreetingTime}
                  onChange={(e) => update({ showGreetingTime: e.target.checked })}
                  className="accent-sky-400 w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between gap-4 text-xs text-slate-200 cursor-pointer">
                <span>Speak Greeting on Home Load</span>
                <input
                  type="checkbox"
                  checked={config.speakGreetingOnOpen}
                  onChange={(e) => update({ speakGreetingOnOpen: e.target.checked })}
                  className="accent-sky-400 w-4 h-4"
                />
              </label>
              <button
                type="button"
                onClick={onOpenVoiceStudio}
                className="self-start text-xs font-medium text-sky-300 hover:text-sky-200 underline underline-offset-4 cursor-pointer"
              >
                Configure Greeting Voice in Voice Studio
              </button>
            </div>
          </div>
        )}

        {section === 'wallpapers' && (
          <div className="space-y-5">
            <h2 className="text-base font-semibold text-slate-100">Wallpapers</h2>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'auto', label: 'Automatic (Time of Day)' },
                  { id: 'static', label: 'Static Scene' },
                  { id: 'gradient', label: 'Gradient Background' },
                  { id: 'custom', label: 'Custom Wallpaper' },
                ] as Array<{ id: WallpaperMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => update({ wallpaperMode: m.id })}
                  className={`px-3.5 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                    config.wallpaperMode === m.id
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                      : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {(['morning', 'afternoon', 'evening', 'night'] as GreetingTimeSlot[]).map((slot) => {
                const selected = config.wallpaperMode === 'static' && config.staticTimeSlot === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => update({ wallpaperMode: 'static', staticTimeSlot: slot })}
                    className={`relative overflow-hidden rounded-xl border text-left cursor-pointer group ${
                      selected ? 'border-sky-400' : 'border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div
                      className="aspect-video w-full relative"
                      style={{ background: WALLPAPER_GRADIENTS[slot] }}
                    >
                      <img
                        src={WALLPAPER_ASSETS[slot]}
                        alt={`${slot} cinematic wallpaper`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                      <span className="absolute bottom-2 left-2.5 text-xs font-semibold capitalize text-white">
                        {slot}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-800/80 max-w-xl">
              <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-100 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                Upload Local Image
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUploadWallpaper}
                  className="sr-only"
                />
              </label>

              <form onSubmit={handleApplyWallpaperUrl} className="flex items-center gap-2">
                <input
                  ref={wallpaperUrlRef}
                  type="url"
                  value={wallpaperUrlDraft}
                  onChange={(e) => setWallpaperUrlDraft(e.target.value)}
                  placeholder="https://example.com/wallpaper.jpg"
                  className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                />
                <VoiceDictationButton
                  value={wallpaperUrlDraft}
                  onChangeValue={setWallpaperUrlDraft}
                  inputRef={wallpaperUrlRef}
                  size="xs"
                  label="Dictate wallpaper URL"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                >
                  Apply
                </button>
              </form>
            </div>
          </div>
        )}

        {section === 'widgets' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-100">Widgets</h2>
              <button
                type="button"
                onClick={() => update({ widgets: DEFAULT_WIDGETS })}
                className="text-xs font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                Reset Layout
              </button>
            </div>
            <div className="divide-y divide-slate-800/80">
              {config.widgets.map((widget, idx) => (
                <div
                  key={widget.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() =>
                        update({
                          widgets: config.widgets.map((w) =>
                            w.id === widget.id ? { ...w, visible: !w.visible } : w,
                          ),
                        })
                      }
                      aria-label={`${widget.visible ? 'Hide' : 'Show'} ${widget.label}`}
                      className={`p-2 rounded-lg border cursor-pointer ${
                        widget.visible
                          ? 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                          : 'bg-slate-950 border-slate-800 text-slate-500'
                      }`}
                    >
                      {widget.visible ? (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                    <span className="text-sm font-medium text-slate-100">{widget.label}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`${widget.label} size`}
                      value={widget.size}
                      onChange={(e) =>
                        update({
                          widgets: config.widgets.map((w) =>
                            w.id === widget.id
                              ? { ...w, size: e.target.value as WidgetSize }
                              : w,
                          ),
                        })
                      }
                      className="px-2.5 py-1.5 text-xs text-slate-200 bg-slate-950 border border-slate-700 rounded-lg"
                    >
                      <option value="compact">Compact</option>
                      <option value="standard">Standard</option>
                      <option value="wide">Wide</option>
                    </select>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveWidget(idx, -1)}
                      aria-label={`Move ${widget.label} up`}
                      className="p-1.5 text-slate-300 disabled:text-slate-600 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === config.widgets.length - 1}
                      onClick={() => handleMoveWidget(idx, 1)}
                      aria-label={`Move ${widget.label} down`}
                      className="p-1.5 text-slate-300 disabled:text-slate-600 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'quick_actions' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-100">Quick Actions</h2>
              <button
                type="button"
                onClick={() => update({ quickActions: DEFAULT_QUICK_ACTIONS })}
                className="text-xs font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                Reset Defaults
              </button>
            </div>

            <div className="divide-y divide-slate-800/80">
              {config.quickActions.map((action, idx) => {
                const Icon = QUICK_ACTION_ICONS[action.icon] ?? Globe;
                const isEditing = editingActionId === action.id;
                return (
                  <div key={action.id} className="py-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="p-2 rounded-lg bg-slate-900 border border-slate-700 text-sky-300">
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <span className="text-sm font-medium text-slate-100 truncate">
                          {action.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingActionId(isEditing ? null : action.id)}
                          className="px-2.5 py-1.5 text-xs text-slate-300 bg-slate-950 border border-slate-800 hover:border-slate-600 rounded-lg cursor-pointer"
                        >
                          {isEditing ? 'Done' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() =>
                            update({ quickActions: reorderList(config.quickActions, idx, idx - 1) })
                          }
                          aria-label={`Move ${action.label} up`}
                          className="p-1.5 text-slate-300 disabled:text-slate-600 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === config.quickActions.length - 1}
                          onClick={() =>
                            update({ quickActions: reorderList(config.quickActions, idx, idx + 1) })
                          }
                          aria-label={`Move ${action.label} down`}
                          className="p-1.5 text-slate-300 disabled:text-slate-600 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            update({
                              quickActions: config.quickActions.filter((a) => a.id !== action.id),
                            })
                          }
                          aria-label={`Remove ${action.label}`}
                          className="p-1.5 text-slate-400 hover:text-rose-300 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                        <input
                          type="text"
                          value={action.label}
                          onChange={(e) =>
                            update({
                              quickActions: config.quickActions.map((a) =>
                                a.id === action.id ? { ...a, label: e.target.value } : a,
                              ),
                            })
                          }
                          aria-label="Edit shortcut label"
                          className="px-3 py-1.5 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                        />
                        <select
                          aria-label="Change shortcut icon"
                          value={action.icon}
                          onChange={(e) =>
                            update({
                              quickActions: config.quickActions.map((a) =>
                                a.id === action.id
                                  ? { ...a, icon: e.target.value as QuickActionIconId }
                                  : a,
                              ),
                            })
                          }
                          className="px-3 py-1.5 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                        >
                          {ICON_OPTIONS.map((ic) => (
                            <option key={ic} value={ic}>
                              {ic}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={action.target || ''}
                          placeholder="Optional URL or tab"
                          onChange={(e) =>
                            update({
                              quickActions: config.quickActions.map((a) =>
                                a.id === action.id ? { ...a, target: e.target.value } : a,
                              ),
                            })
                          }
                          className="px-3 py-1.5 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleAddQuickAction}
              className="pt-4 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-4 gap-2"
            >
              <div className="flex items-center gap-1.5">
                <input
                  ref={newLabelRef}
                  type="text"
                  value={newActionLabel}
                  onChange={(e) => setNewActionLabel(e.target.value)}
                  placeholder="Shortcut name"
                  className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                />
                <VoiceDictationButton
                  value={newActionLabel}
                  onChangeValue={setNewActionLabel}
                  inputRef={newLabelRef}
                  size="xs"
                  label="Dictate shortcut name"
                />
              </div>
              <select
                aria-label="New shortcut icon"
                value={newActionIcon}
                onChange={(e) => setNewActionIcon(e.target.value as QuickActionIconId)}
                className="px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
              >
                {ICON_OPTIONS.map((ic) => (
                  <option key={ic} value={ic}>
                    {ic}
                  </option>
                ))}
              </select>
              <select
                aria-label="New shortcut action type"
                value={newActionType}
                onChange={(e) => setNewActionType(e.target.value as QuickActionType)}
                className="px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
              >
                <option value="url">Open URL</option>
                <option value="flashlight">Flashlight</option>
                <option value="wifi">WiFi Panel</option>
                <option value="bluetooth">Bluetooth Panel</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="music">Music</option>
                <option value="camera">Camera</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Shortcut
              </button>
              {newActionType === 'url' && (
                <input
                  type="url"
                  value={newActionTarget}
                  onChange={(e) => setNewActionTarget(e.target.value)}
                  placeholder="https://example.com"
                  className="sm:col-span-4 px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                />
              )}
            </form>
          </div>
        )}

        {section === 'orb' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-slate-100">Orb Style</h2>
              <div className="space-y-2">
                <p className="text-xs text-slate-400">Visual Style</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'arc', label: 'Arc Reactor' },
                      { id: 'pulse', label: 'Pulse Rings' },
                      { id: 'minimal', label: 'Minimal Core' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => update({ orbStyle: s.id })}
                      className={`px-3.5 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                        config.orbStyle === s.id
                          ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                          : 'bg-slate-950 text-slate-300 border-slate-800'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-xs text-slate-400">Orb Size</p>
                <div className="flex flex-wrap gap-2">
                  {(['compact', 'standard', 'large'] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => update({ orbSize: sz })}
                      className={`px-3.5 py-2 text-xs font-medium rounded-lg border capitalize cursor-pointer ${
                        config.orbSize === sz
                          ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                          : 'bg-slate-950 text-slate-300 border-slate-800'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-6 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-center">
              <SmartJarvisOrb
                orbState="idle"
                phaseLabel="Idle"
                orbStyle={config.orbStyle}
                orbSize={config.orbSize}
                animationsEnabled={config.animationsEnabled}
                onTap={() => setNotice('Tap gesture triggers voice listening on Home.')}
                onDoubleTap={() => setNotice('Double tap gesture stops speaking on Home.')}
                onLongPress={onOpenVoiceStudio}
              />
            </div>
          </div>
        )}

        {section === 'animations' && (
          <div className="space-y-4 max-w-xl">
            <h2 className="text-base font-semibold text-slate-100">Animations</h2>
            <label className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-950/70 border border-slate-800 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-slate-100">Enable Orb & Ring Animations</p>
                <p className="text-xs text-slate-400">
                  Turn off for maximum battery efficiency. System reduced-motion is always respected.
                </p>
              </div>
              <input
                type="checkbox"
                checked={config.animationsEnabled}
                onChange={(e) => update({ animationsEnabled: e.target.checked })}
                className="accent-sky-400 w-4 h-4 shrink-0"
              />
            </label>
          </div>
        )}

        {section === 'layout' && (
          <div className="space-y-4 max-w-xl">
            <h2 className="text-base font-semibold text-slate-100">Layout</h2>
            <div className="flex gap-2">
              {(['comfortable', 'compact'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => update({ density: d })}
                  className={`px-4 py-2 text-xs font-medium rounded-lg border capitalize cursor-pointer ${
                    config.density === d
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                      : 'bg-slate-950 text-slate-300 border-slate-800'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>

            <label className="flex items-center justify-between gap-4 text-xs text-slate-200 cursor-pointer pt-2">
              <span>Show Daily Quote Card</span>
              <input
                type="checkbox"
                checked={config.showQuote}
                onChange={(e) => update({ showQuote: e.target.checked })}
                className="accent-sky-400 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between gap-4 text-xs text-slate-200 cursor-pointer">
              <span>Show Smart Recommendations</span>
              <input
                type="checkbox"
                checked={config.showSmartRecommendations}
                onChange={(e) => update({ showSmartRecommendations: e.target.checked })}
                className="accent-sky-400 w-4 h-4"
              />
            </label>
          </div>
        )}
      </section>
    </div>
  );
}
