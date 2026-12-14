import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { prepareDevelopmentState } from '../scripts/development-state.ts'

it('leaves both generations of stock Desktop development data untouched', () => {
  const root = mkdtempSync(join(tmpdir(), 'rune-development-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const markers = ['.desktop-dev', '.desktop-build/development'].flatMap(directory =>
    ['home', 'electron-user-data'].map((name) => {
      const path = join(root, directory, name)
      mkdirSync(path, { recursive: true })
      writeFileSync(join(path, 'marker'), 'stock')
      return join(path, 'marker')
    }))
  for (const value of [undefined, '', '  ']) {
    expect(prepareDevelopmentState(root, { DSH_HOME: value, DSH_DESKTOP_USER_DATA_DIR: value })).toEqual({
      home: join(homedir(), '.rune-harness'), userData: join(root, '.desktop-dev', 'rune-user-data'),
    })
  }
  for (const marker of markers) expect(readFileSync(marker, 'utf8')).toBe('stock')
})

it('honours explicit home and browser profile overrides independently', () => {
  expect(prepareDevelopmentState('root', { DSH_HOME: '~/custom', DSH_DESKTOP_USER_DATA_DIR: 'profile' }))
    .toEqual({ home: join(homedir(), 'custom'), userData: resolve('profile') })
  expect(prepareDevelopmentState('root', { DSH_DESKTOP_USER_DATA_DIR: '~/test-profile' }))
    .toEqual({ home: join(homedir(), '.rune-harness'), userData: join(homedir(), 'test-profile') })
})
