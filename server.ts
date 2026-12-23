import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL = 'gemini-helium';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.use(express.json({ limit: '10mb' }));

// Minimal per-IP in-memory rate limit for AI inference routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 30;

function rateLimit(req: Request, res: Response, next: NextFunction): void {
  const key = req.ip || 'local';
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    next();
    return;
  }
  if (bucket.count >= RATE_LIMIT) {
    res.status(429).json({ error: 'Too many agent requests. Please wait a minute and try again.' });
    return;
  }
  bucket.count += 1;
  next();
}

const intakeRequestSchema = z.object({
  message: z.string().trim().min(4).max(5000),
  mode: z.enum(['auto', 'registration', 'scheduling', 'billing', 'insurance', 'document']).default('auto'),
  followUpInstruction: z.string().trim().max(1000).optional(),
  priorSummary: z.string().trim().max(3000).optional(),
  attachment: z
    .object({
      mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']),
      base64Data: z.string().min(10).max(8_000_000),
      fileName: z.string().max(160),
    })
    .optional(),
});

const reminderSchema = z.object({
  patientName: z.string().trim().min(2).max(120),
  clinician: z.string().trim().min(2).max(120),
  department: z.string().trim().min(2).max(80),
  visitType: z.string().trim().min(2).max(80),
  scheduledAt: z.string().trim().min(4).max(60),
  channel: z.enum(['sms', 'email', 'portal']).default('sms'),
});

const billingReplySchema = z.object({
  patientName: z.string().trim().min(2).max(120),
  referenceCode: z.string().trim().min(2).max(32),
  payer: z.string().trim().min(1).max(120),
  category: z.string().trim().min(2).max(60),
  amountFormatted: z.string().trim().min(1).max(32),
  summary: z.string().trim().min(4).max(1200),
});

function extractApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return { status: 403, message: 'The Gemini API key could not be verified. Please check Settings > Secrets.' };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return { status: 429, message: 'AI request quota reached. Please retry shortly or check Settings > Secrets.' };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return { status: 404, message: 'The requested AI model endpoint was not found.' };
  }
  return { status: 500, message: 'Unable to complete the AI administrative request right now. Please try again.' };
}

function ensureApiKey(res: Response): boolean {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.',
    });
    return false;
  }
  return true;
}

const AGENT_TRIAGE_SCHEMA = {
  type: 'object',
  properties: {
    taskType: {
      type: 'string',
      enum: [
        'patient_registration',
        'appointment_schedule',
        'appointment_reminder',
        'insurance_verification',
        'billing_reply',
        'document_triage',
      ],
    },
    priority: { type: 'string', enum: ['routine', 'high', 'urgent'] },
    title: { type: 'string', description: 'Concise 4-8 word administrative task title.' },
    patientName: { type: 'string', description: 'Extracted patient full name or empty string if absent.' },
    mrn: { type: 'string', description: 'Extracted MRN or suggested blank string.' },
    dob: { type: 'string', description: 'Extracted date of birth (YYYY-MM-DD) or empty string.' },
    phone: { type: 'string', description: 'Extracted contact phone or empty string.' },
    email: { type: 'string', description: 'Extracted contact email or empty string.' },
    insuranceProvider: { type: 'string', description: 'Detected payer or insurer name.' },
    policyLast4: { type: 'string', description: 'Last 4 digits/chars only of member or policy ID. NEVER return full SSN or full sensitive IDs.' },
    docType: {
      type: 'string',
      enum: ['insurance_card', 'referral', 'intake_form', 'prior_auth', 'eob', 'other'],
    },
    suggestedClinician: { type: 'string', description: 'Suggested clinician name if scheduling.' },
    suggestedDepartment: { type: 'string', description: 'Suggested department name.' },
    suggestedVisitType: { type: 'string', description: 'Visit type such as New Patient Intake or Follow-Up.' },
    suggestedSlot: { type: 'string', description: 'Suggested appointment date/time string.' },
    billingAmountCents: { type: 'integer', description: 'Monetary amount in cents if billing-related, else 0.' },
    billingCategory: {
      type: 'string',
      enum: ['claim_status', 'copay_question', 'prior_auth', 'statement_dispute', 'coverage_check'],
    },
    privacyFlags: {
      type: 'array',
      items: { type: 'string' },
      description: 'Short privacy/supervision observations, e.g. Masked full policy number, Confirm verbal consent before sending.',
    },
    aiRationale: {
      type: 'string',
      description: 'Brief 1-2 sentence explanation for the human supervisor explaining why this action and priority were chosen.',
    },
    draftCommunication: {
      type: 'string',
      description: 'Privacy-safe drafted patient message, reminder, or billing response ready for human review. Never include sensitive diagnoses or full policy numbers.',
    },
    missingInfo: {
      type: 'array',
      items: { type: 'string' },
      description: 'List of missing details the staff coordinator should verify before approving.',
    },
  },
  required: [
    'taskType',
    'priority',
    'title',
    'patientName',
    'mrn',
    'dob',
    'phone',
    'email',
    'insuranceProvider',
    'policyLast4',
    'docType',
    'suggestedClinician',
    'suggestedDepartment',
    'suggestedVisitType',
    'suggestedSlot',
    'billingAmountCents',
    'billingCategory',
    'privacyFlags',
    'aiRationale',
    'draftCommunication',
    'missingInfo',
  ],
};

