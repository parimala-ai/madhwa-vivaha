export interface UserProfile {
  id: string;
  phone: string;
  name: string;
  role: 'MEMBER' | 'ADMIN';
  city: string;
  relation: string;
}

export interface AdminCounts {
  pendingRegistrations: number;
  pendingProfiles: number;
  pendingContacts: number;
  openReports: number;
  totalPending: number;
}

export interface ProfileSummary {
  id: string;
  internalId: string;
  fullName: string;
  gender: 'BRIDE' | 'GROOM';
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
  photos: string[];
  photoCount: number;
  status: 'PENDING_ADMIN' | 'APPROVED' | 'DECLINED' | 'SUSPENDED';
  addressVerified: boolean;
  phoneVerified: boolean;
  contactStatus: 'NONE' | 'PENDING_ADMIN' | 'APPROVED' | 'HELD';
  canSeeContact: boolean;
  createdAt: string;
}

export interface ProfilePhotoItem {
  storageKey: string;
  url: string;
}

export interface ProfileDetail extends ProfileSummary {
  ownerUserId: string;
  canEdit?: boolean;
  photoItems?: ProfilePhotoItem[];
  fatherName: string;
  fatherOccupation: string;
  fatherCity: string;
  motherName: string;
  motherOccupation: string;
  motherCity: string;
  contactPhone: string | null;
  residentialAddress: string | null;
}

export interface MyContactRequest {
  id: string;
  targetProfileId: string;
  targetProfileName: string;
  targetPhoto: string | null;
  targetGotraMatha: string;
  status: 'PENDING_ADMIN' | 'APPROVED' | 'HELD';
  createdAt: string;
  reviewedAt: string | null;
  contactPhone: string | null;
  residentialAddress: string | null;
}

export interface AdminAuditAnalytics {
  totalUsers: number;
  totalLogins: number;
  uniqueLoggedInUsers: number;
  totalProfileViews: number;
  approvedProfilesCount: number;
  pendingProfilesCount: number;
  declinedProfilesCount: number;
  totalContactRequests: number;
  approvedContactsCount: number;
  pendingContactsCount: number;
  openReportsCount: number;
  totalAuditEvents: number;
  topViewedProfiles: Array<{ profileId: string; profileName: string; views: number }>;
  userSummaries: Array<{
    id: string;
    name: string;
    phone: string;
    role: string;
    loginCount: number;
    actionCount: number;
    lastLoginAt: string | null;
  }>;
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  userPhone: string;
  userRole: string;
  action: string;
  targetId: string;
  details: string;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include'
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!res.ok) {
    const err = new Error(typeof data.error === 'string' ? data.error : 'Request failed') as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  return data as T;
}
