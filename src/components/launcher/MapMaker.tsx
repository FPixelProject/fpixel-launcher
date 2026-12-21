import { useEffect, useState } from 'react'
import { platformApi } from '../../lib/config'
import { games } from '../../lib/data'
import { button, field, panel, primary } from '../../lib/styles'
import type { MinigameMap, Notify } from '../../lib/types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import { SectionTitle } from '../ui/SectionTitle'

const mapMakerGames = [
  ...games,
  { name: 'Skywars', count: 0, color: '#60a5fa', tag: 'SKY PVP' },
]

const statusStyles: Record<MinigameMap['status'], { label: string; className: string }> = {
  draft: { label: 'DRAFT', className: 'border-edge bg-slot text-muted' },
  in_review: { label: 'IN REVIEW', className: 'border-[#72532b] bg-[#322719] text-gold' },
  approved: { label: 'APPROVED', className: 'border-[#2c483e] bg-[#172722] text-online' },
  rejected: { label: 'REJECTED', className: 'border-[#9e4d54] bg-[#3b1d24] text-[#ffb5b8]' },
}

const stageSteps: Array<{ key: MinigameMap['stage']; label: string }> = [
  { key: 'building', label: '1. Building' },
  { key: 'submitted', label: '2. Submitted' },
  { key: 'live', label: '3. Live' },
]

function stageIndex(stage: MinigameMap['stage']): number {
  if (stage === 'live') return 2
  if (stage === 'submitted') return 1
  return 0
}

