/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  LayoutDashboard,
  Bot,
  ClipboardCheck,
  Users,
  CalendarClock,
  Receipt,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  RefreshCw,
} from 'lucide-react';
import { auth, googleProvider, testConnection } from './lib/firebase';
import {
  ensureStaffProfile,
  fetchWorkspaceData,
  seedSampleClinicData,
  type WorkspaceSnapshot,
} from './lib/firestoreService';
import type { StaffProfile, WorkspaceView } from './types/models';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignInView } from './components/SignInView';
import { OverviewView } from './components/OverviewView';
import { AgentConsoleView } from './components/AgentConsoleView';
import { ReviewQueueView } from './components/ReviewQueueView';
import { PatientsView } from './components/PatientsView';
import { AppointmentsView } from './components/AppointmentsView';
import { BillingDocsView } from './components/BillingDocsView';
import { AuditLogView } from './components/AuditLogView';

const NAV_ITEMS: { id: WorkspaceView; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'agent', label: 'Agent Console', icon: Bot },
  { id: 'review', label: 'Review Queue', icon: ClipboardCheck },
  { id: 'patients', label: 'Patients', icon: Users },
  { id: 'appointments', label: 'Appointments', icon: CalendarClock },
  { id: 'billing', label: 'Billing & Docs', icon: Receipt },
  { id: 'audit', label: 'Audit Log', icon: ShieldCheck },
];

const VIEW_TITLES: Record<WorkspaceView, string> = {
  overview: 'Operations Overview',
  agent: 'AI Agent Console',
  review: 'Human Review Queue',
  patients: 'Patient Registration',
  appointments: 'Appointments & Reminders',
  billing: 'Billing & Insurance Docs',
  audit: 'Compliance Audit Log',
};

const EMPTY_DATA: WorkspaceSnapshot = {
  patients: [],
  appointments: [],
  billingInquiries: [],
  documents: [],
  reviewTasks: [],
  auditLogs: [],
};

function MediAdminWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [view, setView] = useState<WorkspaceView>('overview');
  const [data, setData] = useState<WorkspaceSnapshot>(EMPTY_DATA);
  const [loadingData, setLoadingData] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);

  const notify = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshData = useCallback(async () => {
    if (!user) return;
    setLoadingData(true);
    try {
      const [staff, snapshot] = await Promise.all([
        ensureStaffProfile(user),
        fetchWorkspaceData(user),
      ]);
      setProfile(staff);
      setData(snapshot);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load workspace data.', 'error');
    } finally {
      setLoadingData(false);
    }
  }, [user, notify]);

  useEffect(() => {
    if (authReady && user) {
      void refreshData();
    } else {
      setData(EMPTY_DATA);
      setProfile(null);
    }
  }, [authReady, user, refreshData]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setAuthError(msg);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setView('overview');
  };

  const handleSeed = async () => {
    if (!user) return;
    setSeeding(true);
    try {
      await seedSampleClinicData(user);
      await refreshData();
      notify('Loaded sample clinic records into your workspace.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to seed sample data.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#f7f9fb] flex items-center justify-center">
        <p className="text-sm text-slate-500">Loading workspace…</p>
      </div>
    );
  }

  if (!user) {
    return <SignInView onSignIn={handleSignIn} authError={authError} />;
  }

  const pendingReviewCount = data.reviewTasks.filter((t) => t.status === 'pending_review').length;

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 h-16 flex items-center border-b border-slate-200 shrink-0">
        <span className="text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap">
          MediAdmin AI
        </span>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setView(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-teal-50 text-teal-800'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
                <span>{item.label}</span>
              </span>
              {item.id === 'review' && pendingReviewCount > 0 && (
                <span className="text-xs font-mono tabular-nums text-teal-700 font-semibold">
                  {pendingReviewCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 shrink-0">
        <div className="flex items-center gap-3 mb-3">
          <img
            src={user.photoURL || '/src/assets/images/avatar_coordinator_1798021858481.jpg'}
            alt={profile?.displayName || 'Staff profile'}
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {profile?.displayName || user.displayName || 'Staff'}
            </p>
            <p className="text-[11px] text-slate-500 capitalize truncate">
              {profile?.role || 'coordinator'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f7f9fb] flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 bg-white border-r border-slate-200 fixed inset-y-0 left-0 z-30">
        {sidebarContent}
      </aside>

      {/* Mobile sidebar drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white h-full border-r border-slate-200 relative z-10">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation"
              className="absolute top-4 right-4 p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </div>
          <div
            className="flex-1 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main content canvas */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">Workspace</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
              <h1 className="font-semibold text-slate-900 truncate">{VIEW_TITLES[view]}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void refreshData()}
              title="Refresh workspace data"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              aria-label="Refresh workspace"
            >
              <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
            </button>
            {view !== 'agent' && (
              <button
                type="button"
                onClick={() => setView('agent')}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                New AI Triage
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1280px] w-full mx-auto">
          {toast && (
            <div
              role="status"
              className={`mb-5 px-4 py-3 rounded-lg text-sm border flex items-center justify-between gap-4 ${
                toast.tone === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-teal-50 border-teal-200 text-teal-900'
              }`}
            >
              <span>{toast.msg}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss message"
                className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {view === 'overview' && (
            <OverviewView
              data={data}
              loading={loadingData && data.patients.length === 0 && data.auditLogs.length === 0}
              seeding={seeding}
              onSeedData={handleSeed}
              onNavigate={setView}
            />
          )}
          {view === 'agent' && (
            <AgentConsoleView user={user} onDataChanged={refreshData} onNotify={notify} />
          )}
          {view === 'review' && (
            <ReviewQueueView
              user={user}
              tasks={data.reviewTasks}
              onDataChanged={refreshData}
              onNotify={notify}
            />
          )}
          {view === 'patients' && (
            <PatientsView
              user={user}
              patients={data.patients}
              onDataChanged={refreshData}
              onNotify={notify}
            />
          )}
          {view === 'appointments' && (
            <AppointmentsView
              user={user}
              patients={data.patients}
              appointments={data.appointments}
              onDataChanged={refreshData}
              onNotify={notify}
            />
          )}
          {view === 'billing' && (
            <BillingDocsView
              user={user}
              billingInquiries={data.billingInquiries}
              documents={data.documents}
              onDataChanged={refreshData}
              onNotify={notify}
            />
          )}
          {view === 'audit' && <AuditLogView logs={data.auditLogs} />}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MediAdminWorkspace />
    </ErrorBoundary>
  );
}
