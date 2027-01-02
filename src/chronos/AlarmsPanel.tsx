import { useState } from 'react';
import { Bell, Plus, Trash2, Volume2 } from 'lucide-react';
import { formatAlarmClockLabel } from './chronosLogic';
import { soundEngine } from './soundEngine';
import {
  ALARM_TONES,
  DAY_LABELS,
  type AlarmToneId,
  type ChronosAlarm,
  type SuiteThemeDef,
} from './types';

interface AlarmsPanelProps {
  theme: SuiteThemeDef;
  use24Hour: boolean;
  /** ringtone + volume/ramp/Hz/vibration controls, rendered by the suite */
  audioSlot?: React.ReactNode;
  /** tone the suite's audio controls currently have selected for alarms */
  activeToneId?: AlarmToneId;
  alarms: ChronosAlarm[];
  onCreateAlarm: (alarm: Omit<ChronosAlarm, 'id'>) => void;
  onToggleAlarm: (id: string) => void;
  onDeleteAlarm: (id: string) => void;
  onTestAlarm: (alarm: ChronosAlarm) => void;
}

export function AlarmsPanel({
  theme,
  use24Hour,
  audioSlot,
  activeToneId,
  alarms,
  onCreateAlarm,
  onToggleAlarm,
  onDeleteAlarm,
  onTestAlarm,
}: AlarmsPanelProps) {
  const [timeVal, setTimeVal] = useState('07:30');
  const [label, setLabel] = useState('Morning Briefing');
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [tone, setTone] = useState<AlarmToneId>('chime');

  const toggleDay = (dayIdx: number) => {
    soundEngine.playClick();
    setDays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx],
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [hRaw, mRaw] = timeVal.split(':');
    const hour = Math.min(23, Math.max(0, Number.parseInt(hRaw || '7', 10) || 0));
    const minute = Math.min(59, Math.max(0, Number.parseInt(mRaw || '0', 10) || 0));
    soundEngine.playToggle(true);
    onCreateAlarm({
      hour,
      minute,
      label: label.trim() || 'Alarm',
      days,
      tone: activeToneId ?? tone,
      enabled: true,
    });
    setLabel('');
  };

  return (
    <div className="cq-panel-enter grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Alarm Creator */}
      <form onSubmit={handleSubmit} className="lg:col-span-5 cq-glass-accent rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4" style={{ color: theme.hex }} aria-hidden="true" />
          <h3 className="text-base font-semibold text-slate-100">Create Alarm</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1.5">
            <span className="text-xs text-slate-400">Time</span>
            <input
              type="time"
              value={timeVal}
              onChange={(e) => setTimeVal(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950/75 border border-slate-700/70 font-mono tabular-nums text-base text-slate-100 focus:outline-none focus:border-cyan-400/70"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs text-slate-400">Label</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Alarm label"
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950/75 border border-slate-700/70 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs text-slate-400">Repeat Days</span>
          <div className="flex flex-wrap gap-1.5">
            {DAY_LABELS.map((d) => {
              const active = days.includes(d.dayIndex);
              return (
                <button
                  key={d.short}
                  type="button"
                  onClick={() => toggleDay(d.dayIndex)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
                    active ? 'text-slate-950 font-semibold' : 'bg-slate-900/80 text-slate-300 border border-slate-700/70 hover:text-white'
                  }`}
                  style={active ? { background: theme.hex } : undefined}
                >
                  {d.short}
                </button>
              );
            })}
          </div>
        </div>

        {audioSlot ?? (
          <div className="space-y-1.5">
            <span className="text-xs text-slate-400">Alert Tone</span>
            <div className="grid grid-cols-3 gap-2">
              {ALARM_TONES.slice(0, 3).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTone(t.id);
                    soundEngine.playAlarmBurst(t.id);
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-medium cursor-pointer transition-all border ${
                    tone === t.id ? 'text-slate-950 font-semibold' : 'bg-slate-900/70 text-slate-200 border-slate-800 hover:border-slate-600'
                  }`}
                  style={tone === t.id ? { background: theme.hex, borderColor: theme.hex } : undefined}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          type="submit"
          data-testid="alarm-create-btn"
          className="cq-accent-btn w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Add Alarm</span>
        </button>
      </form>

      {/* Active Alarms List */}
      <div className="lg:col-span-7 cq-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Active Alarms</h3>
            <p className="text-xs text-slate-400">
              {alarms.filter((a) => a.enabled).length} of {alarms.length} armed
            </p>
          </div>
        </div>

        {alarms.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            No alarms saved yet. Use the creator to arm your first alert.
          </div>
        ) : (
          <div className="space-y-3">
            {alarms.map((alarm) => {
              const formatted = formatAlarmClockLabel(alarm.hour, alarm.minute, use24Hour);
              const dayText =
                alarm.days.length === 7
                  ? 'Every day'
                  : alarm.days.length === 0
                    ? 'Once'
                    : DAY_LABELS.filter((d) => alarm.days.includes(d.dayIndex))
                        .map((d) => d.short)
                        .join(', ');
              return (
                <div
                  key={alarm.id}
                  data-testid={`alarm-row-${alarm.id}`}
                  className={`rounded-2xl p-4 border transition-all flex flex-wrap items-center justify-between gap-4 ${
                    alarm.enabled
                      ? 'bg-slate-900/70 border-slate-700/80'
                      : 'bg-slate-950/50 border-slate-800/70 opacity-65'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                      <span className="text-2xl sm:text-3xl font-bold text-slate-100">
                        {formatted.time}
                      </span>
                      {formatted.suffix && (
                        <span className="text-xs font-semibold" style={{ color: theme.hex }}>
                          {formatted.suffix}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 mt-0.5 truncate">{alarm.label}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {dayText} · Tone: {alarm.tone.charAt(0).toUpperCase() + alarm.tone.slice(1)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      data-testid={`alarm-test-${alarm.id}`}
                      onClick={() => onTestAlarm(alarm)}
                      className="cq-glass inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Test Alert</span>
                    </button>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={alarm.enabled}
                      aria-label={`Toggle alarm ${alarm.label}`}
                      onClick={() => {
                        soundEngine.playToggle(!alarm.enabled);
                        onToggleAlarm(alarm.id);
                      }}
                      className="relative w-11 h-6 rounded-full transition-colors cursor-pointer"
                      style={{
                        background: alarm.enabled ? `rgba(${theme.rgb}, 0.85)` : 'rgba(51, 65, 85, 0.9)',
                        boxShadow: alarm.enabled ? `0 0 14px rgba(${theme.rgb}, 0.45)` : undefined,
                      }}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white shadow transition-transform duration-150 ${
                          alarm.enabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        onDeleteAlarm(alarm.id);
                      }}
                      aria-label={`Delete alarm ${alarm.label}`}
                      className="p-2 text-slate-500 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
