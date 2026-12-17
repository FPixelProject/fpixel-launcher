import { useEffect, useRef, useState } from 'react'
import { LoginScreen } from './components/auth/LoginScreen'
import { Controls } from './components/launcher/Controls'
import { Home } from './components/launcher/Home'
import { MapMaker } from './components/launcher/MapMaker'
import { Packages } from './components/launcher/Packages'
import { Studio } from './components/launcher/Studio'
import { Worlds } from './components/launcher/Worlds'
import { Friends } from './components/social/Friends'
import { ProfileMenu } from './components/social/ProfileMenu'
import { Icon } from './components/ui/Icon'
import { Modal } from './components/ui/Modal'
import { Online } from './components/ui/Online'
import { SceneArt } from './components/ui/SceneArt'
import { clearStoredSession, createDevOfflineSession, loadStoredSession } from './lib/auth'
import {
  descriptions,
  fmt,
  games,
  initialWorlds,
  keyboardDefaults,
  launcherTabs,
  offlineFriends,
  onlineFriends,
  playModes,
} from './lib/data'
import { button } from './lib/styles'
import type { AuthSession, Look, Notify, PlayMode, Recent, StagedArena } from './lib/types'

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession())
  const [page, setPage] = useState(0)
  const [toast, setToast] = useState('')
  const [worlds, setWorlds] = useState(initialWorlds)
  const [stagedArena, setStagedArena] = useState<StagedArena | null>(null)
  const [, setLook] = useState<Look>({ preset: 0, slim: false, skin: '', cape: '' })
  const [binds, setBinds] = useState(keyboardDefaults)
  const [device, setDevice] = useState('Keyboard & Mouse')
  const [friends, setFriends] = useState(false)
  const [added, setAdded] = useState<string[]>(() => {
    try {
      const value = JSON.parse(localStorage.getItem('fpixel-friends-v1') || '[]')
      return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
    } catch {
      return []
    }
  })
  const [invited, setInvited] = useState<string[]>([])
  const [profile, setProfile] = useState(false)
  const [choice, setChoice] = useState<PlayMode | null>(null)
  const [recent, setRecent] = useState<Recent[]>(() => {
    const t = Date.now()
    return [
      { name: "Jay's Survival Base", mode: 'Realms', time: t - 12 * 60000, art: 5 },
      { name: 'Bedwars', mode: 'Minigames', time: t - 3600000, art: 0 },
      { name: 'Void Arena', mode: 'Singleplayer', time: t - 86400000, art: 2 },
    ]
  })

  const launcherPanel = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)

  const notify: Notify = (message) => {
    setToast(message)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3300)
  }

  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    if (launcherPanel.current) launcherPanel.current.scrollTop = 0
  }, [page])

  useEffect(() => {
    try {
      localStorage.setItem('fpixel-friends-v1', JSON.stringify(added))
    } catch {
      /* storage can be blocked */
    }
  }, [added])

  useEffect(() => {
    if (!session) return
    function shortcut(e: KeyboardEvent) {
      if (
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        profile ||
        document.querySelector('dialog[open]') ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable ||
            (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(e.target.tagName) &&
              ['Enter', 'Space'].includes(e.code)) ||
            ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)))
      ) {
        return
      }
      if (e.code === binds[11][1]) {
        e.preventDefault()
        setFriends(true)
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [binds, profile, session])

  function handleLogout() {
    clearStoredSession()
    setSession(null)
    setProfile(false)
    setFriends(false)
    setChoice(null)
  }

  if (!session) {
    return (
      <LoginScreen
        onAuthenticated={(nextSession) => {
          setSession(nextSession)
          setPage(0)
          notify(`Signed in as ${nextSession.profile.username}`)
        }}
        onOfflinePreview={() => {
          const preview = createDevOfflineSession()
          setSession(preview)
          setPage(0)
          notify('Loaded offline DEV preview')
        }}
      />
    )
  }

  const user = session.profile

  function play(entry: Recent) {
    setRecent((p) =>
      [{ ...entry, time: Date.now() }, ...p.filter((r) => !(r.name === entry.name && r.mode === entry.mode))].slice(
        0,
        3,
      ),
    )
    setChoice(null)
    setFriends(false)
    notify(`${entry.mode === 'Minigames' ? 'Joined' : 'Resumed'} ${entry.name} · staging`)
  }

  function addFriend(name: string) {
    if (!/^[\w -]{2,24}$/.test(name)) {
      notify('Enter 2–24 letters, numbers, spaces, hyphens, or underscores.')
      return
    }
    if (
      [user.username, ...offlineFriends, ...added, ...onlineFriends.map((f) => f.name)].some(
        (n) => n.toLowerCase() === name.toLowerCase(),
      )
    ) {
      notify(`${name} is already on your list`)
      return
    }
    setAdded((p) => [...p, name])
    notify(`${name} added to your local friends list`)
  }

  const playChoices =
    choice === 'Minigames'
      ? [
          ...games.map((g, i) => ({ name: g.name, art: i, detail: g.tag })),
          ...(stagedArena
            ? [
                {
                  name: stagedArena.name,
                  art: Math.max(
                    0,
                    games.findIndex((g) => g.name === stagedArena.game),
                  ),
                  detail: `Staging · ${stagedArena.min}–${stagedArena.max} players`,
                },
              ]
            : []),
        ]
      : choice === 'Realms'
        ? worlds.map((w) => ({ ...w, detail: w.status }))
        : [
            { name: 'Void Arena', art: 2, detail: 'Local world' },
            { name: 'Overworld Starter', art: 5, detail: 'Local world' },
          ]

  return (
    <div className="flex h-screen max-h-dvh flex-col overflow-hidden">
      <header className="relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-edge bg-[#19191e] px-2.5 py-1.5 sm:px-4">
        <div className="flex items-center gap-2.5">
          <div className="bevel grid size-9 place-items-center bg-[#153449] text-ice">
            <Icon name="cube" size={22} />
          </div>
          <span className="text-[22px] leading-none font-bold tracking-tight">
            FPixel<span className="ml-1.5 font-mono text-sm text-ice">v3</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <span className="hidden sm:inline-flex">
            <Online />
          </span>
          <button className={button} onClick={() => setFriends(true)} aria-label="Open Friends List">
            <Icon name="people" size={16} className="text-ice" />
            <span className="hidden xl:inline">Friends</span>
            <span className="font-mono text-xs text-online">{onlineFriends.length}</span>
          </button>
          <div className="flex items-center gap-1.5 border border-[#50402d] bg-[#2c2319] px-1.5 py-1.5 font-mono text-sm font-semibold text-gold sm:px-2.5">
            <Icon name="coin" size={16} /> {fmt(user.coins)}
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="z-10 flex shrink-0 items-center justify-between gap-1 border-b border-edge bg-[#19191e] px-2 py-1 md:w-[76px] md:flex-col md:border-r md:border-b-0 md:py-2">
          <nav aria-label="Launcher navigation" className="flex min-w-0 max-md:overflow-x-auto md:w-full md:flex-col md:gap-1">
            {launcherTabs.map((l, i) => (
              <button
                key={l.name}
                aria-current={page === i ? 'page' : undefined}
                aria-label={l.label}
                title={l.name}
                onClick={() => {
                  setPage(i)
                  setProfile(false)
                }}
                className={`group relative flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 border text-center font-mono text-xs leading-none md:min-h-13 ${
                  page === i
                    ? 'border-[#38627a] bg-[#1b3344] text-ice before:absolute before:inset-y-2 before:-left-px before:w-0.5 before:bg-ice'
                    : 'border-transparent text-muted hover:border-edge hover:bg-panel hover:text-white'
                }`}
              >
                <Icon name={l.icon} size={19} />
                <span className="hidden md:inline">{l.label}</span>
              </button>
            ))}
          </nav>
          <ProfileMenu
            user={user}
            profile={profile}
            setProfile={setProfile}
            onLogout={handleLogout}
            notify={notify}
          />
        </aside>

        <main className="relative isolate min-h-0 min-w-0 flex-1 overflow-hidden">
          <div className="mx-auto flex h-full max-w-[1600px] flex-col px-3 pt-2.5 pb-2 sm:px-5 lg:px-7">
            <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-1.5">
              <div>
                <div className="flex items-center gap-1.5 font-mono text-xs font-semibold tracking-[.11em] text-muted">
                  <span className="text-ice">LAUNCHER</span>
                  <Icon name="right" size={11} />
                  <span>{launcherTabs[page].label.toUpperCase()}</span>
                </div>
                <h1 className="text-[25px] leading-tight font-bold tracking-[-.035em] sm:text-[31px]">
                  {page === 0 ? `Welcome back, ${user.username}` : launcherTabs[page].name}
                </h1>
                <p className="text-sm text-muted">{descriptions[page]}</p>
              </div>
              {user.isOfflinePreview && (
                <span className="border border-[#72532b] bg-[#322719] px-2.5 py-1 font-mono text-xs font-bold text-gold">
                  OFFLINE DEV PREVIEW
                </span>
              )}
            </div>

            <div
              ref={launcherPanel}
              className={`min-h-0 flex-1 overscroll-contain ${
                page === 5 ? 'overflow-hidden' : 'overflow-x-hidden overflow-y-auto'
              }`}
            >
              <div hidden={page !== 0}>
                <Home
                  recent={recent}
                  invited={invited}
                  worldCount={worlds.length}
                  openFriends={() => setFriends(true)}
                  choose={setChoice}
                  play={play}
                />
              </div>
              <div hidden={page !== 1}>
                <Studio notify={notify} save={setLook} />
              </div>
              <div hidden={page !== 2}>
                <Worlds worlds={worlds} setWorlds={setWorlds} notify={notify} />
              </div>
              <div hidden={page !== 3}>
                <Controls notify={notify} binds={binds} setBinds={setBinds} device={device} setDevice={setDevice} />
              </div>
              <div hidden={page !== 4}>
                <MapMaker notify={notify} publishArena={setStagedArena} />
              </div>
              <div hidden={page !== 5} className="h-full">
                <Packages notify={notify} />
              </div>
            </div>

            <footer className="mt-1.5 hidden shrink-0 flex-wrap justify-between gap-1 border-t border-[#303039] pt-1.5 font-mono text-xs text-muted sm:flex">
              <span>FPIXEL v3 / DESKTOP LAUNCHER</span>
              <span>TAURI SHELL • {user.isOfflinePreview ? 'OFFLINE DEV PREVIEW' : 'STAGING'}</span>
            </footer>
          </div>
        </main>
      </div>

      {friends && (
        <Modal title="Friends List" drawer close={() => setFriends(false)}>
          <Friends
            added={added}
            add={addFriend}
            invited={invited}
            invite={(n) => {
              setInvited((p) => [...p, n])
              notify(`Party invite staged for ${n}`)
            }}
            play={play}
          />
        </Modal>
      )}

      {choice && (
        <Modal title={`Play ${choice}`} close={() => setChoice(null)}>
          <p className="mb-2 text-sm text-muted">
            {playModes.find((m) => m.name === choice)?.detail} · Staging
          </p>
          <div className="grid gap-1.5">
            {playChoices.map((v) => (
              <button
                key={v.name}
                className={`${button} justify-start! text-left`}
                onClick={() => play({ name: v.name, art: v.art, mode: choice, time: Date.now() })}
              >
                <SceneArt index={v.art} className="size-8 shrink-0" />
                <span className="flex-1">{v.name}</span>
                <span className="text-sm text-muted">{v.detail}</span>
                <Icon name="play" size={13} className="text-ice" />
              </button>
            ))}
          </div>
          {choice === 'Realms' && (
            <button
              className={`${button} mt-3 w-full`}
              onClick={() => {
                setChoice(null)
                setPage(2)
              }}
            >
              Manage Realms
            </button>
          )}
        </Modal>
      )}

      <div
        role="status"
        className={
          toast
            ? 'bevel fixed right-3 bottom-3 z-50 flex max-w-[calc(100vw-24px)] items-center gap-2 bg-[#183346] px-4 py-3 text-sm font-bold text-white shadow-lg sm:right-6 sm:bottom-6'
            : 'sr-only'
        }
      >
        {toast && (
          <>
            <Icon name="terminal" size={17} className="text-ice" />
            {toast}
          </>
        )}
      </div>
    </div>
  )
}
