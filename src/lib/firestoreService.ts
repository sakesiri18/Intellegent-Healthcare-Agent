import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import type {
  AdminDocType,
  AdminDocumentRecord,
  AppointmentRecord,
  AppointmentStatus,
  AuditEntityType,
  AuditLogRecord,
  BillingCategory,
  BillingInquiryRecord,
  BillingStatus,
  ConsentStatus,
  DocumentStatus,
  PatientRecord,
  ReminderStatus,
  ReviewTaskRecord,
  ReviewTaskStatus,
  ReviewTaskType,
  StaffProfile,
  TaskPriority,
  VerificationStatus,
} from '../types/models';

// Sanitization helpers synchronized verbatim with firebase-blueprint.json limits
const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function sanitizeText(value: string | undefined | null, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

function sanitizeIdToken(value: string | undefined | null, fallbackPrefix: string): string {
  const cleaned = (value ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  if (cleaned.length >= 4 && ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${fallbackPrefix}-${suffix}`;
}

export function generateDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}-${ts}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function isBootstrapAdmin(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()
  );
}

function scopeConstraints(user: User, maxDocs = 50): QueryConstraint[] {
  if (isBootstrapAdmin(user)) {
    return [limit(maxDocs)];
  }
  return [where('ownerId', '==', user.uid), limit(maxDocs)];
}

export async function ensureStaffProfile(user: User): Promise<StaffProfile> {
  const path = `staffProfiles/${user.uid}`;
  try {
    const ref = doc(db, 'staffProfiles', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as StaffProfile;
    }
    const profileData = {
      uid: user.uid,
      displayName: sanitizeText(user.displayName || user.email?.split('@')[0] || 'Staff Member', 120),
      email: sanitizeText(user.email || 'staff@clinic.local', 160),
      role: isBootstrapAdmin(user) ? ('admin' as const) : ('coordinator' as const),
      department: 'Patient Operations',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profileData);
    return {
      ...profileData,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface WorkspaceSnapshot {
  patients: PatientRecord[];
  appointments: AppointmentRecord[];
  billingInquiries: BillingInquiryRecord[];
  documents: AdminDocumentRecord[];
  reviewTasks: ReviewTaskRecord[];
  auditLogs: AuditLogRecord[];
}

export async function fetchWorkspaceData(user: User): Promise<WorkspaceSnapshot> {
  const load = async <T extends { id: string }>(colName: string): Promise<T[]> => {
    try {
      const q = query(collection(db, colName), ...scopeConstraints(user, 50));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<T, 'id'>) }) as T);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colName);
    }
  };

  const [patients, appointments, billingInquiries, documents, reviewTasks, auditLogs] =
    await Promise.all([
      load<PatientRecord>('patients'),
      load<AppointmentRecord>('appointments'),
      load<BillingInquiryRecord>('billingInquiries'),
      load<AdminDocumentRecord>('documents'),
      load<ReviewTaskRecord>('reviewTasks'),
      load<AuditLogRecord>('auditLogs'),
    ]);

  // Sort newest first in memory to avoid requiring composite Firestore indexes
  const byTimeDesc = <T extends { createdAt?: { toMillis?: () => number } | null }>(a: T, b: T) =>
    (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);

  return {
    patients: [...patients].sort(byTimeDesc),
    appointments: [...appointments].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    billingInquiries: [...billingInquiries].sort(byTimeDesc),
    documents: [...documents].sort(byTimeDesc),
    reviewTasks: [...reviewTasks].sort(byTimeDesc),
    auditLogs: [...auditLogs].sort(byTimeDesc),
  };
}

export async function appendAuditLog(
  user: User,
  action: string,
  entityType: AuditEntityType,
  entityId: string,
  summary: string
): Promise<void> {
  const id = generateDocId('log');
  const path = `auditLogs/${id}`;
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email || 'staff@clinic.local', 160),
      action: sanitizeText(action, 80),
      entityType,
      entityId: sanitizeText(entityId, 128),
      summary: sanitizeText(summary, 600),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createPatient(
  user: User,
  input: {
    mrn?: string;
    fullName: string;
    dob: string;
    phone?: string;
    email?: string;
    insuranceProvider?: string;
    policyLast4?: string;
    consentStatus: ConsentStatus;
    verificationStatus: VerificationStatus;
    intakeNotes?: string;
  }
): Promise<string> {
  const id = generateDocId('pat');
  const mrn = sanitizeIdToken(input.mrn, 'MRN');
  const payload = {
    ownerId: user.uid,
    mrn,
    fullName: sanitizeText(input.fullName, 120),
    dob: sanitizeText(input.dob, 20),
    phone: sanitizeText(input.phone, 40),
    email: sanitizeText(input.email, 160),
    insuranceProvider: sanitizeText(input.insuranceProvider, 120),
    policyLast4: sanitizeText(input.policyLast4, 12).slice(-4),
    consentStatus: input.consentStatus,
    verificationStatus: input.verificationStatus,
    intakeNotes: sanitizeText(input.intakeNotes, 1200),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'patients', id), payload);
    const logId = generateDocId('log');
    batch.set(doc(db, 'auditLogs', logId), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email, 160),
      action: 'Registered patient',
      entityType: 'patient',
      entityId: id,
      summary: `Registered ${payload.fullName} (${mrn}) with status ${payload.verificationStatus}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `patients/${id}`);
  }
}

export async function updatePatientStatus(
  user: User,
  patient: PatientRecord,
  verificationStatus: VerificationStatus,
  consentStatus: ConsentStatus
): Promise<void> {
  const path = `patients/${patient.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'patients', patient.id), {
      verificationStatus,
      consentStatus,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', generateDocId('log')), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email, 160),
      action: 'Updated patient verification',
      entityType: 'patient',
      entityId: patient.id,
      summary: `Set ${patient.fullName} verification to ${verificationStatus} and consent to ${consentStatus}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePatient(user: User, patient: PatientRecord): Promise<void> {
  const path = `patients/${patient.id}`;
  try {
    await deleteDoc(doc(db, 'patients', patient.id));
    await appendAuditLog(user, 'Removed patient record', 'patient', patient.id, `Removed ${patient.fullName} (${patient.mrn}).`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createAppointment(
  user: User,
  input: {
    patientId: string;
    patientName: string;
    clinician: string;
    department: string;
    visitType: string;
    scheduledAt: string;
    durationMin: number;
    notes?: string;
  }
): Promise<string> {
  const id = generateDocId('apt');
  const duration = Math.min(240, Math.max(10, Math.round(input.durationMin || 30)));
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'appointments', id), {
      ownerId: user.uid,
      patientId: sanitizeText(input.patientId, 128),
      patientName: sanitizeText(input.patientName, 120),
      clinician: sanitizeText(input.clinician, 120),
      department: sanitizeText(input.department, 80),
      visitType: sanitizeText(input.visitType, 80),
      scheduledAt: sanitizeText(input.scheduledAt, 40),
      durationMin: duration,
      status: 'scheduled' as AppointmentStatus,
      reminderStatus: 'not_sent' as ReminderStatus,
      notes: sanitizeText(input.notes, 800),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', generateDocId('log')), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email, 160),
      action: 'Scheduled appointment',
      entityType: 'appointment',
      entityId: id,
      summary: `Scheduled ${input.visitType} for ${input.patientName} with ${input.clinician} at ${input.scheduledAt}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `appointments/${id}`);
  }
}

export async function updateAppointmentStatus(
  user: User,
  appointment: AppointmentRecord,
  status: AppointmentStatus,
  reminderStatus: ReminderStatus
): Promise<void> {
  const path = `appointments/${appointment.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'appointments', appointment.id), {
      status,
      reminderStatus,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', generateDocId('log')), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email, 160),
      action: 'Updated appointment status',
      entityType: 'appointment',
      entityId: appointment.id,
      summary: `${appointment.patientName} (${appointment.scheduledAt}) marked ${status}, reminder ${reminderStatus}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createBillingInquiry(
  user: User,
  input: {
    patientId?: string;
    patientName: string;
    referenceCode?: string;
    payer: string;
    category: BillingCategory;
    amountCents: number;
    summary: string;
    draftReply?: string;
  }
): Promise<string> {
  const id = generateDocId('bil');
  const referenceCode = sanitizeIdToken(input.referenceCode, 'CLM');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'billingInquiries', id), {
      ownerId: user.uid,
      patientId: sanitizeText(input.patientId, 128),
      patientName: sanitizeText(input.patientName, 120),
      referenceCode,
      payer: sanitizeText(input.payer, 120),
      category: input.category,
      amountCents: Math.max(0, Math.min(100_000_000, Math.round(input.amountCents || 0))),
      status: (input.draftReply ? 'drafted' : 'open') as BillingStatus,
      summary: sanitizeText(input.summary, 1200),
      draftReply: sanitizeText(input.draftReply, 2000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', generateDocId('log')), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email, 160),
      action: 'Logged billing inquiry',
      entityType: 'billing',
      entityId: id,
      summary: `Created inquiry ${referenceCode} for ${input.patientName} (${input.payer}).`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `billingInquiries/${id}`);
  }
}

export async function updateBillingInquiry(
  user: User,
  inquiry: BillingInquiryRecord,
  status: BillingStatus,
  draftReply: string
): Promise<void> {
  const path = `billingInquiries/${inquiry.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'billingInquiries', inquiry.id), {
      status,
      draftReply: sanitizeText(draftReply, 2000),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', generateDocId('log')), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email, 160),
      action: 'Updated billing inquiry',
      entityType: 'billing',
      entityId: inquiry.id,
      summary: `Inquiry ${inquiry.referenceCode} updated to ${status}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createDocumentRecord(
  user: User,
  input: {
    patientId?: string;
    patientName: string;
    title: string;
    docType: AdminDocType;
    status: DocumentStatus;
    extractedSummary?: string;
    extractedPayer?: string;
    policyLast4?: string;
    fileName?: string;
  }
): Promise<string> {
  const id = generateDocId('doc');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'documents', id), {
      ownerId: user.uid,
      patientId: sanitizeText(input.patientId, 128),
      patientName: sanitizeText(input.patientName, 120),
      title: sanitizeText(input.title, 160),
      docType: input.docType,
      status: input.status,
      extractedSummary: sanitizeText(input.extractedSummary, 2000),
      extractedPayer: sanitizeText(input.extractedPayer, 120),
      policyLast4: sanitizeText(input.policyLast4, 12).slice(-4),
      fileName: sanitizeText(input.fileName, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', generateDocId('log')), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email, 160),
      action: 'Recorded document metadata',
      entityType: 'document',
      entityId: id,
      summary: `Logged ${input.docType.replace('_', ' ')} "${sanitizeText(input.title, 80)}" for ${input.patientName}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `documents/${id}`);
  }
}

export async function updateDocumentStatus(
  user: User,
  record: AdminDocumentRecord,
  status: DocumentStatus
): Promise<void> {
  const path = `documents/${record.id}`;
  try {
    await updateDoc(doc(db, 'documents', record.id), {
      status,
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog(
      user,
      'Updated document status',
      'document',
      record.id,
      `Marked "${record.title}" as ${status}.`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createReviewTask(
  user: User,
  input: {
    taskType: ReviewTaskType;
    priority: TaskPriority;
    title: string;
    patientName?: string;
    aiRationale: string;
    draftContent: string;
    privacyFlags?: string;
    targetRef?: string;
  }
): Promise<string> {
  const id = generateDocId('rev');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'reviewTasks', id), {
      ownerId: user.uid,
      taskType: input.taskType,
      priority: input.priority,
      status: 'pending_review' as ReviewTaskStatus,
      title: sanitizeText(input.title, 160),
      patientName: sanitizeText(input.patientName, 120),
      aiRationale: sanitizeText(input.aiRationale, 1200),
      draftContent: sanitizeText(input.draftContent, 3000),
      privacyFlags: sanitizeText(input.privacyFlags, 400),
      targetRef: sanitizeText(input.targetRef, 128),
      reviewerNote: '',
      reviewedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', generateDocId('log')), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email, 160),
      action: 'Queued AI draft for supervision',
      entityType: 'review_task',
      entityId: id,
      summary: `Queued "${sanitizeText(input.title, 90)}" (${input.priority}) for human review.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reviewTasks/${id}`);
  }
}

export async function saveReviewDraft(
  user: User,
  task: ReviewTaskRecord,
  draftContent: string,
  priority: TaskPriority
): Promise<void> {
  const path = `reviewTasks/${task.id}`;
  try {
    await updateDoc(doc(db, 'reviewTasks', task.id), {
      draftContent: sanitizeText(draftContent, 3000),
      priority,
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog(
      user,
      'Edited AI draft',
      'review_task',
      task.id,
      `Supervisor edited draft content on "${task.title}".`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resolveReviewTask(
  user: User,
  task: ReviewTaskRecord,
  decision: 'approved' | 'rejected' | 'escalated',
  reviewerNote: string
): Promise<void> {
  const path = `reviewTasks/${task.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'reviewTasks', task.id), {
      status: decision,
      reviewerNote: sanitizeText(reviewerNote, 800),
      reviewedBy: sanitizeText(user.email || user.uid, 128),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', generateDocId('log')), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email, 160),
      action:
        decision === 'approved'
          ? 'Approved AI action'
          : decision === 'rejected'
            ? 'Rejected AI action'
            : 'Escalated AI action',
      entityType: 'review_task',
      entityId: task.id,
      summary: `${decision.toUpperCase()}: "${task.title}"${reviewerNote ? ` — ${sanitizeText(reviewerNote, 200)}` : ''}`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Explicit user-triggered sample data seeding (<= 10 documents total for quota efficiency)
export async function seedSampleClinicData(user: User): Promise<void> {
  const pat1Id = generateDocId('pat');
  const pat2Id = generateDocId('pat');
  const apt1Id = generateDocId('apt');
  const apt2Id = generateDocId('apt');
  const bil1Id = generateDocId('bil');
  const doc1Id = generateDocId('doc');
  const rev1Id = generateDocId('rev');
  const rev2Id = generateDocId('rev');
  const log1Id = generateDocId('log');

  try {
    const batch = writeBatch(db);

    batch.set(doc(db, 'patients', pat1Id), {
      ownerId: user.uid,
      mrn: 'MRN-48210',
      fullName: 'Elena Rostova',
      dob: '1984-05-14',
      phone: '(555) 234-8910',
      email: 'e.rostova@example.org',
      insuranceProvider: 'BlueCross PPO',
      policyLast4: '7421',
      consentStatus: 'signed',
      verificationStatus: 'verified',
      intakeNotes: 'Annual outpatient follow-up; prefers morning SMS reminders.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'patients', pat2Id), {
      ownerId: user.uid,
      mrn: 'MRN-48211',
      fullName: 'Marcus Chen',
      dob: '1972-11-02',
      phone: '(555) 890-4421',
      email: 'm.chen@example.org',
      insuranceProvider: 'Aetna Select',
      policyLast4: '1908',
      consentStatus: 'pending',
      verificationStatus: 'pending_review',
      intakeNotes: 'New cardiology referral intake; HIPAA consent pending signature at desk.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'appointments', apt1Id), {
      ownerId: user.uid,
      patientId: pat1Id,
      patientName: 'Elena Rostova',
      clinician: 'Dr. Priya Nair',
      department: 'Internal Medicine',
      visitType: 'Annual Follow-Up',
      scheduledAt: '2026-12-24 09:30',
      durationMin: 30,
      status: 'confirmed',
      reminderStatus: 'sent',
      notes: 'Bring updated medication list.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'appointments', apt2Id), {
      ownerId: user.uid,
      patientId: pat2Id,
      patientName: 'Marcus Chen',
      clinician: 'Dr. Samuel Ortiz',
      department: 'Cardiology',
      visitType: 'New Patient Consult',
      scheduledAt: '2026-12-24 11:00',
      durationMin: 45,
      status: 'scheduled',
      reminderStatus: 'queued',
      notes: 'Referral packet pending verification.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'billingInquiries', bil1Id), {
      ownerId: user.uid,
      patientId: pat1Id,
      patientName: 'Elena Rostova',
      referenceCode: 'CLM-20914',
      payer: 'BlueCross PPO',
      category: 'copay_question',
      amountCents: 4500,
      status: 'drafted',
      summary: 'Patient asked why outpatient copay appeared as $45 instead of $30 on recent statement.',
      draftReply: 'Hello Elena, thank you for reaching out regarding reference CLM-20914. Our billing team is reviewing your BlueCross PPO copay tier for specialist vs. primary care visits. Please allow 2 business days for confirmation via the patient portal.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'documents', doc1Id), {
      ownerId: user.uid,
      patientId: pat2Id,
      patientName: 'Marcus Chen',
      title: 'Aetna Select Insurance Card (Front)',
      docType: 'insurance_card',
      status: 'pending_review',
      extractedSummary: 'Active PPO coverage detected. Subscriber matches intake name. Full member ID masked for privacy.',
      extractedPayer: 'Aetna Select',
      policyLast4: '1908',
      fileName: 'aetna_card_front.jpg',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'reviewTasks', rev1Id), {
      ownerId: user.uid,
      taskType: 'appointment_reminder',
      priority: 'routine',
      status: 'pending_review',
      title: 'Approve SMS reminder for Marcus Chen',
      patientName: 'Marcus Chen',
      aiRationale: 'New consult scheduled within 24 hours; HIPAA consent still pending so arrival check-in instructions are included.',
      draftContent: 'Hello Marcus, this is a reminder of your appointment with Dr. Samuel Ortiz in Cardiology on Dec 24 at 11:00 AM. Please arrive 15 minutes early with photo ID, your insurance card, and plan to complete intake consent. Reply C to confirm or call the desk to reschedule.',
      privacyFlags: 'No diagnoses referenced · Consent form reminder included',
      targetRef: apt2Id,
      reviewerNote: '',
      reviewedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'reviewTasks', rev2Id), {
      ownerId: user.uid,
      taskType: 'billing_reply',
      priority: 'high',
      status: 'pending_review',
      title: 'Review copay inquiry reply (CLM-20914)',
      patientName: 'Elena Rostova',
      aiRationale: 'Draft addresses statement discrepancy without making a binding payer coverage guarantee.',
      draftContent: 'Hello Elena, thank you for reaching out regarding reference CLM-20914. Our billing team is confirming your BlueCross PPO copay classification and will follow up within 2 business days through your patient portal. Please reply if you have an updated benefits summary.',
      privacyFlags: 'Masked policy ID · Human verification required before sending',
      targetRef: bil1Id,
      reviewerNote: '',
      reviewedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'auditLogs', log1Id), {
      ownerId: user.uid,
      actorId: user.uid,
      actorEmail: sanitizeText(user.email, 160),
      action: 'Loaded clinic sample workspace',
      entityType: 'system',
      entityId: 'seed',
      summary: 'Initialized 2 patients, 2 appointments, 1 billing inquiry, 1 document record, and 2 supervised review items.',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seedSampleClinicData');
  }
}
