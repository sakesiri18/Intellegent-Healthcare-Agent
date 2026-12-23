import { CheckCircle2, Clock, AlertCircle, XCircle, Send } from 'lucide-react';

interface StatusLabelProps {
  status: string;
}

const LABELS: Record<string, { text: string; tone: string; icon: typeof CheckCircle2 }> = {
  verified: { text: 'Verified', tone: 'text-emerald-700', icon: CheckCircle2 },
  approved: { text: 'Approved', tone: 'text-emerald-700', icon: CheckCircle2 },
  signed: { text: 'Signed', tone: 'text-emerald-700', icon: CheckCircle2 },
  confirmed: { text: 'Confirmed', tone: 'text-emerald-700', icon: CheckCircle2 },
  completed: { text: 'Completed', tone: 'text-emerald-700', icon: CheckCircle2 },
  resolved: { text: 'Resolved', tone: 'text-emerald-700', icon: CheckCircle2 },
  sent: { text: 'Sent', tone: 'text-emerald-700', icon: Send },
  scheduled: { text: 'Scheduled', tone: 'text-slate-700', icon: Clock },
  open: { text: 'Open', tone: 'text-amber-700', icon: Clock },
  drafted: { text: 'Drafted', tone: 'text-teal-700', icon: Clock },
  pending: { text: 'Pending', tone: 'text-amber-700', icon: Clock },
  queued: { text: 'Queued', tone: 'text-amber-700', icon: Clock },
  pending_review: { text: 'Pending Review', tone: 'text-amber-700', icon: Clock },
  needs_info: { text: 'Needs Info', tone: 'text-amber-700', icon: AlertCircle },
  flagged: { text: 'Flagged', tone: 'text-red-700', icon: AlertCircle },
  escalated: { text: 'Escalated', tone: 'text-red-700', icon: AlertCircle },
  rejected: { text: 'Rejected', tone: 'text-red-700', icon: XCircle },
  cancelled: { text: 'Cancelled', tone: 'text-slate-500', icon: XCircle },
  expired: { text: 'Expired', tone: 'text-red-700', icon: AlertCircle },
  not_sent: { text: 'Not Sent', tone: 'text-slate-500', icon: Clock },
};

export function StatusLabel({ status }: StatusLabelProps) {
  const cfg = LABELS[status] ?? {
    text: status.replace(/_/g, ' '),
    tone: 'text-slate-600',
    icon: Clock,
  };
  const Icon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${cfg.tone}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{cfg.text}</span>
    </span>
  );
}
