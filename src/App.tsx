import { useEffect, useRef, useState } from 'react'
import { GameOverlay } from './components/ingame/GameOverlay'
import { OverlayInventory } from './components/ingame/OverlayInventory'
import { TitleScreen } from './components/ingame/TitleScreen'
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
import {
  descriptions,
  games,
  initialWorlds,
  keyboardDefaults,
  launcherTabs,
  makeInventory,
  offlineFriends,
  onlineFriends,
  overlayTabs,
  playModes,
} from './lib/data'
import { button } from './lib/styles'
import type { Look, Notify, PlayMode, Recent, StagedArena } from './lib/types'

export default function App() {
  const [mode, setMode] = useState<'launcher' | 'overlays'>('launcher')
  const [page, setPage] = useState(0)
  const [overlay, setOverlay] = useState(0)
  const [toast, setToast] = useState('')
  const [worlds, setWorlds] = useState(initialWorlds)
  const [stagedArena, setStagedArena] = useState<StagedArena | null>(null)
  const [inventory, setInventory] = useState(makeInventory)
  const [look, setLook] = useState<Look>({ preset: 0, slim: false, skin: '', cape: '' })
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
  const [signedOut, setSignedOut] = useState(false)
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
  const overlayPanel = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)

  const notify: Notify = (message) => {
    setToast(message)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3300)
  }

  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    const targetPanel = mode === 'launcher' ? launcherPanel.current : overlayPanel.current
    if (targetPanel) targetPanel.scrollTop = 0
  }, [mode, page, overlay])

  useEffect(() => {
    try {
      localStorage.setItem('fpixel-friends-v1', JSON.stringify(added))
    } catch {
      /* storage can be blocked */
    }
  }, [added])

  useEffect(() => {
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
      } else if (mode === 'overlays' && e.code === binds[9][1]) {
        e.preventDefault()
        setOverlay(1)
      } else if (mode === 'overlays' && overlay !== 3 && e.code === binds[10][1]) {
        e.preventDefault()
        setOverlay(3)
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [binds, mode, overlay, profile])

  function play(entry: Recent) {
    setRecent((p) =>
      [{ ...entry, time: Date.now() }, ...p.filter((r) => !(r.name === entry.name && r.mode === entry.mode))].slice(
        0,
        3,
      ),
    )
    setChoice(null)
    setFriends(false)
    notify(`${entry.mode === 'Minigames' ? 'Joined' : 'Resumed'} ${entry.name} · simulated`)
  }

  function addFriend(name: string) {
    if (!/^[\w -]{2,24}$/.test(name)) {
      notify('Enter 2–24 letters, numbers, spaces, hyphens, or underscores.')
      return
    }
    if (
      ['Jay_V0', ...offlineFriends, ...added, ...onlineFriends.map((f) => f.name)].some(
        (n) => n.toLowerCase() === name.toLowerCase(),
      )
    ) {
      notify(`${name} is already on your list`)
      return
    }
    setAdded((p) => [...p, name])
    notify(`${name} added to your local friends list`)
  }

  function navigate(target: string) {
    if (target === 'Party') setFriends(true)
    else if (target === 'Inventory' || target === 'Storage') {
      setMode('overlays')
      setOverlay(target === 'Storage' ? 2 : 1)
    } else {
      setMode('launcher')
      setPage(target === 'Cloud Worlds' ? 2 : target === 'Settings' ? 3 : 0)
    }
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
      <header className="relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-edge bg-[#19191e] px-2.5 py-1.5 sm:px-4 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        <div className="flex items-center gap-2.5">
          <div className="bevel grid size-9 place-items-center bg-[#153449] text-ice">
            <Icon name="cube" size={22} />
          </div>
          <span className="text-[22px] leading-none font-bold tracking-tight">
            FPixel<span className="ml-1.5 font-mono text-sm text-ice">v3</span>
          </span>
        </div>

        <div aria-label="Preview mode" role="group" className="recess order-last flex w-full gap-1 bg-void p-1 sm:order-0 sm:w-auto">
          <button
            aria-pressed={mode === 'launcher'}
            onClick={() => setMode('launcher')}
            className={`flex min-h-11 flex-1 items-center justify-center gap-2 border px-2.5 text-sm font-bold sm:flex-none sm:px-4 ${
              mode === 'launcher' ? 'border-[#3d718a] bg-[#183346] text-ice' : 'border-transparent text-muted hover:text-white'
            }`}
          >
            <Icon name="monitor" size={16} /> <span className="hidden font-mono text-xs md:inline">01</span> Desktop Launcher
          </button>
          <button
            aria-pressed={mode === 'overlays'}
            onClick={() => {
              setProfile(false)
              setMode('overlays')
            }}
            className={`flex min-h-11 flex-1 items-center justify-center gap-2 border px-2.5 text-sm font-bold sm:flex-none sm:px-4 ${
              mode === 'overlays' ? 'border-[#3d718a] bg-[#183346] text-ice' : 'border-transparent text-muted hover:text-white'
            }`}
          >
            <Icon name="grid" size={16} /> <span className="hidden font-mono text-xs md:inline">02</span> In-Game Screens &amp; HUD
          </button>
        </div>

        <div className="flex items-center gap-1.5 justify-self-end sm:gap-2">
          <button className={button} onClick={() => setFriends(true)} aria-label="Open Friends List">
            <Icon name="people" size={16} className="text-ice" />
            <span className="hidden xl:inline">Friends</span>
            <span className="font-mono text-xs text-online">{onlineFriends.length}</span>
          </button>
          <div className="flex items-center gap-1.5 border border-[#50402d] bg-[#2c2319] px-1.5 py-1.5 font-mono text-sm font-semibold text-gold sm:px-2.5">
            <Icon name="coin" size={16} /> 9,730
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {mode === 'launcher' && (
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
              profile={profile}
              setProfile={setProfile}
              signedOut={signedOut}
              setSignedOut={setSignedOut}
              notify={notify}
            />
          </aside>
        )}

        <main className={`relative isolate min-h-0 min-w-0 flex-1 overflow-hidden ${mode === 'overlays' ? 'bg-[#171c24]' : ''}`}>
          {mode === 'overlays' && (
            <>
              <img
                alt=""
                src="/fpixel/portal.webp"
                onError={(e) => {
                  e.currentTarget.hidden = true
                }}
                className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
              />
              <div className="absolute inset-0 -z-10 bg-[#0b121ad9]" />
            </>
          )}
          <div className="mx-auto flex h-full max-w-[1600px] flex-col px-3 pt-2.5 pb-2 sm:px-5 lg:px-7">
            <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-1.5">
              <div>
                <div className="flex items-center gap-1.5 font-mono text-xs font-semibold tracking-[.11em] text-muted">
                  <span className="text-ice">{mode === 'launcher' ? 'LAUNCHER' : 'JAVA + BEDROCK'}</span>
                  <Icon name="right" size={11} />
                  <span>{mode === 'launcher' ? launcherTabs[page].label.toUpperCase() : 'GUI PREVIEW'}</span>
                </div>
                <h1 className="text-[25px] leading-tight font-bold tracking-[-.035em] sm:text-[31px]">
                  {mode === 'launcher'
                    ? page === 0
                      ? signedOut
                        ? 'Welcome, Guest'
                        : 'Welcome back, Jay_V0'
                      : launcherTabs[page].name
                    : 'In-Game Screens & HUD'}
                </h1>
                {mode === 'launcher' && <p className="text-sm text-muted">{descriptions[page]}</p>}
              </div>
              <span className="hidden sm:inline-flex">
                <Online />
              </span>
            </div>

            {mode === 'overlays' && (
              <nav aria-label="Overlay preview navigation" className="mb-2 flex shrink-0 flex-wrap gap-1.5">
                {overlayTabs.map((o, i) => (
                  <button
                    aria-current={overlay === i ? 'page' : undefined}
                    key={o.name}
                    className={`${button} px-2! ${overlay === i ? 'border-ice! bg-[#183346] text-ice' : ''}`}
                    onClick={() => setOverlay(i)}
                  >
                    <Icon name={o.icon} size={15} />
                    {o.name}
                  </button>
                ))}
              </nav>
            )}

            <div
              ref={launcherPanel}
              className={`min-h-0 flex-1 overscroll-contain ${
                page === 5 ? 'overflow-hidden' : 'overflow-x-hidden overflow-y-auto'
              }`}
              hidden={mode !== 'launcher'}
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

            <div
              ref={overlayPanel}
              hidden={mode !== 'overlays'}
              className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
            >
              <div hidden={overlay !== 0} className="h-full">
                <TitleScreen
                  look={look}
                  openFriends={() => setFriends(true)}
                  choose={setChoice}
                  options={() => navigate('Settings')}
                />
              </div>
              {mode === 'overlays' && (overlay === 1 || overlay === 2) && (
                <OverlayInventory
                  key={overlay}
                  storage={overlay === 2}
                  inv={inventory}
                  setInv={setInventory}
                  notify={notify}
                />
              )}
              {mode === 'overlays' && overlay === 3 && (
                <GameOverlay navigate={navigate} play={play} radial={binds[10][1]} />
              )}
            </div>

            <footer className="mt-1.5 hidden shrink-0 flex-wrap justify-between gap-1 border-t border-[#303039] pt-1.5 font-mono text-xs text-muted sm:flex">
              <span>FPIXEL v3 / DEFAULT DARK MODE</span>
              <span>STAGING PROTOTYPE • LOCAL PREVIEW</span>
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
            {playModes.find((m) => m.name === choice)?.detail} · Local preview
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
                navigate('Cloud Worlds')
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
