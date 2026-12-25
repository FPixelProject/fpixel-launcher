import { useCallback, useEffect, useRef, useState } from 'react'
import { LoginScreen } from './components/auth/LoginScreen'
import { Controls } from './components/launcher/Controls'
import { Home } from './components/launcher/Home'
import { MapMaker } from './components/launcher/MapMaker'
import { Packages } from './components/launcher/Packages'
import { Studio } from './components/launcher/Studio'
import { WorldPluginsList } from './components/launcher/WorldPluginsList'
import { Worlds } from './components/launcher/Worlds'
import { Friends } from './components/social/Friends'
import { Party } from './components/social/Party'
import { ProfileMenu } from './components/social/ProfileMenu'
import { Icon } from './components/ui/Icon'
import { Modal } from './components/ui/Modal'
import { Online } from './components/ui/Online'
import { SceneArt } from './components/ui/SceneArt'
import { WindowControls } from './components/ui/WindowControls'
import {
  clearStoredSession,
  createDevOfflineSession,
  ensureFreshSession,
  loadStoredSession,
  refreshStoredProfile,
  verifyStoredSession,
} from './lib/auth'
import {
  appConfig,
  findMatchingReleaseAsset,
  getSavedUpdateChannel,
  installLauncherUpdate,
  onLauncherUpdateProgress,
  platformApi,
  updatesApi,
  type CloudWorldApi,
  type LauncherUpdateProgress,
  type ReleaseCheckResult,
} from './lib/config'
import {
  isTauriRuntime,
  launchMinecraft,
  listenLaunchProgress,
  listenMinecraftExited,
  startLocalSingleplayerWorld,
  syncMultiplayerServers,
  type LaunchProgressEvent,
  type MinecraftExitedEvent,
  type ServerListEntry,
} from './lib/launcher'
import {
  defaultRules,
  descriptions,
  fmt,
  games,
  initialWorlds,
  keyboardDefaults,
  launcherTabs,
  playModes,
} from './lib/data'
import { button, field, primary } from './lib/styles'
import type {
  AuthSession,
  GuestInvite,
  Look,
  Notify,
  PartyIncomingInvite,
  PartyState,
  PlayMode,
  Recent,
  World,
  WorldRules,
} from './lib/types'

const RECENT_STORAGE_KEY = 'fpixel-recent-v1'
const SKIN_CACHE_STORAGE_KEY = 'fpixel-skin-cache-v1'
const DEFAULT_PROXY_ADDRESS = 'fpixel.nl:25565'

type CachedPlayerSkin = {
  skinUrl: string
  capeUrl: string
  slim: boolean
}

function loadCachedPlayerSkin(uuid?: string): CachedPlayerSkin {
  if (!uuid) return { skinUrl: '', capeUrl: '', slim: false }
  try {
    const raw = localStorage.getItem(`${SKIN_CACHE_STORAGE_KEY}:${uuid}`)
    if (!raw) return { skinUrl: '', capeUrl: '', slim: false }
    const parsed = JSON.parse(raw) as Partial<CachedPlayerSkin>
    return {
      skinUrl: typeof parsed.skinUrl === 'string' ? parsed.skinUrl : '',
      capeUrl: typeof parsed.capeUrl === 'string' ? parsed.capeUrl : '',
      slim: Boolean(parsed.slim),
    }
  } catch {
    return { skinUrl: '', capeUrl: '', slim: false }
  }
}

function saveCachedPlayerSkin(uuid: string | undefined, skin: CachedPlayerSkin): void {
  if (!uuid) return
  try {
    localStorage.setItem(`${SKIN_CACHE_STORAGE_KEY}:${uuid}`, JSON.stringify(skin))
  } catch {
    /* ignore storage restrictions */
  }
}

function buildMultiplayerServerList(recentEntries: Recent[], fallbackAddress?: string): ServerListEntry[] {
  const trimmedFallback = (fallbackAddress || '').trim()
  const isLocalOnly =
    trimmedFallback.startsWith('127.0.0.1') || trimmedFallback.startsWith('localhost')
  const primaryAddress =
    trimmedFallback && !isLocalOnly ? trimmedFallback : DEFAULT_PROXY_ADDRESS
  const servers: ServerListEntry[] = []
  const seen = new Set<string>()
  for (const r of recentEntries) {
    const label = `FPixel · ${r.name}`.trim()
    if (!r.name.trim() || seen.has(label)) continue
    seen.add(label)
    servers.push({ name: label, ip: primaryAddress })
  }
  return servers
}

