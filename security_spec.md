# Security Specification — An Ninh Ca Trực

## 1. Data Invariants & Relationship Mapping

1. **Master Source of Truth for RBAC**:
   - **Admin**: Verified user whose email matches the bootstrapped admin (`resido.ken@gmail.com`) OR whose `uid` exists in `/admins/{uid}`.
   - **Authorized Report Recipient**: Verified user whose normalized email key exists in `/reportRecipients/{recipientId}` with `active == true`. Recipients with `scope == 'issues_only'` may ONLY read shift reports where `issueCount > 0`.
   - **Guard (Standard User)**: Verified user who owns their `/users/{uid}` profile and any `/shiftReports/{reportId}` where `guardUid == request.auth.uid`.
2. **Master Gate for Subcollections**:
   - `/shiftReports/{reportId}/incidentPhotos/{photoId}` MUST verify that parent `/shiftReports/{reportId}` exists. A guard can only attach or remove incident photos on their own report while `parent.status == 'in_progress'`.
3. **Terminal State Locking**:
   - Once `/shiftReports/{reportId}` transitions from `status: 'in_progress'` to `status: 'submitted'`, non-admin guards are permanently blocked from modifying or deleting the report or its photos. Only `isAdmin()` may update `incidentResolved`, `adminNote`, or reopen/edit a submitted report.
4. **PII Isolation**:
   - `/users/{uid}`, `/reportRecipients/{recipientId}`, and `/guardRoster/{rosterId}` contain personal emails/phones. Read access is strictly limited to `isAdmin()` or the exact owner (`uid == request.auth.uid` or matching verified email key). Blanket `isSignedIn()` reads are prohibited.
5. **Temporal & Volumetric Integrity**:
   - All `createdAt` / `updatedAt` timestamps must equal `request.time`.
   - Every string field has an explicit `.size()` bound; `items` list is strictly bounded to `.size() == 8`; `dataUrl` on incident photos is strictly bounded to `<= 220000` bytes.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)

1. **Unverified Admin Email Spoof**: User with `email: "resido.ken@gmail.com"`, `email_verified: false` attempts to list `/reportRecipients`.
2. **Self-Assigned Admin Escalation**: Standard guard attempts to create `/admins/{theirUid}`.
3. **Ghost / Shadow Field Injection**: Guard creates `/shiftReports/2026-12-06_morning` with an extra field `isApprovedByDirector: true`.
4. **Identity Spoofing on Report Creation**: Guard A creates a shift report with `guardUid: "guard_B_uid"`.
5. **Terminal State Tampering**: Guard A attempts to update `/shiftReports/2026-12-06_morning` after `status == 'submitted'`.
6. **Unauthorized Admin Note Injection**: Guard A updates an `in_progress` report and tries to modify `incidentResolved: true` or `adminNote: "OK"`.
7. **Orphaned Incident Photo Upload**: Guard A attempts to create `/shiftReports/non_existent_report/incidentPhotos/p1`.
8. **Cross-Guard Photo Tampering**: Guard B attempts to upload or delete a photo inside Guard A's report.
9. **Resource Poisoning via Oversized ID / String**: Attacker attempts to create a report with a 500-char ID or 2MB `adminNote` or `items.size() == 50`.
10. **PII Scraping on Users / Recipients**: Guard A attempts to `get` Guard B's `/users/guard_B` or `list` `/reportRecipients`.
11. **Timestamp Forgery**: Guard creates a shift report with client-forged `createdAt` not equal to `request.time`.
12. **Recipient Scope Escalation**: Report recipient configured with `scope: 'issues_only'` attempts to `get` or `list` a report with `issueCount == 0`.
