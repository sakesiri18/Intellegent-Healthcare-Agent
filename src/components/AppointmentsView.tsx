import { useState, type FormEvent } from 'react';
import { Plus, Send, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppointmentRecord, AppointmentStatus, PatientRecord } from '../types/models';
import {
  createAppointment,
  createReviewTask,
  updateAppointmentStatus,
} from '../lib/firestoreService';
import { StatusLabel } from './StatusLabel';

interface AppointmentsViewProps {
  user: User;
  patients: PatientRecord[];
  appointments: AppointmentRecord[];
  onDataChanged: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function AppointmentsView({
  user,
  patients,
  appointments,
  onDataChanged,
  onNotify,
}: AppointmentsViewProps) {
  const [filter, setFilter] = useState<'all' | AppointmentStatus>('all');
  const [showModal, setShowModal] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    patientId: '',
    clinician: 'Dr. Priya Nair',
    department: 'Internal Medicine',
    visitType: 'Follow-Up Visit',
    scheduledAt: '2026-12-26 10:00',
    durationMin: 30,
    notes: '',
  });

  const filtered = appointments.filter((a) => (filter === 'all' ? true : a.status === filter));

  const handleSchedule = async (e: FormEvent) => {
    e.preventDefault();
    const patient = patients.find((p) => p.id === form.patientId);
    if (!patient) {
      onNotify('Select a registered patient first.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await createAppointment(user, {
        patientId: patient.id,
        patientName: patient.fullName,
        clinician: form.clinician,
        department: form.department,
        visitType: form.visitType,
        scheduledAt: form.scheduledAt,
        durationMin: Number(form.durationMin),
        notes: form.notes,
      });
      await onDataChanged();
      setShowModal(false);
      onNotify(`Scheduled ${form.visitType} for ${patient.fullName}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to schedule appointment.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDraftReminder = async (apt: AppointmentRecord) => {
    setBusyId(apt.id);
    try {
      const res = await fetch('/api/agent/draft-reminder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientName: apt.patientName,
          clinician: apt.clinician,
          department: apt.department,
          visitType: apt.visitType,
          scheduledAt: apt.scheduledAt,
          channel: 'sms',
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Reminder drafting failed.');

      await createReviewTask(user, {
        taskType: 'appointment_reminder',
        priority: 'routine',
        title: `Reminder: ${apt.patientName} (${apt.scheduledAt})`,
        patientName: apt.patientName,
        aiRationale: `Privacy-safe SMS reminder drafted for ${apt.clinician} in ${apt.department}.`,
        draftContent: payload.result.message,
        privacyFlags: payload.result.privacyNote,
        targetRef: apt.id,
      });

      await updateAppointmentStatus(user, apt, apt.status, 'queued');
      await onDataChanged();
      onNotify('Drafted SMS reminder and sent to Review Queue for approval.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to draft reminder.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (apt: AppointmentRecord, nextStatus: AppointmentStatus) => {
    setBusyId(apt.id);
    try {
      await updateAppointmentStatus(user, apt, nextStatus, apt.reminderStatus);
      await onDataChanged();
      onNotify(`Marked ${apt.patientName} appointment as ${nextStatus}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update status.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(['all', 'scheduled', 'confirmed', 'completed', 'cancelled'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(status)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === status ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {status}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            if (!patients.length) {
              onNotify('Register a patient before scheduling an appointment.', 'error');
              return;
            }
            setForm((prev) => ({ ...prev, patientId: prev.patientId || patients[0].id }));
            setShowModal(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Schedule Visit
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">No appointments in this view</p>
            <p className="text-xs text-slate-500 mt-1">Schedule a clinic visit to generate reminders and track check-ins.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Scheduled</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Clinician / Dept</th>
                  <th className="py-3 px-4">Visit Type</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Reminder</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((apt) => {
                  const locked = apt.status === 'completed' || apt.status === 'cancelled';
                  return (
                    <tr key={apt.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-6 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {apt.scheduledAt}
                        <span className="block text-[11px] text-slate-400">{apt.durationMin} min</span>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {apt.patientName}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        <p className="font-medium text-slate-800">{apt.clinician}</p>
                        <p className="text-slate-500">{apt.department}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {apt.visitType}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusLabel status={apt.status} />
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusLabel status={apt.reminderStatus} />
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {!locked && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === apt.id}
                                onClick={() => handleDraftReminder(apt)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 border border-teal-200 rounded-md cursor-pointer disabled:opacity-50"
                              >
                                <Send className="w-3 h-3" aria-hidden="true" />
                                {busyId === apt.id ? 'Drafting…' : 'Draft Reminder'}
                              </button>
                              {apt.status === 'scheduled' && (
                                <button
                                  type="button"
                                  disabled={busyId === apt.id}
                                  onClick={() => handleStatusChange(apt, 'confirmed')}
                                  className="px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                                >
                                  Confirm
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyId === apt.id}
                                onClick={() => handleStatusChange(apt, 'completed')}
                                className="px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                              >
                                Complete
                              </button>
                            </>
                          )}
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

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-semibold text-slate-900">Schedule Visit</h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSchedule} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Patient *</label>
                <select
                  required
                  value={form.patientId}
                  onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-teal-600 focus:outline-none"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.mrn})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Clinician *</label>
                  <input
                    required
                    type="text"
                    value={form.clinician}
                    onChange={(e) => setForm({ ...form, clinician: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department *</label>
                  <input
                    required
                    type="text"
                    value={form.department}
                    onChange={(e) => setForm({ ...form, department: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Visit type *</label>
                  <input
                    required
                    type="text"
                    value={form.visitType}
                    onChange={(e) => setForm({ ...form, visitType: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date & time *</label>
                  <input
                    required
                    type="text"
                    value={form.scheduledAt}
                    onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
                    placeholder="2026-12-26 10:00"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-teal-600 focus:outline-none"
                  />
                </div>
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
                  {submitting ? 'Scheduling…' : 'Confirm Slot'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
