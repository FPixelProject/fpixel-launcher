import { useCallback, useEffect, useRef, useState } from 'react'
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
import { WindowControls } from './components/ui/WindowControls'
import { clearStoredSession, createDevOfflineSession, loadStoredSession, refreshStoredProfile } from './lib/auth'
import { platformApi, appConfig } from './lib/config'
import { isTauriRuntime, launchMinecraft, listenLaunchProgress, type LaunchProgressEvent } from './lib/launcher'
import {
  descriptions,
  fmt,
  games,
  initialWorlds,
  keyboardDefaults,
  launcherTabs,
  playModes,
} from './lib/data'
import { button } from './lib/styles'
import type { AuthSession, Look, Notify, PlayMode, Recent, World } from './lib/types'

const RECENT_STORAGE_KEY = 'fpixel-recent-v1'

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession())
  const [platformOnline, setPlatformOnline] = useState(true)
  const [page, setPage] = useState(0)
  const [toast, setToast] = useState('')
  const [worlds, setWorlds] = useState(initialWorlds)
  const [, setLook] = useState<Look>({ preset: 0, slim: false, skin: '', cape: '' })
  const [binds, setBinds] = useState(keyboardDefaults)
  const [device, setDevice] = useState('Keyboard & Mouse')
  const [friends, setFriends] = useState(false)
  const [friendCounts, setFriendCounts] = useState({ friends: 0, incoming: 0 })
  const [launchProgress, setLaunchProgress] = useState<LaunchProgressEvent | null>(null)
  const [launchingWorld, setLaunchingWorld] = useState('')
  const [profile, setProfile] = useState(false)
  const [choice, setChoice] = useState<PlayMode | null>(null)
  const [recent, setRecent] = useState<Recent[]>(() => {
    try {
      const value = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) || '[]')
      return Array.isArray(value)
        ? value.filter(
            (v): v is Recent =>
              Boolean(v) &&
              typeof v.name === 'string' &&
              typeof v.mode === 'string' &&
              typeof v.time === 'number' &&
              typeof v.art === 'number',
          )
        : []
    } catch {
      return []
    }
  })

  const launcherPanel = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)

  const notify: Notify = useCallback((message) => {
    setToast(message)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3300)
  }, [])

  const handleFriendCountsChange = useCallback((next: { friends: number; incoming: number }) => {
    setFriendCounts((prev) =>
      prev.friends === next.friends && prev.incoming === next.incoming ? prev : next,
    )
  }, [])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    if (launcherPanel.current) launcherPanel.current.scrollTop = 0
  }, [page])

  useEffect(() => {
    try {
      localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recent))
    } catch {
      /* storage can be blocked */
    }
  }, [recent])

  useEffect(() => {
    let unlisten: (() => void) | null = null
    void listenLaunchProgress((payload) => {
      setLaunchProgress(payload)
      if (payload.status === 'running' || payload.status === 'error') {
        setLaunchingWorld('')
      }
    }).then((fn) => {
      unlisten = fn
    })
    return () => {
      if (unlisten) unlisten()
    }
  }, [])

  useEffect(() => {
    if (!session || session.profile.isOfflinePreview) {
      setFriendCounts({ friends: 0, incoming: 0 })
      return
    }
    let active = true
    platformApi
      .getFriends(session.accessToken)
      .then((res) => {
        if (active) {
          setFriendCounts({ friends: res.friends.length, incoming: res.incoming.length })
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [session?.accessToken, session?.profile.isOfflinePreview])

  useEffect(() => {
    let active = true
    platformApi.getHealth().then((ok) => {
      if (active) setPlatformOnline(ok)
    })
    return () => {
      active = false
    }
  }, [session?.accessToken])

  useEffect(() => {
    if (!session || session.profile.isOfflinePreview) return
    let active = true
    refreshStoredProfile(session).then((updated) => {
      if (!active) return
      if (updated !== session) {
        setSession((current) => {
          if (!current || current.accessToken !== session.accessToken) return current
          return { ...current, profile: updated.profile }
        })
      }
    })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.accessToken])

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
    setWorlds([])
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

  function recordRecent(entry: Recent) {
    setRecent((p) =>
      [{ ...entry, time: Date.now() }, ...p.filter((r) => !(r.name === entry.name && r.mode === entry.mode))].slice(
        0,
        3,
      ),
    )
  }

  async function handleStartAndJoinWorld(target: World) {
    if (!session) return
    const key = target.worldId || target.name
    recordRecent({ worldId: target.worldId, name: target.name, mode: 'Realms', art: target.art, time: Date.now() })
    setChoice(null)
    setFriends(false)
    setLaunchingWorld(target.name)

    let connectAddress: string | null = null
    let proxyAddress: string | null = null
    let proxyTransferred = false

    if (session.profile.isOfflinePreview || !target.worldId) {
      setLaunchingWorld('')
      notify(`Sign in with a live platform-core connection to start ${target.name}.`)
      return
    }

    const maxPlayers = target.maxPlayers ?? 8
    const idleSleep = target.idleSleepSeconds ?? 300
    const wasSleeping = target.status !== 'ACTIVE'
    setWorlds((prev) =>
      prev.map((w) =>
        (w.worldId || w.name) === key
          ? { ...w, status: 'STARTING', info: 'Ensuring cloud world container is running...' }
          : w,
      ),
    )
    setLaunchProgress({
      status: 'launching',
      stage: wasSleeping ? 'Waking Cloud World' : 'Checking Cloud World',
      message: `Ensuring container for ${target.name} is running...`,
      progress: 2,
      world_name: target.name,
      connect_address: '',
    })
    try {
      const res = await platformApi.startCloudWorld(session.accessToken, target.worldId)
      connectAddress = res.world.connect_address
      proxyAddress = res.proxy_address ?? null
      proxyTransferred = res.proxy_transferred === true
      const sleepMin = Math.max(1, Math.round((res.world.idle_sleep_seconds ?? idleSleep) / 60))
      setWorlds((prev) =>
        prev.map((w) =>
          (w.worldId || w.name) === key
            ? {
                ...w,
                status: res.world.state.toUpperCase(),
                info:
                  res.world.state === 'sleeping'
                    ? `Max ${res.world.max_players} players · Auto-sleep ${sleepMin}m`
                    : `Online · Max ${res.world.max_players ?? maxPlayers} players`,
                connectHost: res.world.connect_host,
                connectPort: res.world.connect_port,
                connectAddress: res.world.connect_address,
                owner: res.world.owner,
                members: res.world.members,
              }
            : w,
        ),
      )
    } catch (err) {
      setWorlds((prev) =>
        prev.map((w) =>
          (w.worldId || w.name) === key
            ? {
                ...w,
                status: 'SLEEPING',
                info: `Max ${maxPlayers} players · Auto-sleep ${Math.max(1, Math.round(idleSleep / 60))}m`,
              }
            : w,
        ),
      )
      const msg = err instanceof Error ? err.message : `Failed to start ${target.name}.`
      setLaunchProgress({
        status: 'error',
        stage: 'Start failed',
        message: msg,
        progress: 0,
        world_name: target.name,
        connect_address: '',
      })
      setLaunchingWorld('')
      notify(msg)
      return
    }

    if (proxyTransferred) {
      setLaunchProgress({
        status: 'running',
        stage: 'Switched in-game',
        message: `Moved directly to ${target.name} via FPixel Proxy`,
        progress: 100,
        world_name: target.name,
        connect_address: proxyAddress || connectAddress || '',
      })
      setLaunchingWorld('')
      notify(`Switched in-game to ${target.name} via FPixel Proxy — no restart needed!`)
      return
    }

    const launchConnectAddress = proxyAddress || connectAddress
    if (!launchConnectAddress) {
      setLaunchingWorld('')
      notify(`${target.name} started, but no connect address was returned.`)
      return
    }

    if (!isTauriRuntime()) {
      setLaunchingWorld('')
      notify(`${target.name} is online at ${launchConnectAddress} (launching requires the desktop app).`)
      return
    }

    try {
      const result = await launchMinecraft({
        worldName: target.name,
        connectAddress: launchConnectAddress,
        readinessAddress: connectAddress || undefined,
        username: user.username,
        fpixelUuid: user.fpixel_uuid,
        accessToken: session.accessToken,
        registryUrl: appConfig.packagesRegistryUrl,
        platformApiUrl: appConfig.platformApiUrl,
      })
      if (result.already_running) {
        notify(
          `Minecraft is already running (PID ${result.pid}). Use /world in-game to switch to ${target.name}.`,
        )
      } else {
        notify(`Minecraft ${result.version_id} launched (PID ${result.pid}) → ${result.connect_address}`)
      }
    } catch (err) {
      setLaunchingWorld('')
      notify(err instanceof Error ? err.message : 'Failed to launch Minecraft.')
    }
  }

  function play(entry: Recent) {
    if (entry.mode === 'Realms') {
      const matched = worlds.find(
        (w) => (entry.worldId && w.worldId === entry.worldId) || w.name === entry.name,
      )
      if (matched) {
        void handleStartAndJoinWorld(matched)
        return
      }
    }
    recordRecent(entry)
    setChoice(null)
    setFriends(false)
    notify(`${entry.mode === 'Minigames' ? 'Joined' : 'Resumed'} ${entry.name} · staging`)
  }

  const playChoices: Array<{ worldId?: string; name: string; art: number; detail: string }> =
    choice === 'Minigames'
      ? games.map((g, i) => ({ name: g.name, art: i, detail: g.tag }))
      : choice === 'Realms'
        ? worlds.map((w) => ({ worldId: w.worldId, name: w.name, art: w.art, detail: w.status }))
        : []

  return (
    <div className="flex h-screen max-h-dvh flex-col overflow-hidden">
      <header
        data-tauri-drag-region
        className="relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-edge bg-[#19191e] px-2.5 py-1.5 sm:px-4"
      >
        <div className="pointer-events-none flex items-center gap-2.5">
          <div className="bevel grid size-9 place-items-center bg-[#153449] text-ice">
            <Icon name="cube" size={22} />
          </div>
          <span className="text-[22px] leading-none font-bold tracking-tight">
            FPixel<span className="ml-1.5 font-mono text-sm text-ice">v3</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <span className="hidden sm:inline-flex">
            <Online online={platformOnline} />
          </span>
          <button className={button} onClick={() => setFriends(true)} aria-label="Open Friends List">
            <Icon name="people" size={16} className="text-ice" />
            <span className="hidden xl:inline">Friends</span>
            <span className={`font-mono text-xs ${friendCounts.friends > 0 ? 'text-online' : 'text-muted'}`}>
              {friendCounts.friends}
            </span>
            {friendCounts.incoming > 0 && (
              <span
                className="border border-[#72532b] bg-[#322719] px-1 font-mono text-[10px] font-bold text-gold"
                title={`${friendCounts.incoming} incoming friend request(s)`}
              >
                +{friendCounts.incoming}
              </span>
            )}
          </button>
          <div className="flex items-center gap-1.5 border border-[#50402d] bg-[#2c2319] px-1.5 py-1.5 font-mono text-sm font-semibold text-gold sm:px-2.5">
            <Icon name="coin" size={16} /> {fmt(user.coins)}
          </div>
          <WindowControls />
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
                  user={user}
                  recent={recent}
                  invited={[]}
                  worldCount={worlds.length}
                  launchingWorldName={launchingWorld}
                  openFriends={() => setFriends(true)}
                  choose={setChoice}
                  play={play}
                />
              </div>
              <div hidden={page !== 1}>
                <Studio accessToken={session?.accessToken} notify={notify} save={setLook} />
              </div>
              <div hidden={page !== 2}>
                <Worlds
                  user={user}
                  worlds={worlds}
                  setWorlds={setWorlds}
                  notify={notify}
                  accessToken={session?.accessToken}
                  launchingWorldName={launchingWorld}
                  onPlayWorld={(world) => {
                    void handleStartAndJoinWorld(world)
                  }}
                />
              </div>
              <div hidden={page !== 3}>
                <Controls notify={notify} binds={binds} setBinds={setBinds} device={device} setDevice={setDevice} />
              </div>
              <div hidden={page !== 4}>
                <MapMaker accessToken={session?.accessToken} notify={notify} />
              </div>
              <div hidden={page !== 5} className="h-full">
                <Packages notify={notify} />
              </div>
            </div>

            {launchProgress && launchProgress.status !== 'idle' && (
              <div
                role="status"
                className={`mt-1.5 shrink-0 border px-3 py-2 font-mono text-xs ${
                  launchProgress.status === 'error'
                    ? 'border-[#9e4d54] bg-[#3b1d24] text-[#ffc4c7]'
                    : launchProgress.status === 'running'
                      ? 'border-[#2c483e] bg-[#172722] text-online'
                      : 'border-[#38627a] bg-[#132635] text-ice'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    <strong>{launchProgress.stage}</strong> · {launchProgress.message}
                  </span>
                  <span>{launchProgress.progress}%</span>
                </div>
                {launchProgress.status === 'launching' && (
                  <div className="mt-1.5 h-1.5 w-full bg-[#0d1822]">
                    <div
                      className="h-full bg-ice transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, launchProgress.progress))}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            <footer className="mt-1.5 hidden shrink-0 flex-wrap justify-between gap-1 border-t border-[#303039] pt-1.5 font-mono text-xs text-muted sm:flex">
              <span>FPIXEL v3 / DESKTOP LAUNCHER</span>
            </footer>
          </div>
        </main>
      </div>

      {friends && (
        <Modal title="Friends List" drawer close={() => setFriends(false)}>
          <Friends
            accessToken={session?.accessToken}
            notify={notify}
            onCountsChange={handleFriendCountsChange}
          />
        </Modal>
      )}

      {choice && (
        <Modal title={`Play ${choice}`} close={() => setChoice(null)}>
          <p className="mb-2 text-sm text-muted">
            {playModes.find((m) => m.name === choice)?.detail}
          </p>
          {choice === 'Singleplayer' ? (
            <div className="recess bg-slot p-4 text-center">
              <p className="font-bold text-white">No singleplayer worlds</p>
            </div>
          ) : playChoices.length === 0 ? (
            <div className="recess bg-slot p-4 text-center text-sm text-muted">
              No {choice.toLowerCase()} available yet.
            </div>
          ) : (
            <div className="grid gap-1.5">
              {playChoices.map((v) => (
                <button
                  key={v.worldId || v.name}
                  className={`${button} justify-start! text-left`}
                  onClick={() => play({ worldId: v.worldId, name: v.name, art: v.art, mode: choice, time: Date.now() })}
                >
                  <SceneArt index={v.art} className="size-8 shrink-0" />
                  <span className="flex-1">{v.name}</span>
                  <span className="text-sm text-muted">{v.detail}</span>
                  <Icon name="play" size={13} className="text-ice" />
                </button>
              ))}
            </div>
          )}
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
