import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Plus, Search, Trash2, CheckCircle2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { ConsentStatus, PatientRecord, VerificationStatus } from '../types/models';
import {
  appendAuditLog,
  createPatient,
  deletePatient,
  updatePatientStatus,
} from '../lib/firestoreService';
import { StatusLabel } from './StatusLabel';

interface PatientsViewProps {
  user: User;
  patients: PatientRecord[];
  onDataChanged: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function PatientsView({ user, patients, onDataChanged, onNotify }: PatientsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | VerificationStatus>('all');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    mrn: '',
    fullName: '',
    dob: '',
    phone: '',
    email: '',
    insuranceProvider: '',
    policyLast4: '',
    consentStatus: 'pending' as ConsentStatus,
    intakeNotes: '',
  });

  const filtered = patients.filter((p) => {
    const matchesStatus = filter === 'all' || p.verificationStatus === filter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.fullName.toLowerCase().includes(q) ||
      p.mrn.toLowerCase().includes(q) ||
      (p.insuranceProvider || '').toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const toggleReveal = async (patient: PatientRecord) => {
    const next = !revealedIds[patient.id];
    setRevealedIds((prev) => ({ ...prev, [patient.id]: next }));
    if (next) {
      try {
        await appendAuditLog(
          user,
          'Viewed patient contact details',
          'patient',
          patient.id,
          `Revealed masked contact metadata for ${patient.fullName} (${patient.mrn}).`
        );
      } catch {
        // non-blocking
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim() || !form.dob.trim()) return;
    setSubmitting(true);
    try {
      await createPatient(user, {
        ...form,
        verificationStatus: 'pending_review',
      });
      await onDataChanged();
      setShowModal(false);
      setForm({
        mrn: '',
        fullName: '',
        dob: '',
        phone: '',
        email: '',
        insuranceProvider: '',
        policyLast4: '',
        consentStatus: 'pending',
        intakeNotes: '',
      });
      onNotify('Registered patient record.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to register patient.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (patient: PatientRecord) => {
    try {
      await updatePatientStatus(user, patient, 'verified', 'signed');
      await onDataChanged();
      onNotify(`Verified ${patient.fullName} and marked consent signed.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to verify patient.', 'error');
    }
  };

  const handleRemove = async (patient: PatientRecord) => {
    try {
      await deletePatient(user, patient);
      await onDataChanged();
      onNotify(`Removed ${patient.fullName}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to remove patient.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, MRN, payer…"
              className="w-64 pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'verified', 'pending_review', 'needs_info'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setFilter(status)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  filter === status ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {status === 'all' ? 'All' : status === 'pending_review' ? 'Pending' : status === 'needs_info' ? 'Needs Info' : 'Verified'}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowModal(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Register Patient
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">No patient records match</p>
            <p className="text-xs text-slate-500 mt-1">Register a new patient or run intake triage in the Agent Console.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">MRN</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">Insurance</th>
                  <th className="py-3 px-4">Consent</th>
                  <th className="py-3 px-4">Verification</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((p) => {
                  const revealed = Boolean(revealedIds[p.id]);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-6 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {p.mrn}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <p className="font-medium text-slate-900">{p.fullName}</p>
                        <p className="text-xs font-mono text-slate-500 tabular-nums">DOB {p.dob}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {revealed ? (
                          <div>
                            <p>{p.phone || '—'}</p>
                            <p className="text-slate-500">{p.email || '—'}</p>
                          </div>
                        ) : (
                          <span className="font-mono text-slate-400">••••• · hidden</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        <p>{p.insuranceProvider || 'Self-pay'}</p>
                        {p.policyLast4 && (
                          <p className="font-mono text-slate-500 tabular-nums">•••• {p.policyLast4}</p>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusLabel status={p.consentStatus} />
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusLabel status={p.verificationStatus} />
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleReveal(p)}
                            title={revealed ? 'Hide contact details' : 'Reveal contact details (audited)'}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            {revealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                          {p.verificationStatus !== 'verified' && (
                            <button
                              type="button"
                              onClick={() => handleVerify(p)}
                              title="Mark verified and consent signed"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 border border-teal-200 rounded-md cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Verify
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemove(p)}
                            title="Delete patient record"
                            className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Register Patient Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-semibold text-slate-900">Register Patient</h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full name *</label>
                  <input
                    required
                    type="text"
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date of birth *</label>
                  <input
                    required
                    type="date"
                    value={form.dob}
                    onChange={(e) => setForm({ ...form, dob: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">MRN (auto if blank)</label>
                  <input
                    type="text"
                    value={form.mrn}
                    onChange={(e) => setForm({ ...form, mrn: e.target.value })}
                    placeholder="MRN-48215"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Consent status</label>
                  <select
                    value={form.consentStatus}
                    onChange={(e) => setForm({ ...form, consentStatus: e.target.value as ConsentStatus })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-teal-600 focus:outline-none"
                  >
                    <option value="pending">Pending</option>
                    <option value="signed">Signed</option>
                    <option value="expired">Expired</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Insurance payer</label>
                  <input
                    type="text"
                    value={form.insuranceProvider}
                    onChange={(e) => setForm({ ...form, insuranceProvider: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Policy ID (last 4 only)</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={form.policyLast4}
                    onChange={(e) => setForm({ ...form, policyLast4: e.target.value.slice(-4) })}
                    placeholder="7421"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Intake notes</label>
                <textarea
                  rows={2}
                  value={form.intakeNotes}
                  onChange={(e) => setForm({ ...form, intakeNotes: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {submitting ? 'Saving…' : 'Save Patient'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
