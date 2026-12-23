import type { Timestamp } from 'firebase/firestore';

export type StaffRole = 'coordinator' | 'supervisor' | 'admin';

export interface StaffProfile {
  uid: string;
  displayName: string;
  email: string;
  role: StaffRole;
  department: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type ConsentStatus = 'signed' | 'pending' | 'expired';
export type VerificationStatus = 'verified' | 'pending_review' | 'needs_info';

export interface PatientRecord {
  id: string;
  ownerId: string;
  mrn: string;
  fullName: string;
  dob: string;
  phone?: string;
  email?: string;
  insuranceProvider?: string;
  policyLast4?: string;
  consentStatus: ConsentStatus;
  verificationStatus: VerificationStatus;
  intakeNotes?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type AppointmentStatus = 'scheduled' | 'confirmed' | 'completed' | 'cancelled';
export type ReminderStatus = 'not_sent' | 'queued' | 'sent';

export interface AppointmentRecord {
  id: string;
  ownerId: string;
  patientId: string;
  patientName: string;
  clinician: string;
  department: string;
  visitType: string;
  scheduledAt: string;
  durationMin: number;
  status: AppointmentStatus;
  reminderStatus: ReminderStatus;
  notes?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type BillingCategory =
  | 'claim_status'
  | 'copay_question'
  | 'prior_auth'
  | 'statement_dispute'
  | 'coverage_check';
export type BillingStatus = 'open' | 'drafted' | 'escalated' | 'resolved';

export interface BillingInquiryRecord {
  id: string;
  ownerId: string;
  patientId?: string;
  patientName: string;
  referenceCode: string;
  payer: string;
  category: BillingCategory;
  amountCents: number;
  status: BillingStatus;
  summary: string;
  draftReply?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type AdminDocType =
  | 'insurance_card'
  | 'referral'
  | 'intake_form'
  | 'prior_auth'
  | 'eob'
  | 'other';
export type DocumentStatus = 'pending_review' | 'verified' | 'flagged';

export interface AdminDocumentRecord {
  id: string;
  ownerId: string;
  patientId?: string;
  patientName: string;
  title: string;
  docType: AdminDocType;
  status: DocumentStatus;
  extractedSummary?: string;
  extractedPayer?: string;
  policyLast4?: string;
  fileName?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type ReviewTaskType =
  | 'patient_registration'
  | 'appointment_reminder'
  | 'insurance_verification'
  | 'billing_reply'
  | 'document_triage'
  | 'appointment_schedule';
export type TaskPriority = 'routine' | 'high' | 'urgent';
export type ReviewTaskStatus = 'pending_review' | 'approved' | 'rejected' | 'escalated';

export interface ReviewTaskRecord {
  id: string;
  ownerId: string;
  taskType: ReviewTaskType;
  priority: TaskPriority;
  status: ReviewTaskStatus;
  title: string;
  patientName?: string;
  aiRationale: string;
  draftContent: string;
  privacyFlags?: string;
  targetRef?: string;
  reviewerNote?: string;
  reviewedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type AuditEntityType = 'patient' | 'appointment' | 'billing' | 'document' | 'review_task' | 'system';

export interface AuditLogRecord {
  id: string;
  ownerId: string;
  actorId: string;
  actorEmail: string;
  action: string;
  entityType: AuditEntityType;
  entityId?: string;
  summary: string;
  createdAt?: Timestamp | null;
}

export interface AgentTriageResult {
  taskType: ReviewTaskType;
  priority: TaskPriority;
  title: string;
  patientName: string;
  mrn: string;
  dob: string;
  phone: string;
  email: string;
  insuranceProvider: string;
  policyLast4: string;
  docType: AdminDocType;
  suggestedClinician: string;
  suggestedDepartment: string;
  suggestedVisitType: string;
  suggestedSlot: string;
  billingAmountCents: number;
  billingCategory: BillingCategory;
  privacyFlags: string[];
  aiRationale: string;
  draftCommunication: string;
  missingInfo: string[];
}

export type WorkspaceView =
  | 'overview'
  | 'agent'
  | 'review'
  | 'patients'
  | 'appointments'
  | 'billing'
  | 'audit';
