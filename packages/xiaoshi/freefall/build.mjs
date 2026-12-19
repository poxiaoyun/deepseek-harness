import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, 'native')
const [arch = process.arch, destination = root] = process.argv.slice(2)
if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(arch)) throw new Error('Freefall requires macOS arm64 or x64')
const cpu = arch === 'x64' ? 'x86_64' : 'arm64'
const output = join(destination, 'rune-freefall-driver')
const sources = readdirSync(root).filter(f => f.endsWith('.swift')).sort().map(f => join(root, f))
const xcrun = (...args) => execFileSync('/usr/bin/xcrun', args, { encoding: 'utf8' }).trim()
const current = statSync(output, { throwIfNoEntry: false })
if (destination === root && current && [import.meta.filename, ...sources].every(f => statSync(f).mtimeMs <= current.mtimeMs)
  && xcrun('lipo', '-archs', output) === cpu) process.exit(0)

mkdirSync(destination, { recursive: true })
const sdk = xcrun('--show-sdk-path')
const cache = join(import.meta.dirname, '../../../tmp/freefall-modules', cpu)
mkdirSync(cache, { recursive: true })
const temp = output + '.' + process.pid
// Keep local Homebrew headers out of the Clang importer while retaining compiler built-ins.
execFileSync('/usr/bin/xcrun', [
  'swiftc', '-target', cpu + '-apple-macosx14.0', '-swift-version', '5', '-sdk', sdk,
  '-module-cache-path', cache, '-Xcc', '-nostdlibinc', '-Xcc', '-isystem', '-Xcc', join(sdk, 'usr/include'),
  '-Xcc', '-iframework', '-Xcc', join(sdk, 'System/Library/Frameworks'),
  ...sources, '-o', temp,
], { stdio: 'inherit' })
if (xcrun('lipo', '-archs', temp) !== cpu) throw new Error('Freefall driver architecture mismatch')
renameSync(temp, output)
