import { useState } from 'react'
import { button, field, panel, primary } from '../../lib/styles'
import type { Notify, PackageEntry, PackageKind } from '../../lib/types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'

const contracts = 'fpixel-contracts'
const engine = 'fpixel-server-engine'

const packageSeed: PackageEntry[] = [
  {
    id: contracts,
    kind: 'Core',
    version: '0.2.0',
    active: true,
    locked: true,
    author: 'FPixel Core Team',
    size: '84 KB',
    dependencies: [],
    description: 'Shared types and protocol contracts for the launcher, server engine, and compatible packages.',
  },
  {
    id: engine,
    kind: 'Core',
    version: '0.1.4',
    latest: '0.2.0',
    active: true,
    author: 'FPixel Core Team',
    size: '8.6 MB',
    dependencies: [contracts],
    description: 'Runs session previews and provides the shared runtime for lobbies, worlds, and gameplay modules.',
  },
  {
    id: 'fpixel-minigames-pack',
    kind: 'Gameplay',
    version: '1.2.0',
    active: true,
    author: 'FPixel Gameplay Team',
    size: '12.4 MB',
    dependencies: [contracts, engine],
    description: 'Bundled rules and lobby presets for Bedwars, TNTRun, Sumo, MurderMystery, and PropHunt.',
  },
  {
    id: 'fpixel-default-darkmode-gui',
    kind: 'Mod',
    version: '1.0.3',
    latest: '1.1.0',
    active: true,
    author: 'FPixel UI Team',
    size: '3.8 MB',
    dependencies: [contracts],
    description: 'The beveled slate resource-pack interface for inventory, storage, and Java and Bedrock overlays.',
  },
  {
    id: 'fpixel-controller-hud',
    kind: 'Mod',
    version: '0.9.2',
    active: true,
    author: 'FPixel Input Team',
    size: '640 KB',
    dependencies: [contracts],
    description: 'Controller prompts, radial menu glyphs, and Xbox and PlayStation HUD presets.',
  },
  {
    id: 'fpixel-voice-chat',
    kind: 'Mod',
    version: '0.4.0',
    active: false,
    author: 'FPixel Community',
    size: '2.1 MB',
    dependencies: [contracts, engine],
    description: 'Optional party voice controls and speaking indicators for compatible sessions.',
  },
]

const packageCatalog: PackageEntry[] = [
  ...packageSeed,
  {
    id: 'fpixel-arena-tools',
    kind: 'Gameplay',
    version: '0.6.0',
    active: true,
    author: 'FPixel Creator Team',
    size: '1.3 MB',
    dependencies: [contracts],
    description: 'Additional arena markers and playtest helpers for the Minigame Map Maker.',
  },
  {
    id: 'fpixel-photo-mode',
    kind: 'Mod',
    version: '1.0.0',
    active: true,
    author: 'FPixel Community',
    size: '910 KB',
    dependencies: [contracts],
    description: 'A cinematic camera and screenshot composition tools for voxel worlds.',
  },
]

const packageFilters = ['All', 'Core', 'Gameplay', 'Mods', 'Updates Available'] as const
const kindTone: Record<PackageKind, string> = { Core: 'text-ice', Gameplay: 'text-online', Mod: 'text-[#d6b8ff]' }

