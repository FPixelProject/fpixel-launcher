import { useEffect, useState } from 'react'
import { platformApi } from '../../lib/config'
import { defaultRules, sleepText } from '../../lib/data'
import { button, field, meta, panel, primary } from '../../lib/styles'
import type { AuthProfile, Notify, World, WorldMember, WorldOwner, WorldRules } from '../../lib/types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import { SceneArt } from '../ui/SceneArt'
import { WorldPluginsList } from './WorldPluginsList'

function formatTemplate(templateId: string): string {
  const normalized = templateId.toLowerCase()
  if (normalized === 'vanilla-survival' || normalized === 'survival_base' || normalized === 'survival') {
    return 'Survival'
  }
  if (normalized === 'void_arena' || normalized === 'void arena') {
    return 'Void Arena'
  }
  if (normalized === 'creative_plot' || normalized === 'creative flat') {
    return 'Creative Flat'
  }
  return templateId
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

function formatWorldInfo(state: string, maxPlayers: number, idleSleepSeconds: number): string {
  const sleepMin = Math.max(1, Math.round(idleSleepSeconds / 60))
  const upper = state.toUpperCase()
  if (upper === 'SLEEPING') {
    return idleSleepSeconds === 0
      ? `Max ${maxPlayers} players · Auto-sleep off`
      : `Max ${maxPlayers} players · Auto-sleep ${sleepMin}m`
  }
  if (upper === 'STARTING') return 'Waking up cloud instance...'
  if (upper === 'SAVING') return 'Saving snapshot...'
  return `Online · Max ${maxPlayers} players`
}

function displayName(person: WorldOwner | WorldMember): string {
  const base = person.username || `${person.fpixel_uuid.slice(0, 8)}...`
  return person.migrated ? base : `${base} (Old)`
}

function worldKey(w: World): string {
  return w.worldId || w.name
}

function buildRoleList(world: World): WorldMember[] {
  const seen = new Map<string, WorldMember>()
  if (world.owner) {
    seen.set(world.owner.fpixel_uuid, {
      ...world.owner,
      role: 'owner',
    })
  }
  for (const m of world.members ?? []) {
    if (!seen.has(m.fpixel_uuid)) {
      seen.set(m.fpixel_uuid, m)
    }
  }
  return Array.from(seen.values())
}

function sleepSecondsToLabel(seconds?: number): string {
  if (seconds === undefined || seconds === 300) return '5m'
  if (seconds === 0) return 'Never'
  if (seconds === 600) return '10m'
  if (seconds === 900) return '15m'
  if (seconds === 1800) return '30m'
  return `${Math.max(1, Math.round(seconds / 60))}m`
}

function sleepLabelToSeconds(label: string): number {
  if (label === 'Never') return 0
  if (label === '10m') return 600
  if (label === '15m') return 900
  if (label === '30m') return 1800
  return 300
}

function WorldSettings({
  world,
  isOwner,
  saving,
  save,
}: {
  world: World
  isOwner: boolean
  saving: boolean
  save: (r: WorldRules) => void
}) {
  const [draft, setDraft] = useState(
    world.rules || {
      ...defaultRules,
      gamemode: world.type === 'Creative Flat' ? 'Creative' : 'Survival',
      sleep: sleepSecondsToLabel(world.idleSleepSeconds),
    },
  )
  return (
    <form
      className="recess grid gap-2 bg-slot p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!isOwner) return
        save(draft)
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Gamerules &amp; World Settings</h3>
        {!isOwner && (
          <span className="border border-edge bg-[#1a1b22] px-2 py-0.5 font-mono text-[11px] text-muted">
            Read-only
          </span>
        )}
      </div>
      {!isOwner && (
        <p className="border border-[#5a492c] bg-[#322819] px-2.5 py-1.5 text-xs text-[#efd7a5]">
          Only the world owner can change settings.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            { key: 'gamemode', name: 'Gamemode', values: ['Survival', 'Creative', 'Adventure', 'Spectator'] },
            { key: 'difficulty', name: 'Difficulty', values: ['Peaceful', 'Easy', 'Normal', 'Hard'] },
            { key: 'sleep', name: 'Auto-Sleep Timeout', values: ['5m', '10m', '15m', '30m', 'Never'] },
          ] as const
        ).map((f) => (
          <label key={f.key} className={`grid gap-1 text-sm ${f.key === 'sleep' ? 'col-span-2' : ''}`}>
            {f.name}
            <select
              className={`${field} disabled:cursor-not-allowed disabled:opacity-60`}
              disabled={!isOwner || saving}
              value={draft[f.key]}
              onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
            >
              {f.values.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-x-2">
        {(
          [
            { key: 'pvp', name: 'PvP' },
            { key: 'keep', name: 'Keep Inventory' },
            { key: 'grief', name: 'Mob Griefing' },
            { key: 'daylight', name: 'Daylight Cycle' },
          ] as const
        ).map((f) => (
          <label
            key={f.key}
            className={`flex min-h-11 items-center gap-2 text-sm ${isOwner ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}
          >
            <input
              type="checkbox"
              role="switch"
              disabled={!isOwner || saving}
              className="size-4 accent-ice"
              checked={draft[f.key]}
              onChange={(e) => setDraft({ ...draft, [f.key]: e.target.checked })}
            />
            {f.name}
          </label>
        ))}
      </div>
      {isOwner && (
        <button className={primary} disabled={saving}>
          {saving ? 'Saving...' : 'Save World Settings'}
        </button>
      )}
    </form>
  )
}

export function Worlds({
  user,
  worlds,
  setWorlds,
  notify,
  accessToken,
  launchingWorldName,
  onPlayWorld,
  onToggleWorldPackage,
  onBrowseWorldPackages,
}: {
  user: AuthProfile
  worlds: World[]
  setWorlds: (v: World[] | ((prev: World[]) => World[])) => void
  notify: Notify
  accessToken?: string
  launchingWorldName?: string
  onPlayWorld?: (world: World) => void
  onToggleWorldPackage?: (world: World, packageId: string, add: boolean) => Promise<void>
  onBrowseWorldPackages?: (world: World) => void
}) {
  const [live, setLive] = useState(false)
  const [loading, setLoading] = useState(false)
  const [create, setCreate] = useState(false)
  const [creating, setCreating] = useState(false)
  const [detail, setDetail] = useState('')
  const [busyKey, setBusyKey] = useState('')
  const [savingSettings, setSavingSettings] = useState(false)

  const isLiveToken = Boolean(accessToken && accessToken !== 'dev-offline-preview-token')

  useEffect(() => {
    if (!isLiveToken || !accessToken) {
      setLive(false)
      setLoading(false)
      setWorlds([])
      return
    }
    let cancelled = false
    setLoading(true)
    platformApi
      .getCloudWorlds(accessToken)
      .then((res) => {
        if (cancelled) return
        const mapped: World[] = res.worlds.map((w) => ({
          worldId: w.world_id,
          worldKind: w.world_kind ?? 'realm',
          seed: w.world_seed ?? null,
          name: w.name,
          description: w.description,
          status: w.state.toUpperCase(),
          info: formatWorldInfo(w.state, w.max_players, w.idle_sleep_seconds),
          type: formatTemplate(w.template_id),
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
                sleep: sleepSecondsToLabel(w.idle_sleep_seconds),
                pvp: w.settings.pvp ?? defaultRules.pvp,
                keep: w.settings.keep_inventory ?? defaultRules.keep,
                grief: w.settings.mob_griefing ?? defaultRules.grief,
                daylight: w.settings.daylight_cycle ?? defaultRules.daylight,
              }
            : undefined,
        }))
        setWorlds(mapped)
        setLive(true)
      })
      .catch(() => {
        if (!cancelled) {
          setLive(false)
          setWorlds([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [accessToken, isLiveToken, setWorlds])

  const realmWorlds = worlds.filter((w) => w.worldKind !== 'singleplayer')
  const current = worlds.find((w) => worldKey(w) === detail)

  async function startWorld(target: World) {
    const key = worldKey(target)
    const maxPlayers = target.maxPlayers ?? 8
    const idleSleep = target.idleSleepSeconds ?? 300
    setBusyKey(key)
    setWorlds((prev) =>
      prev.map((w) =>
        worldKey(w) === key
          ? { ...w, status: 'STARTING', info: formatWorldInfo('starting', maxPlayers, idleSleep) }
          : w,
      ),
    )

    if (live && isLiveToken && accessToken && target.worldId) {
      try {
        const res = await platformApi.startCloudWorld(accessToken, target.worldId)
        const nextStatus = res.world.state.toUpperCase()
        setWorlds((prev) =>
          prev.map((w) =>
            worldKey(w) === key
              ? {
                  ...w,
                  status: nextStatus,
                  info: formatWorldInfo(res.world.state, res.world.max_players, res.world.idle_sleep_seconds),
                  connectHost: res.world.connect_host,
                  connectPort: res.world.connect_port,
                  connectAddress: res.proxy_address || res.world.connect_address,
                  owner: res.world.owner,
                  members: res.world.members,
                }
              : w,
          ),
        )
        const displayAddr = res.proxy_address || res.world.connect_address
        notify(
          res.engine_synced
            ? displayAddr
              ? `${target.name} online at ${displayAddr}`
              : `${target.name} is online and ready to join`
            : `${target.name} marked active`,
        )
      } catch (err) {
        setWorlds((prev) =>
          prev.map((w) =>
            worldKey(w) === key
              ? { ...w, status: 'SLEEPING', info: formatWorldInfo('sleeping', maxPlayers, idleSleep) }
              : w,
          ),
        )
        notify(err instanceof Error ? err.message : `Failed to start ${target.name}`)
      } finally {
        setBusyKey('')
      }
      return
    }

    window.setTimeout(() => {
      setWorlds((prev) =>
        prev.map((w) =>
          worldKey(w) === key
            ? { ...w, status: 'ACTIVE', info: formatWorldInfo('active', maxPlayers, idleSleep) }
            : w,
        ),
      )
      setBusyKey('')
      notify(`${target.name} started`)
    }, 350)
  }

  async function sleepWorld(target: World) {
    const key = worldKey(target)
    const maxPlayers = target.maxPlayers ?? 8
    const idleSleep = target.idleSleepSeconds ?? 300
    setBusyKey(key)

    if (live && isLiveToken && accessToken && target.worldId) {
      try {
        const res = await platformApi.sleepCloudWorld(accessToken, target.worldId)
        const nextStatus = res.world.state.toUpperCase()
        setWorlds((prev) =>
          prev.map((w) =>
            worldKey(w) === key
              ? {
                  ...w,
                  status: nextStatus,
                  info: formatWorldInfo(res.world.state, res.world.max_players, res.world.idle_sleep_seconds),
                  connectHost: null,
                  connectPort: null,
                  connectAddress: null,
                  owner: res.world.owner,
                  members: res.world.members,
                }
              : w,
          ),
        )
        notify(`${target.name} put to sleep`)
      } catch (err) {
        notify(err instanceof Error ? err.message : `Failed to sleep ${target.name}`)
      } finally {
        setBusyKey('')
      }
      return
    }

    setWorlds((prev) =>
      prev.map((w) =>
        worldKey(w) === key
          ? {
              ...w,
              status: 'SLEEPING',
              info: w.rules?.sleep ? sleepText(w.rules.sleep) : formatWorldInfo('sleeping', maxPlayers, idleSleep),
            }
          : w,
      ),
    )
    setBusyKey('')
    notify(`${target.name} put to sleep`)
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <span className={meta}>
          {loading
            ? 'Loading cloud worlds...'
            : `${realmWorlds.length} private ${realmWorlds.length === 1 ? 'world' : 'worlds'} / ${
                live ? 'Live from platform-core' : 'Offline'
              }`}
        </span>
        <button className={primary} onClick={() => setCreate(true)}>
          <Icon name="plus" /> Create Cloud Realm
        </button>
      </div>
      {!loading && realmWorlds.length === 0 ? (
        <div className={`${panel} p-6 text-center`}>
          <p className="font-bold text-white">No cloud worlds available</p>
          <p className="mt-1 text-sm text-muted">
            {live
              ? 'You do not have any cloud worlds yet.'
              : 'Sign in with a live platform-core connection to view your cloud worlds.'}
          </p>
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {realmWorlds.map((w) => {
          const key = worldKey(w)
          const isBusy = busyKey === key || w.status === 'STARTING'
          const roster = buildRoleList(w)
          return (
            <article key={key} className={panel}>
              <SceneArt index={w.art} className="h-[clamp(92px,21dvh,170px)]" />
              <div className="p-3">
                <div
                  className={`mb-1 font-mono text-xs font-bold ${
                    w.status === 'ACTIVE'
                      ? 'text-online'
                      : w.status === 'SAVING' || w.status === 'STARTING'
                        ? 'text-gold'
                        : 'text-ice'
                  }`}
                >
                  {w.status} • {w.info}
                </div>
                <h2 className="text-xl font-bold">{w.name}</h2>
                <p className="mt-1 text-sm text-muted">
                  {w.type} template · {w.size} MB
                </p>
                {w.status === 'ACTIVE' && w.connectAddress && (
                  <p className="mt-1 font-mono text-xs text-online">Endpoint: {w.connectAddress}</p>
                )}
                {w.owner && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-muted">Owner:</span>
                    <span className="font-bold text-white">{displayName(w.owner)}</span>
                    {w.owner.rank_id && (
                      <span className="border border-[#72532b] bg-[#322719] px-1.5 py-0.5 font-mono text-[11px] font-bold text-gold">
                        {w.owner.rank_id.toUpperCase()}
                      </span>
                    )}
                    <span className="border border-edge bg-slot px-1.5 py-0.5 font-mono text-[11px] text-muted">
                      {roster.length} {roster.length === 1 ? 'member' : 'members'}
                    </span>
                  </div>
                )}
                <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                  {w.status === 'ACTIVE' ? (
                    <button
                      className={`${primary} w-full text-sm`}
                      disabled={launchingWorldName === w.name}
                      onClick={() =>
                        onPlayWorld
                          ? onPlayWorld(w)
                          : notify(
                              w.connectAddress
                                ? `Joining ${w.name} (${w.connectAddress})...`
                                : `Joining ${w.name}...`,
                            )
                      }
                    >
                      <Icon
                        name={launchingWorldName === w.name ? 'rotate' : 'play'}
                        size={13}
                        className={launchingWorldName === w.name ? '' : 'fill-current'}
                      />{' '}
                      {launchingWorldName === w.name ? 'Launching...' : 'Join / Play'}
                    </button>
                  ) : (
                    <button
                      className={`${primary} w-full text-sm`}
                      disabled={isBusy || launchingWorldName === w.name}
                      onClick={() => (onPlayWorld ? onPlayWorld(w) : void startWorld(w))}
                    >
                      <Icon
                        name={isBusy || launchingWorldName === w.name ? 'rotate' : 'play'}
                        size={13}
                        className={isBusy || launchingWorldName === w.name ? '' : 'fill-current'}
                      />{' '}
                      {launchingWorldName === w.name
                        ? 'Launching...'
                        : isBusy
                          ? 'Starting...'
                          : 'Start & Play'}
                    </button>
                  )}
                  <button className={`${button} w-full`} onClick={() => setDetail(key)}>
                    Manage World <Icon name="right" size={15} />
                  </button>
                </div>
              </div>
            </article>
          )
        })}
      </div>

      {create && (
        <Modal title="Create Cloud Realm" close={() => setCreate(false)}>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              if (creating) return
              const data = new FormData(e.currentTarget)
              const name = String(data.get('world')).trim()
              const type = String(data.get('type'))
              const seed = String(data.get('seed') || '').trim() || null
              if (!name) return
              if (worlds.some((w) => w.name.toLowerCase() === name.toLowerCase())) {
                notify('A world with that name already exists')
                return
              }
              const templateId =
                type === 'Creative Flat' ? 'creative_plot' : type === 'Void Arena' ? 'void_arena' : 'survival_base'
              if (live && isLiveToken && accessToken) {
                setCreating(true)
                try {
                  const res = await platformApi.createCloudWorld(accessToken, {
                    name,
                    template_id: templateId,
                    world_kind: 'realm',
                    seed,
                    max_players: 8,
                  })
                  const w = res.world
                  setWorlds((prev) => [
                    {
                      worldId: w.world_id,
                      worldKind: w.world_kind ?? 'realm',
                      seed: w.world_seed ?? null,
                      name: w.name,
                      description: w.description,
                      status: w.state.toUpperCase(),
                      info: formatWorldInfo(w.state, w.max_players, w.idle_sleep_seconds),
                      type: formatTemplate(w.template_id),
                      size: 0,
                      art: templateId === 'void_arena' ? 2 : templateId === 'creative_plot' ? 4 : 5,
                      maxPlayers: w.max_players,
                      idleSleepSeconds: w.idle_sleep_seconds,
                      owner: w.owner,
                      members: w.members,
                    },
                    ...prev,
                  ])
                  setCreate(false)
                  notify(`${name} created`)
                } catch (err) {
                  notify(err instanceof Error ? err.message : `Failed to create ${name}`)
                } finally {
                  setCreating(false)
                }
                return
              }
              setWorlds([
                ...worlds,
                {
                  worldKind: 'realm',
                  seed,
                  name,
                  type,
                  status: 'SLEEPING',
                  info: 'Max 8 players · Auto-sleep 5m',
                  size: 0,
                  maxPlayers: 8,
                  idleSleepSeconds: 300,
                  art: type === 'Survival' ? 5 : type === 'Void Arena' ? 2 : 4,
                },
              ])
              setCreate(false)
              notify(`${name} created for this session`)
            }}
          >
            <label className="grid gap-2">
              Realm name
              <input name="world" className={field} required maxLength={64} disabled={creating} />
            </label>
            <label className="grid gap-2">
              Template
              <select className={field} name="type" disabled={creating}>
                {['Survival', 'Void Arena', 'Creative Flat'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-2">
              World seed <span className="text-xs text-muted">(optional — leave empty for random)</span>
              <input
                name="seed"
                className={field}
                maxLength={128}
                placeholder="e.g. 67676969"
                disabled={creating}
              />
            </label>
            <button className={primary} disabled={creating}>
              {creating ? 'Creating...' : 'Create Realm'}
            </button>
          </form>
        </Modal>
      )}

      {current && (
        <Modal title={current.name} close={() => setDetail('')} wide>
          <div className="grid gap-3 sm:grid-cols-[.9fr_1.35fr]">
            <section className="recess bg-slot p-3">
              <h3 className="font-bold">Member Roles</h3>
              <p className="mt-1 text-sm text-muted">
                {current.type} · {current.size} MB · {current.status}
              </p>
              {current.seed && (
                <p className="mt-1 font-mono text-xs text-ice">Seed: {current.seed}</p>
              )}
              <dl className="my-3 grid gap-2 text-sm">
                {buildRoleList(current).length > 0 ? (
                  buildRoleList(current).map((m) => {
                    const roleLabel = m.role.charAt(0).toUpperCase() + m.role.slice(1).toLowerCase()
                    return (
                      <div
                        key={m.fpixel_uuid}
                        className="flex flex-wrap items-center justify-between gap-2 border border-edge bg-[#1a1b22] px-2.5 py-2"
                      >
                        <dt className="flex min-w-0 items-center gap-1.5" title={m.fpixel_uuid}>
                          <span className="truncate font-bold text-white">{displayName(m)}</span>
                          {m.rank_id && (
                            <span className="shrink-0 border border-[#72532b] bg-[#322719] px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold">
                              {m.rank_id.toUpperCase()}
                            </span>
                          )}
                        </dt>
                        <dd className={`font-mono text-xs ${roleLabel === 'Owner' ? 'text-gold' : 'text-muted'}`}>
                          {roleLabel}
                        </dd>
                      </div>
                    )
                  })
                ) : (
                  <p className="text-sm text-muted">No members listed.</p>
                )}
              </dl>
              <div className="grid gap-1.5">
                {current.status === 'ACTIVE' && (
                  <button
                    className={`${primary} w-full`}
                    onClick={() => {
                      if (onPlayWorld) onPlayWorld(current)
                      else notify(`Joining ${current.name}...`)
                      setDetail('')
                    }}
                  >
                    <Icon name="play" size={14} className="fill-current" /> Join / Play
                  </button>
                )}
                <button
                  className={`${button} w-full`}
                  disabled={busyKey === worldKey(current) || current.status === 'STARTING'}
                  onClick={() =>
                    current.status === 'ACTIVE' ? void sleepWorld(current) : void startWorld(current)
                  }
                >
                  {current.status === 'ACTIVE'
                    ? 'Put World to Sleep'
                    : current.status === 'STARTING'
                      ? 'Starting...'
                      : 'Start World'}
                </button>
              </div>
            </section>
            <div className="grid gap-3">
              <WorldSettings
                world={current}
                isOwner={Boolean(!current.owner || current.owner.fpixel_uuid === user.fpixel_uuid)}
                saving={savingSettings}
                save={async (rules) => {
                  const idleSleepSeconds = sleepLabelToSeconds(rules.sleep)
                  if (live && isLiveToken && accessToken && current.worldId) {
                    setSavingSettings(true)
                    try {
                      const res = await platformApi.updateCloudWorld(accessToken, current.worldId, {
                        idle_sleep_seconds: idleSleepSeconds,
                        settings: {
                          gamemode: rules.gamemode,
                          difficulty: rules.difficulty,
                          pvp: rules.pvp,
                          keep_inventory: rules.keep,
                          mob_griefing: rules.grief,
                          daylight_cycle: rules.daylight,
                        },
                      })
                      setWorlds((prev) =>
                        prev.map((w) =>
                          worldKey(w) === detail
                            ? {
                                ...w,
                                rules,
                                idleSleepSeconds: res.world.idle_sleep_seconds,
                                info:
                                  res.world.state === 'sleeping'
                                    ? formatWorldInfo(
                                        res.world.state,
                                        res.world.max_players,
                                        res.world.idle_sleep_seconds,
                                      )
                                    : w.info,
                              }
                            : w,
                        ),
                      )
                      setDetail('')
                      notify(`Settings saved for ${current.name}`)
                    } catch (err) {
                      notify(err instanceof Error ? err.message : `Failed to save settings for ${current.name}`)
                    } finally {
                      setSavingSettings(false)
                    }
                    return
                  }
                  setWorlds((prev) =>
                    prev.map((w) =>
                      worldKey(w) === detail
                        ? { ...w, rules, idleSleepSeconds, info: w.status === 'SLEEPING' ? sleepText(rules.sleep) : w.info }
                        : w,
                    ),
                  )
                  setDetail('')
                  notify(`Settings saved for ${current.name}`)
                }}
              />
              <WorldPluginsList
                worldId={current.worldId}
                accessToken={accessToken}
                installedPackageIds={current.packages ?? []}
                canEdit={Boolean(!current.owner || current.owner.fpixel_uuid === user.fpixel_uuid)}
                onTogglePackage={
                  onToggleWorldPackage
                    ? (packageId, add) => onToggleWorldPackage(current, packageId, add)
                    : undefined
                }
                onAddMorePackages={
                  onBrowseWorldPackages
                    ? () => {
                        setDetail('')
                        onBrowseWorldPackages(current)
                      }
                    : undefined
                }
              />
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
