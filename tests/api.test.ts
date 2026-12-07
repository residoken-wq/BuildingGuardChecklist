import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEmptyItems, evaluateOnTime, SHIFT_DEFINITIONS } from '../src/constants/checklist';
import { getDb } from '../server/db';
import { purgeOldActivity } from '../server/activity';
import { sendOverdueSubmitEmails } from '../server/submitEmail';
import { bootstrapAdmin, closeDb, initDb } from '../server/db';
import { createApp } from '../server/index';
import { todayInVietnam } from '../server/routes/api';
import { isIpAllowed, parseAllowList } from '../server/ipAllow';
import { normalizePhone } from '../server/phone';

describe('BuildingGuardChecklist API & RBAC', () => {
  const app = createApp();
  let adminCookie = '';
  let guard1Cookie = '';
  let guard2Cookie = '';
  let recipientCookie = '';
  let guard1Uid = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SESSION_SECRET = 'test-session-secret-for-vitest';
    process.env.ADMIN_EMAIL = 'admin@example.com';
    process.env.DISABLE_RATE_LIMIT = 'true';

    const db = initDb(':memory:');
    const boot = bootstrapAdmin(db);
    expect(boot).not.toBeNull();
    const adminToken = new URL(boot!.inviteLink).searchParams.get('token')!;

    // Set password for admin & capture session cookie
    const setRes = await request(app)
      .post('/api/auth/set-password')
      .send({ token: adminToken, password: 'AdminPassword123!' });
    expect(setRes.status).toBe(200);
    adminCookie = setRes.headers['set-cookie'][0];

    // Admin creates Guard 1, Guard 2, and Recipient (issues_only)
    const g1Res = await request(app)
      .post('/api/users')
      .set('Cookie', adminCookie)
      .send({
        email: 'test01@example.com',
        fullName: 'Bảo vệ Test 01',
        role: 'guard',
        assignedShift: 'morning',
        active: true,
      });
    expect(g1Res.status).toBe(201);
    guard1Uid = g1Res.body.id;
    const g1Token = new URL(g1Res.body.inviteLink).searchParams.get('token')!;
    const g1Set = await request(app)
      .post('/api/auth/set-password')
      .send({ token: g1Token, password: 'GuardPassword123!' });
    guard1Cookie = g1Set.headers['set-cookie'][0];

    const g2Res = await request(app)
      .post('/api/users')
      .set('Cookie', adminCookie)
      .send({
        email: 'test02@example.com',
        fullName: 'Bảo vệ Test 02',
        role: 'guard',
        assignedShift: 'evening',
        active: true,
      });
    expect(g2Res.status).toBe(201);
    const g2Token = new URL(g2Res.body.inviteLink).searchParams.get('token')!;
    const g2Set = await request(app)
      .post('/api/auth/set-password')
      .send({ token: g2Token, password: 'GuardPassword123!' });
    guard2Cookie = g2Set.headers['set-cookie'][0];

    const recRes = await request(app)
      .post('/api/recipients')
      .set('Cookie', adminCookie)
      .send({
        email: 'recipient01@example.com',
        fullName: 'Quản lý Test 01',
        department: 'Ban Quản Lý',
        scope: 'issues_only',
        frequency: 'daily',
        preferredFormat: 'pdf',
        active: true,
      });
    expect(recRes.status).toBe(200);

    // Find recipient invite token from DB and set password
    const recUser = db
      .prepare("SELECT id FROM users WHERE email = 'recipient01@example.com'")
      .get() as { id: string };
    const { createPasswordToken } = await import('../server/db');
    const recToken = createPasswordToken(db, recUser.id, 'invite');
    const recSet = await request(app)
      .post('/api/auth/set-password')
      .send({ token: recToken, password: 'RecipientPassword123!' });
    recipientCookie = recSet.headers['set-cookie'][0];
  });

  afterAll(() => {
    closeDb();
  });

  it('GET /api/health returns { ok: true }', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('login succeeds with valid credentials and fails with wrong password', async () => {
    const okRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'test01@example.com', password: 'GuardPassword123!' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.role).toBe('guard');

    const badRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'test01@example.com', password: 'WrongPassword' });
    expect(badRes.status).toBe(401);

    const unauthMe = await request(app).get('/api/auth/me');
    expect(unauthMe.status).toBe(401);
  });

  it('guard cannot call admin endpoints', async () => {
    const usersRes = await request(app).get('/api/users').set('Cookie', guard1Cookie);
    expect(usersRes.status).toBe(403);

    const recRes = await request(app).get('/api/recipients').set('Cookie', guard1Cookie);
    expect(recRes.status).toBe(403);

    const logsRes = await request(app).get('/api/email/logs').set('Cookie', guard1Cookie);
    expect(logsRes.status).toBe(403);
  });

  it('guard cannot modify another guard report or a submitted report', async () => {
    const okItems = createEmptyItems().map((it) => ({
      ...it,
      status: 'ok' as const,
      completedAt: new Date().toISOString(),
    }));
    const reportId = `2026-12-07_morning_${guard1Uid}`;

    const draftRes = await request(app)
      .put(`/api/reports/${reportId}/draft`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-12-07', shiftType: 'morning', items: okItems });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.status).toBe('in_progress');

    // Guard 2 cannot edit Guard 1's draft
    const crossEdit = await request(app)
      .put(`/api/reports/${reportId}/draft`)
      .set('Cookie', guard2Cookie)
      .send({ date: '2026-12-07', shiftType: 'morning', items: okItems });
    expect(crossEdit.status).toBe(403);

    // Guard 1 submits the report
    const submitRes = await request(app)
      .post(`/api/reports/${reportId}/submit`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-12-07', shiftType: 'morning', items: okItems });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.status).toBe('submitted');
    expect(submitRes.body.submittedAt).toBeTruthy();

    // Guard 1 cannot edit or re-submit after submission
    const editAfterSubmit = await request(app)
      .put(`/api/reports/${reportId}/draft`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-12-07', shiftType: 'morning', items: okItems });
    expect(editAfterSubmit.status).toBe(403);

    // Guard 1 cannot delete report
    const deleteRes = await request(app)
      .delete(`/api/reports/${reportId}`)
      .set('Cookie', guard1Cookie);
    expect(deleteRes.status).toBe(403);
  });

  it('recipient with issues_only scope only sees reports with issueCount > 0', async () => {
    const issueItems = createEmptyItems().map((it, idx) => ({
      ...it,
      status: idx === 0 ? ('issue' as const) : ('ok' as const),
      note: idx === 0 ? 'Phát hiện cửa thoát hiểm bị chèn' : '',
      completedAt: new Date().toISOString(),
    }));
    const issueReportId = `2026-12-07_evening_${guard1Uid}`;

    // An issue without a photo cannot be submitted
    const noPhoto = await request(app)
      .post(`/api/reports/${issueReportId}/submit`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-12-07', shiftType: 'evening', items: issueItems });
    expect(noPhoto.status).toBe(400);
    expect(noPhoto.body.code).toBe('issue_photo_required');
    expect(noPhoto.body.itemIndexes).toEqual([issueItems[0].itemIndex]);

    // Save the draft, attach a photo to the issue item, then submit
    const draft = await request(app)
      .put(`/api/reports/${issueReportId}/draft`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-12-07', shiftType: 'evening', items: issueItems });
    expect(draft.status).toBe(200);
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const photo = await request(app)
      .post(`/api/reports/${issueReportId}/photos`)
      .set('Cookie', guard1Cookie)
      .field('itemIndex', String(issueItems[0].itemIndex))
      .attach('photo', tinyPng, { filename: 'test.png', contentType: 'image/png' });
    expect(photo.status).toBe(201);

    const submitIssue = await request(app)
      .post(`/api/reports/${issueReportId}/submit`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-12-07', shiftType: 'evening', items: issueItems });
    expect(submitIssue.status).toBe(200);
    expect(submitIssue.body.issueCount).toBe(1);
    expect(submitIssue.body.items[0].photoCount).toBe(1);

    const recList = await request(app).get('/api/reports').set('Cookie', recipientCookie);
    expect(recList.status).toBe(200);
    expect(Array.isArray(recList.body)).toBe(true);
    expect(recList.body.every((r: { issueCount: number }) => r.issueCount > 0)).toBe(true);
    expect(recList.body.some((r: { reportId: string }) => r.reportId === issueReportId)).toBe(true);

    // Admin sees both reports (0 issues and 1 issue)
    const adminList = await request(app).get('/api/reports').set('Cookie', adminCookie);
    expect(adminList.status).toBe(200);
    expect(adminList.body.length).toBeGreaterThanOrEqual(2);
  });

  async function userIdByEmail(email: string): Promise<string> {
    const res = await request(app).get('/api/users').set('Cookie', adminCookie);
    return (res.body as { id: string; email: string }[]).find((u) => u.email === email)!.id;
  }

  it('parses IP allowlists (IPv4, IPv6, CIDR, mapped addresses)', () => {
    const parsed = parseAllowList('10.0.0.0/24, 2001:db8::/32\n203.0.113.7 ; 10.0.0.0/24');
    expect(parsed.invalid).toEqual([]);
    expect(parsed.entries).toEqual(['10.0.0.0/24', '2001:db8::/32', '203.0.113.7']);
    expect(parseAllowList('10.0.0.300, abc, 10.0.0.0/33').invalid).toHaveLength(3);
    expect(isIpAllowed('', '1.2.3.4')).toBe(true);
    expect(isIpAllowed(parsed.normalized, '::ffff:10.0.0.42')).toBe(true);
    expect(isIpAllowed(parsed.normalized, '2001:db8:1::5')).toBe(true);
    expect(isIpAllowed(parsed.normalized, '10.0.1.1')).toBe(false);
  });

  it('per-user IP allowlist blocks login and open sessions from other IPs', async () => {
    const guard2Id = await userIdByEmail('test02@example.com');

    const bad = await request(app)
      .patch(`/api/users/${guard2Id}`)
      .set('Cookie', adminCookie)
      .send({ allowedIps: '10.0.0.0/24, not-an-ip' });
    expect(bad.status).toBe(400);

    const set = await request(app)
      .patch(`/api/users/${guard2Id}`)
      .set('Cookie', adminCookie)
      .send({ allowedIps: '10.0.0.0/24' });
    expect(set.status).toBe(200);
    expect(set.body.allowedIps).toBe('10.0.0.0/24');
    expect(set.body.role).toBe('guard');

    const inside = await request(app).get('/api/auth/me').set('Cookie', guard2Cookie).set('X-Forwarded-For', '10.0.0.5');
    expect(inside.status).toBe(200);
    expect(inside.body.clientIp).toBe('10.0.0.5');

    const outside = await request(app).get('/api/reports').set('Cookie', guard2Cookie).set('X-Forwarded-For', '203.0.113.9');
    expect(outside.status).toBe(403);
    expect(outside.body.code).toBe('ip_not_allowed');

    const loginOutside = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.9')
      .send({ email: 'test02@example.com', password: 'GuardPassword123!' });
    expect(loginOutside.status).toBe(403);

    const loginInside = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '10.0.0.9')
      .send({ email: 'test02@example.com', password: 'GuardPassword123!' });
    expect(loginInside.status).toBe(200);
    const listed = await request(app).get('/api/users').set('Cookie', adminCookie);
    const g2 = (listed.body as { email: string; lastLoginIp: string }[]).find((u) => u.email === 'test02@example.com')!;
    expect(g2.lastLoginIp).toBe('10.0.0.9');

    // Clearing the list allows any IP again
    await request(app).patch(`/api/users/${guard2Id}`).set('Cookie', adminCookie).send({ allowedIps: '' });
    const again = await request(app).get('/api/auth/me').set('Cookie', guard2Cookie).set('X-Forwarded-For', '203.0.113.9');
    expect(again.status).toBe(200);
  });

  it('admin cannot lock themselves out or demote themselves', async () => {
    const adminId = await userIdByEmail('admin@example.com');
    const lockout = await request(app)
      .patch(`/api/users/${adminId}`)
      .set('Cookie', adminCookie)
      .send({ allowedIps: '10.9.9.9' });
    expect(lockout.status).toBe(400);

    const demote = await request(app).patch(`/api/users/${adminId}`).set('Cookie', adminCookie).send({ role: 'guard' });
    expect(demote.status).toBe(400);

    const deactivate = await request(app).patch(`/api/users/${adminId}`).set('Cookie', adminCookie).send({ active: false });
    expect(deactivate.status).toBe(400);
  });

  it('admin can add another admin; saving a shift for that email keeps the admin role', async () => {
    const created = await request(app)
      .post('/api/users')
      .set('Cookie', adminCookie)
      .send({ email: 'admin02@example.com', fullName: 'Quản trị Test 02', role: 'admin' });
    expect(created.status).toBe(201);
    expect(created.body.role).toBe('admin');
    expect(created.body.hasPassword).toBe(false);
    expect(created.body.inviteLink).toContain('/set-password?token=');

    // Legacy upsert without a role (e.g. the shift form) must not demote the admin
    const upsert = await request(app)
      .post('/api/users')
      .set('Cookie', adminCookie)
      .send({ email: 'admin02@example.com', fullName: 'Quản trị Test 02', assignedShift: 'evening' });
    expect(upsert.status).toBe(200);
    expect(upsert.body.role).toBe('admin');

    const admin2Token = new URL(created.body.inviteLink).searchParams.get('token')!;
    const admin2Set = await request(app)
      .post('/api/auth/set-password')
      .send({ token: admin2Token, password: 'Admin2Password123!' });
    expect(admin2Set.body.session.role).toBe('admin');
    const admin2Cookie = admin2Set.headers['set-cookie'][0];
    expect((await request(app).get('/api/users').set('Cookie', admin2Cookie)).status).toBe(200);

    const resend = await request(app).post(`/api/users/${created.body.id}/invite`).set('Cookie', adminCookie);
    expect(resend.status).toBe(200);

    // With two admins, one can be demoted; the remaining one is then the last admin
    const demoted = await request(app)
      .patch(`/api/users/${created.body.id}`)
      .set('Cookie', adminCookie)
      .send({ role: 'recipient' });
    expect(demoted.status).toBe(200);
    expect((await request(app).get('/api/users').set('Cookie', admin2Cookie)).status).toBe(403);
  });

  it('normalizes Vietnamese phone numbers', () => {
    expect(normalizePhone('0912 345 678')).toBe('0912345678');
    expect(normalizePhone('+84 912.345.678')).toBe('0912345678');
    expect(normalizePhone('84912345678')).toBe('0912345678');
    expect(normalizePhone('')).toBe('');
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('abc')).toBeNull();
  });

  it('guard logs in with phone + password; phone-only accounts need a starting password', async () => {
    const noPassword = await request(app)
      .post('/api/users')
      .set('Cookie', adminCookie)
      .send({ phone: '0900000001', fullName: 'Bảo vệ Test 03', role: 'guard' });
    expect(noPassword.status).toBe(400);

    const created = await request(app)
      .post('/api/users')
      .set('Cookie', adminCookie)
      .send({ phone: '+84 900 000 001', fullName: 'Bảo vệ Test 03', role: 'guard', assignedShift: 'evening', password: 'PhonePass123' });
    expect(created.status).toBe(201);
    expect(created.body.phone).toBe('0900000001');
    expect(created.body.email).toBe('');
    expect(created.body.hasPassword).toBe(true);
    expect(created.body.inviteLink).toBeNull();

    const dup = await request(app)
      .post('/api/users')
      .set('Cookie', adminCookie)
      .send({ phone: '0900000001', fullName: 'Trùng số', password: 'PhonePass123' });
    expect(dup.status).toBe(400);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: '0900 000 001', password: 'PhonePass123' });
    expect(login.status).toBe(200);
    expect(login.body.role).toBe('guard');
    expect(login.body.user.email).toBe('');
    const phoneCookie = login.headers['set-cookie'][0];

    const wrong = await request(app).post('/api/auth/login').send({ email: '0900000001', password: 'nope-nope' });
    expect(wrong.status).toBe(401);

    // Report created by a phone-only guard carries no fake email
    const items = createEmptyItems().map((it) => ({ ...it, status: 'ok' as const }));
    const draft = await request(app)
      .put(`/api/reports/2026-11-08_evening_${created.body.id}/draft`)
      .set('Cookie', phoneCookie)
      .send({ date: '2026-11-08', shiftType: 'evening', items });
    expect(draft.status).toBe(200);
    expect(draft.body.guardEmail).toBe('');

    // Admin resets the password (no email to send a reset link to)
    const reset = await request(app)
      .patch(`/api/users/${created.body.id}`)
      .set('Cookie', adminCookie)
      .send({ password: 'NewPhonePass456' });
    expect(reset.status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: '0900000001', password: 'PhonePass123' })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: '0900000001', password: 'NewPhonePass456' })).status).toBe(200);

    // A phone-only account must keep its phone; invites are refused
    const dropPhone = await request(app).patch(`/api/users/${created.body.id}`).set('Cookie', adminCookie).send({ phone: '' });
    expect(dropPhone.status).toBe(400);
    const invite = await request(app).post(`/api/users/${created.body.id}/invite`).set('Cookie', adminCookie);
    expect(invite.status).toBe(400);

    // An email account can also get a phone and then log in with either
    const g1Id = await userIdByEmail('test01@example.com');
    expect((await request(app).patch(`/api/users/${g1Id}`).set('Cookie', adminCookie).send({ phone: '0900000001' })).status).toBe(400);
    expect((await request(app).patch(`/api/users/${g1Id}`).set('Cookie', adminCookie).send({ phone: '0900000002' })).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: '0900000002', password: 'GuardPassword123!' })).status).toBe(200);
  });
  it('admin edits a shift: deadline, start time and an added checklist item', async () => {
    const before = (await request(app).get('/api/shift-config').set('Cookie', guard1Cookie)).body;
    expect(before.evening.items).toHaveLength(8);

    // Guards can read the settings but not change them
    const denied = await request(app).put('/api/shift-config/evening').set('Cookie', guard1Cookie).send(before.evening);
    expect(denied.status).toBe(403);

    // Invalid input is rejected
    const bad = await request(app)
      .put('/api/shift-config/evening')
      .set('Cookie', adminCookie)
      .send({ ...before.evening, deadline: '25:00' });
    expect(bad.status).toBe(400);
    const clash = await request(app)
      .put('/api/shift-config/evening')
      .set('Cookie', adminCookie)
      .send({ ...before.evening, startTime: before.morning.startTime });
    expect(clash.status).toBe(400);

    // Add an item (no itemIndex), drop item 8, move the deadline past midnight
    const items = [
      ...before.evening.items.slice(0, 7),
      { title: 'Kiểm tra camera an ninh (hạng mục test)' },
    ];
    const saved = await request(app)
      .put('/api/shift-config/evening')
      .set('Cookie', adminCookie)
      .send({ ...before.evening, startTime: '17:00', deadline: '01:30', items });
    expect(saved.status).toBe(200);
    const evening = saved.body.evening;
    expect(evening.items).toHaveLength(8);
    const added = evening.items[7];
    expect(added.itemIndex).toBeGreaterThan(8);
    expect(added.title).toBe('Kiểm tra camera an ninh (hạng mục test)');
    expect(SHIFT_DEFINITIONS.evening.deadlineLabel).toBe('01:30');

    // Deadline 01:30 < start 17:00 → it falls on the next day
    expect(evaluateOnTime('evening', '2026-12-07', new Date(2026, 11, 8, 1, 0))).toBe(true);
    expect(evaluateOnTime('evening', '2026-12-07', new Date(2026, 11, 8, 2, 0))).toBe(false);

    // Guard reports now use the new item list; titles are stored with the report
    const guardItems = createEmptyItems('evening').map((it) => ({ ...it, status: 'ok' as const }));
    expect(guardItems.map((i) => i.itemIndex)).toContain(added.itemIndex);
    const reportId = `2026-11-09_evening_${guard1Uid}`;
    const draft = await request(app)
      .put(`/api/reports/${reportId}/draft`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-11-09', shiftType: 'evening', items: guardItems });
    expect(draft.status).toBe(200);
    expect(draft.body.items.find((i: { itemIndex: number }) => i.itemIndex === added.itemIndex).title).toBe(added.title);

    // Unknown item indices are refused
    const forged = await request(app)
      .put(`/api/reports/${reportId}/draft`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-11-09', shiftType: 'evening', items: [...guardItems, { itemIndex: 999, status: 'ok' }] });
    expect(forged.status).toBe(400);

    // Renaming the item later does not change the stored report
    const renamed = evening.items.map((it: { itemIndex: number; title: string }) =>
      it.itemIndex === added.itemIndex ? { ...it, title: 'Tên mới' } : it,
    );
    expect((await request(app).put('/api/shift-config/evening').set('Cookie', adminCookie).send({ ...evening, items: renamed })).status).toBe(200);
    const submit = await request(app)
      .post(`/api/reports/${reportId}/submit`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-11-09', shiftType: 'evening', items: guardItems });
    expect(submit.status).toBe(200);
    expect(submit.body.items.find((i: { itemIndex: number }) => i.itemIndex === added.itemIndex).title).toBe('Tên mới');

    // Reset restores the built-in defaults
    const reset = await request(app).delete('/api/shift-config/evening').set('Cookie', adminCookie);
    expect(reset.status).toBe(200);
    expect(reset.body.evening.items).toHaveLength(8);
    expect(SHIFT_DEFINITIONS.evening.startTime).toBe(before.evening.startTime);
  });

  it('records per-user activity, visible to admins only, and purges entries after 180 days', async () => {
    const login = await request(app).post('/api/auth/login').send({ email: 'test01@example.com', password: 'wrong-password' });
    expect(login.status).toBe(401);

    expect((await request(app).get('/api/activity').set('Cookie', guard1Cookie)).status).toBe(403);

    const res = await request(app).get(`/api/activity?userId=${guard1Uid}&limit=200`).set('Cookie', adminCookie);
    expect(res.status).toBe(200);
    expect(res.body.retentionDays).toBe(180);
    const actions = res.body.entries.map((e: { action: string }) => e.action);
    expect(actions).toContain('auth.login-failed');
    expect(actions).toContain('report.submit');
    expect(res.body.entries.every((e: { userId: string }) => e.userId === guard1Uid)).toBe(true);
    // Nothing secret is stored
    expect(JSON.stringify(res.body)).not.toContain('wrong-password');

    const all = await request(app).get('/api/activity?limit=200').set('Cookie', adminCookie);
    expect(all.body.entries.map((e: { action: string }) => e.action)).toContain('shift-config.update');

    // Retention
    const db = getDb();
    db.prepare(
      `INSERT INTO activity_log (user_id, user_label, action, created_at) VALUES (?, 'old', 'auth.login', ?)`,
    ).run(guard1Uid, new Date(Date.now() - 181 * 24 * 3600 * 1000).toISOString());
    db.prepare(
      `INSERT INTO activity_log (user_id, user_label, action, created_at) VALUES (?, 'recent', 'auth.login', ?)`,
    ).run(guard1Uid, new Date(Date.now() - 179 * 24 * 3600 * 1000).toISOString());
    expect(purgeOldActivity()).toBe(1);
    const labels = (db.prepare('SELECT user_label FROM activity_log').all() as { user_label: string }[]).map((r) => r.user_label);
    expect(labels).toContain('recent');
    expect(labels).not.toContain('old');
  });
  it('emails the submitted report (summary + PDF) to recipients once, with a no-PDF fallback', async () => {
    const addRec = await request(app)
      .post('/api/recipients')
      .set('Cookie', adminCookie)
      .send({ email: 'recipient02@example.com', fullName: 'Quản lý Test 02', scope: 'all', frequency: 'daily' });
    expect(addRec.status).toBe(200);

    const okItems = createEmptyItems('evening').map((it) => ({ ...it, status: 'ok' as const, completedAt: new Date().toISOString() }));
    const reportId = `2026-11-20_evening_${guard1Uid}`;
    const submit = await request(app)
      .post(`/api/reports/${reportId}/submit`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-11-20', shiftType: 'evening', items: okItems });
    expect(submit.status).toBe(200);
    expect(submit.body.emailPending).toBe(true);

    // Another guard cannot send it
    const other = await request(app).post(`/api/reports/${reportId}/email`).set('Cookie', guard2Cookie).send({});
    expect(other.status).toBe(403);

    // The device uploads the PDF; only the "all" recipient gets a report without issues
    const fakePdf = Buffer.from('%PDF-1.4\n% test\n').toString('base64');
    const sent = await request(app)
      .post(`/api/reports/${reportId}/email`)
      .set('Cookie', guard1Cookie)
      .send({ pdfBase64: `data:application/pdf;base64,${fakePdf}`, pdfFilename: 'Checklist_2026-11-20_CaB.pdf' });
    expect(sent.status).toBe(200);
    expect(sent.body.recipientCount).toBe(1);
    expect(sent.body.withPdf).toBe(true);
    expect(sent.body.skippedCount).toBe(1); // SMTP is not configured in tests
    const logged = getDb()
      .prepare("SELECT to_email FROM email_log WHERE subject LIKE '[Báo cáo ca trực]%'")
      .all() as { to_email: string }[];
    expect(logged.map((r) => r.to_email)).toEqual(['recipient02@example.com']);

    // Sent exactly once
    const again = await request(app).post(`/api/reports/${reportId}/email`).set('Cookie', guard1Cookie).send({ pdfBase64: fakePdf });
    expect(again.body.alreadyHandled).toBe(true);

    // Fallback: the PDF never arrives → the cron job sends the summary without it
    const reportId2 = `2026-11-21_evening_${guard1Uid}`;
    const submit2 = await request(app)
      .post(`/api/reports/${reportId2}/submit`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-11-21', shiftType: 'evening', items: okItems });
    expect(submit2.body.emailPending).toBe(true);
    expect(await sendOverdueSubmitEmails('http://localhost')).toBe(0); // not due yet
    // (reports submitted by earlier tests are also still waiting, so at least this one)
    expect(await sendOverdueSubmitEmails('http://localhost', new Date(Date.now() + 4 * 60 * 1000))).toBeGreaterThanOrEqual(1);
    const status = getDb().prepare('SELECT submit_email_status FROM shift_reports WHERE report_id = ?').get(reportId2) as {
      submit_email_status: string;
    };
    expect(status.submit_email_status).toBe('sent');

    // Turned off in the export settings → nothing is queued
    const cfg = (await request(app).get('/api/export-config').set('Cookie', adminCookie)).body;
    expect(cfg.emailOnSubmit).toBe(true);
    expect((await request(app).put('/api/export-config').set('Cookie', adminCookie).send({ ...cfg, emailOnSubmit: false })).status).toBe(200);
    const submit3 = await request(app)
      .post(`/api/reports/2026-11-22_evening_${guard1Uid}/submit`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-11-22', shiftType: 'evening', items: okItems });
    expect(submit3.body.emailPending).toBe(false);
  });
  it('refuses reports for tomorrow or later (Vietnam date)', async () => {
    const tomorrow = todayInVietnam(new Date(Date.now() + 24 * 3600 * 1000));
    const items = createEmptyItems('morning').map((it) => ({ ...it, status: 'ok' as const }));
    for (const route of ['draft', 'submit'] as const) {
      const r = request(app)[route === 'draft' ? 'put' : 'post'](`/api/reports/${tomorrow}_morning_${guard1Uid}/${route}`);
      const res = await r.set('Cookie', guard1Cookie).send({ date: tomorrow, shiftType: 'morning', items });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('future_date');
    }
    // Admins cannot either
    const admin = await request(app)
      .put(`/api/reports/${tomorrow}_morning_x/draft`)
      .set('Cookie', adminCookie)
      .send({ date: tomorrow, shiftType: 'morning', items });
    expect(admin.status).toBe(400);
    // Today is fine (own report id: earlier tests already submitted today's morning report)
    const today = todayInVietnam();
    const ok = await request(app)
      .put(`/api/reports/${today}_morning_${guard1Uid}_today-check/draft`)
      .set('Cookie', guard1Cookie)
      .send({ date: today, shiftType: 'morning', items });
    expect([ok.status, ok.body.error]).toEqual([200, undefined]);
  });
});
