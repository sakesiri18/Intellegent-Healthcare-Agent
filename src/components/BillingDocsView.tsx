import { useState, type FormEvent } from 'react';
import { Plus, Send, CheckCircle2, AlertCircle, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  AdminDocType,
  AdminDocumentRecord,
  BillingCategory,
  BillingInquiryRecord,
} from '../types/models';
import {
  createBillingInquiry,
  createDocumentRecord,
  createReviewTask,
  updateBillingInquiry,
  updateDocumentStatus,
} from '../lib/firestoreService';
import { StatusLabel } from './StatusLabel';

interface BillingDocsViewProps {
  user: User;
  billingInquiries: BillingInquiryRecord[];
  documents: AdminDocumentRecord[];
  onDataChanged: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function BillingDocsView({
  user,
  billingInquiries,
  documents,
  onDataChanged,
  onNotify,
}: BillingDocsViewProps) {
  const [tab, setTab] = useState<'billing' | 'documents'>('billing');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showBillingModal, setShowBillingModal] = useState(false);
  const [showDocModal, setShowDocModal] = useState(false);

  const [billForm, setBillForm] = useState({
    patientName: '',
    referenceCode: '',
    payer: '',
    category: 'copay_question' as BillingCategory,
    amountDollars: '0',
    summary: '',
  });

  const [docForm, setDocForm] = useState({
    patientName: '',
    title: '',
    docType: 'insurance_card' as AdminDocType,
    extractedPayer: '',
    policyLast4: '',
    extractedSummary: '',
    fileName: '',
  });

