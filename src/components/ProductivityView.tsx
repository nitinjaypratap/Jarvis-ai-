import { useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  Circle,
  FileText,
  Pause,
  Play,
  Plus,
  Search,
  Sparkles,
  Timer,
  Trash2,
} from 'lucide-react';
import type {
  JarvisAlarm,
  JarvisCalendarEvent,
  JarvisNote,
  JarvisTask,
  JarvisTimer,
  TaskPriority,
} from '../types/jarvis';
import { formatAlarmTime, formatTimerCountdown } from '../utils/jarvisCommands';
import { resolveApiUrl } from '../lib/api';

type ProductivitySubTab = 'tasks' | 'notes' | 'alarms' | 'schedule' | 'summarizer';

interface ProductivityViewProps {
  tasks: JarvisTask[];
  notes: JarvisNote[];
  alarms: JarvisAlarm[];
  timers: JarvisTimer[];
  events: JarvisCalendarEvent[];
  onAddTask: (text: string, priority: TaskPriority, dueLabel: string) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onRequestClearTasks: () => void;
  onAddNote: (title: string, text: string, category: string) => void;
  onDeleteNote: (id: string) => void;
  onAddAlarm: (label: string, hour: number, minute: number, daysLabel: string) => void;
  onToggleAlarm: (id: string) => void;
  onDeleteAlarm: (id: string) => void;
  onAddTimer: (label: string, durationSeconds: number) => void;
  onToggleTimer: (id: string) => void;
  onDeleteTimer: (id: string) => void;
  onAddEvent: (title: string, timeRange: string, dateLabel: string, location: string, notes: string) => void;
  onDeleteEvent: (id: string) => void;
}

