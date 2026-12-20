import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function WindowControls() {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (!isTauriRuntime()) return
    const appWindow = getCurrentWindow()
    let unlisten: (() => void) | undefined
    let active = true

    appWindow
      .isMaximized()
      .then((value) => {
        if (active) setMaximized(value)
      })
      .catch(() => {})

    appWindow
      .onResized(() => {
        appWindow
          .isMaximized()
          .then((value) => {
            if (active) setMaximized(value)
          })
          .catch(() => {})
      })
      .then((fn) => {
        unlisten = fn
      })
      .catch(() => {})

    return () => {
      active = false
      if (unlisten) unlisten()
    }
  }, [])

  if (!isTauriRuntime()) {
    return null
  }

  const appWindow = getCurrentWindow()
  const btnClass =
    'inline-flex h-8 w-9 items-center justify-center border border-transparent text-muted transition-colors hover:border-edge hover:bg-[#2a2a33] hover:text-white'

  return (
    <div className="ml-1 flex shrink-0 items-center gap-0.5 border-l border-edge pl-1.5" role="group" aria-label="Window controls">
      <button
        type="button"
        aria-label="Minimize window"
        title="Minimize"
        className={btnClass}
        onClick={() => void appWindow.minimize()}
      >
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M2 6h8" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={maximized ? 'Restore window' : 'Maximize window'}
        title={maximized ? 'Restore' : 'Maximize'}
        className={btnClass}
        onClick={() => void appWindow.toggleMaximize()}
      >
        {maximized ? (
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3">
            <rect x="2" y="4" width="6" height="6" />
            <path d="M4 4V2h6v6H8" />
          </svg>
        ) : (
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4">
            <rect x="2" y="2" width="8" height="8" />
          </svg>
        )}
      </button>
      <button
        type="button"
        aria-label="Close window"
        title="Close"
        className="inline-flex h-8 w-9 items-center justify-center border border-transparent text-muted transition-colors hover:border-[#9e4d54] hover:bg-[#5c2329] hover:text-white"
        onClick={() => void appWindow.close()}
      >
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5" />
        </svg>
      </button>
    </div>
  )
}