  const handleCreateBilling = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await createBillingInquiry(user, {
        patientName: billForm.patientName,
        referenceCode: billForm.referenceCode || undefined,
        payer: billForm.payer,
        category: billForm.category,
        amountCents: Math.round(Math.max(0, Number(billForm.amountDollars || 0)) * 100),
        summary: billForm.summary,
      });
      await onDataChanged();
      setShowBillingModal(false);
      setBillForm({
        patientName: '',
        referenceCode: '',
        payer: '',
        category: 'copay_question',
        amountDollars: '0',
        summary: '',
      });
      onNotify('Logged billing inquiry.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to log inquiry.', 'error');
    }
  };

  const handleDraftReply = async (inq: BillingInquiryRecord) => {
    setBusyId(inq.id);
    try {
      const amountFormatted = `$${(inq.amountCents / 100).toFixed(2)}`;
      const res = await fetch('/api/agent/draft-billing-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientName: inq.patientName,
          referenceCode: inq.referenceCode,
          payer: inq.payer,
          category: inq.category,
          amountFormatted,
          summary: inq.summary,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Unable to draft billing reply.');

      await updateBillingInquiry(user, inq, 'drafted', payload.result.replyDraft);
      await createReviewTask(user, {
        taskType: 'billing_reply',
        priority: payload.result.recommendedPriority,
        title: `Billing reply (${inq.referenceCode})`,
        patientName: inq.patientName,
        aiRationale: payload.result.aiRationale,
        draftContent: payload.result.replyDraft,
        privacyFlags: payload.result.privacyNote,
        targetRef: inq.id,
      });
      await onDataChanged();
      onNotify('Drafted billing response and routed to Review Queue.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to draft reply.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveBilling = async (inq: BillingInquiryRecord) => {
    setBusyId(inq.id);
    try {
      await updateBillingInquiry(user, inq, 'resolved', inq.draftReply || '');
      await onDataChanged();
      onNotify(`Resolved inquiry ${inq.referenceCode}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to resolve inquiry.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateDoc = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await createDocumentRecord(user, {
        patientName: docForm.patientName,
        title: docForm.title,
        docType: docForm.docType,
        status: 'pending_review',
        extractedPayer: docForm.extractedPayer,
        policyLast4: docForm.policyLast4,
        extractedSummary: docForm.extractedSummary,
        fileName: docForm.fileName,
      });
      await onDataChanged();
      setShowDocModal(false);
      setDocForm({
        patientName: '',
        title: '',
        docType: 'insurance_card',
        extractedPayer: '',
        policyLast4: '',
        extractedSummary: '',
        fileName: '',
      });
      onNotify('Saved administrative document metadata.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save document.', 'error');
    }
  };

  const handleDocStatus = async (docRec: AdminDocumentRecord, status: 'verified' | 'flagged') => {
    setBusyId(docRec.id);
    try {
      await updateDocumentStatus(user, docRec, status);
      await onDataChanged();
      onNotify(`Marked "${docRec.title}" as ${status}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update document.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('billing')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'billing' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Billing Inquiries <span className="tabular-nums text-slate-400 ml-1">{billingInquiries.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('documents')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'documents' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Insurance & Documents <span className="tabular-nums text-slate-400 ml-1">{documents.length}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => (tab === 'billing' ? setShowBillingModal(true) : setShowDocModal(true))}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          {tab === 'billing' ? 'New Inquiry' : 'Log Document'}
        </button>
      </div>

      {tab === 'billing' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {billingInquiries.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <p className="text-sm font-medium text-slate-900">No billing inquiries yet</p>
              <p className="text-xs text-slate-500 mt-1">Track copay questions, claim status checks, and prior authorizations.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                    <th className="py-3 px-6">Reference</th>
                    <th className="py-3 px-4">Patient / Payer</th>
                    <th className="py-3 px-4">Summary</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {billingInquiries.map((inq) => (
                    <tr key={inq.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-6 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {inq.referenceCode}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <p className="font-medium text-slate-900">{inq.patientName}</p>
                        <p className="text-xs text-slate-500">{inq.payer}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 max-w-sm">
                        <p className="line-clamp-2">{inq.summary}</p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                        ${(inq.amountCents / 100).toFixed(2)}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusLabel status={inq.status} />
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        {inq.status !== 'resolved' && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === inq.id}
                              onClick={() => handleDraftReply(inq)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 border border-teal-200 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <Send className="w-3 h-3" aria-hidden="true" />
                              {busyId === inq.id ? 'Drafting…' : 'Draft Reply'}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === inq.id}
                              onClick={() => handleResolveBilling(inq)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                            >
                              Resolve
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {documents.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3 bg-white border border-slate-200 rounded-xl py-12 px-6 text-center">
              <p className="text-sm font-medium text-slate-900">No document metadata logged yet</p>
              <p className="text-xs text-slate-500 mt-1">Upload an insurance card or referral in the Agent Console, or log metadata manually here.</p>
            </div>
          ) : (
            documents.map((docRec) => (
              <div key={docRec.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                <img
                  src="/src/assets/images/doc_sample_insurance_1798021859081.jpg"
                  alt={`Administrative document preview for ${docRec.title}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-32 object-cover border-b border-slate-100"
                />
                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <span className="text-xs text-slate-500 capitalize">
                      {docRec.docType.replace(/_/g, ' ')}
                    </span>
                    <StatusLabel status={docRec.status} />
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900">{docRec.title}</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    {docRec.patientName}
                    {docRec.extractedPayer ? ` · ${docRec.extractedPayer}` : ''}
                    {docRec.policyLast4 ? ` · •••• ${docRec.policyLast4}` : ''}
                  </p>
                  {docRec.extractedSummary && (
                    <p className="text-xs text-slate-500 mt-2.5 leading-relaxed line-clamp-3 flex-1">
                      {docRec.extractedSummary}
                    </p>
                  )}
                  <div className="flex items-center gap-2 mt-4 pt-3 border-t border-slate-100">
                    {docRec.status !== 'verified' && (
                      <button
                        type="button"
                        disabled={busyId === docRec.id}
                        onClick={() => handleDocStatus(docRec, 'verified')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-700 hover:bg-teal-50 border border-teal-200 rounded-md cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Verify
                      </button>
                    )}
                    {docRec.status !== 'flagged' && (
                      <button
                        type="button"
                        disabled={busyId === docRec.id}
                        onClick={() => handleDocStatus(docRec, 'flagged')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-md cursor-pointer"
                      >
                        <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        Flag
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* New Billing Inquiry Modal */}
      {showBillingModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-semibold text-slate-900">New Billing Inquiry</h2>
              <button type="button" onClick={() => setShowBillingModal(false)} className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateBilling} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Patient name *</label>
                  <input required type="text" value={billForm.patientName} onChange={(e) => setBillForm({ ...billForm, patientName: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Reference code</label>
                  <input type="text" value={billForm.referenceCode} onChange={(e) => setBillForm({ ...billForm, referenceCode: e.target.value })} placeholder="CLM-20920" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-teal-600 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payer *</label>
                  <input required type="text" value={billForm.payer} onChange={(e) => setBillForm({ ...billForm, payer: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Amount (USD)</label>
                  <input type="number" step="0.01" min="0" value={billForm.amountDollars} onChange={(e) => setBillForm({ ...billForm, amountDollars: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-teal-600 focus:outline-none" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select value={billForm.category} onChange={(e) => setBillForm({ ...billForm, category: e.target.value as BillingCategory })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-teal-600 focus:outline-none">
                  <option value="copay_question">Copay Question</option>
                  <option value="claim_status">Claim Status</option>
                  <option value="prior_auth">Prior Authorization</option>
                  <option value="statement_dispute">Statement Dispute</option>
                  <option value="coverage_check">Coverage Check</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Summary *</label>
                <textarea required rows={3} value={billForm.summary} onChange={(e) => setBillForm({ ...billForm, summary: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none" />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowBillingModal(false)} className="px-4 py-2 text-sm font-medium text-slate-600 cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer">Save Inquiry</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Document Modal */}
      {showDocModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-semibold text-slate-900">Log Administrative Document</h2>
              <button type="button" onClick={() => setShowDocModal(false)} className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateDoc} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Document title *</label>
                  <input required type="text" value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Patient name *</label>
                  <input required type="text" value={docForm.patientName} onChange={(e) => setDocForm({ ...docForm, patientName: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Document type</label>
                  <select value={docForm.docType} onChange={(e) => setDocForm({ ...docForm, docType: e.target.value as AdminDocType })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-teal-600 focus:outline-none">
                    <option value="insurance_card">Insurance Card</option>
                    <option value="referral">Referral</option>
                    <option value="intake_form">Intake Form</option>
                    <option value="prior_auth">Prior Auth</option>
                    <option value="eob">Explanation of Benefits</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Policy last 4</label>
                  <input type="text" maxLength={4} value={docForm.policyLast4} onChange={(e) => setDocForm({ ...docForm, policyLast4: e.target.value.slice(-4) })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-teal-600 focus:outline-none" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payer / organization</label>
                <input type="text" value={docForm.extractedPayer} onChange={(e) => setDocForm({ ...docForm, extractedPayer: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Verification summary</label>
                <textarea rows={3} value={docForm.extractedSummary} onChange={(e) => setDocForm({ ...docForm, extractedSummary: e.target.value })} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none" />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowDocModal(false)} className="px-4 py-2 text-sm font-medium text-slate-600 cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer">Save Metadata</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