export function ProductivityView({
  tasks,
  notes,
  alarms,
  timers,
  events,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onRequestClearTasks,
  onAddNote,
  onDeleteNote,
  onAddAlarm,
  onToggleAlarm,
  onDeleteAlarm,
  onAddTimer,
  onToggleTimer,
  onDeleteTimer,
  onAddEvent,
  onDeleteEvent,
}: ProductivityViewProps) {
  const [subTab, setSubTab] = useState<ProductivitySubTab>('tasks');

  // Task state
  const [taskText, setTaskText] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskDue, setTaskDue] = useState('Today');
  const [taskFilter, setTaskFilter] = useState<'all' | 'pending' | 'completed'>('all');

  // Note state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteCategory, setNoteCategory] = useState('Work');
  const [noteBody, setNoteBody] = useState('');
  const [noteQuery, setNoteQuery] = useState('');

  // Alarm & Timer state
  const [alarmTime, setAlarmTime] = useState('06:00');
  const [alarmLabel, setAlarmLabel] = useState('Morning Alarm');
  const [alarmDays, setAlarmDays] = useState('Daily');
  const [alarmFeedback, setAlarmFeedback] = useState<string | null>(null);
  const [timerMinutes, setTimerMinutes] = useState('5');
  const [timerLabel, setTimerLabel] = useState('Focus Timer');

  // Event state
  const [eventTitle, setEventTitle] = useState('');
  const [eventTimeRange, setEventTimeRange] = useState('4:00 PM – 4:45 PM');
  const [eventDate, setEventDate] = useState('Tomorrow');
  const [eventLocation, setEventLocation] = useState('Online');

  // Summarizer state
  const [summaryMode, setSummaryMode] = useState<'document' | 'email' | 'conversation'>('document');
  const [sourceText, setSourceText] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryResult, setSummaryResult] = useState<{
    summary: string;
    keyPoints: string[];
    suggestedNextStep: string;
  } | null>(null);

  const filteredTasks = tasks.filter((t) => {
    if (taskFilter === 'pending') return !t.completed;
    if (taskFilter === 'completed') return t.completed;
    return true;
  });

  const filteredNotes = notes.filter((n) => {
    const q = noteQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.text.toLowerCase().includes(q) ||
      n.category.toLowerCase().includes(q)
    );
  });

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskText.trim()) return;
    onAddTask(taskText.trim(), taskPriority, taskDue.trim() || 'Today');
    setTaskText('');
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    onAddNote(
      noteTitle.trim() || noteBody.trim().slice(0, 36),
      noteBody.trim(),
      noteCategory.trim() || 'General',
    );
    setNoteTitle('');
    setNoteBody('');
  };

  const handleAlarmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [hStr, mStr] = alarmTime.split(':');
    const hour = Number.parseInt(hStr, 10);
    const minute = Number.parseInt(mStr, 10);
    if (Number.isNaN(hour) || Number.isNaN(minute)) return;
    onAddAlarm(alarmLabel.trim() || 'Alarm', hour, minute, alarmDays);
    setAlarmFeedback(`Alarm scheduled for ${formatAlarmTime(hour, minute)} (${alarmDays}).`);
  };

  const handleTimerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number.parseInt(timerMinutes, 10);
    if (Number.isNaN(mins) || mins <= 0) return;
    onAddTimer(timerLabel.trim() || `${mins} min Timer`, mins * 60);
  };

  const handleEventSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim()) return;
    onAddEvent(
      eventTitle.trim(),
      eventTimeRange.trim() || 'TBD',
      eventDate.trim() || 'Today',
      eventLocation.trim() || 'Workspace',
      '',
    );
    setEventTitle('');
  };

  const handleSummarize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceText.trim()) return;
    setSummarizing(true);
    setSummaryError(null);
    try {
      const res = await fetch(resolveApiUrl('/api/jarvis/summarize'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: sourceText.trim(), mode: summaryMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to summarize text.');
      }
      setSummaryResult(data);
    } catch (err: unknown) {
      setSummaryError(err instanceof Error ? err.message : 'Summarization failed.');
    } finally {
      setSummarizing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Productivity Suite</h1>
          <p className="text-sm text-slate-600">
            Manage tasks, notes, alarms, calendar events, and document summaries.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Productivity sections"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
        >
          {(
            [
              { id: 'tasks', label: 'Tasks' },
              { id: 'notes', label: 'Notes' },
              { id: 'alarms', label: 'Alarms & Timers' },
              { id: 'schedule', label: 'Schedule' },
              { id: 'summarizer', label: 'Summarizer' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={subTab === tab.id}
              onClick={() => setSubTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* TASKS TAB */}
      {subTab === 'tasks' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <form onSubmit={handleTaskSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6">
              <label htmlFor="new-task-text" className="sr-only">
                New task description
              </label>
              <input
                id="new-task-text"
                type="text"
                value={taskText}
                onChange={(e) => setTaskText(e.target.value)}
                placeholder="Add a task (e.g., Prepare sprint review slides)..."
                className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="new-task-priority" className="sr-only">
                Priority
              </label>
              <select
                id="new-task-priority"
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              >
                <option value="high">High priority</option>
                <option value="medium">Medium priority</option>
                <option value="low">Low priority</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="new-task-due" className="sr-only">
                Due time
              </label>
              <input
                id="new-task-due"
                type="text"
                value={taskDue}
                onChange={(e) => setTaskDue(e.target.value)}
                placeholder="Due label"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={!taskText.trim()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add Task
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'pending', 'completed'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTaskFilter(f)}
                  className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                    taskFilter === f
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {tasks.length > 0 && (
              <button
                type="button"
                onClick={onRequestClearTasks}
                className="text-xs font-medium text-red-700 hover:text-red-800 cursor-pointer"
              >
                Clear All Tasks
              </button>
            )}
          </div>

          {filteredTasks.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No tasks match this view. Add a task above or ask JARVIS in the Command Center.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filteredTasks.map((task) => (
                <li
                  key={task.id}
                  className="py-3 flex items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => onToggleTask(task.id)}
                      aria-label={
                        task.completed
                          ? `Mark task "${task.text}" pending`
                          : `Complete task "${task.text}"`
                      }
                      className="mt-0.5 text-slate-400 hover:text-sky-700 transition-colors cursor-pointer shrink-0"
                    >
                      {task.completed ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Circle className="w-5 h-5" aria-hidden="true" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          task.completed
                            ? 'line-through text-slate-400'
                            : 'text-slate-900'
                        }`}
                      >
                        {task.text}
                      </p>
                      <p className="text-xs text-slate-500">
                        <span className="capitalize">{task.priority} priority</span>
                        <span aria-hidden="true"> · </span>
                        <span className="tabular-nums">{task.dueLabel}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{task.completed ? 'Completed' : 'Pending'}</span>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteTask(task.id)}
                    aria-label={`Delete task "${task.text}"`}
                    className="p-1.5 text-slate-400 hover:text-red-600 transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* NOTES TAB */}
      {subTab === 'notes' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <form onSubmit={handleNoteSubmit} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <label htmlFor="note-title" className="sr-only">
                  Note title
                </label>
                <input
                  id="note-title"
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note title"
                  className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
              <div>
                <label htmlFor="note-category" className="sr-only">
                  Note category
                </label>
                <input
                  id="note-category"
                  type="text"
                  value={noteCategory}
                  onChange={(e) => setNoteCategory(e.target.value)}
                  placeholder="Category (e.g., Work)"
                  className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
            </div>
            <div>
              <label htmlFor="note-body" className="sr-only">
                Note details
              </label>
              <textarea
                id="note-body"
                rows={3}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Write down ideas, snippets, or reminders..."
                className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="relative flex-1 max-w-xs">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <label htmlFor="note-search" className="sr-only">
                  Search notes
                </label>
                <input
                  id="note-search"
                  type="search"
                  value={noteQuery}
                  onChange={(e) => setNoteQuery(e.target.value)}
                  placeholder="Filter notes..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
              <button
                type="submit"
                disabled={!noteBody.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Save Note
              </button>
            </div>
          </form>

          {filteredNotes.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No saved notes found.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {filteredNotes.map((note) => (
                <article
                  key={note.id}
                  className="py-4 flex items-start justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span>{note.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {new Date(note.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {note.title}
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-wrap">
                      {note.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteNote(note.id)}
                    aria-label={`Delete note "${note.title}"`}
                    className="p-1.5 text-slate-400 hover:text-red-600 transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ALARMS TAB */}
      {subTab === 'alarms' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <form onSubmit={handleAlarmSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-3">
              <label htmlFor="alarm-time-input" className="block text-xs font-medium text-slate-600 mb-1">
                Time
              </label>
              <input
                id="alarm-time-input"
                type="time"
                value={alarmTime}
                onChange={(e) => setAlarmTime(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div className="md:col-span-4">
              <label htmlFor="alarm-label-input" className="block text-xs font-medium text-slate-600 mb-1">
                Label
              </label>
              <input
                id="alarm-label-input"
                type="text"
                value={alarmLabel}
                onChange={(e) => setAlarmLabel(e.target.value)}
                placeholder="Morning Briefing"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="alarm-days-select" className="block text-xs font-medium text-slate-600 mb-1">
                Repeat
              </label>
              <select
                id="alarm-days-select"
                value={alarmDays}
                onChange={(e) => setAlarmDays(e.target.value)}
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              >
                <option value="Daily">Daily</option>
                <option value="Weekdays">Weekdays</option>
                <option value="Once">Once</option>
              </select>
            </div>
            <div className="md:col-span-2 flex items-end">
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                Set Alarm
              </button>
            </div>
          </form>

          {alarmFeedback && (
            <p className="text-xs font-medium text-sky-700">{alarmFeedback}</p>
          )}

          {alarms.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No alarms scheduled. Set an alarm above or say &ldquo;Jarvis, set an alarm for 6:00 AM&rdquo;.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {alarms.map((alarm) => (
                <li
                  key={alarm.id}
                  className="py-3.5 flex items-center justify-between gap-4"
                >
                  <div>
                    <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                      {formatAlarmTime(alarm.hour, alarm.minute)}
                    </p>
                    <p className="text-xs text-slate-500">
                      <span>{alarm.label}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{alarm.daysLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{alarm.enabled ? 'Active' : 'Paused'}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={alarm.enabled}
                      aria-label={`Toggle alarm ${alarm.label}`}
                      onClick={() => onToggleAlarm(alarm.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        alarm.enabled
                          ? 'bg-sky-50 text-sky-800 border-sky-200'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      {alarm.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAlarm(alarm.id)}
                      aria-label={`Delete alarm ${alarm.label}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Timer className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">Countdown Timers</h2>
            </div>

            <form onSubmit={handleTimerSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-3">
                <label htmlFor="timer-minutes-input" className="block text-xs font-medium text-slate-600 mb-1">
                  Minutes
                </label>
                <input
                  id="timer-minutes-input"
                  type="number"
                  min={1}
                  max={360}
                  value={timerMinutes}
                  onChange={(e) => setTimerMinutes(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
              <div className="md:col-span-6">
                <label htmlFor="timer-label-input" className="block text-xs font-medium text-slate-600 mb-1">
                  Label
                </label>
                <input
                  id="timer-label-input"
                  type="text"
                  value={timerLabel}
                  onChange={(e) => setTimerLabel(e.target.value)}
                  placeholder="Focus Timer"
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
              <div className="md:col-span-3 flex items-end">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Timer className="w-4 h-4" aria-hidden="true" />
                  Start Timer
                </button>
              </div>
            </form>

            {timers.length === 0 ? (
              <div className="py-6 text-center text-sm text-slate-500">
                No active timers. Start one above or say &ldquo;Jarvis, set a timer for 5 minutes&rdquo;.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {timers.map((timer) => (
                  <li key={timer.id} className="py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                        {formatTimerCountdown(timer.remainingSeconds)}
                      </p>
                      <p className="text-xs text-slate-500">
                        <span>{timer.label}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{timer.completed ? 'Completed' : timer.running ? 'Running' : 'Paused'}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!timer.completed && (
                        <button
                          type="button"
                          onClick={() => onToggleTimer(timer.id)}
                          aria-label={timer.running ? `Pause timer ${timer.label}` : `Resume timer ${timer.label}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                        >
                          {timer.running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          {timer.running ? 'Pause' : 'Resume'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteTimer(timer.id)}
                        aria-label={`Delete timer ${timer.label}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* SCHEDULE TAB */}
      {subTab === 'schedule' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <form onSubmit={handleEventSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-4">
              <label htmlFor="event-title" className="sr-only">
                Event title
              </label>
              <input
                id="event-title"
                type="text"
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="Event title"
                className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="event-time" className="sr-only">
                Time range
              </label>
              <input
                id="event-time"
                type="text"
                value={eventTimeRange}
                onChange={(e) => setEventTimeRange(e.target.value)}
                placeholder="Time range"
                className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="event-date" className="sr-only">
                Date
              </label>
              <input
                id="event-date"
                type="text"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                placeholder="Date"
                className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={!eventTitle.trim()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Calendar className="w-4 h-4" aria-hidden="true" />
                Add Event
              </button>
            </div>
          </form>

          {events.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Your calendar is open. Add an event above.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {events.map((ev) => (
                <li
                  key={ev.id}
                  className="py-3.5 flex items-start justify-between gap-4"
                >
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {ev.title}
                    </h3>
                    <p className="text-xs text-slate-500">
                      <span>{ev.dateLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">{ev.timeRange}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{ev.location}</span>
                    </p>
                    {ev.notes && (
                      <p className="text-xs text-slate-600 pt-1">{ev.notes}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteEvent(ev.id)}
                    aria-label={`Delete event "${ev.title}"`}
                    className="p-1.5 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* SUMMARIZER TAB */}
      {subTab === 'summarizer' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <form onSubmit={(e) => void handleSummarize(e)} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-sky-700" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Document & Conversation Summarizer
                </h2>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['document', 'email', 'conversation'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSummaryMode(m)}
                    className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                      summaryMode === m
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="summarize-input" className="sr-only">
                Paste document, email, or conversation text
              </label>
              <textarea
                id="summarize-input"
                rows={5}
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                placeholder="Paste a long email thread, meeting transcript, or document here..."
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>

            <button
              type="submit"
              disabled={summarizing || !sourceText.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 rounded-lg transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              {summarizing ? 'Summarizing...' : 'Summarize with JARVIS'}
            </button>
          </form>

          {summaryError && (
            <p role="alert" className="text-xs text-red-700">
              {summaryError}
            </p>
          )}

          {summaryResult && (
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-500">Summary</h3>
                <p className="mt-1 text-sm text-slate-800 leading-relaxed">
                  {summaryResult.summary}
                </p>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-500">Key Points</h3>
                <ul className="mt-1 list-disc list-inside space-y-1 text-sm text-slate-700">
                  {summaryResult.keyPoints.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-500">
                  Suggested Next Step
                </h3>
                <p className="mt-1 text-sm font-medium text-sky-800">
                  {summaryResult.suggestedNextStep}
                </p>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
