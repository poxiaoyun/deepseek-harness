/** Native welcome window and its presentation-only renderer. */

import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, type BrowserWindowConstructorOptions, type IpcMainInvokeEvent } from 'electron'
import type { DesktopLocale } from './locale.ts'
import { WELCOME_IPC, type RuneLogoChange, type WelcomeOperations } from './welcome-api.ts'

/**
 * Resolve the fixed-size welcome window's native material and controls.
 * @param platform - operating system hosting Electron.
 * @param locale - shell-owned localized copy.
 * @returns sandboxed window options with a locale-only preload.
 */
export function welcomeWindowOptions(platform: NodeJS.Platform, locale: DesktopLocale): BrowserWindowConstructorOptions {
  return {
    width: 600,
    height: 700,
    useContentSize: true,
    center: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    title: 'Rune',
    backgroundColor: platform === 'darwin' || platform === 'win32' ? '#00000000' : '#FFFFFF',
    ...(platform === 'darwin' ? {
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 21, y: 21 },
      vibrancy: 'menu',
      visualEffectState: 'active',
    } as const : {}),
    ...(platform === 'win32' ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#00000000', symbolColor: '#0F1115', height: 42 },
      backgroundMaterial: 'acrylic',
    } as const : {}),
    webPreferences: {
      preload: fileURLToPath(new URL('./preload-welcome.cjs', import.meta.url)),
      additionalArguments: [`--dsh-welcome-locale=${locale.id}`],
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  }
}

let disposeActiveHandlers: (() => void) | undefined

/**
 * Open the process's sole welcome window with desktop-owned operations.
 * Replaces IPC ownership immediately; the caller closes the previous native window.
 * @param locale - shell-owned localized copy.
 * @param operations - IAM sign-in and tenant admission actions performed by the shell.
 * @returns the visible window; a failed load destroys it before rejecting.
 */
export async function openWelcomeWindow(locale: DesktopLocale, operations: WelcomeOperations): Promise<BrowserWindow> {
  const options = welcomeWindowOptions(process.platform, locale)
  const window = new BrowserWindow(options)
  disposeActiveHandlers?.()
  let active = true
  const disposeHandlers = (): void => {
    if (!active) return
    active = false
    // A superseded window can emit `closed` after its replacement owns the channel.
    if (disposeActiveHandlers === disposeHandlers) {
      for (const channel of Object.values(WELCOME_IPC)) ipcMain.removeHandler(channel)
      disposeActiveHandlers = undefined
    }
  }
  disposeActiveHandlers = disposeHandlers
  const assertSender = (event: IpcMainInvokeEvent): void => {
    if (!active || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw new Error('desktop welcome: rejected action from an unowned frame')
    }
  }
  let changingLogo = false
  async function changeLogo(event: IpcMainInvokeEvent, reset: boolean): Promise<RuneLogoChange> {
    assertSender(event)
    if (changingLogo) return { ok: false, reason: 'cancelled' }
    changingLogo = true
    try {
      if (reset) return { ok: true, logo: await operations.resetRuneLogo() }
      const pick = await dialog.showOpenDialog(window, {
        properties: ['openFile'],
        filters: [{ name: 'PNG / JPEG', extensions: ['png', 'jpg', 'jpeg'] }],
      })
      if (!active || pick.canceled || pick.filePaths[0] === undefined) return { ok: false, reason: 'cancelled' }
      return { ok: true, logo: await operations.saveRuneLogo(pick.filePaths[0]) }
    } catch (error) {
      console.warn('Rune logo: could not change the image', error instanceof Error ? error.message : '')
      return { ok: false, reason: reset ? 'write' : 'invalid' }
    } finally {
      changingLogo = false
    }
  }
  ipcMain.handle(WELCOME_IPC.runeLogo, (event) => {
    assertSender(event)
    return operations.runeLogo()
  })
  ipcMain.handle(WELCOME_IPC.chooseRuneLogo, event => changeLogo(event, false))
  ipcMain.handle(WELCOME_IPC.resetRuneLogo, event => changeLogo(event, true))
  ipcMain.handle(WELCOME_IPC.signIn, async (event, username: unknown, password: unknown) => {
    assertSender(event)
    if (typeof username !== 'string' || username.trim() === ''
      || typeof password !== 'string' || password === '') {
      return { ok: false, message: 'Enter your IAM username and password.' }
    }
    return operations.signIn(username.trim(), password)
  })
  ipcMain.handle(WELCOME_IPC.tenants, (event) => {
    assertSender(event)
    return operations.tenants()
  })
  ipcMain.handle(WELCOME_IPC.selectTenant, (event, tenantId: unknown) => {
    assertSender(event)
    return typeof tenantId === 'string' && tenantId !== ''
      ? operations.selectTenant(tenantId) : { ok: false, message: '' }
  })
  ipcMain.handle(WELCOME_IPC.signOut, (event) => {
    assertSender(event)
    return operations.signOut()
  })
  ipcMain.handle(WELCOME_IPC.startupEnvironment, (event) => {
    assertSender(event)
    return operations.startupEnvironment()
  })
  ipcMain.handle(WELCOME_IPC.applyStartupEnvironment, (event, values: unknown, restart: unknown) => {
    assertSender(event)
    return operations.applyStartupEnvironment(values, restart === true)
  })
  window.once('closed', disposeHandlers)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => { event.preventDefault() })
  try {
    await window.loadFile(join(app.getAppPath(), 'renderer', 'welcome.html'))
  } catch (error) {
    disposeHandlers()
    if (!window.isDestroyed()) window.destroy()
    throw error
  }
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Another window can replace ownership during loadFile.
  if (active && !window.isDestroyed()) window.show()
  return window
}
