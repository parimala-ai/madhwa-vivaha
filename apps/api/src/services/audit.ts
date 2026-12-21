import type { PrismaClient, Prisma, User } from '@prisma/client';

export interface AuditInput {
  user?: Pick<User, 'id' | 'name' | 'phoneDisplay' | 'role'> | null;
  fallbackPhone?: string;
  action: string;
  targetId?: string;
  details: string;
  ipAddress?: string;
  metadata?: Prisma.InputJsonValue;
}

export async function writeAuditLog(prisma: PrismaClient, input: AuditInput): Promise<void> {
  await prisma.auditLog.create({
    data: {
      userId: input.user ? input.user.id : null,
      userName: input.user ? input.user.name : 'Unauthenticated',
      userPhone: input.user ? input.user.phoneDisplay : input.fallbackPhone || '',
      userRole: input.user ? input.user.role : 'GUEST',
      action: input.action,
      targetId: input.targetId ?? '',
      details: input.details,
      ipAddress: input.ipAddress ?? null,
      metadata: input.metadata
    }
  });
}

export async function getAdminCounts(prisma: PrismaClient) {
  const [pendingRegistrations, pendingProfiles, pendingContacts, openReports] = await Promise.all([
    prisma.registrationRequest.count({ where: { status: 'PENDING_ADMIN' } }),
    prisma.profile.count({ where: { status: 'PENDING_ADMIN' } }),
    prisma.contactRequest.count({ where: { status: 'PENDING_ADMIN' } }),
    prisma.report.count({ where: { status: 'OPEN' } })
  ]);
  return {
    pendingRegistrations,
    pendingProfiles,
    pendingContacts,
    openReports,
    totalPending: pendingRegistrations + pendingProfiles + pendingContacts + openReports
  };
}

const CATEGORY_ACTIONS: Record<string, string[]> = {
  AUTH: [
    'SIGNUP_REQUESTED',
    'OTP_REQUESTED',
    'ADMIN_OTP_BLOCKED',
    'LOGIN_BLOCKED_UNAPPROVED',
    'ADMIN_LOGIN_SUCCESS',
    'ADMIN_LOGIN_FAILED',
    'ADMIN_LOGIN_LOCKED',
    'USER_REGISTERED',
    'LOGIN_SUCCESS',
    'LOGIN_FAILED',
    'LOGOUT'
  ],
  VIEWS: ['PROFILE_VIEWED', 'SEARCH_FILTERED'],
  CONTACTS: ['CONTACT_REQUESTED', 'ADMIN_CONTACT_DECISION'],
  PROFILES: [
    'PROFILE_CREATED',
    'PROFILE_UPDATED',
    'INVITE_PROFILE_SUBMITTED',
    'PHOTO_UPLOADED',
    'ADMIN_PROFILE_DECISION'
  ],
  ADMIN: [
    'ADMIN_PASSWORD_CHANGED',
    'INVITE_CREATED',
    'INVITE_REVOKED',
    'ADMIN_REGISTRATION_DECISION',
    'ADMIN_PROFILE_DECISION',
    'ADMIN_CONTACT_DECISION',
    'ADMIN_REPORT_RESOLVED',
    'PROFILE_REPORTED'
  ]
};