export function Packages({ notify }: { notify: Notify }) {
  const [installed, setInstalled] = useState(packageSeed)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<(typeof packageFilters)[number]>('All')
  const [selection, setSelection] = useState(contracts)
  const [removal, setRemoval] = useState<PackageEntry | null>(null)
  const [showCatalog, setShowCatalog] = useState(false)

  const pending = installed.filter((p) => p.latest)
  const visible = installed.filter((p) => {
    const search = query.trim().toLowerCase()
    return (
      (!search || `${p.id} ${p.description} ${p.kind}`.toLowerCase().includes(search)) &&
      (filter === 'All' ||
        (filter === 'Updates Available' ? Boolean(p.latest) : p.kind === (filter === 'Mods' ? 'Mod' : filter)))
    )
  })
  const selected = visible.find((p) => p.id === selection) ?? visible[0]
  const available = packageCatalog.filter((p) => !installed.some((i) => i.id === p.id))

  function update(id?: string) {
    const targets = pending.filter((p) => !id || p.id === id)
    if (!targets.length) return
    setInstalled((entries) =>
      entries.map((p) => (p.latest && (!id || p.id === id) ? { ...p, version: p.latest, latest: undefined } : p)),
    )
    notify(
      id
        ? `${id} updated to v${targets[0].latest}`
        : `${targets.length} ${targets.length === 1 ? 'package' : 'packages'} updated`,
    )
  }

  function install(p: PackageEntry) {
    setInstalled((entries) => [...entries, { ...p, version: p.latest ?? p.version, latest: undefined }])
    setSelection(p.id)
    setFilter('All')
    setQuery('')
    setShowCatalog(false)
    notify(`${p.id} installed in this preview`)
  }

  function toggle(p: PackageEntry) {
    if (p.kind === 'Core') return
    setInstalled((entries) =>
      entries.map((e) => (e.id === p.id && e.kind !== 'Core' ? { ...e, active: !e.active } : e)),
    )
    notify(`${p.id} ${p.active ? 'disabled' : 'enabled'}`)
  }

  return (
    <section aria-label="Package manager" className="flex h-full min-h-0 flex-col gap-2.5 overflow-hidden">
      <div className={`${panel} flex shrink-0 flex-wrap items-center gap-1.5 p-2.5`}>
        <label className="relative min-w-[190px] flex-1">
          <Icon name="search" size={16} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
          <input
            type="search"
            aria-label="Search packages or mods"
            className={`${field} w-full pl-8!`}
            placeholder="Search packages or mods..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div role="group" aria-label="Filter packages" className="flex flex-wrap gap-1 max-xl:order-last max-xl:w-full">
          {packageFilters.map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              className={`${button} whitespace-nowrap px-2! ${filter === f ? 'border-ice! bg-[#183346] text-ice' : ''}`}
              onClick={() => setFilter(f)}
            >
              {f}
              {f === 'Updates Available' && (
                <span className="border border-edge bg-slot px-1 font-mono text-xs text-gold">{pending.length}</span>
              )}
            </button>
          ))}
        </div>
        <button className={button} disabled={!pending.length} onClick={() => update()}>
          <Icon name="arrowUp" size={15} /> Update All
        </button>
        <button className={`${primary} text-sm`} onClick={() => setShowCatalog(true)}>
          <Icon name="plus" size={15} /> Install Package
        </button>
      </div>

      <div className="grid min-h-0 flex-1 gap-2.5 max-md:grid-rows-[minmax(0,1fr)_minmax(120px,34%)] md:grid-cols-[minmax(0,1fr)_minmax(218px,27%)]">
        <section className={`${panel} flex min-h-0 min-w-0 flex-col`}>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-edge px-3 py-2">
            <h2 className="flex items-center gap-2 font-bold">
              <Icon name="box" size={17} className="text-ice" /> Installed Packages
            </h2>
            <span className="text-sm text-muted">
              {visible.length} of {installed.length} shown · {installed.filter((p) => p.active).length} enabled
            </span>
          </div>
          <div aria-label="Installed package rows" className="min-h-0 overflow-y-auto overscroll-contain p-1.5">
            <ul className="grid gap-1">
              {visible.map((p) => (
                <li
                  key={p.id}
                  className={`flex min-w-0 flex-wrap items-center gap-x-1 rounded-none border px-1.5 py-0.5 sm:flex-nowrap ${
                    selected?.id === p.id ? 'border-[#467d97] bg-[#19303e]' : 'border-[#363640] bg-slot'
                  }`}
                >
                  <button
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-1 text-left hover:text-ice"
                    aria-pressed={selected?.id === p.id}
                    onClick={() => setSelection(p.id)}
                  >
                    <span
                      className={`recess hidden size-8 shrink-0 place-items-center bg-[#1a212a] lg:grid ${kindTone[p.kind]}`}
                    >
                      <Icon name={p.kind === 'Core' ? 'cube' : p.kind === 'Gameplay' ? 'pad' : 'box'} size={17} />
                    </span>
                    <span className="min-w-0">
                      <strong className="block text-sm leading-tight [overflow-wrap:anywhere]">{p.id}</strong>
                      <span className="flex flex-wrap items-center gap-x-1.5 text-xs leading-tight">
                        <span className="font-mono text-[#d3dce6]">
                          v{p.version}
                          {p.latest && <span className="text-gold"> → v{p.latest}</span>}
                        </span>
                        <span className={kindTone[p.kind]}>{p.kind}</span>
                        {!p.latest && <span className="text-muted">· Up to date</span>}
                      </span>
                    </span>
                  </button>
                  <div className="ml-auto flex shrink-0 items-center gap-1">
                    {p.latest && (
                      <button
                        className={`${button} px-2! text-gold`}
                        aria-label={`Update ${p.id}`}
                        onClick={() => update(p.id)}
                      >
                        <Icon name="arrowUp" size={14} />
                        <span className="hidden lg:inline">Update</span>
                      </button>
                    )}
                    <button
                      role="switch"
                      aria-checked={p.active}
                      disabled={p.kind === 'Core'}
                      aria-label={p.kind === 'Core' ? `${p.id}, always enabled` : `Enable ${p.id}`}
                      title={
                        p.kind === 'Core'
                          ? 'Core packages are always enabled'
                          : p.active
                            ? 'Disable package'
                            : 'Enable package'
                      }
                      className="flex min-h-11 min-w-11 items-center justify-center gap-1 px-1"
                      onClick={() => toggle(p)}
                    >
                      <span className={`recess relative h-5 w-9 ${p.active ? 'bg-[#164a60]' : 'bg-[#30323b]'}`}>
                        <span
                          className={`absolute top-0.5 grid size-3 place-items-center ${
                            p.active ? 'right-0.5 bg-ice text-void' : 'left-0.5 bg-muted'
                          }`}
                        >
                          {p.kind === 'Core' && <Icon name="lock" size={10} />}
                        </span>
                      </span>
                      <span className={`hidden font-mono text-xs xl:inline ${p.active ? 'text-ice' : 'text-muted'}`}>
                        {p.active ? 'ON' : 'OFF'}
                      </span>
                    </button>
                    <button
                      className={`${button} min-w-11 px-0! ${p.locked ? '' : 'hover:text-[#ffb5b8]'}`}
                      disabled={p.locked}
                      aria-label={p.locked ? `${p.id} removal locked` : `Remove ${p.id}`}
                      title={p.locked ? 'Required core package' : 'Remove package'}
                      onClick={() => setRemoval(p)}
                    >
                      <Icon name={p.locked ? 'lock' : 'trash'} size={16} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {!visible.length && (
              <div className="grid justify-items-start gap-2 p-3">
                <p className="text-sm text-muted">
                  {filter === 'Updates Available' && !query
                    ? 'All packages are up to date.'
                    : 'No packages match your search.'}
                </p>
                <button
                  className={button}
                  onClick={() => {
                    setQuery('')
                    setFilter('All')
                  }}
                >
                  Show All Packages
                </button>
              </div>
            )}
          </div>
        </section>

        <aside aria-label="Package Inspector" className={`${panel} min-h-0 min-w-0 overflow-y-auto overscroll-contain`}>
          <div className="border-b border-edge px-3 py-2">
            <h2 className="flex items-center gap-2 font-bold">
              <Icon name="terminal" size={16} className="text-ice" /> Inspector
            </h2>
          </div>
          {selected ? (
            <div className="grid gap-2.5 p-3">
              <div>
                <span className={`font-mono text-xs font-bold uppercase ${kindTone[selected.kind]}`}>
                  {selected.kind} · {selected.kind === 'Core' ? 'Always enabled' : selected.active ? 'Enabled' : 'Disabled'}
                </span>
                <h3 className="text-lg leading-tight font-bold [overflow-wrap:anywhere]">{selected.id}</h3>
              </div>
              <p className="text-sm leading-snug text-muted">{selected.description}</p>
              <dl className="recess grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 bg-slot p-2 text-sm">
                <dt className="text-muted">Version</dt>
                <dd className="font-mono text-ice">
                  v{selected.version}
                  {selected.latest && <span className="text-gold"> → v{selected.latest}</span>}
                </dd>
                <dt className="text-muted">Author</dt>
                <dd>{selected.author}</dd>
                <dt className="text-muted">Size</dt>
                <dd>{selected.size}</dd>
              </dl>
              <div>
                <h4 className="mb-1 text-sm font-bold">Dependencies</h4>
                {selected.dependencies.length ? (
                  <ul className="grid gap-1">
                    {selected.dependencies.map((d) => {
                      const dep = installed.find((p) => p.id === d)
                      return (
                        <li key={d} className="border border-edge bg-slot px-2 py-1 text-sm [overflow-wrap:anywhere]">
                          {d}
                          {!dep && <span className="block text-gold">Not installed</span>}
                          {dep && !dep.active && <span className="block text-gold">Disabled</span>}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">None</p>
                )}
              </div>
              {selected.locked && (
                <p className="flex items-center gap-2 border border-[#5a492c] bg-[#322819] px-2 py-1.5 text-sm text-[#f4ce92]">
                  <Icon name="lock" size={14} /> Removal locked · required core
                </p>
              )}
            </div>
          ) : (
            <p className="p-3 text-sm text-muted">Select a package to view its details.</p>
          )}
        </aside>
      </div>

      {removal && (
        <Modal title="Remove Package?" close={() => setRemoval(null)}>
          <p className="mb-3 text-sm text-muted">
            Remove <strong className="text-white">{removal.id}</strong> from this session? You can reinstall it from the
            package catalog.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button className={button} onClick={() => setRemoval(null)}>
              Cancel
            </button>
            <button
              className={`${button} border-[#9e4d54]! bg-[#46242b] text-[#ffb5b8]`}
              onClick={() => {
                setInstalled((entries) => entries.filter((p) => p.id !== removal.id))
                setRemoval(null)
                notify(`${removal.id} removed`)
              }}
            >
              <Icon name="trash" size={16} /> Remove
            </button>
          </div>
        </Modal>
      )}

      {showCatalog && (
        <Modal title="Install Package" close={() => setShowCatalog(false)}>
          <p className="mb-3 text-sm text-muted">
            Choose from the local preview catalog. No package files are downloaded or executed.
          </p>
          <ul className="grid gap-2">
            {available.map((p) => (
              <li key={p.id} className="recess flex flex-wrap items-center gap-2 bg-slot p-2">
                <div className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
                  <strong>{p.id}</strong>
                  <p className="text-muted">
                    {p.kind} · v{p.latest ?? p.version} · {p.size}
                  </p>
                </div>
                <button className={primary} aria-label={`Install ${p.id}`} onClick={() => install(p)}>
                  Install
                </button>
              </li>
            ))}
          </ul>
          {!available.length && <p className="text-sm text-muted">Everything in the catalog is installed.</p>}
        </Modal>
      )}
    </section>
  )
}
