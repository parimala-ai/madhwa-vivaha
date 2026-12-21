import type { Profile, ProfilePhoto, ContactRequest, User } from '@prisma/client';
import type { IStorageService } from '../services/storage.js';

export type ProfileWithPhotos = Profile & { photos: ProfilePhoto[] };

export async function resolvePhotoUrl(
  storageKey: string,
  storage: IStorageService
): Promise<string> {
  const signed = await storage.getSignedPhotoUrl(storageKey);
  if (signed) return signed;
  return `/api/photos/${encodeURIComponent(storageKey)}`;
}

export async function presentProfileSummary(
  profile: ProfileWithPhotos,
  viewer: User | null,
  contactReq: ContactRequest | null,
  storage: IStorageService
) {
  const contactStatus = contactReq ? contactReq.status : 'NONE';
  const canSeeContact = Boolean(
    viewer &&
      (viewer.role === 'ADMIN' ||
        viewer.id === profile.ownerUserId ||
        contactStatus === 'APPROVED')
  );
  const photoUrls = await Promise.all(
    [...profile.photos]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((ph) => resolvePhotoUrl(ph.storageKey, storage))
  );

  return {
    id: profile.displayCode,
    internalId: profile.id,
    fullName: profile.fullName,
    gender: profile.gender,
    age: profile.age,
    height: profile.height,
    gotra: profile.gotra,
    matha: profile.matha,
    nakshatraRashi: profile.nakshatraRashi,
    motherTongue: profile.motherTongue,
    languagesSpoken: profile.languagesSpoken,
    education: profile.education,
    profession: profile.profession,
    city: profile.city,
    familyOrigin: profile.familyOrigin,
    bio: profile.bio,
    photos: photoUrls,
    photoCount: photoUrls.length,
    status: profile.status,
    addressVerified: profile.addressVerified,
    phoneVerified: profile.phoneVerified,
    contactStatus,
    canSeeContact,
    createdAt: profile.createdAt.toISOString()
  };
}

export async function presentProfileDetail(
  profile: ProfileWithPhotos,
  viewer: User | null,
  contactReq: ContactRequest | null,
  storage: IStorageService
) {
  const summary = await presentProfileSummary(profile, viewer, contactReq, storage);
  const canEdit = Boolean(
    viewer && (viewer.role === 'ADMIN' || viewer.id === profile.ownerUserId)
  );
  const sortedPhotos = [...profile.photos].sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    ...summary,
    ownerUserId: profile.ownerUserId,
    canEdit,
    photoItems: canEdit
      ? sortedPhotos.map((ph, idx) => ({
          storageKey: ph.storageKey,
          url: summary.photos[idx] || `/api/photos/${encodeURIComponent(ph.storageKey)}`
        }))
      : [],
    fatherName: profile.fatherName,
    fatherOccupation: profile.fatherOccupation,
    fatherCity: profile.fatherCity,
    motherName: profile.motherName,
    motherOccupation: profile.motherOccupation,
    motherCity: profile.motherCity,
    contactPhone: summary.canSeeContact ? profile.contactPhone : null,
    residentialAddress: summary.canSeeContact ? profile.residentialAddress : null
  };
}