export async function getAdminAuditAndAnalytics(
  prisma: PrismaClient,
  opts: { category?: string; search?: string }
) {
  const [
    totalUsers,
    totalLogins,
    uniqueLoginUsers,
    totalProfileViews,
    approvedProfilesCount,
    pendingProfilesCount,
    declinedProfilesCount,
    totalContactRequests,
    approvedContactsCount,
    pendingContactsCount,
    openReportsCount,
    totalAuditEvents,
    topViewGroups,
    users,
    loginCountsByUser,
    actionCountsByUser
  ] = await Promise.all([
    prisma.user.count(),
    prisma.auditLog.count({ where: { action: { in: ['LOGIN_SUCCESS', 'ADMIN_LOGIN_SUCCESS'] } } }),
    prisma.auditLog.groupBy({
      by: ['userId'],
      where: { action: { in: ['LOGIN_SUCCESS', 'ADMIN_LOGIN_SUCCESS'] }, userId: { not: null } }
    }),
    prisma.auditLog.count({ where: { action: 'PROFILE_VIEWED' } }),
    prisma.profile.count({ where: { status: 'APPROVED' } }),
    prisma.profile.count({ where: { status: 'PENDING_ADMIN' } }),
    prisma.profile.count({ where: { status: { in: ['DECLINED', 'SUSPENDED'] } } }),
    prisma.contactRequest.count(),
    prisma.contactRequest.count({ where: { status: 'APPROVED' } }),
    prisma.contactRequest.count({ where: { status: 'PENDING_ADMIN' } }),
    prisma.report.count({ where: { status: 'OPEN' } }),
    prisma.auditLog.count(),
    prisma.auditLog.groupBy({
      by: ['targetId'],
      where: { action: 'PROFILE_VIEWED', targetId: { not: '' } },
      _count: { targetId: true },
      orderBy: { _count: { targetId: 'desc' } },
      take: 5
    }),
    prisma.user.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.auditLog.groupBy({
      by: ['userId'],
      where: { action: { in: ['LOGIN_SUCCESS', 'ADMIN_LOGIN_SUCCESS'] }, userId: { not: null } },
      _count: { _all: true },
      _max: { createdAt: true }
    }),
    prisma.auditLog.groupBy({
      by: ['userId'],
      where: { userId: { not: null } },
      _count: { _all: true }
    })
  ]);

  const topIds = topViewGroups.map((g) => g.targetId);
  const topProfiles = topIds.length
    ? await prisma.profile.findMany({
        where: { OR: [{ id: { in: topIds } }, { displayCode: { in: topIds } }] },
        select: { id: true, displayCode: true, fullName: true }
      })
    : [];

  const topViewedProfiles = topViewGroups.map((g) => {
    const matched = topProfiles.find((p) => p.id === g.targetId || p.displayCode === g.targetId);
    return {
      profileId: matched ? matched.displayCode : g.targetId,
      profileName: matched ? matched.fullName : g.targetId,
      views: g._count.targetId
    };
  });

  const loginMap = new Map(loginCountsByUser.map((l) => [l.userId!, l]));
  const actionMap = new Map(actionCountsByUser.map((a) => [a.userId!, a._count._all]));

  const userSummaries = users
    .map((u) => {
      const l = loginMap.get(u.id);
      return {
        id: u.id,
        name: u.name,
        phone: u.phoneDisplay,
        role: u.role,
        loginCount: l ? l._count._all : 0,
        actionCount: actionMap.get(u.id) ?? 0,
        lastLoginAt: l?._max.createdAt ? l._max.createdAt.toISOString() : null
      };
    })
    .sort((a, b) => (b.lastLoginAt || '').localeCompare(a.lastLoginAt || ''));

  const where: Prisma.AuditLogWhereInput = {};
  const cat = (opts.category || 'ALL').toUpperCase();
  if (cat !== 'ALL' && CATEGORY_ACTIONS[cat]) {
    where.action = { in: CATEGORY_ACTIONS[cat] };
  }
  const s = opts.search?.trim();
  if (s) {
    where.OR = [
      { userName: { contains: s, mode: 'insensitive' } },
      { userPhone: { contains: s, mode: 'insensitive' } },
      { details: { contains: s, mode: 'insensitive' } },
      { action: { contains: s, mode: 'insensitive' } }
    ];
  }

  const events = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 150
  });

  return {
    analytics: {
      totalUsers,
      totalLogins,
      uniqueLoggedInUsers: uniqueLoginUsers.length,
      totalProfileViews,
      approvedProfilesCount,
      pendingProfilesCount,
      declinedProfilesCount,
      totalContactRequests,
      approvedContactsCount,
      pendingContactsCount,
      openReportsCount,
      totalAuditEvents,
      topViewedProfiles,
      userSummaries
    },
    events: events.map((ev) => ({
      id: ev.id,
      timestamp: ev.createdAt.toISOString(),
      userId: ev.userId ?? 'anonymous',
      userName: ev.userName,
      userPhone: ev.userPhone,
      userRole: ev.userRole,
      action: ev.action,
      targetId: ev.targetId,
      details: ev.details
    }))
  };
}
