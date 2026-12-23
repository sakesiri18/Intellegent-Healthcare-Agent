import { useState } from 'react';
import { Search } from 'lucide-react';
import type { AuditEntityType, AuditLogRecord } from '../types/models';

interface AuditLogViewProps {
  logs: AuditLogRecord[];
}

function formatTs(log: AuditLogRecord): string {
  const d = log.createdAt?.toDate?.();
  if (!d) return 'Just now';
  return d.toISOString().replace('T', ' ').slice(0, 16);
}

export function AuditLogView({ logs }: AuditLogViewProps) {
  const [search, setSearch] = useState('');
  const [entity, setEntity] = useState<'all' | AuditEntityType>('all');

  const filtered = logs.filter((l) => {
    const matchEntity = entity === 'all' || l.entityType === entity;
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      l.action.toLowerCase().includes(q) ||
      l.summary.toLowerCase().includes(q) ||
      l.actorEmail.toLowerCase().includes(q);
    return matchEntity && matchSearch;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter action, actor, summary…"
              className="w-64 pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(['all', 'review_task', 'patient', 'appointment', 'billing', 'document'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setEntity(type)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  entity === type ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {type === 'all' ? 'All' : type === 'review_task' ? 'Reviews' : type}
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Append-only compliance ledger · <span className="tabular-nums">{filtered.length}</span> entries
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">No audit entries match</p>
            <p className="text-xs text-slate-500 mt-1">All administrative mutations, privacy reveals, and supervision decisions are logged permanently here.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Timestamp (UTC)</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Summary</th>
                  <th className="py-3 px-6 text-right">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-6 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatTs(log)}
                    </td>
                    <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 capitalize whitespace-nowrap">
                      {log.entityType.replace('_', ' ')}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 max-w-md">
                      {log.summary}
                    </td>
                    <td className="py-3.5 px-6 text-right font-mono text-xs text-slate-500 whitespace-nowrap">
                      {log.actorEmail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
