import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, PlusCircle } from 'lucide-react';
import type { WorkspaceSnapshot } from '../lib/firestoreService';
import type { WorkspaceView } from '../types/models';
import { StatusLabel } from './StatusLabel';

interface OverviewViewProps {
  data: WorkspaceSnapshot;
  loading: boolean;
  seeding: boolean;
  onSeedData: () => Promise<void>;
  onNavigate: (view: WorkspaceView) => void;
}

export function OverviewView({
  data,
  loading,
  seeding,
  onSeedData,
  onNavigate,
}: OverviewViewProps) {
  const pendingReviews = data.reviewTasks.filter((t) => t.status === 'pending_review');
  const openBilling = data.billingInquiries.filter((b) => b.status !== 'resolved');
  const upcomingAppts = data.appointments.filter(
    (a) => a.status === 'scheduled' || a.status === 'confirmed'
  );
  const totalRecords =
    data.patients.length +
    data.appointments.length +
    data.billingInquiries.length +
    data.documents.length +
    data.reviewTasks.length;

  const workloadChartData = [
    { area: 'Patients', Active: data.patients.length, Pending: data.patients.filter((p) => p.verificationStatus !== 'verified').length },
    { area: 'Visits', Active: upcomingAppts.length, Pending: upcomingAppts.filter((a) => a.reminderStatus !== 'sent').length },
    { area: 'Billing', Active: openBilling.length, Pending: data.billingInquiries.filter((b) => b.status === 'open').length },
    { area: 'Docs', Active: data.documents.length, Pending: data.documents.filter((d) => d.status === 'pending_review').length },
    { area: 'Reviews', Active: data.reviewTasks.length, Pending: pendingReviews.length },
  ];

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {totalRecords === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Your clinic workspace is ready</h2>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl">
              Start by submitting an intake note in the Agent Console, registering a patient, or loading a small set of sample clinic records to explore the full supervision workflow.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onSeedData}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" aria-hidden="true" />
              {seeding ? 'Loading samples…' : 'Load Sample Records'}
            </button>
          </div>
        </div>
      )}

      {/* 4-column summary KPI row (single elevation, tabular numerals) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('patients')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500">Registered Patients</p>
          <p className="text-3xl font-semibold text-slate-900 tabular-nums mt-2">
            {data.patients.length}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {data.patients.filter((p) => p.verificationStatus === 'verified').length} verified
            <span aria-hidden="true"> · </span>
            {data.patients.filter((p) => p.consentStatus !== 'signed').length} consent pending
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('appointments')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500">Upcoming Appointments</p>
          <p className="text-3xl font-semibold text-slate-900 tabular-nums mt-2">
            {upcomingAppts.length}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {upcomingAppts.filter((a) => a.reminderStatus === 'sent').length} reminded
            <span aria-hidden="true"> · </span>
            {upcomingAppts.filter((a) => a.reminderStatus !== 'sent').length} need reminder
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('review')}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-teal-700">Pending Human Reviews</p>
          <p className="text-3xl font-semibold text-slate-900 tabular-nums mt-2">
            {pendingReviews.length}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {data.reviewTasks.filter((t) => t.status === 'approved').length} approved
            <span aria-hidden="true"> · </span>
            {data.reviewTasks.filter((t) => t.status === 'escalated').length} escalated
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('billing')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500">Open Billing & Docs</p>
          <p className="text-3xl font-semibold text-slate-900 tabular-nums mt-2">
            {openBilling.length + data.documents.filter((d) => d.status === 'pending_review').length}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {openBilling.length} billing inquiries
            <span aria-hidden="true"> · </span>
            {data.documents.filter((d) => d.status === 'pending_review').length} docs unverified
          </p>
        </button>
      </div>

      {/* Main 2-column operational split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Administrative Workload</h2>
              <p className="text-xs text-slate-500 mt-0.5">Total active records versus items awaiting verification or follow-up</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-300" aria-hidden="true" />
                Total
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-teal-700" aria-hidden="true" />
                Needs Action
              </span>
            </div>
          </div>
          <div className="h-64 w-full min-h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={workloadChartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="area"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#f1f5f9' }}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    boxShadow: 'none',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="Active" fill="#cbd5e1" radius={[4, 4, 0, 0]} maxBarSize={36} />
                <Bar dataKey="Pending" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Human supervision queue snapshot */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Supervision Queue</h2>
              <p className="text-xs text-slate-500 mt-0.5">AI drafts waiting for staff approval</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('review')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              View all
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {pendingReviews.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 border-t border-slate-100">
              <p className="text-sm font-medium text-slate-700">No drafts awaiting approval</p>
              <p className="text-xs text-slate-500 mt-1 max-w-xs">
                Use the Agent Console to triage intake notes, insurance cards, or billing questions.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('agent')}
                className="mt-4 px-3.5 py-2 text-xs font-medium text-teal-700 border border-teal-200 bg-teal-50/50 hover:bg-teal-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Open Agent Console
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 flex-1">
              {pendingReviews.slice(0, 4).map((task) => (
                <li key={task.id} className="py-3.5 first:pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigate('review')}
                    className="w-full text-left group cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-slate-900 group-hover:text-teal-700 transition-colors line-clamp-1">
                        {task.title}
                      </p>
                      <span className="text-xs font-medium text-slate-500 capitalize shrink-0">
                        {task.priority}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {task.patientName || 'Unassigned'}
                      <span aria-hidden="true"> · </span>
                      {task.taskType.replace(/_/g, ' ')}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Recent audit trail */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Recent Administrative Activity</h2>
            <p className="text-xs text-slate-500 mt-0.5">Immutable record of supervised actions and updates</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('audit')}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Audit log
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        {data.auditLogs.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            Activity will be logged here as you register patients, run AI triage, and approve reviews.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Action</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Summary</th>
                  <th className="py-3 px-6 text-right">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {data.auditLogs.slice(0, 5).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-6 font-medium text-slate-900 whitespace-nowrap">{log.action}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 capitalize whitespace-nowrap">
                      {log.entityType.replace('_', ' ')}
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-md truncate">{log.summary}</td>
                    <td className="py-3 px-6 text-right font-mono text-xs text-slate-500 whitespace-nowrap">
                      {log.actorEmail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Upcoming visits preview */}
      {upcomingAppts.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">Next Scheduled Visits</h2>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Manage schedule
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Time</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Clinician</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-6 text-right">Reminder</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {upcomingAppts.slice(0, 4).map((apt) => (
                  <tr key={apt.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-6 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {apt.scheduledAt}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{apt.patientName}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {apt.clinician}
                      <span className="text-slate-400"> · {apt.department}</span>
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={apt.status} />
                    </td>
                    <td className="py-3 px-6 text-right">
                      <StatusLabel status={apt.reminderStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
