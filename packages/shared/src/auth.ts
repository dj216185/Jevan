import { z } from "zod";
import { UserProfileSchema } from "./profile.js";

/**
 * Accounts.
 *
 * Email/password accounts backed by Firebase Authentication. The wire contract for the auth
 * routes lives here so the client and server cannot drift — the same discipline
 * as every other shared schema in this package.
 *
 * Privacy posture note: an account profile is the reader's ONBOARDING profile
 * synced to the server, and it deliberately EXCLUDES `weighing` (the one field
 * the app never persists server-side even for logged-in users — see profile.ts).
 * The browser copy stays the working copy; the server copy exists so a logged-in
 * reader can recover their setup on another device.
 */

export const CredentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(200),
});
export type Credentials = z.infer<typeof CredentialsSchema>;

export const RegisterSchema = CredentialsSchema.extend({
  /** Optional display name. */
  name: z.string().trim().max(60).optional().default(""),
});
export type RegisterInput = z.infer<typeof RegisterSchema>;

/** A short-lived Firebase ID token exchanged for our httpOnly session cookie. */
export const FirebaseSessionRequestSchema = z.object({
  idToken: z.string().min(100).max(8192),
});
export type FirebaseSessionRequest = z.infer<typeof FirebaseSessionRequestSchema>;

/** What the client may know about a user. The token itself never leaves the httpOnly cookie. */
export const PublicUserSchema = z.object({
  id: z.string().min(8).max(128),
  email: z.string().email(),
  name: z.string().max(60).default(""),
  createdAt: z.number().int(),
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

export const AuthResponseSchema = z.object({
  user: PublicUserSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

/**
 * The onboarding profile synced to the account. All fields optional so a fresh
 * account can save whatever exists so far; `userId` is the durable id that keys
 * server-side conversational memory (see routes/memoryIdentity.ts).
 */
export const AccountProfileSchema = UserProfileSchema.omit({ userId: true })
  .extend({ userId: z.string().min(8).max(128) })
  .partial();
export type AccountProfile = z.infer<typeof AccountProfileSchema>;

export const AccountProfileResponseSchema = z.object({
  profile: AccountProfileSchema.nullable(),
});
export type AccountProfileResponse = z.infer<typeof AccountProfileResponseSchema>;
