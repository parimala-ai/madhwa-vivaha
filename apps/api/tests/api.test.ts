import 'dotenv/config';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildWhatsAppUrl } from '@madhwa/shared';
import { buildApp } from '../src/app.js';
import { SupabaseStorageService } from '../src/services/storage.js';
import type { AppEnv } from '../src/config/env.js';

const testDbUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://postgres:postgres@127.0.0.1:5432/madhwa_vivaha_test?schema=vivaha.test';

const testSchema = new URL(testDbUrl).searchParams.get('schema') || 'vivaha.test';
if (!/^[a-zA-Z0-9_.]+$/.test(testSchema)) {
  throw new Error(`Invalid test schema name: ${testSchema}`);
}

const prisma = new PrismaClient({
  datasources: { db: { url: testDbUrl } }
});

const testEnv: AppEnv = {
  NODE_ENV: 'test',
  PORT: 4099,
  HOST: '127.0.0.1',
  DATABASE_URL: testDbUrl,
  TEST_DATABASE_URL: testDbUrl,
  SESSION_SECRET: 'vitest-secret-key-at-least-32-characters-long',
  OTP_MODE: 'demo',
  STORAGE_MODE: 'local',
  CORS_ORIGIN: 'http://127.0.0.1:3000',
  ADMIN_PASSWORD: 'TestAdmin@2026'
};

let tmpUploads = '';
let app: Awaited<ReturnType<typeof buildApp>>;

async function makeSamplePngBuffer(): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 64,
      channels: 3,
      background: { r: 0, g: 70, b: 64 }
    }
  })
    .png()
    .toBuffer();
}

