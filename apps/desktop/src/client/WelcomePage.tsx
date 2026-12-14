import { useEffect, useState } from 'react'
import { WelcomeStartupSettings } from './WelcomeStartupSettings.tsx'
import type { RuneLogoState, WelcomeApi } from '../welcome-api.ts'

/** The native startup settings document, opened explicitly from Settings. */
export function Welcome({ api }: { api: WelcomeApi }) {
  const [logo, setLogo] = useState<RuneLogoState>()
  useEffect(() => {
    let current = true
    document.documentElement.lang = api.id
    document.title = api.messages.welcomeTitle
    void api.runeLogo().then((value) => { if (current) setLogo(value) }, () => {})
    return () => { current = false }
  }, [api])
  return <WelcomeStartupSettings api={api} logo={logo} onLogoChange={setLogo} close={() => { window.close() }} />
}
