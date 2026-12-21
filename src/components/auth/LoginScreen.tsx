import { useState, type FormEvent } from 'react'
import { loginWithCredentials } from '../../lib/auth'
import { appConfig } from '../../lib/config'
import { button, field, panel, primary } from '../../lib/styles'
import type { AuthSession } from '../../lib/types'
import { Icon } from '../ui/Icon'
import { Online } from '../ui/Online'
import { WindowControls } from '../ui/WindowControls'

export function LoginScreen({
  onAuthenticated,
  onOfflinePreview,
}: {
  onAuthenticated: (session: AuthSession) => void
  onOfflinePreview: () => void
}) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (submitting) return
    const trimmed = identifier.trim()
    if (!trimmed || !password) {
      setError('Enter your username or email and password.')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const session = await loginWithCredentials(trimmed, password)
      onAuthenticated(session)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative isolate flex h-screen max-h-dvh flex-col overflow-hidden bg-void">
      <img
        alt=""
        src="/fpixel/portal.webp"
        onError={(e) => {
          e.currentTarget.hidden = true
        }}
        className="absolute inset-0 -z-20 h-full w-full scale-105 object-cover object-center motion-safe:animate-[panorama_34s_ease-in-out_infinite_alternate]"
      />
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(110deg,#0b1119f2_0%,#0c131de0_48%,#0a1019eb_100%)]" />

      <header
        data-tauri-drag-region
        className="flex shrink-0 items-center justify-between border-b border-edge bg-[#19191ee8] px-4 py-2 sm:px-6"
      >
        <div className="pointer-events-none flex items-center gap-2.5">
          <div className="bevel grid size-9 place-items-center bg-[#181624] p-1">
            <img src="/fpixel/icon.png" alt="FPixel" className="size-7 object-contain" draggable={false} />
          </div>
          <span className="text-[22px] leading-none font-bold tracking-tight">
            FPixel<span className="ml-1.5 font-mono text-sm text-ice">v3</span>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Online />
          <WindowControls />
        </div>
      </header>

      <main className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-4">
        <section
          aria-label="FPixel v3 Sign In"
          className={`${panel} relative w-full max-w-[440px] bg-panel/95 p-5 shadow-2xl sm:p-6`}
        >
          <div className="pointer-events-none absolute inset-2.5 border border-white/10" />

          <div className="relative">
            <span className="inline-flex items-center gap-2 border border-ice/40 bg-[#0d2533] px-2.5 py-1 font-mono text-xs font-bold tracking-[.16em] text-ice">
              <Icon name="lock" size={13} /> {appConfig.buildLabel}
            </span>
            <h1 className="mt-3 text-3xl leading-tight font-bold tracking-[-.04em] text-white">
              Sign in to FPixel <span className="text-ice">v3</span>
            </h1>
            <p className="mt-1 text-sm text-muted">
              Authenticate with your FPixel Platform account on staging to access worlds, skins, and minigames.
            </p>

            {error && (
              <div
                role="alert"
                className="recess mt-4 flex items-start gap-2.5 border-[#9e4d54]! bg-[#3b1d24] p-3 text-sm text-[#ffc4c7]"
              >
                <Icon name="terminal" size={16} className="mt-0.5 shrink-0 text-[#ff8f96]" />
                <span>{error}</span>
              </div>
            )}

            <form className="mt-4 grid gap-3.5" onSubmit={handleSubmit}>
              <label className="grid gap-1.5 text-sm font-bold">
                Username or Email
                <input
                  className={field}
                  type="text"
                  name="identifier"
                  autoComplete="username"
                  placeholder="Jay_V0 or jay@example.com"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  disabled={submitting}
                  required
                />
              </label>

              <label className="grid gap-1.5 text-sm font-bold">
                Password
                <input
                  className={field}
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  required
                />
              </label>

              <button type="submit" className={`${primary} mt-1 w-full`} disabled={submitting}>
                <Icon name="play" size={14} className="fill-current" />
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
            </form>

            {import.meta.env.DEV && (
              <div className="mt-4 border-t border-edge pt-3.5">
                <button
                  type="button"
                  className={`${button} w-full text-xs text-muted hover:text-ice`}
                  onClick={onOfflinePreview}
                  disabled={submitting}
                >
                  <Icon name="terminal" size={14} /> Staging offline? Offline preview
                </button>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#303039] pt-3 font-mono text-xs text-muted">
              <span>PLATFORM API</span>
              <span className="truncate text-ice" title={appConfig.platformApiUrl}>
                {appConfig.platformApiUrl}
              </span>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