export function MapMaker({
  accessToken,
  notify,
  onLaunchBuildWorld,
}: {
  accessToken?: string
  notify: Notify
  onLaunchBuildWorld?: (buildWorldId: string, mapName: string) => void | Promise<void>
}) {
  const [selectedMode, setSelectedMode] = useState<string>('All')
  const [maps, setMaps] = useState<MinigameMap[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedMapId, setSelectedMapId] = useState<string>('')
  const [busyAction, setBusyAction] = useState<'start' | 'review' | 'create' | ''>('')
  const [createOpen, setCreateOpen] = useState(false)

  const isLiveToken = Boolean(accessToken && accessToken !== 'dev-offline-preview-token')

  useEffect(() => {
    if (!isLiveToken || !accessToken) {
      setMaps([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const modeFilter = selectedMode === 'All' ? undefined : selectedMode
    platformApi
      .getMaps(accessToken, modeFilter)
      .then((res) => {
        if (cancelled) return
        setMaps(res.maps)
        setSelectedMapId((current) =>
          res.maps.some((m) => m.map_id === current) ? current : res.maps[0]?.map_id || '',
        )
      })
      .catch((err) => {
        if (!cancelled) {
          setMaps([])
          notify(err instanceof Error ? err.message : 'Failed to load your maps.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [accessToken, isLiveToken, selectedMode, notify])

  const selected = maps.find((m) => m.map_id === selectedMapId) ?? maps[0] ?? null

  async function handleStart(target: MinigameMap) {
    if (!isLiveToken || !accessToken) return
    setBusyAction('start')
    try {
      const res = await platformApi.startMapSession(accessToken, target.map_id)
      setMaps((prev) => prev.map((m) => (m.map_id === res.map.map_id ? res.map : m)))
      if (onLaunchBuildWorld && res.build_world_id) {
        await onLaunchBuildWorld(res.build_world_id, res.map.name)
      } else {
        notify(`Build world ready for ${res.map.name}`)
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not start mapmaker session.')
    } finally {
      setBusyAction('')
    }
  }

  async function handlePublishForReview(target: MinigameMap) {
    if (!isLiveToken || !accessToken) return
    setBusyAction('review')
    try {
      const res = await platformApi.submitMapForReview(accessToken, target.map_id)
      setMaps((prev) => prev.map((m) => (m.map_id === res.map.map_id ? res.map : m)))
      if (res.map.secondary_map_id) {
        notify(`Update submitted (rev ${res.map.secondary_map_id.slice(0, 8)}). Live v${res.map.live_version} stays playable.`)
      } else if (res.publish?.warning) {
        notify(`${res.map.name} packaged & submitted (push deferred)`)
      } else {
        notify(`${res.map.name} packaged & submitted to fpixel-player-maps`)
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not publish map for review.')
    } finally {
      setBusyAction('')
    }
  }

  const filterModes = ['All', ...mapMakerGames.map((g) => g.name)]

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[200px_minmax(0,1fr)_260px]">
      <section className={`${panel} p-3`}>
        <SectionTitle icon="grid" title="Gamemodes" />
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-1">
          {filterModes.map((mode) => {
            const gameInfo = mapMakerGames.find((g) => g.name === mode)
            const active = selectedMode === mode
            return (
              <button
                key={mode}
                className={`${button} justify-start! px-2! text-left ${
                  active ? 'border-ice! bg-[#183346] text-ice' : ''
                }`}
                aria-pressed={active}
                onClick={() => setSelectedMode(mode)}
              >
                <span
                  className="size-2 shrink-0"
                  style={{ background: gameInfo?.color ?? (active ? '#38bdf8' : '#64748b') }}
                />
                <span className="truncate">{mode}</span>
              </button>
            )
          })}
        </div>
        <p className="mt-3 text-xs text-muted">
          Filter your maps by gamemode. Only maps owned by your account are shown.
        </p>
      </section>

      <section className={`${panel} min-w-0 p-3`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <Icon name="cube" className="text-ice" />
            My Maps
            <span className="font-mono text-xs text-muted">{maps.length}</span>
          </h2>
          <button
            className={primary}
            disabled={!isLiveToken}
            onClick={() => setCreateOpen(true)}
          >
            <Icon name="plus" size={14} /> New Map
          </button>
        </div>

        {loading ? (
          <div className="recess bg-slot p-6 text-center text-sm text-muted">Loading your maps...</div>
        ) : maps.length === 0 ? (
          <div className="recess bg-slot p-8 text-center">
            <p className="font-bold text-white">No maps found</p>
            <p className="mt-1 text-sm text-muted">
              {selectedMode === 'All'
                ? 'You have not created any minigame maps yet.'
                : `You have no ${selectedMode} maps yet.`}
            </p>
          </div>
        ) : (
          <ul className="grid gap-2">
            {maps.map((m) => {
              const badge = statusStyles[m.status]
              const isSelected = selected?.map_id === m.map_id
              return (
                <li key={m.map_id}>
                  <button
                    className={`flex w-full items-center justify-between gap-3 border p-3 text-left transition-colors ${
                      isSelected ? 'border-ice bg-[#19303e]' : 'border-edge bg-slot hover:border-[#4b5563]'
                    }`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedMapId(m.map_id)}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-white">{m.name}</div>
                      <div className="mt-0.5 text-xs text-muted">
                        {m.gamemode} · {m.min_players}–{m.max_players} players
                      </div>
                    </div>
                    <span className={`shrink-0 border px-2 py-0.5 font-mono text-xs font-bold ${badge.className}`}>
                      {badge.label}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className={`${panel} grid gap-2.5 p-3`}>
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <Icon name="terminal" className="text-ice" /> Inspector
        </h2>
        {selected ? (
          <>
            <div className="grid grid-cols-3 gap-1" aria-label="Map lifecycle stages">
              {stageSteps.map((step, idx) => {
                const activeIdx = stageIndex(selected.stage)
                const done = idx < activeIdx
                const current = idx === activeIdx
                return (
                  <div
                    key={step.key}
                    className={`border px-1.5 py-1 text-center font-mono text-[10px] font-bold ${
                      current
                        ? 'border-ice bg-[#183346] text-ice'
                        : done
                          ? 'border-[#2c483e] bg-[#172722] text-online'
                          : 'border-edge bg-slot text-muted'
                    }`}
                  >
                    {step.label}
                  </div>
                )
              })}
            </div>
            <dl className="recess grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 bg-slot p-3 text-sm">
              <dt className="text-muted">Name</dt>
              <dd className="truncate font-bold text-white">{selected.name}</dd>
              <dt className="text-muted">Map ID</dt>
              <dd className="truncate font-mono text-xs text-ice" title={selected.map_id}>
                {selected.map_id.slice(0, 8)}…
              </dd>
              <dt className="text-muted">Gamemode</dt>
              <dd>{selected.gamemode}</dd>
              <dt className="text-muted">Players</dt>
              <dd className="font-mono">
                {selected.min_players}–{selected.max_players}
              </dd>
              <dt className="text-muted">Status</dt>
              <dd>
                <span className={`border px-1.5 py-0.5 font-mono text-xs font-bold ${statusStyles[selected.status].className}`}>
                  {statusStyles[selected.status].label}
                </span>
              </dd>
              {selected.live_version > 0 && (
                <>
                  <dt className="text-muted">Version</dt>
                  <dd className="font-mono text-online">v{selected.live_version}</dd>
                </>
              )}
              <dt className="text-muted">Markers</dt>
              <dd className="font-mono">{Object.keys(selected.markers || {}).length}</dd>
            </dl>
            {selected.secondary_map_id && selected.secondary_status === 'in_review' && (
              <div className="border border-[#72532b] bg-[#322719] p-2.5 text-xs text-[#efd7a5]">
                <div className="font-bold">Update pending approval</div>
                <div className="mt-1 font-mono text-[11px]" title={selected.secondary_map_id}>
                  Rev ID: {selected.secondary_map_id.slice(0, 8)}…
                </div>
                <p className="mt-1 text-[11px] opacity-90">
                  Live v{selected.live_version} stays playable until approved. This revision ID is removed automatically on approval.
                </p>
              </div>
            )}
            <button
              className={button}
              disabled={busyAction !== ''}
              onClick={() => void handleStart(selected)}
            >
              <Icon name="play" size={15} className="text-ice" />
              {busyAction === 'start' ? 'Starting...' : 'Start Build World'}
            </button>
            <button
              className={primary}
              disabled={
                busyAction !== '' ||
                selected.stage === 'submitted' ||
                (selected.stage === 'live' && selected.secondary_status === 'in_review')
              }
              onClick={() => void handlePublishForReview(selected)}
            >
              {busyAction === 'review'
                ? 'Packaging...'
                : selected.stage === 'submitted'
                  ? 'In Review'
                  : selected.stage === 'live' && selected.secondary_status === 'in_review'
                    ? 'Update In Review'
                    : selected.stage === 'live'
                      ? 'Submit Update'
                      : 'Publish for Review'}
            </button>
            <p className="text-xs text-muted">
              New maps create a singleplayer build world. Submitting packages your map to fpixel-player-maps for review.
            </p>
          </>
        ) : (
          <p className="recess bg-slot p-3 text-sm text-muted">
            Select a map or create a new one to launch the in-game Mapmaker tool.
          </p>
        )}
      </section>

      {createOpen && (
        <Modal title="Create New Map" close={() => setCreateOpen(false)}>
          <form
            className="grid gap-3"
            onSubmit={async (e) => {
              e.preventDefault()
              if (!isLiveToken || !accessToken) return
              const data = new FormData(e.currentTarget)
              const name = String(data.get('name') || '').trim()
              const gamemode = String(data.get('gamemode') || 'Bedwars')
              const minPlayers = Number(data.get('min_players') || 2)
              const maxPlayers = Number(data.get('max_players') || 8)
              if (!name) return
              setBusyAction('create')
              try {
                const res = await platformApi.createMap(accessToken, {
                  name,
                  gamemode,
                  min_players: minPlayers,
                  max_players: maxPlayers,
                  markers: {},
                })
                if (selectedMode === 'All' || selectedMode === res.map.gamemode) {
                  setMaps((prev) => [res.map, ...prev])
                  setSelectedMapId(res.map.map_id)
                }
                setCreateOpen(false)
                notify(`Created ${res.map.name}`)
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Failed to create map.')
              } finally {
                setBusyAction('')
              }
            }}
          >
            <label className="grid gap-1 text-sm font-bold">
              Map Name
              <input name="name" className={field} maxLength={64} required placeholder="My Arena" />
            </label>
            <label className="grid gap-1 text-sm font-bold">
              Gamemode
              <select
                name="gamemode"
                className={field}
                defaultValue={selectedMode === 'All' ? mapMakerGames[0].name : selectedMode}
              >
                {mapMakerGames.map((g) => (
                  <option key={g.name}>{g.name}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-sm font-bold">
                Min Players
                <input name="min_players" type="number" min="1" max="64" defaultValue={2} className={field} required />
              </label>
              <label className="grid gap-1 text-sm font-bold">
                Max Players
                <input name="max_players" type="number" min="1" max="64" defaultValue={8} className={field} required />
              </label>
            </div>
            <button type="submit" className={primary} disabled={busyAction === 'create'}>
              {busyAction === 'create' ? 'Creating...' : 'Create Map'}
            </button>
          </form>
        </Modal>
      )}
    </div>
  )
}
