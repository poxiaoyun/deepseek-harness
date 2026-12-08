/** Operations available to the isolated native welcome renderer. */

import type { DesktopLocale } from './locale.ts'

/** Private native welcome channels, installed only while its window exists. */
export const WELCOME_IPC = {
  runeLogo: 'dsh-welcome:rune-logo',
  chooseRuneLogo: 'dsh-welcome:choose-rune-logo',
  resetRuneLogo: 'dsh-welcome:reset-rune-logo',
  signIn: 'dsh-welcome:sign-in',
  tenants: 'dsh-welcome:tenants',
  selectTenant: 'dsh-welcome:select-tenant',
  signOut: 'dsh-welcome:sign-out',
  startupEnvironment: 'dsh-welcome:startup-environment',
  applyStartupEnvironment: 'dsh-welcome:apply-startup-environment',
} as const

/** Safe outcome of one IAM sign-in attempt; the message never carries upstream diagnostics. */
export type WelcomeSignInResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string }

/** A current IAM tenant and its availability. */
export interface WelcomeTenant {
  readonly id: string
  readonly name: string
  readonly enabled: boolean
}

/** Display-only IAM snapshot safe to publish to the workspace renderer. */
export interface WelcomeIdentity {
  readonly signedIn: true
  readonly user?: { readonly name?: string; readonly displayName?: string; readonly email?: string }
  readonly avatar?: string
  readonly tenant?: WelcomeTenant
}

/** Native Host success may also carry the authenticated identity. */
export type WelcomeAdmissionResult =
  | { readonly ok: true; readonly identity?: WelcomeIdentity }
  | { readonly ok: false; readonly message: string }

/** Membership lookup for the signed-in user. */
export type WelcomeTenantResult =
  | { readonly ok: true; readonly signedIn: boolean; readonly tenants: readonly WelcomeTenant[] }
  | { readonly ok: false; readonly message: string }

/** Non-secret environment variables the native welcome window can override. */
export const WELCOME_ENV_KEYS = ['DSH_HOME', 'XIAOSHI_APISERVER_URL'] as const

/** One supported startup environment variable. */
export type WelcomeEnvironmentKey = typeof WELCOME_ENV_KEYS[number]

/** Values scoped to the supported startup variables. */
export type WelcomeEnvironment = Partial<Record<WelcomeEnvironmentKey, string>>

/** Saved overrides and the launch values restored when a field is left empty. */
export interface WelcomeEnvironmentState {
  readonly overrides: WelcomeEnvironment
  readonly inherited: WelcomeEnvironment
}

/** Outcome of saving settings and scheduling the app restart. */
export type WelcomeEnvironmentResult =
  | { readonly ok: true; readonly restarting: boolean }
  | { readonly ok: false; readonly reason: 'invalid'; readonly field?: WelcomeEnvironmentKey }
  | { readonly ok: false; readonly reason: 'home' | 'cancelled' | 'unavailable' | 'write' }

export interface RuneLogoState {
  readonly revision: number
  readonly customized: boolean
}

export type RuneLogoChange =
  | { readonly ok: true; readonly logo: RuneLogoState }
  | { readonly ok: false; readonly reason: 'cancelled' | 'invalid' | 'write' }

interface WelcomeLogoActions {
  runeLogo(): Promise<RuneLogoState>
  chooseRuneLogo(): Promise<RuneLogoChange>
  resetRuneLogo(): Promise<RuneLogoChange>
}

/** Host-owned operations used by the welcome window. */
export interface WelcomeOperations {
  runeLogo(): RuneLogoState
  saveRuneLogo(path: string): Promise<RuneLogoState>
  resetRuneLogo(): Promise<RuneLogoState>
  /**
   * Authenticate against XiaoShi IAM before showing the tenant picker.
   * @param username - submitted IAM username or email.
   * @param password - submitted IAM password.
   * @returns success, or a user-facing failure message.
   */
  signIn(username: string, password: string): Promise<WelcomeSignInResult>
  /** @returns Membership or a safe failure for the welcome renderer. */
  tenants(): Promise<WelcomeTenantResult>
  /** @param tenantId - chosen IAM tenant. @returns the workspace admission outcome. */
  selectTenant(tenantId: string): Promise<WelcomeSignInResult>
  /** End the IAM login while the picker is visible. */
  signOut(): Promise<void>
  /** @returns The display-only values for the welcome startup settings form. */
  startupEnvironment(): Promise<WelcomeEnvironmentState>
  /**
   * @param values - Proposed override fields.
   * @returns The restart or refusal outcome.
   */
  applyStartupEnvironment(values: unknown, restart?: boolean): Promise<WelcomeEnvironmentResult>
}

/** The renderer receives localized copy and IAM entry operations. */
export type WelcomeApi = DesktopLocale & Omit<WelcomeOperations, 'applyStartupEnvironment' | 'runeLogo' | 'saveRuneLogo' | 'resetRuneLogo'>
  & WelcomeLogoActions & {
  /**
   * @param values - Complete replacement of the overrides.
   * @param restart - Restart even when the overrides are unchanged, after a logo change.
   * @returns The restart or refusal outcome.
   */
    applyStartupEnvironment(values: WelcomeEnvironment, restart?: boolean): Promise<WelcomeEnvironmentResult>
  }

/** Authentication facts supplied at cold start. */
export interface WelcomeAuthentication {
  readonly iamSignedIn: boolean
  readonly iamTenantSelected: boolean
}

/**
 * Decide whether the native welcome window is required.
 * @param authentication - current IAM session and tenant admission.
 * @returns true when sign-in or tenant selection is required.
 */
export function needsWelcome(authentication: WelcomeAuthentication): boolean {
  return !authentication.iamSignedIn || !authentication.iamTenantSelected
}
