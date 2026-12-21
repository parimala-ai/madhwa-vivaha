import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { loadEnv } from '../src/config/env.js';
import { hashPassword } from '../src/services/password.js';
import { createStorageService } from '../src/services/storage.js';

const prisma = new PrismaClient();

async function main() {
  const env = loadEnv();
  const dbSchema = (() => {
    try {
      return new URL(env.DATABASE_URL).searchParams.get('schema') || 'public';
    } catch {
      return 'unknown';
    }
  })();
  console.log(`Seeding schema="${dbSchema}" with STORAGE_MODE="${env.STORAGE_MODE}"...`);

  const uploadsDir = path.resolve(process.cwd(), 'uploads');
  const storage = createStorageService(env, uploadsDir);

  const seedJsonPath = path.resolve(process.cwd(), 'prisma/seed-data/seed.json');
  const seedRaw = await fs.readFile(seedJsonPath, 'utf8');
  const seed = JSON.parse(seedRaw) as {
    users: Array<{ id: string; phone: string; name: string; role: string; city: string; relation: string }>;
    profiles: Array<{
      id: string;
      ownerUserId: string;
      fullName: string;
      gender: string;
      age: number;
      height: string;
      gotra: string;
      matha: string;
      nakshatraRashi: string;
      motherTongue: string;
      languagesSpoken: string;
      education: string;
      profession: string;
      city: string;
      familyOrigin: string;
      bio: string;
      fatherName: string;
      fatherOccupation: string;
      fatherCity: string;
      motherName: string;
      motherOccupation: string;
      motherCity: string;
      contactPhone: string;
      residentialAddress: string;
      photos: string[];
      status: string;
      addressVerified: boolean;
      phoneVerified: boolean;
    }>;
    contactRequests: Array<{
      requesterUserId: string;
      targetProfileId: string;
      requesterRelation: string;
      note: string;
      status: string;
    }>;
    auditLogs?: Array<{
      userId: string;
      userName: string;
      userPhone: string;
      userRole: string;
      action: string;
      targetId: string;
      details: string;
    }>;
  };

  // Upsert core users + owner placeholders
  const userIdMap = new Map<string, string>();
  const adminBootstrapHash = env.ADMIN_PASSWORD ? await hashPassword(env.ADMIN_PASSWORD) : null;
  for (const u of seed.users) {
    const normPhone = '+' + u.phone.replace(/[^\d]/g, '');
    const targetRole = u.role.toUpperCase() === 'ADMIN' ? 'ADMIN' : 'MEMBER';
    const existingUser = await prisma.user.findUnique({ where: { phone: normPhone } });
    const needsBootstrapPassword =
      targetRole === 'ADMIN' && !existingUser?.passwordHash && adminBootstrapHash;
    const saved = await prisma.user.upsert({
      where: { phone: normPhone },
      update: {
        name: u.name,
        role: targetRole,
        ...(needsBootstrapPassword ? { passwordHash: adminBootstrapHash } : {})
      },
      create: {
        phone: normPhone,
        phoneDisplay: u.phone,
        name: u.name,
        role: targetRole,
        ...(needsBootstrapPassword ? { passwordHash: adminBootstrapHash } : {}),
        city: u.city,
        relation: u.relation
      }
    });
    userIdMap.set(u.id, saved.id);
  }

  // Copy & sanitize portrait assets once into storage
  const stitchAssetsDir = path.resolve(process.cwd(), 'prisma/seed-data/profiles');
  const photoCache = new Map<string, { storageKey: string; mimeType: string; sizeBytes: number }>();

  async function ensureSeedPhoto(webPath: string) {
    const fileName = path.basename(webPath);
    if (photoCache.has(fileName)) return photoCache.get(fileName)!;
    const rawBuf = await fs.readFile(path.join(stitchAssetsDir, fileName));
    const stored = await storage.putPhoto(rawBuf, 'seed');
    photoCache.set(fileName, stored);
    return stored;
  }

  const profileIdMap = new Map<string, string>();
  for (const p of seed.profiles) {
    const existing = await prisma.profile.findUnique({
      where: { displayCode: p.id },
      include: { photos: { orderBy: { sortOrder: 'asc' } } }
    });
    if (existing) {
      profileIdMap.set(p.id, existing.id);
      const firstKey = existing.photos[0]?.storageKey;
      let hasAccessiblePhotos = existing.photos.length >= 2 && Boolean(firstKey);
      if (hasAccessiblePhotos && firstKey) {
        if (env.STORAGE_MODE === 'local') {
          hasAccessiblePhotos = Boolean(await storage.getPhotoStream(firstKey));
        } else if (env.STORAGE_MODE === 'supabase') {
          hasAccessiblePhotos = Boolean(await storage.getSignedPhotoUrl(firstKey));
        }
      }
      if (!hasAccessiblePhotos || process.env.FORCE_RESEED_PHOTOS === 'true') {
        const storedPhotos = await Promise.all(p.photos.map((src) => ensureSeedPhoto(src)));
        await prisma.$transaction([
          prisma.profilePhoto.deleteMany({ where: { profileId: existing.id } }),
          prisma.profilePhoto.createMany({
            data: storedPhotos.map((sp, idx) => ({
              profileId: existing.id,
              storageKey: sp.storageKey,
              sortOrder: idx,
              mimeType: sp.mimeType,
              sizeBytes: sp.sizeBytes
            }))
          })
        ]);
        console.log(`Uploaded & refreshed ${storedPhotos.length} seed photos for ${p.id}`);
      }
      continue;
    }

    let ownerDbId = userIdMap.get(p.ownerUserId);
    if (!ownerDbId) {
      const ownerPhone = '+' + p.contactPhone.replace(/[^\d]/g, '');
      const owner = await prisma.user.upsert({
        where: { phone: ownerPhone },
        update: {},
        create: {
          phone: ownerPhone,
          phoneDisplay: p.contactPhone,
          name: p.fatherName || `${p.fullName} Family`,
          role: 'MEMBER',
          city: p.city,
          relation: 'Parent / Family'
        }
      });
      ownerDbId = owner.id;
      userIdMap.set(p.ownerUserId, ownerDbId);
    }

    const storedPhotos = await Promise.all(p.photos.map((src) => ensureSeedPhoto(src)));
    const created = await prisma.profile.create({
      data: {
        displayCode: p.id,
        ownerUserId: ownerDbId,
        fullName: p.fullName,
        gender: p.gender.toUpperCase() === 'GROOM' ? 'GROOM' : 'BRIDE',
        age: p.age,
        height: p.height,
        gotra: p.gotra,
        matha: p.matha,
        nakshatraRashi: p.nakshatraRashi,
        motherTongue: p.motherTongue,
        languagesSpoken: p.languagesSpoken,
        education: p.education,
        profession: p.profession,
        city: p.city,
        familyOrigin: p.familyOrigin,
        bio: p.bio,
        fatherName: p.fatherName,
        fatherOccupation: p.fatherOccupation,
        fatherCity: p.fatherCity,
        motherName: p.motherName,
        motherOccupation: p.motherOccupation,
        motherCity: p.motherCity,
        contactPhone: p.contactPhone,
        residentialAddress: p.residentialAddress,
        status: p.status === 'APPROVED' ? 'APPROVED' : 'PENDING_ADMIN',
        addressVerified: p.addressVerified,
        phoneVerified: p.phoneVerified,
        photos: {
          create: storedPhotos.map((sp, idx) => ({
            storageKey: sp.storageKey,
            sortOrder: idx,
            mimeType: sp.mimeType,
            sizeBytes: sp.sizeBytes
          }))
        }
      }
    });
    profileIdMap.set(p.id, created.id);
  }

  for (const cr of seed.contactRequests) {
    const reqUserId = userIdMap.get(cr.requesterUserId);
    const targetDbId = profileIdMap.get(cr.targetProfileId);
    if (!reqUserId || !targetDbId) continue;
    const exists = await prisma.contactRequest.findFirst({
      where: { requesterUserId: reqUserId, targetProfileId: targetDbId }
    });
    if (!exists) {
      await prisma.contactRequest.create({
        data: {
          requesterUserId: reqUserId,
          targetProfileId: targetDbId,
          requesterRelation: cr.requesterRelation,
          note: cr.note,
          status: cr.status === 'APPROVED' ? 'APPROVED' : 'PENDING_ADMIN'
        }
      });
    }
  }

  const auditCount = await prisma.auditLog.count();
  if (auditCount === 0 && seed.auditLogs) {
    for (const ev of seed.auditLogs) {
      await prisma.auditLog.create({
        data: {
          userId: userIdMap.get(ev.userId) ?? null,
          userName: ev.userName,
          userPhone: ev.userPhone,
          userRole: ev.userRole.toUpperCase(),
          action: ev.action,
          targetId: ev.targetId,
          details: ev.details
        }
      });
    }
  }

  console.log('Seeded PostgreSQL database for Madhwa Vivaha.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
