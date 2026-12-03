import { z } from 'zod';

export const USER_ROLES = ['CUSTOMER', 'STAFF', 'PLATFORM_ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * A small list of the most common passwords. It is a first line of defence that works
 * offline in both the browser and the API; a full breached-password check (k-anonymity
 * lookup) is planned for Phase 9 (docs/08 §1).
 */
const COMMON_PASSWORDS = new Set([
  '1234567890',
  '0123456789',
  '12345678910',
  'qwertyuiop',
  'password123',
  'password12',
  'password1234',
  'iloveyou123',
  'qwerty12345',
  '1q2w3e4r5t',
  'abcdefghij',
  'abc1234567',
  'letmein123',
  'welcome123',
  'administrator',
  'passw0rd123',
  'football123',
  'princess123',
  'sunshine123',
  '1111111111',
  '0000000000',
  'aaaaaaaaaa',
  'theatrebuddy',
  'theatrebuddy1',
]);

export const emailSchema = z
  .string()
  .trim()
  .max(254, 'Email is too long')
  .pipe(z.email({ error: 'Enter a valid email address' }));

/** Pure, shared password check. Returns a message, or null when the password is acceptable. */
export function passwordProblem(password: string, email?: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Use at most ${PASSWORD_MAX_LENGTH} characters`;
  }
  const lowered = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lowered) || /^(.)\1+$/.test(password)) {
    return 'This password is too common. Choose something harder to guess';
  }
  const localPart = email?.split('@')[0]?.toLowerCase();
  if (localPart && localPart.length >= 4 && lowered.includes(localPart)) {
    return 'Your password should not contain your email address';
  }
  return null;
}

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9][0-9]{6,14}$/, 'Use international format, for example +919800000000');

export const fullNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter your name')
  .max(120, 'Name is too long');

export const registerSchema = z
  .object({
    email: emailSchema,
    password: z.string(),
    fullName: fullNameSchema,
    phone: phoneSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const problem = passwordProblem(value.password, value.email);
    if (problem) ctx.addIssue({ code: 'custom', path: ['password'], message: problem });
  });
export type RegisterRequest = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  // Not policy-checked on login: older passwords must still work after policy changes.
  password: z.string().min(1, 'Enter your password').max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof loginSchema>;

export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  fullName: z.string(),
  phone: z.string().nullable(),
  role: z.enum(USER_ROLES),
  createdAt: z.string(),
});
export type User = z.infer<typeof userSchema>;

export const authResponseSchema = z.object({
  user: userSchema,
  accessToken: z.string(),
  /** Seconds until the access token expires. */
  expiresIn: z.number().int().positive(),
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const updateProfileSchema = z
  .object({
    fullName: fullNameSchema.optional(),
    /** `null` removes the phone number. */
    phone: phoneSchema.nullable().optional(),
  })
  .refine((v) => v.fullName !== undefined || v.phone !== undefined, {
    message: 'Nothing to update',
  });
export type UpdateProfileRequest = z.infer<typeof updateProfileSchema>;
