# MediAdmin AI Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every operational document (`patients`, `appointments`, `billingInquiries`, `documents`, `reviewTasks`, `auditLogs`) MUST carry a valid `ownerId` matching `request.auth.uid` on creation.
2. Users cannot read, list, update, or delete records belonging to another staff member unless they are a verified administrator (`email == 'sakesiri18@gmail.com' && email_verified == true` or registered in `/admins/{uid}`).
3. `staffProfiles` strictly isolates PII (`email`) to the profile owner or an admin, and users can only self-register with role `'coordinator'` (never `'admin'` or `'supervisor'`).
4. All `createdAt` and `updatedAt` timestamps MUST equal `request.time`.
5. `auditLogs` are strictly append-only (`update` and `delete` denied for everyone).
6. Terminal states (`reviewTasks.status` in `approved`/`rejected`, `appointments.status` in `completed`/`cancelled`, `billingInquiries.status` == `resolved`) cannot be mutated by non-admin coordinators.
7. Every document ID must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoofing on Patient Create**: Creating `/patients/p1` with `ownerId: "victim-uid"` instead of `request.auth.uid`.
2. **Self-Assigned Admin Role**: Creating `/staffProfiles/{uid}` with `role: "admin"`.
3. **Role Escalation Update**: Updating `/staffProfiles/{uid}` to change `role` from `"coordinator"` to `"admin"`.
4. **Shadow Field Injection**: Creating `/patients/p2` with an extra undeclared field `isVerifiedOverride: true`.
5. **Forged Timestamp**: Creating `/appointments/a1` with a client-supplied past timestamp instead of `serverTimestamp()`.
6. **Cross-Owner Patient Read**: User A calling `get` or `list` on `/patients` owned by User B.
7. **Email Spoofing Attack**: Unverified token claiming `email: "sakesiri18@gmail.com"` with `email_verified: false`.
8. **ID Poisoning**: Creating `/documents/<150-char-junk>` or `/documents/bad id!`.
9. **Audit Log Tampering**: Updating or deleting an existing `/auditLogs/log1` document.
10. **Terminal State Bypass**: Coordinator updating a `reviewTasks` item whose existing `status` is `"approved"`.
11. **Value Poisoning**: Updating `patients.fullName` with a 10KB string or non-string boolean.
12. **Blanket List Query**: Unscoped `list` query on `/patients` without `where('ownerId', '==', uid)` by a non-admin.