describe('Madhwa Vivaha API & Security Integration Tests', () => {
  beforeAll(async () => {
    tmpUploads = await fs.mkdtemp(path.join(os.tmpdir(), 'mv-test-uploads-'));
    await prisma.$executeRawUnsafe(
      `TRUNCATE TABLE "${testSchema}"."AuditLog", "${testSchema}"."Report", "${testSchema}"."ContactRequest", "${testSchema}"."ProfilePhoto", "${testSchema}"."Profile", "${testSchema}"."InviteLink", "${testSchema}"."RegistrationRequest", "${testSchema}"."Session", "${testSchema}"."OtpChallenge", "${testSchema}"."User" RESTART IDENTITY CASCADE`
    );
    await prisma.user.createMany({
      data: [
        {
          phone: '+919845022190',
          phoneDisplay: '+91 98450 22190',
          name: 'Srikanth Acharya',
          role: 'MEMBER'
        },
        {
          phone: '+918897613936',
          phoneDisplay: '+91 88976 13936',
          name: 'Ashwini',
          role: 'ADMIN'
        }
      ]
    });
    app = await buildApp({ prisma, env: testEnv, uploadsDir: tmpUploads });
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
    await fs.rm(tmpUploads, { recursive: true, force: true });
  });

  it('rejects non-Indian or invalid mobile numbers without issuing demo OTP', async () => {
    for (const bad of ['', '+1 415 555 1234', '1234567890', '5984502219', '98450']) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/send-otp',
        payload: { phone: bad }
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().demoCode).toBeUndefined();
    }
  });

  it('blocks unapproved logins/browsing and enforces Sign Up -> Admin approval before OTP login', async () => {
    // Unauthenticated browse is blocked in closed community
    const guestBrowse = await app.inject({ method: 'GET', url: '/api/profiles' });
    expect(guestBrowse.statusCode).toBe(401);

    // Unregistered mobile cannot get OTP
    const blockedBeforeSignup = await app.inject({
      method: 'POST',
      url: '/api/auth/send-otp',
      payload: { phone: '9988776655' }
    });
    expect(blockedBeforeSignup.statusCode).toBe(403);
    expect(blockedBeforeSignup.json().demoCode).toBeUndefined();

    // Submit Sign Up request with optional Referred By
    const signupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/signup-request',
      payload: {
        phone: '9988776655',
        name: 'Ramesh Kulkarni',
        referredBy: 'Srikanth Acharya'
      }
    });
    expect(signupRes.statusCode).toBe(201);
    expect(signupRes.json().status).toBe('PENDING_ADMIN');
    expect(signupRes.json().message).toContain('Ashwini');

    // Pending mobile still blocked from OTP until admin approves
    const blockedPending = await app.inject({
      method: 'POST',
      url: '/api/auth/send-otp',
      payload: { phone: '9988776655' }
    });
    expect(blockedPending.statusCode).toBe(403);
    expect(blockedPending.json().demoCode).toBeUndefined();

    // Admin phone MUST be blocked from SMS/demo OTP
    const blockedAdminOtp = await app.inject({
      method: 'POST',
      url: '/api/auth/send-otp',
      payload: { phone: '+91 88976 13936' }
    });
    expect(blockedAdminOtp.statusCode).toBe(403);
    expect(blockedAdminOtp.json().demoCode).toBeUndefined();

    // Admin signs in via dedicated password login (/api/auth/admin-login)
    const badAdminLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/admin-login',
      payload: { phone: '+91 88976 13936', password: 'WrongPassword1' }
    });
    expect(badAdminLogin.statusCode).toBe(401);

    const aAuth = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/admin-login',
        payload: { phone: '+91 88976 13936', password: 'TestAdmin@2026' }
      })
    );
    expect(aAuth.statusCode).toBe(200);
    expect(aAuth.headers['set-cookie']).toBeDefined();
    const adminToken = aAuth.json().token as string;

    const queueRes = (
      await app.inject({
        method: 'GET',
        url: '/api/admin/queue',
        headers: { 'x-session-token': adminToken }
      })
    ).json();
    const rameshReq = queueRes.pendingRegistrations.find(
      (r: { phone: string }) => r.phone === '+91 98450 00001' || r.phone === '+91 99887 76655'
    );
    expect(rameshReq).toBeDefined();
    expect(rameshReq.referredBy).toBe('Srikanth Acharya');

    const approveReg = await app.inject({
      method: 'POST',
      url: `/api/admin/registrations/${rameshReq.id}/decision`,
      headers: { 'x-session-token': adminToken },
      payload: { decision: 'APPROVE' }
    });
    expect(approveReg.statusCode).toBe(200);

    // Approved member can now obtain OTP & sign in with HttpOnly cookie
    const sendRes = await app.inject({
      method: 'POST',
      url: '/api/auth/send-otp',
      payload: { phone: '9988776655' }
    });
    expect(sendRes.statusCode).toBe(200);
    const sendBody = sendRes.json();
    expect(sendBody.demoCode).toMatch(/^\d{6}$/);

    const okVerify = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-otp',
      payload: { phone: '9988776655', code: sendBody.demoCode }
    });
    expect(okVerify.statusCode).toBe(200);
    expect(okVerify.json().user.name).toBe('Ramesh Kulkarni');
    expect(okVerify.headers['set-cookie']).toBeDefined();
  });

  it('enforces upload sanitization, 2-4 photo bounds, private unapproved photos, PII redaction, and admin approval', async () => {
    // Sign in as Member Srikanth
    const mOtp = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/send-otp',
        payload: { phone: '+91 98450 22190' }
      })
    ).json();
    expect(mOtp.isNewUser).toBe(false);

    const mAuth = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/verify-otp',
        payload: { phone: '+91 98450 22190', code: mOtp.demoCode }
      })
    ).json();
    const memberToken = mAuth.token as string;

    // Upload 2 photos via base64 dataUrl
    const pngBuf = await makeSamplePngBuffer();
    const dataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;
    const up1 = await app.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: { 'x-session-token': memberToken },
      payload: { dataUrl }
    });
    const up2 = await app.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: { 'x-session-token': memberToken },
      payload: { dataUrl }
    });
    expect(up1.statusCode).toBe(201);
    expect(up2.statusCode).toBe(201);
    const key1 = up1.json().storageKey as string;
    const key2 = up2.json().storageKey as string;

    // Reject profile with only 1 photo
    const onePhotoRes = await app.inject({
      method: 'POST',
      url: '/api/profiles',
      headers: { 'x-session-token': memberToken },
      payload: {
        fullName: 'Ananya Kulkarni',
        gender: 'BRIDE',
        age: 26,
        gotra: 'Kashyapa',
        matha: 'Uttaradi Matha',
        education: 'M.Tech',
        city: 'Bengaluru',
        bio: 'Simple family-oriented engineer living in Bengaluru.',
        contactPhone: '+91 98450 41289',
        residentialAddress: '#42 Basavanagudi Bengaluru 560004',
        photoKeys: [key1]
      }
    });
    expect(onePhotoRes.statusCode).toBe(400);

    // Create valid profile -> starts as PENDING_ADMIN
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/profiles',
      headers: { 'x-session-token': memberToken },
      payload: {
        fullName: 'Ananya Kulkarni',
        gender: 'BRIDE',
        age: 26,
        gotra: 'Kashyapa',
        matha: 'Uttaradi Matha',
        education: 'M.Tech',
        city: 'Bengaluru',
        bio: 'Simple family-oriented engineer living in Bengaluru.',
        contactPhone: '+91 98450 41289',
        residentialAddress: '#42 Basavanagudi Bengaluru 560004',
        photoKeys: [key1, key2]
      }
    });
    expect(createRes.statusCode).toBe(201);
    const displayCode = createRes.json().profile.id as string;
    expect(createRes.json().profile.status).toBe('PENDING_ADMIN');

    // Another member (Ramesh) cannot see unapproved profile or its photos
    const rOtp = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/send-otp',
        payload: { phone: '9988776655' }
      })
    ).json();
    const rAuth = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/verify-otp',
        payload: { phone: '9988776655', code: rOtp.demoCode }
      })
    ).json();
    const rameshToken = rAuth.token as string;

    const browseBefore = (
      await app.inject({
        method: 'GET',
        url: '/api/profiles',
        headers: { 'x-session-token': rameshToken }
      })
    ).json();
    expect(browseBefore.profiles.length).toBe(0);

    const unapprovedPhotoRes = await app.inject({
      method: 'GET',
      url: `/api/photos/${encodeURIComponent(key1)}`,
      headers: { 'x-session-token': rameshToken }
    });
    expect(unapprovedPhotoRes.statusCode).toBe(403);

    // Member blocked from admin endpoints
    const memberAdminRes = await app.inject({
      method: 'GET',
      url: '/api/admin/queue',
      headers: { 'x-session-token': rameshToken }
    });
    expect(memberAdminRes.statusCode).toBe(403);

    // Admin signs in via password & approves profile
    const aAuthRes = await app.inject({
      method: 'POST',
      url: '/api/auth/admin-login',
      payload: { phone: '+91 88976 13936', password: 'TestAdmin@2026' }
    });
    expect(aAuthRes.statusCode).toBe(200);
    const adminToken = aAuthRes.json().token as string;

    const approveProf = await app.inject({
      method: 'POST',
      url: `/api/admin/profiles/${displayCode}/decision`,
      headers: { 'x-session-token': adminToken },
      payload: { decision: 'APPROVE' }
    });
    expect(approveProf.statusCode).toBe(200);

    // Ramesh sees profile in browse & detail, but PII is redacted until contact approved
    const detailLocked = (
      await app.inject({
        method: 'GET',
        url: `/api/profiles/${displayCode}`,
        headers: { 'x-session-token': rameshToken }
      })
    ).json();
    expect(detailLocked.profile.contactPhone).toBeNull();
    expect(detailLocked.profile.residentialAddress).toBeNull();

    // Approved photo now streams cleanly as sanitized WebP
    const approvedPhotoRes = await app.inject({
      method: 'GET',
      url: `/api/photos/${encodeURIComponent(key1)}`,
      headers: { 'x-session-token': rameshToken }
    });
    expect(approvedPhotoRes.statusCode).toBe(200);
    expect(approvedPhotoRes.headers['content-type']).toBe('image/webp');

    // Ramesh requests contact -> Admin approves -> PII unlocked
    const contactReqRes = await app.inject({
      method: 'POST',
      url: '/api/contact-requests',
      headers: { 'x-session-token': rameshToken },
      payload: { targetProfileId: displayCode }
    });
    expect(contactReqRes.statusCode).toBe(201);
    const reqId = contactReqRes.json().request.id as string;

    const approveReqRes = await app.inject({
      method: 'POST',
      url: `/api/admin/contact-requests/${reqId}/decision`,
      headers: { 'x-session-token': adminToken },
      payload: { decision: 'APPROVE' }
    });
    expect(approveReqRes.statusCode).toBe(200);

    const detailUnlocked = (
      await app.inject({
        method: 'GET',
        url: `/api/profiles/${displayCode}`,
        headers: { 'x-session-token': rameshToken }
      })
    ).json();
    expect(detailUnlocked.profile.canSeeContact).toBe(true);
    expect(detailUnlocked.profile.contactPhone).toBe('+91 98450 41289');
    expect(detailUnlocked.profile.residentialAddress).toBe('#42 Basavanagudi Bengaluru 560004');

    // Audit & Analytics reflects users, logins, profile views, and events
    const auditRes = (
      await app.inject({
        method: 'GET',
        url: '/api/admin/audit',
        headers: { 'x-session-token': adminToken }
      })
    ).json();
    expect(auditRes.analytics.totalUsers).toBe(3);
    expect(
      buildWhatsAppUrl('8897613936', 'Namaskara Ashwini')
    ).toBe('https://wa.me/918897613936?text=Namaskara%20Ashwini');
    expect(buildWhatsAppUrl('12345')).toBeNull();
    expect(auditRes.analytics.totalLogins).toBeGreaterThanOrEqual(4);
    expect(auditRes.analytics.totalProfileViews).toBeGreaterThanOrEqual(2);
    expect(auditRes.events.some((e: { action: string }) => e.action === 'SIGNUP_REQUESTED')).toBe(
      true
    );
    expect(
      auditRes.events.some((e: { action: string }) => e.action === 'ADMIN_REGISTRATION_DECISION')
    ).toBe(true);

    // Non-owner cannot edit someone else's profile
    const nonOwnerEdit = await app.inject({
      method: 'PUT',
      url: `/api/profiles/${displayCode}`,
      headers: { 'x-session-token': rameshToken },
      payload: {
        fullName: 'Ananya Kulkarni',
        gender: 'BRIDE',
        age: 26,
        gotra: 'Kashyapa',
        matha: 'Uttaradi Matha',
        education: 'M.Tech',
        city: 'Mysuru',
        bio: 'Updated bio attempt by another user.',
        contactPhone: '+91 98450 41289',
        residentialAddress: '#42 Basavanagudi Bengaluru 560004',
        photoKeys: [key1, key2]
      }
    });
    expect(nonOwnerEdit.statusCode).toBe(403);

    // Owner uploads a 3rd photo, removes key1, and enforces 2-4 photo bounds on edit
    const up3 = await app.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: { 'x-session-token': memberToken },
      payload: { dataUrl }
    });
    expect(up3.statusCode).toBe(201);
    const key3 = up3.json().storageKey as string;

    const editTooFewPhotos = await app.inject({
      method: 'PUT',
      url: `/api/profiles/${displayCode}`,
      headers: { 'x-session-token': memberToken },
      payload: {
        fullName: 'Ananya Kulkarni',
        gender: 'BRIDE',
        age: 27,
        gotra: 'Kashyapa',
        matha: 'Uttaradi Matha',
        education: 'M.Tech',
        city: 'Mysuru',
        bio: 'Updated family bio and city after relocation.',
        contactPhone: '+91 98450 41289',
        residentialAddress: '#42 Basavanagudi Bengaluru 560004',
        photoKeys: [key2]
      }
    });
    expect(editTooFewPhotos.statusCode).toBe(400);

    // Valid owner edit updates details, replaces photos [key2, key3], deletes key1, and resets to PENDING_ADMIN
    const ownerEditRes = await app.inject({
      method: 'PUT',
      url: `/api/profiles/${displayCode}`,
      headers: { 'x-session-token': memberToken },
      payload: {
        fullName: 'Ananya Kulkarni',
        gender: 'BRIDE',
        age: 27,
        gotra: 'Kashyapa',
        matha: 'Uttaradi Matha',
        education: 'M.Tech',
        city: 'Mysuru',
        bio: 'Updated family bio and city after relocation.',
        contactPhone: '+91 98450 41289',
        residentialAddress: '#42 Basavanagudi Bengaluru 560004',
        photoKeys: [key2, key3]
      }
    });
    expect(ownerEditRes.statusCode).toBe(200);
    const editedBody = ownerEditRes.json();
    expect(editedBody.profile.city).toBe('Mysuru');
    expect(editedBody.profile.age).toBe(27);
    expect(editedBody.profile.status).toBe('PENDING_ADMIN');
    expect(editedBody.profile.photoItems.map((p: { storageKey: string }) => p.storageKey)).toEqual([
      key2,
      key3
    ]);

    // Removed key1 was deleted from storage
    const deletedKeyCheck = await app.inject({
      method: 'GET',
      url: `/api/photos/${encodeURIComponent(key1)}`,
      headers: { 'x-session-token': memberToken }
    });
    expect(deletedKeyCheck.statusCode).toBe(404);

    // New key3 streams cleanly for owner
    const newPhotoCheck = await app.inject({
      method: 'GET',
      url: `/api/photos/${encodeURIComponent(key3)}`,
      headers: { 'x-session-token': memberToken }
    });
    expect(newPhotoCheck.statusCode).toBe(200);
    expect(newPhotoCheck.headers['content-type']).toBe('image/webp');

    // Admin re-approves and edits directly while keeping APPROVED status
    const reapprove = await app.inject({
      method: 'POST',
      url: `/api/admin/profiles/${displayCode}/decision`,
      headers: { 'x-session-token': adminToken },
      payload: { decision: 'APPROVE' }
    });
    expect(reapprove.statusCode).toBe(200);

    const adminEdit = await app.inject({
      method: 'PUT',
      url: `/api/profiles/${displayCode}`,
      headers: { 'x-session-token': adminToken },
      payload: {
        fullName: 'Ananya Kulkarni',
        gender: 'BRIDE',
        age: 27,
        gotra: 'Kashyapa',
        matha: 'Uttaradi Matha',
        education: 'M.Tech (CSE)',
        city: 'Mysuru',
        bio: 'Updated family bio and city after relocation.',
        contactPhone: '+91 98450 41289',
        residentialAddress: '#42 Basavanagudi Bengaluru 560004',
        photoKeys: [key3, key2]
      }
    });
    expect(adminEdit.statusCode).toBe(200);
    expect(adminEdit.json().profile.status).toBe('APPROVED');
    expect(adminEdit.json().profile.education).toBe('M.Tech (CSE)');
    expect(adminEdit.json().profile.photoItems.map((p: { storageKey: string }) => p.storageKey)).toEqual([
      key3,
      key2
    ]);

    const auditAfterEdit = (
      await app.inject({
        method: 'GET',
        url: '/api/admin/audit?category=PROFILES',
        headers: { 'x-session-token': adminToken }
      })
    ).json();
    expect(
      auditAfterEdit.events.some((e: { action: string }) => e.action === 'PROFILE_UPDATED')
    ).toBe(true);
  });

  it('supports personalized single-use pilot invite links, scoped uploads, and revocation', async () => {
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/admin-login',
      payload: { phone: '+91 88976 13936', password: 'TestAdmin@2026' }
    });
    expect(adminLogin.statusCode).toBe(200);
    const adminToken = adminLogin.json().token as string;

    const createInvite = await app.inject({
      method: 'POST',
      url: '/api/admin/invites',
      headers: { 'x-session-token': adminToken },
      payload: {
        inviteeName: 'Sri Venkatesh Rao',
        inviteePhone: '9845099887',
        note: 'Pilot invitation for daughter profile',
        maxUses: 1,
        expiresInDays: 7
      }
    });
    expect(createInvite.statusCode).toBe(201);
    const inviteToken = createInvite.json().invite.token as string;

    // Metadata endpoint shows personalized greeting without leaking private creator info
    const metaRes = await app.inject({
      method: 'GET',
      url: `/api/invites/${inviteToken}`
    });
    expect(metaRes.statusCode).toBe(200);
    expect(metaRes.json().inviteeName).toBe('Sri Venkatesh Rao');
    expect(metaRes.json().remainingUses).toBe(1);

    // Invitee uploads 2 photos scoped to the invite token
    const pngBuf = await makeSamplePngBuffer();
    const dataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;
    const up1 = await app.inject({
      method: 'POST',
      url: `/api/invites/${inviteToken}/uploads`,
      payload: { dataUrl }
    });
    const up2 = await app.inject({
      method: 'POST',
      url: `/api/invites/${inviteToken}/uploads`,
      payload: { dataUrl }
    });
    expect(up1.statusCode).toBe(201);
    expect(up2.statusCode).toBe(201);
    const k1 = up1.json().storageKey as string;
    const k2 = up2.json().storageKey as string;

    // Scoped invite photo preview works, while non-invite paths are blocked
    const previewOk = await app.inject({
      method: 'GET',
      url: `/api/invites/${inviteToken}/photos/${encodeURIComponent(k1)}`
    });
    expect(previewOk.statusCode).toBe(200);
    const previewBlocked = await app.inject({
      method: 'GET',
      url: `/api/invites/${inviteToken}/photos/${encodeURIComponent('uploads/other/fake.webp')}`
    });
    expect(previewBlocked.statusCode).toBe(403);

    // Submit profile via invite -> enters PENDING_ADMIN & consumes single-use invite
    const submitRes = await app.inject({
      method: 'POST',
      url: `/api/invites/${inviteToken}/submit`,
      payload: {
        fullName: 'Shruti Rao',
        gender: 'BRIDE',
        age: 25,
        gotra: 'Vasishta',
        matha: 'Raghavendra Matha',
        education: 'B.E. (ECE)',
        city: 'Bengaluru',
        bio: 'Family-oriented engineer invited during pilot phase.',
        contactPhone: '+91 98450 99887',
        residentialAddress: '#14 Jayanagar 4th Block Bengaluru 560011',
        photoKeys: [k1, k2]
      }
    });
    expect(submitRes.statusCode).toBe(201);
    expect(submitRes.json().remainingUses).toBe(0);

    // Reusing exhausted single-use invite fails with 410
    const reusedMeta = await app.inject({
      method: 'GET',
      url: `/api/invites/${inviteToken}`
    });
    expect(reusedMeta.statusCode).toBe(410);

    // Revoking a fresh invite blocks it immediately
    const secondInvite = (
      await app.inject({
        method: 'POST',
        url: '/api/admin/invites',
        headers: { 'x-session-token': adminToken },
        payload: { inviteeName: 'Revoke Test Family', maxUses: 2, expiresInDays: 7 }
      })
    ).json().invite;
    const revokeRes = await app.inject({
      method: 'POST',
      url: `/api/admin/invites/${secondInvite.id}/revoke`,
      headers: { 'x-session-token': adminToken },
      payload: {}
    });
    expect(revokeRes.statusCode).toBe(200);
    const revokedMeta = await app.inject({
      method: 'GET',
      url: `/api/invites/${secondInvite.token}`
    });
    expect(revokedMeta.statusCode).toBe(410);
  });

  it('supports admin password rotation and locks after 5 failed password attempts', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/admin-login',
      payload: { phone: '+91 88976 13936', password: 'TestAdmin@2026' }
    });
    expect(loginRes.statusCode).toBe(200);
    const adminToken = loginRes.json().token as string;

    const rotateRes = await app.inject({
      method: 'POST',
      url: '/api/admin/change-password',
      headers: { 'x-session-token': adminToken },
      payload: { currentPassword: 'TestAdmin@2026', newPassword: 'RotatedAdmin@2026' }
    });
    expect(rotateRes.statusCode).toBe(200);

    const oldPwLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/admin-login',
      payload: { phone: '+91 88976 13936', password: 'TestAdmin@2026' }
    });
    expect(oldPwLogin.statusCode).toBe(401);

    // Trigger 5-attempt lockout (1st failure already incremented to 1)
    for (let i = 0; i < 3; i++) {
      const failRes = await app.inject({
        method: 'POST',
        url: '/api/auth/admin-login',
        payload: { phone: '+91 88976 13936', password: 'BadPassword!' }
      });
      expect(failRes.statusCode).toBe(401);
    }
    const fifthFail = await app.inject({
      method: 'POST',
      url: '/api/auth/admin-login',
      payload: { phone: '+91 88976 13936', password: 'BadPassword!' }
    });
    expect(fifthFail.statusCode).toBe(429);

    // Locked even with valid rotated password
    const lockedGood = await app.inject({
      method: 'POST',
      url: '/api/auth/admin-login',
      payload: { phone: '+91 88976 13936', password: 'RotatedAdmin@2026' }
    });
    expect(lockedGood.statusCode).toBe(429);
  });

  it('uploads, signs (with cache), and deletes WebP photos on Supabase Storage', async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/storage/v1/object/sign/')) {
        return new Response(
          JSON.stringify({ signedURL: '/object/sign/madhwa-vivaha-photos/uploads/p1.webp?token=abc' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ Key: 'madhwa-vivaha-photos/uploads/p1.webp' }), {
          status: 200
        });
      }
      if (init?.method === 'DELETE') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    try {
      const sb = new SupabaseStorageService({
        ...testEnv,
        STORAGE_MODE: 'supabase',
        SUPABASE_URL: 'https://projref.supabase.co/',
        SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
        SUPABASE_BUCKET_NAME: 'madhwa-vivaha-photos'
      });

      const png = await makeSamplePngBuffer();
      const stored = await sb.putPhoto(png, 'uploads/u1');
      expect(stored.mimeType).toBe('image/webp');
      expect(stored.storageKey.startsWith('uploads/u1/')).toBe(true);

      const signed1 = await sb.getSignedPhotoUrl(stored.storageKey);
      const signed2 = await sb.getSignedPhotoUrl(stored.storageKey);
      expect(signed1).toBe(
        'https://projref.supabase.co/storage/v1/object/sign/madhwa-vivaha-photos/uploads/p1.webp?token=abc'
      );
      expect(signed2).toBe(signed1);
      // 1 POST upload + 1 POST sign (2nd sign served from cache)
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await sb.deletePhoto(stored.storageKey);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
