/** Localized native startup settings and their owned IPC actions. */

import { contextBridge, ipcRenderer } from 'electron'
import { resolveDesktopLocale } from './locale.ts'
import { WELCOME_IPC, type RuneLogoChange, type RuneLogoState, type WelcomeApi, type WelcomeEnvironmentResult, type WelcomeEnvironmentState } from './welcome-api.ts'

const prefix = '--dsh-welcome-locale='
const locale = process.argv.find(argument => argument.startsWith(prefix))?.slice(prefix.length)
if (locale === undefined) throw new Error('desktop welcome: missing window locale')
const api: WelcomeApi = {
  ...resolveDesktopLocale(locale),
  runeLogo: () => ipcRenderer.invoke(WELCOME_IPC.runeLogo) as Promise<RuneLogoState>,
  chooseRuneLogo: () => ipcRenderer.invoke(WELCOME_IPC.chooseRuneLogo) as Promise<RuneLogoChange>,
  resetRuneLogo: () => ipcRenderer.invoke(WELCOME_IPC.resetRuneLogo) as Promise<RuneLogoChange>,
  startupEnvironment: () => ipcRenderer.invoke(WELCOME_IPC.startupEnvironment) as Promise<WelcomeEnvironmentState>,
  applyStartupEnvironment: (values, restart) =>
    ipcRenderer.invoke(WELCOME_IPC.applyStartupEnvironment, values, restart === true) as Promise<WelcomeEnvironmentResult>,
}
contextBridge.exposeInMainWorld('dshWelcome', api)