// POST /api/agent/triage — Multimodal & text administrative task orchestration
app.post('/api/agent/triage', rateLimit, async (req: Request, res: Response) => {
  if (!ensureApiKey(res)) return;

  const parsed = intakeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request payload.', details: parsed.error.flatten() });
    return;
  }

  const { message, mode, followUpInstruction, priorSummary, attachment } = parsed.data;

  const systemInstruction = [
    'You are MediAdmin AI, a HIPAA-mindful healthcare administrative operations agent supporting human coordinators.',
    'Classify and structure routine healthcare administrative tasks: patient registration, appointment scheduling, appointment reminders, insurance documentation, billing inquiries, and document handling.',
    'STRICT PRIVACY RULES:',
    '1. Never output full SSNs, credit card numbers, or full insurance member IDs. Only keep the last 4 characters in policyLast4.',
    '2. Drafted patient-facing communications must NEVER disclose clinical diagnoses, test results, or sensitive medical conditions over SMS/email.',
    '3. Every action requires human supervision before sending or finalizing. Flag any missing consent, identity check, or payer verification in privacyFlags and missingInfo.',
    '4. Never invent patient clinical advice or give medical diagnoses.',
  ].join('\n');

  const promptParts: string[] = [
    `Requested workflow focus: ${mode}`,
    `Coordinator input:\n${message}`,
  ];
  if (priorSummary) {
    promptParts.push(`Previous structured summary:\n${priorSummary}`);
  }
  if (followUpInstruction) {
    promptParts.push(`Follow-up adjustment requested by coordinator:\n${followUpInstruction}`);
  }

  const inputBlocks = attachment
    ? [
        {
          type: attachment.mimeType === 'application/pdf' ? ('document' as const) : ('image' as const),
          mime_type: attachment.mimeType,
          data: attachment.base64Data,
        },
        {
          type: 'text' as const,
          text: `${promptParts.join('\n\n')}\n\nAttached file name: ${attachment.fileName}`,
        },
      ]
    : promptParts.join('\n\n');

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      input: inputBlocks,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: AGENT_TRIAGE_SCHEMA,
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'The AI agent returned an empty response.' });
      return;
    }

    const result = JSON.parse(rawText);
    // Double-check policyLast4 redaction on server side
    if (typeof result.policyLast4 === 'string' && result.policyLast4.length > 4) {
      result.policyLast4 = result.policyLast4.slice(-4);
    }

    res.json({ result });
  } catch (err) {
    const mapped = extractApiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// POST /api/agent/draft-reminder — Privacy-safe appointment reminder draft
app.post('/api/agent/draft-reminder', rateLimit, async (req: Request, res: Response) => {
  if (!ensureApiKey(res)) return;

  const parsed = reminderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid appointment reminder payload.' });
    return;
  }

  const { patientName, clinician, department, visitType, scheduledAt, channel } = parsed.data;
  const firstName = patientName.split(/\s+/)[0] || 'Patient';

  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      system_instruction:
        'You draft concise, warm, HIPAA-safe healthcare appointment reminders for human coordinator review. Never include diagnoses or sensitive medical details. Return JSON strictly matching the schema.',
      input: `Draft a ${channel.toUpperCase()} appointment reminder for ${firstName} (full record: ${patientName}) with ${clinician} in ${department} (${visitType}) scheduled at ${scheduledAt}. Include a confirm/reschedule instruction and arrival note (15 minutes early with photo ID and insurance card).`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            subject: { type: 'string' },
            message: { type: 'string' },
            privacyNote: { type: 'string' },
          },
          required: ['subject', 'message', 'privacyNote'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Empty reminder draft received.' });
      return;
    }
    res.json({ result: JSON.parse(rawText) });
  } catch (err) {
    const mapped = extractApiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// POST /api/agent/draft-billing-reply — Draft billing/insurance inquiry response
app.post('/api/agent/draft-billing-reply', rateLimit, async (req: Request, res: Response) => {
  if (!ensureApiKey(res)) return;

  const parsed = billingReplySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid billing inquiry payload.' });
    return;
  }

  const d = parsed.data;
  try {
    const interaction = await ai.interactions.create({
      model: MODEL,
      system_instruction:
        'You draft clear, empathetic, accurate healthcare billing inquiry responses for human supervisor approval. Do not make binding legal or coverage guarantees. Always encourage verification via the payer portal or billing desk. Do not include full member IDs or diagnoses.',
      input: `Patient: ${d.patientName}\nReference: ${d.referenceCode}\nPayer: ${d.payer}\nCategory: ${d.category}\nAmount: ${d.amountFormatted}\nInquiry summary: ${d.summary}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            replyDraft: { type: 'string' },
            aiRationale: { type: 'string' },
            recommendedPriority: { type: 'string', enum: ['routine', 'high', 'urgent'] },
            privacyNote: { type: 'string' },
          },
          required: ['replyDraft', 'aiRationale', 'recommendedPriority', 'privacyNote'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Empty billing draft received.' });
      return;
    }
    res.json({ result: JSON.parse(rawText) });
  } catch (err) {
    const mapped = extractApiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MediAdmin AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
