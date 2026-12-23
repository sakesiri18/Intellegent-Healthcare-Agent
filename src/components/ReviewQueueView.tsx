import { useEffect, useState } from 'react';
import { Check, AlertTriangle, X, Save, ShieldCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { ReviewTaskRecord, ReviewTaskStatus, TaskPriority } from '../types/models';
import { resolveReviewTask, saveReviewDraft } from '../lib/firestoreService';
import { StatusLabel } from './StatusLabel';

interface ReviewQueueViewProps {
  user: User;
  tasks: ReviewTaskRecord[];
  onDataChanged: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const FILTERS: { id: 'all' | ReviewTaskStatus; label: string }[] = [
  { id: 'pending_review', label: 'Pending Review' },
  { id: 'escalated', label: 'Escalated' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'all', label: 'All' },
];

export function ReviewQueueView({ user, tasks, onDataChanged, onNotify }: ReviewQueueViewProps) {
  const [filter, setFilter] = useState<'all' | ReviewTaskStatus>('pending_review');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('routine');
  const [reviewerNote, setReviewerNote] = useState('');
  const [busy, setBusy] = useState(false);

  const visibleTasks = tasks.filter((t) => (filter === 'all' ? true : t.status === filter));
  const selected =
    visibleTasks.find((t) => t.id === selectedId) || visibleTasks[0] || null;

  useEffect(() => {
    if (selected) {
      setSelectedId(selected.id);
      setDraftText(selected.draftContent);
      setPriority(selected.priority);
      setReviewerNote(selected.reviewerNote || '');
    } else {
      setSelectedId(null);
      setDraftText('');
      setReviewerNote('');
    }
  }, [selected?.id, filter]);

  const isTerminal = selected?.status === 'approved' || selected?.status === 'rejected';

  const handleSaveDraft = async () => {
    if (!selected || isTerminal) return;
    setBusy(true);
    try {
      await saveReviewDraft(user, selected, draftText, priority);
      await onDataChanged();
      onNotify('Saved draft revisions and logged edit.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save draft.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (decision: 'approved' | 'rejected' | 'escalated') => {
    if (!selected) return;
    setBusy(true);
    try {
      if (!isTerminal && draftText !== selected.draftContent) {
        await saveReviewDraft(user, selected, draftText, priority);
      }
      await resolveReviewTask(user, selected, decision, reviewerNote);
      await onDataChanged();
      onNotify(
        decision === 'approved'
          ? 'Approved action and recorded audit log.'
          : decision === 'rejected'
            ? 'Rejected action and recorded audit log.'
            : 'Escalated item for senior supervisor review.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to record decision.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {FILTERS.map((f) => {
            const count =
              f.id === 'all' ? tasks.length : tasks.filter((t) => t.status === f.id).length;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === f.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label} <span className="tabular-nums text-slate-400 ml-1">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {visibleTasks.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <ShieldCheck className="w-8 h-8 text-slate-300 mx-auto mb-3" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-900">No items in this review view</p>
          <p className="text-xs text-slate-500 mt-1">
            AI-drafted reminders, billing replies, and intake actions appear here for human supervision.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* List column */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
            {visibleTasks.map((task) => {
              const active = selected?.id === task.id;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => setSelectedId(task.id)}
                  className={`w-full text-left px-5 py-4 transition-colors cursor-pointer ${
                    active ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className={`text-sm font-medium line-clamp-1 ${active ? 'text-teal-900' : 'text-slate-900'}`}>
                      {task.title}
                    </p>
                    <span className="text-xs text-slate-500 capitalize shrink-0">{task.priority}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-2">
                    <span className="text-xs text-slate-500 truncate">
                      {task.patientName || 'Unassigned'} · {task.taskType.replace(/_/g, ' ')}
                    </span>
                    <StatusLabel status={task.status} />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Detail supervision pane */}
          {selected && (
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <p className="text-xs text-slate-500 capitalize">
                    {selected.taskType.replace(/_/g, ' ')} · {selected.patientName || 'Unassigned'}
                  </p>
                  <h2 className="text-lg font-semibold text-slate-900 mt-1">{selected.title}</h2>
                </div>
                <StatusLabel status={selected.status} />
              </div>

              <div className="space-y-2 text-xs">
                <p className="text-slate-700 leading-relaxed">
                  <span className="font-semibold text-slate-900">Agent rationale: </span>
                  {selected.aiRationale || 'No rationale provided.'}
                </p>
                {selected.privacyFlags && (
                  <p className="text-amber-800 bg-amber-50/70 border border-amber-200/80 rounded-lg px-3 py-2">
                    <span className="font-medium">Privacy check: </span>
                    {selected.privacyFlags}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="review-priority" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Priority
                  </label>
                  <select
                    id="review-priority"
                    value={priority}
                    disabled={isTerminal || busy}
                    onChange={(e) => setPriority(e.target.value as TaskPriority)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 bg-white disabled:bg-slate-50 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="routine">Routine</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="review-draft" className="text-xs font-medium text-slate-700">
                    Proposed communication / action content
                  </label>
                  {!isTerminal && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSaveDraft}
                      className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" aria-hidden="true" />
                      Save edits
                    </button>
                  )}
                </div>
                <textarea
                  id="review-draft"
                  rows={5}
                  disabled={isTerminal || busy}
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-600 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15 resize-y"
                />
              </div>

              <div>
                <label htmlFor="reviewer-note" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Supervisor decision note
                </label>
                <input
                  id="reviewer-note"
                  type="text"
                  disabled={isTerminal || busy}
                  value={reviewerNote}
                  onChange={(e) => setReviewerNote(e.target.value)}
                  placeholder="Optional verification note recorded in the audit log…"
                  className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-900 disabled:bg-slate-50 focus:border-teal-600 focus:outline-none"
                />
              </div>

              {isTerminal ? (
                <p className="text-xs text-slate-500 border-t border-slate-100 pt-4">
                  Finalized by <span className="font-mono">{selected.reviewedBy || 'supervisor'}</span>. Approved and rejected review records are locked to preserve compliance integrity.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDecision('approved')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                    Approve Action
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDecision('escalated')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                    Escalate
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDecision('rejected')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 border border-red-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                    Reject
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
