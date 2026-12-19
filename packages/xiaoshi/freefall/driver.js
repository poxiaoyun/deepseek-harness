import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const driver = fileURLToPath(new URL('./native/rune-freefall-driver', import.meta.url))
  .replace('/app.asar/', '/app.asar.unpacked/')

// A single request on stdin. No shell, forwarded credentials, persistent daemon or model-supplied executable.
export function invoke(request, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = execFile(driver, [], {
      signal, timeout: 15000, killSignal: 'SIGKILL', maxBuffer: 6 * 1024 * 1024, encoding: 'utf8',
      env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME }, cwd: '/',
    }, (error, stdout) => {
      if (signal.aborted) return reject(signal.reason)
      if (error) return resolve({ ok: false, error: error.code === 'ENOENT' ? 'driver_missing' : 'driver_failed' })
      try {
        const reply = JSON.parse(stdout)
        if (typeof reply?.ok === 'boolean') return resolve(reply)
      } catch { /* Do not include native output in error messages. */ }
      resolve({ ok: false, error: 'driver_failed' })
    })
    child.stdin.on('error', () => child.kill('SIGKILL'))
    child.stdin.end(JSON.stringify(request))
  })
}
