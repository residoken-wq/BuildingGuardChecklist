import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEmptyItems } from '../src/constants/checklist';
import { bootstrapAdmin, closeDb, initDb } from '../server/db';
import { createApp } from '../server/index';
import { isIpAllowed, parseAllowList } from '../server/ipAllow';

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

    const submitIssue = await request(app)
      .post(`/api/reports/${issueReportId}/submit`)
      .set('Cookie', guard1Cookie)
      .send({ date: '2026-12-07', shiftType: 'evening', items: issueItems });
    expect(submitIssue.status).toBe(200);
    expect(submitIssue.body.issueCount).toBe(1);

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
});