function mapCloudWorldApi(w: CloudWorldApi): World {
  const sleepMin = Math.max(1, Math.round(w.idle_sleep_seconds / 60))
  const upper = w.state.toUpperCase()
  const info =
    upper === 'SLEEPING'
      ? w.idle_sleep_seconds === 0
        ? `Max ${w.max_players} players · Auto-sleep off`
        : `Max ${w.max_players} players · Auto-sleep ${sleepMin}m`
      : upper === 'STARTING'
        ? 'Waking up cloud instance...'
        : upper === 'SAVING'
          ? 'Saving snapshot...'
          : `Online · Max ${w.max_players} players`
  const templateLabel =
    w.template_id === 'creative_plot'
      ? 'Creative Flat'
      : w.template_id === 'void_arena'
        ? 'Void Arena'
        : 'Survival'
  return {
    worldId: w.world_id,
    worldKind: w.world_kind ?? 'realm',
    seed: w.world_seed ?? null,
    name: w.name,
    description: w.description,
    status: upper,
    info,
    type: templateLabel,
    size: Math.max(0, Math.round(w.storage_size_bytes / (1024 * 1024))),
    art: w.template_id.includes('void') ? 2 : w.template_id.includes('creative') ? 4 : 5,
    maxPlayers: w.max_players,
    idleSleepSeconds: w.idle_sleep_seconds,
    connectHost: w.connect_host,
    connectPort: w.connect_port,
    connectAddress: w.connect_address,
    owner: w.owner,
    members: w.members,
    packages: w.settings?.packages ?? [],
    rules: w.settings
      ? {
          ...defaultRules,
          gamemode: w.settings.gamemode ?? defaultRules.gamemode,
          difficulty: w.settings.difficulty ?? defaultRules.difficulty,
          sleep:
            w.idle_sleep_seconds === 0
              ? 'Never'
              : w.idle_sleep_seconds === 600
                ? '10m'
                : w.idle_sleep_seconds === 900
                  ? '15m'
                  : w.idle_sleep_seconds === 1800
                    ? '30m'
                    : '5m',
          pvp: w.settings.pvp ?? defaultRules.pvp,
          keep: w.settings.keep_inventory ?? defaultRules.keep,
          grief: w.settings.mob_griefing ?? defaultRules.grief,
          daylight: w.settings.daylight_cycle ?? defaultRules.daylight,
        }
      : undefined,
  }
}

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession())
  const sessionRef = useRef<AuthSession | null>(session)
  sessionRef.current = session
  const [verifyingSession, setVerifyingSession] = useState<boolean>(() =>
    Boolean(session && !session.profile.isOfflinePreview),
  )
  const [platformOnline, setPlatformOnline] = useState(true)
  const [page, setPage] = useState(0)
  const [toast, setToast] = useState('')
  const [worlds, setWorlds] = useState(initialWorlds)
  const [, setLook] = useState<Look>({ preset: 0, slim: false, skin: '', cape: '' })
  const [playerSkin, setPlayerSkin] = useState<CachedPlayerSkin>(() =>
    loadCachedPlayerSkin(session?.profile.fpixel_uuid),
  )
  const [binds, setBinds] = useState(keyboardDefaults)
  const [device, setDevice] = useState('Keyboard & Mouse')
  const [friends, setFriends] = useState(false)
  const [partyOpen, setPartyOpen] = useState(false)
  const [partyState, setPartyState] = useState<PartyState | null>(null)
  const [incomingPartyInvites, setIncomingPartyInvites] = useState<PartyIncomingInvite[]>([])
  const [activeSessionWorld, setActiveSessionWorld] = useState<World | null>(null)
  const activeSessionWorldRef = useRef<World | null>(null)
  activeSessionWorldRef.current = activeSessionWorld
  const [, setInviteWorldId] = useState('')
  const [friendCounts, setFriendCounts] = useState({ friends: 0, incoming: 0 })
  const [guestInvites, setGuestInvites] = useState<{ incoming: GuestInvite[]; outgoing: GuestInvite[] }>({
    incoming: [],
    outgoing: [],
  })
  const seenGuestInviteIdsRef = useRef<Set<string>>(new Set())
  const guestInvitesSeededRef = useRef(false)
  const seenPartyInviteIdsRef = useRef<Set<string>>(new Set())
  const partyInvitesSeededRef = useRef(false)
  const [newSoloName, setNewSoloName] = useState('')
  const [newSoloTemplate, setNewSoloTemplate] = useState<'survival_base' | 'creative_plot' | 'void_arena'>('survival_base')
  const [newSoloSeed, setNewSoloSeed] = useState('')
  const [creatingSolo, setCreatingSolo] = useState(false)
  const [editingSolo, setEditingSolo] = useState<World | null>(null)
  const [soloDraftName, setSoloDraftName] = useState('')
  const [soloDraftRules, setSoloDraftRules] = useState<WorldRules>(defaultRules)
  const [savingSolo, setSavingSolo] = useState(false)
  const [launchProgress, setLaunchProgress] = useState<LaunchProgressEvent | null>(null)
  const [launchingWorld, setLaunchingWorld] = useState('')
  const [crashReport, setCrashReport] = useState<MinecraftExitedEvent | null>(null)
  const [packageTargetWorldId, setPackageTargetWorldId] = useState('')
  const [requestedPackageFilter, setRequestedPackageFilter] = useState<{
    filter: 'All' | 'world' | 'base' | 'loader' | 'core' | 'gameplay' | 'mod'
    nonce: number
  } | null>(null)
  const [availableUpdate, setAvailableUpdate] = useState<ReleaseCheckResult | null>(null)
  const [updateDismissed, setUpdateDismissed] = useState(false)
  const [updatingApp, setUpdatingApp] = useState(false)
  const [updateProgress, setUpdateProgress] = useState<LauncherUpdateProgress | null>(null)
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
    if (isTauriRuntime()) {
      void syncMultiplayerServers(buildMultiplayerServerList(recent)).catch(() => {})
    }
  }, [recent])

  useEffect(() => {
    let unlisten: (() => void) | null = null
    void listenLaunchProgress((payload) => {
      setLaunchProgress(payload)
      if (payload.status === 'running' || payload.status === 'error' || payload.status === 'idle') {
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
    let unlisten: (() => void) | null = null
    void listenMinecraftExited((payload) => {
      setLaunchingWorld('')
      setActiveSessionWorld(null)
      if (payload.crashed) {
        setCrashReport(payload)
        notify('Minecraft crashed unexpectedly.')
      } else {
        setLaunchProgress(null)
        notify('Minecraft closed.')
      }
    }).then((fn) => {
      unlisten = fn
    })
    return () => {
      if (unlisten) unlisten()
    }
  }, [notify])

  const refreshGuestInvites = useCallback(async () => {
    const current = sessionRef.current
    if (!current || current.profile.isOfflinePreview) {
      setGuestInvites({ incoming: [], outgoing: [] })
      return
    }
    try {
      const fresh = await ensureFreshSession(current)
      if (fresh !== current) {
        sessionRef.current = fresh
        setSession(fresh)
      }
      const res = await platformApi.getGuestInvites(fresh.accessToken)
      setGuestInvites({ incoming: res.incoming, outgoing: res.outgoing })
    } catch {
      // keep existing invites on transient errors
    }
  }, [])

  useEffect(() => {
    if (!verifyingSession || !session || session.profile.isOfflinePreview) return
    let active = true
    verifyStoredSession(session).then((verified) => {
      if (!active) return
      if (!verified) {
        setSession(null)
        setWorlds([])
        notify('Session expired or invalid. Please sign in again.')
      } else {
        setSession(verified)
      }
      setVerifyingSession(false)
    })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verifyingSession])

  useEffect(() => {
    if (!session || session.profile.isOfflinePreview || verifyingSession) {
      if (!session || session.profile.isOfflinePreview) {
        setFriendCounts({ friends: 0, incoming: 0 })
        setGuestInvites({ incoming: [], outgoing: [] })
        seenGuestInviteIdsRef.current.clear()
        guestInvitesSeededRef.current = false
        seenPartyInviteIdsRef.current.clear()
        partyInvitesSeededRef.current = false
        setPlayerSkin({ skinUrl: '', capeUrl: '', slim: false })
      }
      return
    }
    setPlayerSkin(loadCachedPlayerSkin(session.profile.fpixel_uuid))
    let active = true
    let socialInterval: number | undefined
    let onFocusOrVisible: (() => void) | undefined
    void (async () => {
      const initialSession = sessionRef.current ?? session
      const fresh = await ensureFreshSession(initialSession)
      if (!active) return
      if (fresh !== initialSession) {
        sessionRef.current = fresh
        setSession(fresh)
      }
      const token = fresh.accessToken
      const reportPresence = (tok: string) => {
        const current = activeSessionWorldRef.current
        if (current) {
          platformApi
            .updatePresence(tok, {
              status: 'in_game',
              activity_kind: current.worldKind === 'singleplayer' ? 'singleplayer' : 'realm',
              activity_label: current.name,
              world_id: current.worldId || null,
            })
            .catch(() => {})
        } else {
          platformApi
            .updatePresence(tok, {
              status: 'online',
              activity_kind: 'launcher',
              activity_label: 'In Launcher',
            })
            .catch(() => {})
        }
      }
      const syncSocial = (tok: string) => {
        reportPresence(tok)
        platformApi
          .getFriends(tok)
          .then((res) => {
            if (active) {
              setFriendCounts({ friends: res.friends.length, incoming: res.incoming.length })
            }
          })
          .catch(() => {})
        platformApi
          .getParty(tok)
          .then((res) => {
            if (!active) return
            setPartyState(res.party)
            setIncomingPartyInvites(res.incoming_invites)
            if (!partyInvitesSeededRef.current) {
              res.incoming_invites.forEach((inv) => seenPartyInviteIdsRef.current.add(inv.party_id))
              partyInvitesSeededRef.current = true
            } else {
              for (const inv of res.incoming_invites) {
                if (!seenPartyInviteIdsRef.current.has(inv.party_id)) {
                  seenPartyInviteIdsRef.current.add(inv.party_id)
                  notify(`${inv.leader_username || 'A friend'} invited you to a party!`)
                }
              }
            }
            if (!res.party && res.incoming_invites.length === 0) {
              setPartyOpen(false)
            }
          })
          .catch(() => {})
        platformApi
          .getGuestInvites(tok)
          .then((res) => {
            if (!active) return
            setGuestInvites({ incoming: res.incoming, outgoing: res.outgoing })
            if (!guestInvitesSeededRef.current) {
              res.incoming.forEach((inv) => seenGuestInviteIdsRef.current.add(inv.invite_id))
              guestInvitesSeededRef.current = true
            } else {
              for (const inv of res.incoming) {
                if (!seenGuestInviteIdsRef.current.has(inv.invite_id)) {
                  seenGuestInviteIdsRef.current.add(inv.invite_id)
                  notify(`${inv.host_username || 'A friend'} invited you to ${inv.world_name}!`)
                }
              }
            }
          })
          .catch(() => {})
      }
      const tickSync = () => {
        const current = sessionRef.current
        if (!current || current.profile.isOfflinePreview) return
        void ensureFreshSession(current).then((refreshed) => {
          if (!active) return
          if (refreshed !== current) {
            sessionRef.current = refreshed
            setSession(refreshed)
          }
          syncSocial(refreshed.accessToken)
        })
      }
      syncSocial(token)
      socialInterval = window.setInterval(tickSync, 5000)
      onFocusOrVisible = () => {
        if (document.visibilityState === 'visible') {
          tickSync()
        }
      }
      window.addEventListener('focus', onFocusOrVisible)
      document.addEventListener('visibilitychange', onFocusOrVisible)
      platformApi
        .getCloudWorlds(token)
        .then((res) => {
          if (active) {
            setWorlds(res.worlds.map(mapCloudWorldApi))
          }
        })
        .catch(() => {})
      platformApi
        .getMySkin(token)
        .then((res) => {
          if (!active) return
          const nextSkin: CachedPlayerSkin = {
            skinUrl: (res.skin_url || '').trim(),
            capeUrl: (res.cape_url || '').trim(),
            slim: res.skin_model === 'slim',
          }
          if (nextSkin.skinUrl || nextSkin.capeUrl) {
            setPlayerSkin(nextSkin)
            saveCachedPlayerSkin(fresh.profile.fpixel_uuid, nextSkin)
          }
        })
        .catch(() => {})
    })()
    return () => {
      active = false
      if (socialInterval !== undefined) {
        window.clearInterval(socialInterval)
      }
      if (onFocusOrVisible) {
        window.removeEventListener('focus', onFocusOrVisible)
        document.removeEventListener('visibilitychange', onFocusOrVisible)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.profile.fpixel_uuid, session?.profile.isOfflinePreview, verifyingSession])

  useEffect(() => {
    let unlisten: (() => void) | undefined
    void onLauncherUpdateProgress((progress) => {
      setUpdateProgress(progress)
    }).then((fn) => {
      unlisten = fn
    })
    return () => {
      unlisten?.()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const check = () => {
      const channel = getSavedUpdateChannel()
      updatesApi
        .checkForUpdate(channel)
        .then((res) => {
          if (cancelled) return
          if (res.hasUpdate && res.latestRelease) {
            setAvailableUpdate(res)
            setUpdateDismissed(false)
          } else {
            setAvailableUpdate(null)
          }
        })
        .catch(() => {})
    }
    const timer = window.setTimeout(check, 3000)
    const interval = window.setInterval(check, 30 * 60 * 1000)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.clearInterval(interval)
    }
  }, [])

  async function handleInstallLauncherUpdate(release: ReleaseCheckResult) {
    if (!release.latestRelease) return
    const asset = findMatchingReleaseAsset(release.latestRelease.assets)
    if (!asset) {
      window.open(release.latestRelease.html_url, '_blank', 'noreferrer')
      return
    }
    if (!isTauriRuntime()) {
      window.open(asset.browser_download_url, '_blank', 'noreferrer')
      return
    }
    setUpdatingApp(true)
    setUpdateProgress({
      stage: 'downloading',
      message: `Downloading ${asset.name}...`,
      progress: 5,
    })
    try {
      await installLauncherUpdate(asset.browser_download_url, asset.name)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setUpdatingApp(false)
      setUpdateProgress(null)
      notify(`Update failed: ${msg}`)
    }
  }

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

  useEffect(() => {
    const currentSession = sessionRef.current
    if (!currentSession || currentSession.profile.isOfflinePreview || verifyingSession) return
    const current = activeSessionWorld
    let active = true
    void ensureFreshSession(currentSession).then((fresh) => {
      if (!active) return
      if (fresh !== currentSession) {
        sessionRef.current = fresh
        setSession(fresh)
      }
      platformApi
        .updatePresence(fresh.accessToken, current
          ? {
              status: 'in_game',
              activity_kind: current.worldKind === 'singleplayer' ? 'singleplayer' : 'realm',
              activity_label: current.name,
              world_id: current.worldId || null,
            }
          : {
              status: 'online',
              activity_kind: 'launcher',
              activity_label: 'In Launcher',
            })
        .catch(() => {})
      if (!current) {
        platformApi
          .getGuestInvites(fresh.accessToken)
          .then((res) => {
            if (active) setGuestInvites({ incoming: res.incoming, outgoing: res.outgoing })
          })
          .catch(() => {})
        platformApi
          .getParty(fresh.accessToken)
          .then((res) => {
            if (active) {
              setPartyState(res.party)
              setIncomingPartyInvites(res.incoming_invites)
            }
          })
          .catch(() => {})
      }
    })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionWorld?.worldId, activeSessionWorld?.name, session?.profile.fpixel_uuid, session?.profile.isOfflinePreview, verifyingSession])

  function handleLogout() {
    if (session && !session.profile.isOfflinePreview) {
      void platformApi.clearPresence(session.accessToken).catch(() => {})
    }
    clearStoredSession()
    setSession(null)
    setWorlds([])
    setProfile(false)
    setFriends(false)
    setPartyOpen(false)
    setPartyState(null)
    setIncomingPartyInvites([])
    setActiveSessionWorld(null)
    setChoice(null)
  }

  async function refreshPartyState(token?: string) {
    let activeToken = token
    if (!activeToken) {
      const current = sessionRef.current
      if (!current || current.profile.isOfflinePreview) return
      const fresh = await ensureFreshSession(current)
      if (fresh !== current) {
        sessionRef.current = fresh
        setSession(fresh)
      }
      activeToken = fresh.accessToken
    }
    if (!activeToken || activeToken === 'dev-offline-preview-token') return
    try {
      const res = await platformApi.getParty(activeToken)
      setPartyState(res.party)
      setIncomingPartyInvites(res.incoming_invites)
      if (!res.party && res.incoming_invites.length === 0) {
        setPartyOpen(false)
      }
    } catch {
      // Keep current party state on transient network hiccups
    }
  }

  async function handleInviteToParty(friendUuid: string, friendName: string) {
    if (!session || session.profile.isOfflinePreview) return
    const fresh = await ensureFreshSession(session)
    if (fresh !== session) {
      sessionRef.current = fresh
      setSession(fresh)
    }
    const res = await platformApi.inviteToParty(fresh.accessToken, { target_uuid: friendUuid })
    setPartyState(res.party)
    notify(res.already_member ? `${friendName} is already in your party.` : `Invited ${friendName} to your party.`)
    await refreshPartyState(fresh.accessToken)
  }

  async function handleAcceptPartyInvite(partyId: string) {
    if (!session || session.profile.isOfflinePreview) return
    try {
      const fresh = await ensureFreshSession(session)
      if (fresh !== session) setSession(fresh)
      const res = await platformApi.acceptPartyInvite(fresh.accessToken, partyId)
      setPartyState(res.party)
      notify('Joined party.')
      await refreshPartyState(fresh.accessToken)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to join party.')
    }
  }

  async function handleDeclinePartyInvite(partyId: string) {
    if (!session || session.profile.isOfflinePreview) return
    try {
      const fresh = await ensureFreshSession(session)
      if (fresh !== session) setSession(fresh)
      const res = await platformApi.declinePartyInvite(fresh.accessToken, partyId)
      setPartyState(res.party)
      setIncomingPartyInvites(res.incoming_invites)
      notify('Declined party invite.')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to decline party invite.')
    }
  }

  async function handleCancelPartyInvite(partyId: string, targetUuid: string) {
    if (!session || session.profile.isOfflinePreview) return
    try {
      const fresh = await ensureFreshSession(session)
      if (fresh !== session) setSession(fresh)
      const res = await platformApi.declinePartyInvite(fresh.accessToken, partyId, targetUuid)
      setPartyState(res.party)
      setIncomingPartyInvites(res.incoming_invites)
      notify('Cancelled party invite.')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to cancel party invite.')
    }
  }

  async function handleKickPartyMember(targetUuid: string, name: string) {
    if (!session || session.profile.isOfflinePreview) return
    try {
      const fresh = await ensureFreshSession(session)
      if (fresh !== session) setSession(fresh)
      const res = await platformApi.kickPartyMember(fresh.accessToken, targetUuid)
      setPartyState(res.party)
      notify(`Removed ${name} from party.`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to remove party member.')
    }
  }

  async function handleLeaveParty() {
    if (!session || session.profile.isOfflinePreview) return
    try {
      const fresh = await ensureFreshSession(session)
      if (fresh !== session) setSession(fresh)
      await platformApi.leaveParty(fresh.accessToken)
      setPartyState(null)
      setPartyOpen(false)
      notify('Left party.')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to leave party.')
    }
  }

  if (!session) {
    return (
      <LoginScreen
        onAuthenticated={(nextSession) => {
          setVerifyingSession(false)
          setSession(nextSession)
          setPage(0)
          notify(`Signed in as ${nextSession.profile.username}`)
        }}
        onOfflinePreview={() => {
          const preview = createDevOfflineSession()
          setVerifyingSession(false)
          setSession(preview)
          setPage(0)
          notify('Loaded offline DEV preview')
        }}
      />
    )
  }

  if (verifyingSession) {
    return (
      <div className="grid h-screen place-items-center bg-[#121215] text-white">
        <div className="bevel flex items-center gap-3 bg-panel px-5 py-4 font-mono text-sm text-ice">
          <span className="inline-block size-2.5 animate-pulse bg-ice" />
          Verifying FPixel session...
        </div>
      </div>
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

  async function handleStartAndJoinWorld(target: World, modeOverride?: PlayMode) {
    if (!session) return
    const key = target.worldId || target.name
    const recentMode: PlayMode =
      modeOverride || (target.worldKind === 'singleplayer' ? 'Singleplayer' : 'Realms')
    recordRecent({ worldId: target.worldId, name: target.name, mode: recentMode, art: target.art, time: Date.now() })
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

    const activeSession = await ensureFreshSession(session)
    if (activeSession !== session) {
      setSession(activeSession)
    }

    const isSingleplayer = recentMode === 'Singleplayer'
    const startLabel = isSingleplayer ? 'Singleplayer World' : 'Cloud Realm'
    const maxPlayers = target.maxPlayers ?? (isSingleplayer ? 4 : 8)
    const idleSleep = target.idleSleepSeconds ?? 300
    const wasSleeping = target.status !== 'ACTIVE'
    setWorlds((prev) =>
      prev.map((w) =>
        (w.worldId || w.name) === key
          ? { ...w, status: 'STARTING', info: `Starting ${startLabel.toLowerCase()}...` }
          : w,
      ),
    )
    setLaunchProgress({
      status: 'launching',
      stage: wasSleeping ? `Starting ${startLabel}` : `Checking ${startLabel}`,
      message: `Preparing ${target.name}...`,
      progress: 8,
      world_name: target.name,
      connect_address: '',
    })
    const progressSteps = [25, 45, 65, 80]
    let stepIdx = 0
    const progressTimer = window.setInterval(() => {
      const next = progressSteps[Math.min(stepIdx, progressSteps.length - 1)]
      stepIdx += 1
      setLaunchProgress((prev) =>
        prev && prev.status === 'launching' && prev.world_name === target.name
          ? {
              ...prev,
              progress: Math.max(prev.progress, next),
              message:
                next >= 65
                  ? `Waiting for ${target.name} to finish booting...`
                  : `Starting ${target.name} runtime...`,
            }
          : prev,
      )
    }, 2500)
    try {
      const useLocalPcDocker =
        isSingleplayer && isTauriRuntime() && !target.name.startsWith('[Map] ')
      if (useLocalPcDocker) {
        const templateId =
          target.type === 'Void Arena'
            ? 'void_arena'
            : target.type === 'Creative Flat'
              ? 'creative_plot'
              : 'survival_base'
        const localEndpoint = await startLocalSingleplayerWorld({
          worldId: target.worldId,
          templateId,
          seed: target.seed ?? null,
          gamemode: target.rules?.gamemode,
          difficulty: target.rules?.difficulty,
          pvp: target.rules?.pvp,
          packages: target.packages ?? [],
          engineWsUrl: appConfig.engineWsUrl,
          accessToken: activeSession.accessToken,
        })
        if (localEndpoint.tunnel_active) {
          // Register the tunnel relay endpoint with VPS Velocity so BOTH host and 1x Guests
          // connect seamlessly through fpixel.nl:25565 (with skins & zero-restart switching).
          const res = await platformApi.startCloudWorld(activeSession.accessToken, target.worldId)
          window.clearInterval(progressTimer)
          connectAddress = localEndpoint.connect_address
          proxyAddress = res.proxy_address ?? null
          proxyTransferred = res.proxy_transferred === true
          setWorlds((prev) =>
            prev.map((w) =>
              (w.worldId || w.name) === key
                ? {
                    ...w,
                    status: 'ACTIVE',
                    info: `Local PC Tunnel · Relay active`,
                    connectHost: res.world.connect_host,
                    connectPort: res.world.connect_port,
                    connectAddress: res.proxy_address || res.world.connect_address,
                  }
                : w,
            ),
          )
        } else {
          window.clearInterval(progressTimer)
          connectAddress = localEndpoint.connect_address
          proxyAddress = null
          proxyTransferred = false
          if (localEndpoint.tunnel_error) {
            notify(`Reverse tunnel failed (${localEndpoint.tunnel_error}) — running in local direct mode.`)
          }
          setWorlds((prev) =>
            prev.map((w) =>
              (w.worldId || w.name) === key
                ? {
                    ...w,
                    status: 'ACTIVE',
                    info: `Local PC Server · ${localEndpoint.connect_address}`,
                    connectHost: localEndpoint.connect_host,
                    connectPort: localEndpoint.connect_port,
                    connectAddress: localEndpoint.connect_address,
                  }
                : w,
            ),
          )
        }
      } else {
        const res = await platformApi.startCloudWorld(activeSession.accessToken, target.worldId)
        window.clearInterval(progressTimer)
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
                  connectAddress: res.proxy_address || res.world.connect_address,
                  owner: res.world.owner,
                  members: res.world.members,
                }
              : w,
          ),
        )
      }
    } catch (err) {
      window.clearInterval(progressTimer)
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
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'string' && err.trim()
            ? err
            : `Failed to start ${target.name}.`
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
    } finally {
      window.clearInterval(progressTimer)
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
      setActiveSessionWorld(target)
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
        accessToken: activeSession.accessToken,
        registryUrl: appConfig.packagesRegistryUrl,
        platformApiUrl: appConfig.platformApiUrl,
        relaunchIfRunning: true,
        serverList: buildMultiplayerServerList(recent, launchConnectAddress),
        playerRank: user.rank || '',
        skinUrl: playerSkin.skinUrl,
        capeUrl: playerSkin.capeUrl,
        skinModel: playerSkin.slim ? 'slim' : 'classic',
        inputMode: device,
      })
      if (result.already_running) {
        setActiveSessionWorld(target)
        notify(
          `Minecraft is already running (PID ${result.pid}). Use /world in-game to switch to ${target.name}.`,
        )
      } else {
        setActiveSessionWorld(target)
        notify(`Minecraft ${result.version_id} launched (PID ${result.pid}) → ${result.connect_address}`)
      }
    } catch (err) {
      setLaunchingWorld('')
      notify(err instanceof Error ? err.message : 'Failed to launch Minecraft.')
    }
  }

  async function handleToggleWorldPackage(target: World, packageId: string, add: boolean) {
    if (!session || session.profile.isOfflinePreview || !target.worldId) {
      notify('Connect to a live session to modify world packages.')
      return
    }
    const existing = target.packages ?? []
    const nextPackages = add
      ? Array.from(new Set([...existing, packageId]))
      : existing.filter((id) => id !== packageId)
    try {
      const fresh = await ensureFreshSession(session)
      if (fresh !== session) {
        sessionRef.current = fresh
        setSession(fresh)
      }
      const res = await platformApi.updateCloudWorld(fresh.accessToken, target.worldId, {
        settings: { packages: nextPackages },
      })
      const updated = mapCloudWorldApi(res.world)
      setWorlds((prev) => prev.map((w) => (w.worldId === updated.worldId ? updated : w)))
      setEditingSolo((prev) => (prev?.worldId === updated.worldId ? updated : prev))
      notify(
        add
          ? `Added ${packageId} to ${updated.name}.`
          : `Removed ${packageId} from ${updated.name}.`,
      )
    } catch (err) {
      notify(err instanceof Error ? err.message : `Failed to update packages for ${target.name}.`)
    }
  }

  function handleBrowseWorldPackages(target: World) {
    setEditingSolo(null)
    setPackageTargetWorldId(target.worldId || '')
    setRequestedPackageFilter({ filter: 'world', nonce: Date.now() })
    setPage(5)
  }

  async function handleCreateSingleplayerWorld(e: React.FormEvent) {
    e.preventDefault()
    if (!session || session.profile.isOfflinePreview || creatingSolo) return
    const trimmed = newSoloName.trim()
    if (!trimmed) {
      notify('Enter a name for your singleplayer world.')
      return
    }
    setCreatingSolo(true)
    try {
      const res = await platformApi.createCloudWorld(session.accessToken, {
        name: trimmed,
        template_id: newSoloTemplate,
        world_kind: 'singleplayer',
        seed: newSoloSeed.trim() || null,
        max_players: 4,
      })
      const created = mapCloudWorldApi(res.world)
      setWorlds((prev) => [created, ...prev])
      setNewSoloName('')
      setNewSoloSeed('')
      notify(`Created ${created.name} — starting via FPixel Proxy...`)
      void handleStartAndJoinWorld(created, 'Singleplayer')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create singleplayer world.')
    } finally {
      setCreatingSolo(false)
    }
  }

  function openSoloEdit(w: World) {
    setChoice(null)
    setEditingSolo(w)
    setSoloDraftName(w.name)
    setSoloDraftRules(
      w.rules || {
        ...defaultRules,
        gamemode: w.type === 'Creative Flat' ? 'Creative' : 'Survival',
        sleep:
          w.idleSleepSeconds === 0
            ? 'Never'
            : w.idleSleepSeconds === 600
              ? '10m'
              : w.idleSleepSeconds === 900
                ? '15m'
                : w.idleSleepSeconds === 1800
                  ? '30m'
                  : '5m',
      },
    )
  }

  async function handleSaveSoloEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!session || !editingSolo?.worldId || savingSolo) return
    const trimmed = soloDraftName.trim()
    if (!trimmed) {
      notify('World name cannot be empty.')
      return
    }
    const idleSleepSeconds =
      soloDraftRules.sleep === 'Never'
        ? 0
        : soloDraftRules.sleep === '10m'
          ? 600
          : soloDraftRules.sleep === '15m'
            ? 900
            : soloDraftRules.sleep === '30m'
              ? 1800
              : 300
    setSavingSolo(true)
    try {
      const res = await platformApi.updateCloudWorld(session.accessToken, editingSolo.worldId, {
        name: trimmed,
        idle_sleep_seconds: idleSleepSeconds,
        settings: {
          gamemode: soloDraftRules.gamemode,
          difficulty: soloDraftRules.difficulty,
          pvp: soloDraftRules.pvp,
          keep_inventory: soloDraftRules.keep,
          mob_griefing: soloDraftRules.grief,
          daylight_cycle: soloDraftRules.daylight,
        },
      })
      const updated = mapCloudWorldApi(res.world)
      setWorlds((prev) => prev.map((w) => (w.worldId === updated.worldId ? updated : w)))
      setEditingSolo(null)
      notify(`Settings saved for ${updated.name}`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save world settings.')
    } finally {
      setSavingSolo(false)
    }
  }

  async function handleSendGuestInvite(worldId: string, friendUuid: string, friendName: string) {
    if (!session || session.profile.isOfflinePreview) return
    const fresh = await ensureFreshSession(session)
    if (fresh !== session) {
      sessionRef.current = fresh
      setSession(fresh)
    }
    const res = await platformApi.sendGuestInvite(fresh.accessToken, worldId, { friend_uuid: friendUuid })
    notify(`Sent 1× Guest Tunnel invite to ${friendName} for ${res.invite.world_name}`)
    await refreshGuestInvites()
  }

  async function handleRevokeGuestInvite(invite: GuestInvite) {
    if (!session || session.profile.isOfflinePreview) return
    try {
      const fresh = await ensureFreshSession(session)
      if (fresh !== session) {
        sessionRef.current = fresh
        setSession(fresh)
      }
      await platformApi.revokeGuestInvite(fresh.accessToken, invite.invite_id)
      notify(`Cancelled 1× Guest invite for ${invite.world_name}`)
      await refreshGuestInvites()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to cancel guest invite.')
    }
  }

  async function handleJoinGuestInvite(invite: GuestInvite) {
    if (!session || session.profile.isOfflinePreview) return
    setChoice(null)
    setFriends(false)
    setLaunchingWorld(invite.world_name)
    setLaunchProgress({
      status: 'launching',
      stage: 'Opening Guest Tunnel',
      message: `Tunneling into ${invite.world_name} as 1× Guest...`,
      progress: 5,
      world_name: invite.world_name,
      connect_address: '',
    })
    try {
      const fresh = await ensureFreshSession(session)
      if (fresh !== session) {
        sessionRef.current = fresh
        setSession(fresh)
      }
      const res = await platformApi.joinGuestInvite(fresh.accessToken, invite.invite_id)
      await refreshGuestInvites()

      if (res.proxy_transferred) {
        setLaunchProgress({
          status: 'running',
          stage: 'Tunneled in-game',
          message: `Joined ${invite.world_name} as 1× Guest via FPixel Proxy`,
          progress: 100,
          world_name: invite.world_name,
          connect_address: res.proxy_address || res.world.connect_address || '',
        })
        setLaunchingWorld('')
        setActiveSessionWorld(mapCloudWorldApi(res.world))
        notify(`Tunneled into ${invite.world_name} as 1× Guest — no restart needed!`)
        return
      }

      const targetAddr = res.proxy_address || res.world.connect_address
      if (!targetAddr) {
        setLaunchingWorld('')
        notify(`Invite accepted, but no connect address returned for ${invite.world_name}.`)
        return
      }
      if (!isTauriRuntime()) {
        setLaunchingWorld('')
        notify(`Guest tunnel ready at ${targetAddr} (launching requires the desktop app).`)
        return
      }
      const launched = await launchMinecraft({
        worldName: invite.world_name,
        connectAddress: targetAddr,
        readinessAddress: targetAddr,
        username: user.username,
        fpixelUuid: user.fpixel_uuid,
        accessToken: fresh.accessToken,
        registryUrl: appConfig.packagesRegistryUrl,
        platformApiUrl: appConfig.platformApiUrl,
        relaunchIfRunning: true,
        serverList: buildMultiplayerServerList(recent, targetAddr),
        playerRank: user.rank || '',
        skinUrl: playerSkin.skinUrl,
        capeUrl: playerSkin.capeUrl,
        skinModel: playerSkin.slim ? 'slim' : 'classic',
        inputMode: device,
      })
      setActiveSessionWorld(mapCloudWorldApi(res.world))
      notify(
        launched.already_running
          ? `Minecraft is already running (PID ${launched.pid}). Use /world in-game to join ${invite.world_name}.`
          : `Tunneled into ${invite.world_name} (PID ${launched.pid}) → ${launched.connect_address}`,
      )
    } catch (err) {
      setLaunchingWorld('')
      const msg = err instanceof Error ? err.message : 'Failed to join via guest tunnel.'
      setLaunchProgress({
        status: 'error',
        stage: 'Tunnel failed',
        message: msg,
        progress: 0,
        world_name: invite.world_name,
        connect_address: '',
      })
      notify(msg)
    }
  }

  function play(entry: Recent) {
    if (entry.mode === 'Realms' || entry.mode === 'Singleplayer') {
      const matched = worlds.find(
        (w) => (entry.worldId && w.worldId === entry.worldId) || w.name === entry.name,
      )
      if (matched) {
        void handleStartAndJoinWorld(matched, entry.mode)
        return
      }
    }
    recordRecent(entry)
    setChoice(null)
    setFriends(false)
    notify(`${entry.mode === 'Minigames' ? 'Joined' : 'Resumed'} ${entry.name} · staging`)
  }

  const realmWorlds = worlds.filter((w) => w.worldKind !== 'singleplayer')
  const singleplayerWorlds = worlds.filter((w) => w.worldKind === 'singleplayer')

  const playChoices: Array<{ worldId?: string; name: string; art: number; detail: string }> =
    choice === 'Minigames'
      ? games.map((g, i) => ({ name: g.name, art: i, detail: g.tag }))
      : choice === 'Realms'
        ? realmWorlds.map((w) => ({ worldId: w.worldId, name: w.name, art: w.art, detail: w.status }))
        : []

  return (
    <div className="flex h-screen max-h-dvh flex-col overflow-hidden">
      <header
        data-tauri-drag-region
        className="relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-edge bg-[#19191e] px-2.5 py-1.5 sm:px-4"
      >
        <div className="pointer-events-none flex items-center gap-2.5">
          <div className="bevel grid size-9 place-items-center bg-[#181624] p-1">
            <img src="/fpixel/icon.png" alt="FPixel" className="size-7 object-contain" draggable={false} />
          </div>
          <span className="text-[22px] leading-none font-bold tracking-tight">
            FPixel<span className="ml-1.5 font-mono text-sm text-ice">v3</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <span className="hidden sm:inline-flex">
            <Online online={platformOnline} />
          </span>
          {(partyState !== null || incomingPartyInvites.length > 0 || guestInvites.incoming.length > 0) && (
            <div className="relative">
              <button
                className={`${button} ${partyOpen ? 'border-ice text-ice' : ''}`}
                onClick={() => {
                  const next = !partyOpen
                  setPartyOpen(next)
                  if (next) {
                    void refreshPartyState()
                    void refreshGuestInvites()
                  }
                }}
                aria-expanded={partyOpen}
                aria-label="Toggle Party Menu"
              >
                <Icon name="people" size={16} className="text-ice" />
                <span className="hidden xl:inline">Party</span>
                <span className={`font-mono text-xs ${partyState ? 'text-online' : 'text-muted'}`}>
                  {partyState ? `${partyState.members.length}/${partyState.max_members}` : '0/8'}
                </span>
                {incomingPartyInvites.length + guestInvites.incoming.length > 0 && (
                  <span
                    className="border border-[#72532b] bg-[#322719] px-1 font-mono text-[10px] font-bold text-gold"
                    title={`${incomingPartyInvites.length} party invite(s), ${guestInvites.incoming.length} world invite(s)`}
                  >
                    +{incomingPartyInvites.length + guestInvites.incoming.length}
                  </span>
                )}
                <Icon
                  name="chevron"
                  size={14}
                  className={`text-muted transition-transform ${partyOpen ? 'rotate-180 text-ice' : ''}`}
                />
              </button>
              {partyOpen && (
                <div className="bevel fixed top-14 right-3 z-40 w-[min(92vw,340px)] bg-[#19191e] p-3 shadow-2xl sm:absolute sm:top-[calc(100%+6px)] sm:right-0">
                  <div className="mb-2 flex items-center justify-between gap-2 border-b border-[#303039] pb-2">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Icon name="people" size={15} className="text-ice" /> Party
                    </h2>
                    <button
                      type="button"
                      className={`${button} min-h-7! min-w-7! px-1.5!`}
                      aria-label="Close party menu"
                      onClick={() => setPartyOpen(false)}
                    >
                      <Icon name="close" size={13} />
                    </button>
                  </div>
                  <Party
                    currentUserUuid={user.fpixel_uuid}
                    party={partyState}
                    incomingInvites={incomingPartyInvites}
                    incomingGuestInvites={guestInvites.incoming}
                    onAcceptInvite={handleAcceptPartyInvite}
                    onDeclineInvite={handleDeclinePartyInvite}
                    onCancelInvite={handleCancelPartyInvite}
                    onKickMember={handleKickPartyMember}
                    onLeaveParty={handleLeaveParty}
                    onJoinGuestInvite={(inv) => {
                      setPartyOpen(false)
                      void handleJoinGuestInvite(inv)
                    }}
                    onDeclineGuestInvite={(inv) => void handleRevokeGuestInvite(inv)}
                    onOpenFriends={() => {
                      setPartyOpen(false)
                      setFriends(true)
                    }}
                  />
                </div>
              )}
            </div>
          )}
          <button
            className={button}
            onClick={() => {
              setFriends(true)
              void refreshGuestInvites()
            }}
            aria-label="Open Friends List"
          >
            <Icon name="people" size={16} className="text-ice" />
            <span className="hidden xl:inline">Friends</span>
            <span className={`font-mono text-xs ${friendCounts.friends > 0 ? 'text-online' : 'text-muted'}`}>
              {friendCounts.friends}
            </span>
            {friendCounts.incoming + guestInvites.incoming.length > 0 && (
              <span
                className="border border-[#72532b] bg-[#322719] px-1 font-mono text-[10px] font-bold text-gold"
                title={`${friendCounts.incoming} friend request(s), ${guestInvites.incoming.length} world invite(s)`}
              >
                +{friendCounts.incoming + guestInvites.incoming.length}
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
            {availableUpdate?.hasUpdate && availableUpdate.latestRelease && !updateDismissed && (
              <div className="bevel mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-[#38627a] bg-[#162938] px-3 py-2 text-xs">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="border border-[#38627a] bg-[#1b3344] px-1.5 py-0.5 font-mono text-[10px] font-bold text-ice uppercase">
                      {availableUpdate.channel}
                    </span>
                    <strong className="text-white">
                      Update available: <span className="font-mono text-ice">{availableUpdate.latestRelease.tag_name}</span>
                    </strong>
                    {updateProgress && (
                      <span className="text-muted">{updateProgress.message}</span>
                    )}
                  </div>
                  {updatingApp && (
                    <div className="h-1.5 w-full max-w-md overflow-hidden bg-slot">
                      <div
                        className="h-full bg-ice transition-all duration-150"
                        style={{ width: `${Math.max(5, updateProgress?.progress ?? 5)}%` }}
                      />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className={`${primary} min-h-8! px-3! text-xs`}
                    disabled={updatingApp}
                    onClick={() => void handleInstallLauncherUpdate(availableUpdate)}
                  >
                    {updatingApp
                      ? `Updating ${updateProgress?.progress ?? 0}%`
                      : isTauriRuntime()
                        ? 'Update & Restart'
                        : 'Download Update'}
                  </button>
                  {!updatingApp && (
                    <button
                      type="button"
                      className={`${button} min-h-8! min-w-8! px-1.5!`}
                      aria-label="Dismiss update banner"
                      onClick={() => setUpdateDismissed(true)}
                    >
                      <Icon name="close" size={13} />
                    </button>
                  )}
                </div>
              </div>
            )}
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
                  party={partyState}
                  incomingPartyInvites={incomingPartyInvites}
                  singleplayerCount={singleplayerWorlds.length}
                  worldCount={realmWorlds.length}
                  incomingGuestInvites={guestInvites.incoming}
                  launchingWorldName={launchingWorld}
                  openFriends={() => setFriends(true)}
                  openParty={() => {
                    setPartyOpen(true)
                    void refreshPartyState()
                  }}
                  choose={setChoice}
                  play={play}
                  onJoinGuestInvite={(inv) => void handleJoinGuestInvite(inv)}
                  onDeclineGuestInvite={(inv) => void handleRevokeGuestInvite(inv)}
                />
              </div>
              <div hidden={page !== 1}>
                <Studio
                  accessToken={session?.accessToken}
                  cachedSkin={playerSkin}
                  ensureToken={async () => {
                    if (!session || session.profile.isOfflinePreview) return ''
                    const fresh = await ensureFreshSession(session)
                    if (fresh !== session) {
                      setSession(fresh)
                    }
                    return fresh.accessToken
                  }}
                  onSkinSaved={(next) => {
                    setPlayerSkin(next)
                    saveCachedPlayerSkin(session?.profile.fpixel_uuid, next)
                  }}
                  notify={notify}
                  save={setLook}
                />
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
                  onToggleWorldPackage={handleToggleWorldPackage}
                  onBrowseWorldPackages={handleBrowseWorldPackages}
                />
              </div>
              <div hidden={page !== 3}>
                <Controls notify={notify} binds={binds} setBinds={setBinds} device={device} setDevice={setDevice} />
              </div>
              <div hidden={page !== 4}>
                <MapMaker
                  accessToken={session?.accessToken}
                  notify={notify}
                  onLaunchBuildWorld={async (buildWorldId, mapName) => {
                    if (!session || session.profile.isOfflinePreview) return
                    try {
                      const list = await platformApi.getCloudWorlds(session.accessToken)
                      const mapped = list.worlds.map(mapCloudWorldApi)
                      setWorlds(mapped)
                      const buildWorld = mapped.find((w) => w.worldId === buildWorldId)
                      if (buildWorld) {
                        await handleStartAndJoinWorld(buildWorld, 'Singleplayer')
                      } else {
                        notify(`Build world ready for ${mapName}`)
                      }
                    } catch (err) {
                      notify(err instanceof Error ? err.message : `Could not launch build world for ${mapName}.`)
                    }
                  }}
                />
              </div>
              <div hidden={page !== 5} className="h-full">
                <Packages
                  notify={notify}
                  requestedFilter={requestedPackageFilter}
                  targetWorld={worlds.find((w) => w.worldId === packageTargetWorldId) ?? null}
                  onToggleWorldPackage={handleToggleWorldPackage}
                  onClearTargetWorld={() => setPackageTargetWorldId('')}
                />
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
        <Modal
          title="Friends List"
          drawer
          close={() => {
            setFriends(false)
            setInviteWorldId('')
          }}
        >
          <Friends
            accessToken={session?.accessToken}
            notify={notify}
            onCountsChange={handleFriendCountsChange}
            party={partyState}
            incomingPartyInvites={incomingPartyInvites}
            activeWorld={activeSessionWorld}
            guestInvites={guestInvites}
            onInviteGuest={handleSendGuestInvite}
            onInviteToParty={handleInviteToParty}
            onAcceptPartyInvite={handleAcceptPartyInvite}
            onDeclinePartyInvite={handleDeclinePartyInvite}
            onJoinGuestInvite={(inv) => void handleJoinGuestInvite(inv)}
            onRevokeGuestInvite={handleRevokeGuestInvite}
          />
        </Modal>
      )}

      {choice && (
        <Modal title={`Play ${choice}`} close={() => setChoice(null)}>
          <p className="mb-2 text-sm text-muted">
            {playModes.find((m) => m.name === choice)?.detail}
          </p>
          {choice === 'Singleplayer' ? (
            <div className="grid gap-3">
              <form className="recess grid gap-2 bg-slot p-3" onSubmit={(e) => void handleCreateSingleplayerWorld(e)}>
                <div className="text-xs font-bold tracking-wide text-ice uppercase">
                  Create Singleplayer World (via Proxy)
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    className={`${field} flex-1`}
                    placeholder="World name (e.g. My Solo Survival)"
                    maxLength={64}
                    value={newSoloName}
                    onChange={(e) => setNewSoloName(e.target.value)}
                    disabled={creatingSolo}
                    required
                  />
                  <select
                    className={field}
                    aria-label="World template"
                    value={newSoloTemplate}
                    onChange={(e) =>
                      setNewSoloTemplate(e.target.value as 'survival_base' | 'creative_plot' | 'void_arena')
                    }
                    disabled={creatingSolo}
                  >
                    <option value="survival_base">Survival</option>
                    <option value="creative_plot">Creative Flat</option>
                    <option value="void_arena">Void Arena</option>
                  </select>
                </div>
                <input
                  className={field}
                  placeholder="Optional world seed (leave empty for random)"
                  maxLength={128}
                  value={newSoloSeed}
                  onChange={(e) => setNewSoloSeed(e.target.value)}
                  disabled={creatingSolo}
                />
                <button className={primary} disabled={creatingSolo || session.profile.isOfflinePreview}>
                  <Icon name="plus" size={14} />
                  {creatingSolo ? 'Creating...' : 'Create & Play'}
                </button>
              </form>

              {guestInvites.incoming.length > 0 && (
                <div className="grid gap-1.5">
                  <div className="font-mono text-xs font-bold text-ice">1× GUEST TUNNEL INVITES</div>
                  {guestInvites.incoming.map((inv) => (
                    <div key={inv.invite_id} className="recess flex flex-wrap items-center justify-between gap-2 bg-[#132635] p-2.5 text-sm">
                      <span>
                        <strong>{inv.host_username || 'Friend'}</strong> → <strong>{inv.world_name}</strong>
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          className={`${primary} min-h-8! px-2.5! text-xs`}
                          onClick={() => void handleJoinGuestInvite(inv)}
                        >
                          Join via Tunnel
                        </button>
                        <button
                          className={`${button} min-h-8! px-2! text-xs`}
                          onClick={() => void handleRevokeGuestInvite(inv)}
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {singleplayerWorlds.length === 0 ? (
                <div className="recess bg-slot p-4 text-center text-sm text-muted">
                  No singleplayer worlds yet. Create one above to jump straight in without restarting Minecraft.
                </div>
              ) : (
                <div className="grid gap-1.5">
                  {singleplayerWorlds.map((w) => (
                    <div
                      key={w.worldId || w.name}
                      className="flex flex-wrap items-center gap-2 border border-edge bg-slot p-2"
                    >
                      <SceneArt index={w.art} className="size-9 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-bold text-white">{w.name}</div>
                        <div className="font-mono text-xs text-muted">
                          {w.status} · {w.type}
                          {w.seed ? ` · Seed ${w.seed}` : ''}
                        </div>
                      </div>
                      <button
                        className={`${button} min-h-9! px-2.5! text-xs`}
                        onClick={() => openSoloEdit(w)}
                      >
                        Edit / Settings
                      </button>
                      <button
                        className={`${button} min-h-9! px-2.5! text-xs`}
                        onClick={() => {
                          setChoice(null)
                          setInviteWorldId(w.worldId || '')
                          setFriends(true)
                        }}
                      >
                        Invite 1× Guest
                      </button>
                      <button
                        className={`${primary} min-h-9! px-3! text-xs`}
                        disabled={launchingWorld === w.name}
                        onClick={() => void handleStartAndJoinWorld(w, 'Singleplayer')}
                      >
                        <Icon name="play" size={12} className="fill-current" />
                        {launchingWorld === w.name ? 'Joining...' : 'Play'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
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

      {editingSolo && (
        <Modal title={`Edit ${editingSolo.name}`} close={() => setEditingSolo(null)} wide>
          <div className="grid gap-3 sm:grid-cols-[1.2fr_1fr]">
            <form className="recess grid gap-2.5 bg-slot p-3" onSubmit={(e) => void handleSaveSoloEdit(e)}>
              <h3 className="font-bold text-white">Game Settings</h3>
              {editingSolo.seed && (
                <p className="font-mono text-xs text-ice">Seed: {editingSolo.seed}</p>
              )}
              <label className="grid gap-1 text-xs text-muted">
                World name
                <input
                  className={field}
                  maxLength={64}
                  value={soloDraftName}
                  onChange={(e) => setSoloDraftName(e.target.value)}
                  required
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 text-xs text-muted">
                  Gamemode
                  <select
                    className={field}
                    value={soloDraftRules.gamemode}
                    onChange={(e) => setSoloDraftRules((r) => ({ ...r, gamemode: e.target.value }))}
                  >
                    <option>Survival</option>
                    <option>Creative</option>
                    <option>Adventure</option>
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-muted">
                  Difficulty
                  <select
                    className={field}
                    value={soloDraftRules.difficulty}
                    onChange={(e) => setSoloDraftRules((r) => ({ ...r, difficulty: e.target.value }))}
                  >
                    <option>Peaceful</option>
                    <option>Easy</option>
                    <option>Normal</option>
                    <option>Hard</option>
                  </select>
                </label>
              </div>
              <label className="grid gap-1 text-xs text-muted">
                Auto-sleep timeout
                <select
                  className={field}
                  value={soloDraftRules.sleep}
                  onChange={(e) => setSoloDraftRules((r) => ({ ...r, sleep: e.target.value }))}
                >
                  <option>5m</option>
                  <option>10m</option>
                  <option>15m</option>
                  <option>30m</option>
                  <option>Never</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {(
                  [
                    ['pvp', 'PvP'],
                    ['keep', 'Keep Inventory'],
                    ['grief', 'Mob Griefing'],
                    ['daylight', 'Daylight Cycle'],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2 border border-edge bg-[#1a1b22] px-2 py-1.5">
                    <input
                      type="checkbox"
                      checked={soloDraftRules[k]}
                      onChange={(e) => setSoloDraftRules((r) => ({ ...r, [k]: e.target.checked }))}
                    />
                    {label}
                  </label>
                ))}
              </div>
              <button className={primary} disabled={savingSolo}>
                {savingSolo ? 'Saving...' : 'Save World Settings'}
              </button>
            </form>
            <div className="grid gap-3 content-start">
              <WorldPluginsList
                worldId={editingSolo.worldId}
                accessToken={session.accessToken}
                installedPackageIds={editingSolo.packages ?? []}
                canEdit={true}
                onTogglePackage={(packageId, add) => handleToggleWorldPackage(editingSolo, packageId, add)}
                onAddMorePackages={() => handleBrowseWorldPackages(editingSolo)}
              />
              <div className="recess grid gap-2 bg-slot p-3 text-xs text-muted">
                <div>
                  <strong className="text-white">Template:</strong> {editingSolo.type}
                </div>
                <div>
                  <strong className="text-white">Status:</strong> {editingSolo.status}
                </div>
                <button
                  type="button"
                  className={`${primary} mt-1 w-full`}
                  onClick={() => {
                    const target = editingSolo
                    setEditingSolo(null)
                    void handleStartAndJoinWorld(target, 'Singleplayer')
                  }}
                >
                  <Icon name="play" size={12} className="fill-current" /> Play World
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {crashReport && (
        <Modal
          title="Minecraft Crashed — Bug Report"
          wide
          close={() => {
            setCrashReport(null)
            setLaunchProgress(null)
          }}
        >
          <div className="grid gap-3">
            <div className="border border-[#9e4d54] bg-[#3b1d24] p-3 text-sm text-[#ffc4c7]">
              <strong>Minecraft {crashReport.version_id}</strong> stopped unexpectedly while playing{' '}
              <strong>{crashReport.world_name || 'your world'}</strong> (exit code:{' '}
              <span className="font-mono">{crashReport.exit_code ?? 'unknown'}</span>).
            </div>
            <dl className="recess grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 bg-slot p-3 text-xs">
              <dt className="text-muted">Version</dt>
              <dd className="font-mono text-white">{crashReport.version_id}</dd>
              <dt className="text-muted">World</dt>
              <dd className="text-white">{crashReport.world_name || '—'}</dd>
              <dt className="text-muted">Exit Code</dt>
              <dd className="font-mono text-[#ffc4c7]">{crashReport.exit_code ?? 'unknown'}</dd>
              <dt className="text-muted">PID</dt>
              <dd className="font-mono text-muted">{crashReport.pid}</dd>
              {crashReport.crash_report_path && (
                <>
                  <dt className="text-muted">Report File</dt>
                  <dd className="break-all font-mono text-ice">{crashReport.crash_report_path}</dd>
                </>
              )}
            </dl>
            {crashReport.crash_summary && (
              <pre className="recess max-h-56 overflow-auto bg-[#0f1014] p-3 font-mono text-[11px] whitespace-pre-wrap text-[#d6d8e0]">
                {crashReport.crash_summary}
              </pre>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                className={button}
                onClick={async () => {
                  const markdown = [
                    `### Minecraft Crash Report`,
                    `- **Version:** ${crashReport.version_id}`,
                    `- **World:** ${crashReport.world_name || '—'}`,
                    `- **Exit code:** ${crashReport.exit_code ?? 'unknown'}`,
                    crashReport.crash_report_path
                      ? `- **Report file:** \`${crashReport.crash_report_path}\``
                      : null,
                    ``,
                    crashReport.crash_summary
                      ? `\`\`\`\n${crashReport.crash_summary}\n\`\`\``
                      : `_No crash report or stderr output captured._`,
                  ]
                    .filter((line) => line !== null)
                    .join('\n')
                  try {
                    await navigator.clipboard.writeText(markdown)
                    notify('Bug report copied to clipboard.')
                  } catch {
                    notify('Could not access clipboard.')
                  }
                }}
              >
                Copy Bug Report
              </button>
              <a
                className={primary}
                target="_blank"
                rel="noreferrer"
                href={`https://github.com/FPixelProject/fpixel-launcher/issues/new?title=${encodeURIComponent(
                  `[Crash] MC ${crashReport.version_id} exited with code ${crashReport.exit_code ?? 'unknown'}`,
                )}&body=${encodeURIComponent(
                  [
                    `Version: ${crashReport.version_id}`,
                    `World: ${crashReport.world_name || '—'}`,
                    `Exit code: ${crashReport.exit_code ?? 'unknown'}`,
                    crashReport.crash_report_path ? `Report file: ${crashReport.crash_report_path}` : '',
                    '',
                    crashReport.crash_summary
                      ? `\`\`\`\n${crashReport.crash_summary.slice(0, 1200)}\n\`\`\``
                      : '',
                  ]
                    .filter(Boolean)
                    .join('\n'),
                )}`}
              >
                Report on GitHub
              </a>
              <button
                type="button"
                className={button}
                onClick={() => {
                  setCrashReport(null)
                  setLaunchProgress(null)
                }}
              >
                Close
              </button>
            </div>
          </div>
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
