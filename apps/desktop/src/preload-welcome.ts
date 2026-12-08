/** Localized welcome copy and the IAM sign-in action. */

import { contextBridge, ipcRenderer } from 'electron'
import { resolveDesktopLocale } from './locale.ts'
import { WELCOME_IPC, type RuneLogoChange, type RuneLogoState, type WelcomeApi, type WelcomeEnvironmentResult, type WelcomeEnvironmentState, type WelcomeSignInResult, type WelcomeTenantResult } from './welcome-api.ts'

const prefix = '--dsh-welcome-locale='
const locale = process.argv.find(argument => argument.startsWith(prefix))?.slice(prefix.length)
if (locale === undefined) throw new Error('desktop welcome: missing window locale')
const api: WelcomeApi = {
  ...resolveDesktopLocale(locale),
  runeLogo: () => ipcRenderer.invoke(WELCOME_IPC.runeLogo) as Promise<RuneLogoState>,
  chooseRuneLogo: () => ipcRenderer.invoke(WELCOME_IPC.chooseRuneLogo) as Promise<RuneLogoChange>,
  resetRuneLogo: () => ipcRenderer.invoke(WELCOME_IPC.resetRuneLogo) as Promise<RuneLogoChange>,
  signIn: (username: string, password: string) =>
    ipcRenderer.invoke(WELCOME_IPC.signIn, username, password) as Promise<WelcomeSignInResult>,
  tenants: () => ipcRenderer.invoke(WELCOME_IPC.tenants) as Promise<WelcomeTenantResult>,
  selectTenant: tenantId => ipcRenderer.invoke(WELCOME_IPC.selectTenant, tenantId) as Promise<WelcomeSignInResult>,
  signOut: () => ipcRenderer.invoke(WELCOME_IPC.signOut) as Promise<void>,
  startupEnvironment: () => ipcRenderer.invoke(WELCOME_IPC.startupEnvironment) as Promise<WelcomeEnvironmentState>,
  applyStartupEnvironment: (values, restart) =>
    ipcRenderer.invoke(WELCOME_IPC.applyStartupEnvironment, values, restart === true) as Promise<WelcomeEnvironmentResult>,
}
contextBridge.exposeInMainWorld('dshWelcome', api)
