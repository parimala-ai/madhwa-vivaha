import { z } from 'zod';

export const GOTRAS = [
  'Atri',
  'Bharadwaja',
  'Gautama',
  'Jamadagni',
  'Kashyapa',
  'Vasishta',
  'Vishwamitra'
].sort((a, b) => a.localeCompare(b));

export const MATHAS = [
  'Uttaradi Matha',
  'Raghavendra Matha',
  'Vyasaraja Matha',
  'Puttige / Udupi'
] as const;

export const MOTHER_TONGUES = [
  'Hindi',
  'Kannada',
  'Marathi',
  'Tamil',
  'Telugu',
  'Tulu'
].sort((a, b) => a.localeCompare(b));

export const REPORT_REASONS = [
  'Profile details are wrong',
  'Contact details are wrong',
  'Profile is not open for alliance'
] as const;

export function normalizeIndianPhone(raw: string): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[\s\-()]/g, '');
  const match = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(cleaned);
  if (!match) return null;
  return `+91${match[1]}`;
}

export function isValidIndianPhone(raw: string): boolean {
  return normalizeIndianPhone(raw) !== null;
}

export function formatIndianPhoneDisplay(raw: string): string {
  const norm = normalizeIndianPhone(raw);
  if (!norm) return raw.trim();
  const match = /^\+91(\d{5})(\d{5})$/.exec(norm);
  if (!match) return norm;
  return `+91 ${match[1]} ${match[2]}`;
}

export function buildWhatsAppUrl(raw: string, message?: string): string | null {
  const norm = normalizeIndianPhone(raw);
  if (!norm) return null;
  const digits = norm.replace(/^\+/, '');
  if (!message?.trim()) {
    return `https://wa.me/${digits}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message.trim())}`;
}

export const indianPhoneSchema = z
  .string()
  .trim()
  .refine((val) => isValidIndianPhone(val), {
    message: 'Please enter a valid 10-digit Indian mobile number (starting with 6, 7, 8, or 9).'
  });

export const sendOtpSchema = z.object({
  phone: indianPhoneSchema
});

export const verifyOtpSchema = z.object({
  phone: indianPhoneSchema,
  code: z.string().trim().regex(/^\d{6}$/, 'Please enter the 6-digit SMS code.'),
  name: z.string().trim().max(120).optional()
});

export const signupRequestSchema = z.object({
  phone: indianPhoneSchema,
  name: z.string().trim().min(2, 'Please enter your full name (at least 2 characters).').max(120),
  referredBy: z.string().trim().max(120).optional().default('')
});

export const registrationDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'DECLINE'])
});

export const adminLoginSchema = z.object({
  phone: indianPhoneSchema,
  password: z.string().min(1, 'Admin password is required.').max(128)
});

export const changeAdminPasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(128),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters.')
    .max(128, 'New password must be 128 characters or fewer.')
});

export const createInviteSchema = z.object({
  inviteeName: z.string().trim().min(2, 'Invitee name is required (min 2 chars).').max(120),
  inviteePhone: z
    .string()
    .trim()
    .refine((val) => !val || isValidIndianPhone(val), {
      message: 'Please enter a valid 10-digit Indian mobile number (or leave blank).'
    })
    .optional()
    .default(''),
  note: z.string().trim().max(200).optional().default(''),
  maxUses: z.coerce.number().int().min(1).max(10).default(1),
  expiresInDays: z.coerce.number().int().min(1).max(30).default(7)
});

export const createProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  gender: z.enum(['BRIDE', 'GROOM']),
  age: z.coerce.number().int().min(18, 'Age must be at least 18').max(80, 'Age must be 80 or less'),
  height: z.string().trim().min(2).max(20).default("5' 6\""),
  gotra: z.string().trim().min(2).max(60),
  matha: z.string().trim().min(2).max(80),
  nakshatraRashi: z.string().trim().max(80).default('Not specified'),
  motherTongue: z.string().trim().min(2).max(40).default('Kannada'),
  languagesSpoken: z.string().trim().max(160).default('Kannada, English'),
  education: z.string().trim().min(2, 'Education is required').max(160),
  profession: z.string().trim().max(120).default(''),
  city: z.string().trim().min(2, 'Current city is required').max(80),
  familyOrigin: z.string().trim().max(80).default(''),
  bio: z.string().trim().min(10, 'Please enter a short family & personal bio').max(1500),
  fatherName: z.string().trim().max(120).default(''),
  fatherOccupation: z.string().trim().max(120).default(''),
  fatherCity: z.string().trim().max(80).default(''),
  motherName: z.string().trim().max(120).default(''),
  motherOccupation: z.string().trim().max(120).default(''),
  motherCity: z.string().trim().max(80).default(''),
  contactPhone: indianPhoneSchema,
  residentialAddress: z.string().trim().min(8, 'Full residential address is required').max(500),
  photoKeys: z
    .array(z.string().trim().min(1))
    .min(2, 'Please include at least 2 photos.')
    .max(4, 'You can include at most 4 photos.')
});

export const updateProfileSchema = createProfileSchema;

export const createContactRequestSchema = z.object({
  targetProfileId: z.string().trim().min(1),
  relationshipNote: z.string().trim().max(160).optional(),
  note: z.string().trim().max(500).optional()
});

export const createReportSchema = z.object({
  profileId: z.string().trim().min(1),
  reason: z.string().trim().min(3).max(200)
});

export const profileDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'DECLINE'])
});

export const contactDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'HOLD'])
});

export const reportResolveSchema = z.object({
  action: z.enum(['DISMISS', 'SUSPEND_PROFILE'])
});

export type Role = 'MEMBER' | 'ADMIN';
export type Gender = 'BRIDE' | 'GROOM';
export type ProfileStatus = 'PENDING_ADMIN' | 'APPROVED' | 'DECLINED' | 'SUSPENDED';
export type ContactRequestStatus = 'PENDING_ADMIN' | 'APPROVED' | 'HELD';
export type RegistrationStatus = 'PENDING_ADMIN' | 'APPROVED' | 'DECLINED';
