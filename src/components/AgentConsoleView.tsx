import { useRef, useState, type ChangeEvent } from 'react';
import {
  FileUp,
  Send,
  ShieldAlert,
  CheckCircle2,
  X,
  RotateCcw,
  ClipboardCheck,
  UserPlus,
  Receipt,
  FileText,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AgentTriageResult } from '../types/models';
import {
  createBillingInquiry,
  createDocumentRecord,
  createPatient,
  createReviewTask,
} from '../lib/firestoreService';

interface AgentConsoleViewProps {
  user: User;
  onDataChanged: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const SAMPLE_PROMPTS = [
  {
    label: 'New patient referral',
    mode: 'registration' as const,
    text: 'Inbound fax referral for Priya Sharma (DOB 1991-08-22, phone 555-312-9981, email priya.sharma@example.org). Insurer: UnitedHealthcare Choice Plus, member ID 88421034921. Needs initial Dermatology consultation next Tuesday morning. Consent packet has not been signed yet.',
  },
  {
    label: 'Billing copay inquiry',
    mode: 'billing' as const,
    text: 'Patient David Kim sent a message asking why statement CLM-77410 billed $120.00 under Cigna Open Access when he expected a $40 specialist copay after an outpatient lab visit. He wants clarification before paying.',
  },
  {
    label: 'Appointment reminder',
    mode: 'scheduling' as const,
    text: 'Draft a privacy-safe reminder for Rosa Alvarez visiting Dr. Nina Patel in Endocrinology on 2026-12-26 at 14:15 for a follow-up visit. Ask her to bring her updated insurance card and arrive 15 minutes early.',
  },
];

const WORKFLOW_MODES = [
  { id: 'auto', label: 'Auto Detect' },
  { id: 'registration', label: 'Registration' },
  { id: 'scheduling', label: 'Scheduling' },
  { id: 'insurance', label: 'Insurance' },
  { id: 'billing', label: 'Billing' },
  { id: 'document', label: 'Document' },
] as const;

type WorkflowMode = (typeof WORKFLOW_MODES)[number]['id'];

export function AgentConsoleView({ user, onDataChanged, onNotify }: AgentConsoleViewProps) {
  const [mode, setMode] = useState<WorkflowMode>('auto');
  const [message, setMessage] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [attachment, setAttachment] = useState<{
    fileName: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';
    base64Data: string;
  } | null>(null);
  const [running, setRunning] = useState(false);
  const [committing, setCommitting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentTriageResult | null>(null);
  const [editableDraft, setEditableDraft] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setError('Please upload a PNG, JPG, WEBP image, or PDF document.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Attachment must be smaller than 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setAttachment({
        fileName: file.name,
        mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf',
        base64Data,
      });
      setError(null);
    };
    reader.readAsDataURL(file);
  };

  const runTriage = async (isFollowUp = false) => {
    if (!message.trim() || message.trim().length < 4) {
      setError('Enter an administrative note, message, or referral excerpt first.');
      return;
    }
    setRunning(true);
    setError(null);

    try {
      const response = await fetch('/api/agent/triage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: message.trim(),
          mode,
          followUpInstruction: isFollowUp && followUp.trim() ? followUp.trim() : undefined,
          priorSummary:
            isFollowUp && result
              ? `${result.title} — ${result.aiRationale}\nDraft:\n${editableDraft}`
              : undefined,
          attachment: attachment ?? undefined,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Agent triage failed.');
      }
      setResult(payload.result as AgentTriageResult);
      setEditableDraft(payload.result.draftCommunication || '');
      if (isFollowUp) setFollowUp('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process request.');
    } finally {
      setRunning(false);
    }
  };

  const handleQueueReview = async () => {
    if (!result) return;
    setCommitting('review');
    try {
      await createReviewTask(user, {
        taskType: result.taskType,
        priority: result.priority,
        title: result.title,
        patientName: result.patientName,
        aiRationale: result.aiRationale,
        draftContent: editableDraft,
        privacyFlags: result.privacyFlags.join(' · '),
      });
      await onDataChanged();
      onNotify('Queued draft in Review Queue for human approval.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to queue review task.', 'error');
    } finally {
      setCommitting(null);
    }
  };

  const handleCreatePatient = async () => {
    if (!result || !result.patientName.trim()) {
      onNotify('A patient name is required to register a patient record.', 'error');
      return;
    }
    setCommitting('patient');
    try {
      await createPatient(user, {
        mrn: result.mrn || undefined,
        fullName: result.patientName,
        dob: result.dob || 'Pending',
        phone: result.phone,
        email: result.email,
        insuranceProvider: result.insuranceProvider,
        policyLast4: result.policyLast4,
        consentStatus: 'pending',
        verificationStatus: 'pending_review',
        intakeNotes: result.aiRationale,
      });
      await onDataChanged();
      onNotify(`Registered ${result.patientName} as Pending Review.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create patient.', 'error');
    } finally {
      setCommitting(null);
    }
  };

  const handleLogBilling = async () => {
    if (!result) return;
    setCommitting('billing');
    try {
      await createBillingInquiry(user, {
        patientName: result.patientName || 'Unassigned Patient',
        payer: result.insuranceProvider || 'Pending Payer',
        category: result.billingCategory,
        amountCents: result.billingAmountCents || 0,
        summary: message.trim().slice(0, 1100),
        draftReply: editableDraft,
      });
      await onDataChanged();
      onNotify('Logged billing inquiry with drafted response.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to log billing inquiry.', 'error');
    } finally {
      setCommitting(null);
    }
  };

  const handleLogDocument = async () => {
    if (!result) return;
    setCommitting('document');
    try {
      await createDocumentRecord(user, {
        patientName: result.patientName || 'Unassigned Patient',
        title: result.title,
        docType: result.docType,
        status: 'pending_review',
        extractedSummary: result.aiRationale,
        extractedPayer: result.insuranceProvider,
        policyLast4: result.policyLast4,
        fileName: attachment?.fileName || '',
      });
      await onDataChanged();
      onNotify('Saved extracted document metadata (raw file not stored in database).');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save document metadata.', 'error');
    } finally {
      setCommitting(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Input Panel */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Task Input & Intake Triage</h2>
          <p className="text-xs text-slate-500 mt-1">
            Paste a referral, scheduling request, insurance note, or billing inquiry—or attach an image/PDF. Raw inputs are processed statelessly and never persisted to AI model storage.
          </p>
        </div>

        {/* Mode selector */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {WORKFLOW_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === m.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Text input */}
        <div>
          <label htmlFor="agent-intake" className="block text-xs font-medium text-slate-700 mb-1.5">
            Administrative request or note
          </label>
          <textarea
            id="agent-intake"
            rows={7}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Describe the patient registration, scheduling request, insurance card details, or billing inquiry…"
            className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15 resize-y"
          />
        </div>

        {/* Quick examples */}
        <div className="space-y-1.5">
          <p className="text-xs text-slate-500">Try a sample request:</p>
          <div className="flex flex-wrap gap-2">
            {SAMPLE_PROMPTS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => {
                  setMode(sample.mode);
                  setMessage(sample.text);
                  setError(null);
                }}
                className="text-xs font-medium text-slate-700 hover:text-teal-700 border border-slate-200 hover:border-teal-300 bg-slate-50/70 rounded-lg px-2.5 py-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        {/* Multimodal file attachment */}
        <div className="border-t border-slate-100 pt-4">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            onChange={handleFileChange}
            className="hidden"
          />
          {attachment ? (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-900 truncate">{attachment.fileName}</p>
                <p className="text-[11px] text-slate-500">{attachment.mimeType}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAttachment(null);
                  if (fileRef.current) fileRef.current.value = '';
                }}
                aria-label="Remove attachment"
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 border border-dashed border-slate-300 hover:border-teal-400 rounded-lg text-xs font-medium text-slate-600 hover:text-teal-700 transition-colors cursor-pointer"
            >
              <FileUp className="w-4 h-4" aria-hidden="true" />
              Attach insurance card, referral, or PDF (max 5 MB)
            </button>
          )}
        </div>

        {error && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => {
              setMessage('');
              setResult(null);
              setAttachment(null);
              setEditableDraft('');
              setError(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Clear
          </button>
          <button
            type="button"
            onClick={() => runTriage(false)}
            disabled={running}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            {running ? 'Analyzing request…' : 'Analyze & Draft Action'}
          </button>
        </div>
      </div>

      {/* Output & Human Supervision Panel */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        {!result ? (
          <div className="py-10 text-center space-y-4">
            <img
              src="/src/assets/images/doc_sample_insurance_1798021859081.jpg"
              alt="Clean intake folder and clipboard reference"
              referrerPolicy="no-referrer"
              className="w-48 h-36 object-cover rounded-lg mx-auto border border-slate-200"
            />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Structured proposal will appear here</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
                MediAdmin AI masks sensitive identifiers, extracts key patient or claim details, flags missing consent, and drafts a privacy-safe communication for your review before any record is saved or sent.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <p className="text-xs font-medium text-teal-700 capitalize">
                  {result.taskType.replace(/_/g, ' ')}
                  <span className="text-slate-400"> · </span>
                  <span className="text-slate-600">{result.priority} priority</span>
                </p>
                <h2 className="text-lg font-semibold text-slate-900 mt-1">{result.title}</h2>
              </div>
            </div>

            {/* Extracted fields grid */}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs border-b border-slate-100 pb-4">
              <div>
                <dt className="text-slate-500">Patient</dt>
                <dd className="font-medium text-slate-900 mt-0.5">{result.patientName || 'Not detected'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Date of Birth</dt>
                <dd className="font-mono text-slate-900 mt-0.5 tabular-nums">{result.dob || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Insurance Payer</dt>
                <dd className="font-medium text-slate-900 mt-0.5">{result.insuranceProvider || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Masked Policy ID</dt>
                <dd className="font-mono text-slate-900 mt-0.5 tabular-nums">
                  {result.policyLast4 ? `•••• ${result.policyLast4}` : '—'}
                </dd>
              </div>
              {(result.suggestedClinician || result.suggestedSlot) && (
                <>
                  <div>
                    <dt className="text-slate-500">Suggested Clinician</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">{result.suggestedClinician || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Proposed Time</dt>
                    <dd className="font-mono text-slate-900 mt-0.5 tabular-nums">{result.suggestedSlot || '—'}</dd>
                  </div>
                </>
              )}
              {result.billingAmountCents > 0 && (
                <div>
                  <dt className="text-slate-500">Billing Amount</dt>
                  <dd className="font-mono font-medium text-slate-900 mt-0.5 tabular-nums">
                    ${(result.billingAmountCents / 100).toFixed(2)}
                  </dd>
                </div>
              )}
            </dl>

            {/* Rationale & Privacy Flags */}
            <div className="space-y-2.5 text-xs">
              <p className="text-slate-700 leading-relaxed">
                <span className="font-semibold text-slate-900">Supervisor note: </span>
                {result.aiRationale}
              </p>
              {result.privacyFlags.length > 0 && (
                <div className="flex items-start gap-2 text-amber-800 bg-amber-50/70 border border-amber-200/80 rounded-lg p-3">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-medium">Privacy & supervision checks</p>
                    <p className="mt-0.5">{result.privacyFlags.join(' · ')}</p>
                  </div>
                </div>
              )}
              {result.missingInfo.length > 0 && (
                <div className="flex items-start gap-2 text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <CheckCircle2 className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-medium text-slate-900">Verify before approving</p>
                    <p className="mt-0.5">{result.missingInfo.join(' · ')}</p>
                  </div>
                </div>
              )}
            </div>

            {/* Editable drafted communication */}
            <div>
              <label htmlFor="draft-output" className="block text-xs font-medium text-slate-700 mb-1.5">
                Drafted privacy-safe communication (editable)
              </label>
              <textarea
                id="draft-output"
                rows={4}
                value={editableDraft}
                onChange={(e) => setEditableDraft(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15 resize-y"
              />
            </div>

            {/* Follow-up refinement */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && followUp.trim()) {
                    e.preventDefault();
                    runTriage(true);
                  }
                }}
                placeholder="Ask to adjust tone, ask for confirmation, or flag urgent…"
                className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
              <button
                type="button"
                disabled={running || !followUp.trim()}
                onClick={() => runTriage(true)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Revise Draft
              </button>
            </div>

            {/* Explicit Human Actions */}
            <div className="border-t border-slate-100 pt-4 space-y-2.5">
              <button
                type="button"
                onClick={handleQueueReview}
                disabled={committing !== null}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                {committing === 'review' ? 'Saving…' : 'Send to Review Queue'}
              </button>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleCreatePatient}
                  disabled={committing !== null || !result.patientName}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  Save Patient
                </button>
                <button
                  type="button"
                  onClick={handleLogBilling}
                  disabled={committing !== null}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                  Log Billing
                </button>
                <button
                  type="button"
                  onClick={handleLogDocument}
                  disabled={committing !== null}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  Log Document
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
