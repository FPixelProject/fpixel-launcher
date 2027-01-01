import { useCallback, useEffect, useState } from 'react'
import {
  appConfig,
  findMatchingReleaseAsset,
  getSavedUpdateChannel,
  installLauncherUpdate,
  isClientPackage,
  isOptionalClientPackage,
  isWorldPackage,
  listClientPackages,
  packagesApi,
  setClientPackageInstalled,
  setSavedUpdateChannel,
  syncRuntimePackages,
  UPDATE_CHANNELS,
  updatesApi,
  type ReleaseCheckResult,
  type UpdateChannel,
} from '../../lib/config'
import { button, field, panel, primary } from '../../lib/styles'
import type { Notify, RegistryPackage, RegistryPackageType, World } from '../../lib/types'
import { Icon } from '../ui/Icon'

const CHANNEL_LABELS: Record<UpdateChannel, string> = {
  stable: 'Stable',
  beta: 'Beta',
  canary: 'Canary',
}

function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

type PackageFilter = 'All' | 'client' | 'world' | RegistryPackageType
const filters: ReadonlyArray<PackageFilter> = ['All', 'client', 'world', 'base', 'loader', 'core', 'gameplay', 'mod']

const typeTone: Record<RegistryPackageType, string> = {
  base: 'text-gold',
  loader: 'text-ice',
  core: 'text-ice',
  gameplay: 'text-online',
  mod: 'text-[#d6b8ff]',
}

export function Packages({
  notify,
  requestedFilter = null,
  targetWorld = null,
  onToggleWorldPackage,
  onClearTargetWorld,
}: {
  notify: Notify
  requestedFilter?: { filter: PackageFilter; nonce: number } | null
  targetWorld?: World | null
  onToggleWorldPackage?: (world: World, packageId: string, add: boolean) => Promise<void>
  onClearTargetWorld?: () => void
}) {
  const registryUrl = appConfig.packagesRegistryUrl
  const [packages, setPackages] = useState<RegistryPackage[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<PackageFilter>('All')
  const [selectedId, setSelectedId] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')
  const [busyPkgId, setBusyPkgId] = useState('')
  const [installedClientIds, setInstalledClientIds] = useState<string[]>([])
  const [updateChannel, setUpdateChannel] = useState<UpdateChannel>(() => getSavedUpdateChannel())
  const [updateResult, setUpdateResult] = useState<ReleaseCheckResult | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [installingUpdate, setInstallingUpdate] = useState(false)
  const [syncingRuntime, setSyncingRuntime] = useState(false)

  useEffect(() => {
    if (requestedFilter) {
      setFilter(requestedFilter.filter)
    }
  }, [requestedFilter])

  const checkLauncherUpdate = useCallback(
    async (channel: UpdateChannel, silent = false) => {
      setCheckingUpdate(true)
      try {
        const res = await updatesApi.checkForUpdate(channel)
        setUpdateResult(res)
        if (!silent) {
          if (!res.latestRelease) {
            notify(`No ${CHANNEL_LABELS[channel]} release published yet.`)
          } else if (res.hasUpdate) {
            notify(`Launcher update available: ${res.latestRelease.tag_name}`)
          } else {
            notify(`Launcher is up to date on ${CHANNEL_LABELS[channel]}.`)
          }
        }
      } catch (err) {
        if (!silent) {
          notify(err instanceof Error ? err.message : 'Failed to check for launcher updates.')
        }
      } finally {
        setCheckingUpdate(false)
      }
    },
    [notify],
  )

  useEffect(() => {
    void checkLauncherUpdate(updateChannel, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const loadRegistry = useCallback(async () => {
    if (!registryUrl) {
      setPackages([])
      setError('')
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const data = await packagesApi.fetchRegistry()
      setPackages(data.packages)
      setUpdatedAt(data.updated_at)
      setSelectedId((prev) =>
        data.packages.some((p) => p.id === prev) ? prev : data.packages[0]?.id || '',
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load package registry.'
      setPackages([])
      setError(msg)
      notify(msg)
    } finally {
      setLoading(false)
    }
  }, [registryUrl, notify])

  useEffect(() => {
    void loadRegistry()
    void listClientPackages()
      .then((ids) => setInstalledClientIds(ids))
      .catch(() => setInstalledClientIds([]))
  }, [loadRegistry])

  const toggleClientPackage = useCallback(
    async (pkg: RegistryPackage, install: boolean) => {
      setBusyPkgId(pkg.id)
      try {
        if (install) {
          const missing = pkg.dependencies.filter((dep) => {
            const depPkg = packages.find((p) => p.id === dep)
            if (!depPkg) return true
            if (isOptionalClientPackage(depPkg)) {
              return !installedClientIds.includes(depPkg.id)
            }
            return false
          })
          if (missing.length > 0) {
            notify(`Install required dependency first: ${missing.join(', ')}`)
            return
          }
        }
        const next = await setClientPackageInstalled(pkg.id, install)
        setInstalledClientIds(next)
        notify(
          install
            ? `Installed ${pkg.name} (active live in-game within 2s).`
            : `Uninstalled ${pkg.name}.`,
        )
      } catch (err) {
        notify(err instanceof Error ? err.message : `Failed to update ${pkg.name}.`)
      } finally {
        setBusyPkgId('')
      }
    },
    [packages, installedClientIds, notify],
  )

  if (!registryUrl) {
    return (
      <section aria-label="Package manager" className="flex h-full min-h-0 flex-col gap-2.5 overflow-hidden">
        <div className={`${panel} flex flex-1 flex-col items-center justify-center p-8 text-center`}>
          <div className="recess mb-3 grid size-12 place-items-center bg-slot text-ice">
            <Icon name="box" size={24} />
          </div>
          <h2 className="text-xl font-bold text-white">No package registry connected</h2>
          <p className="mt-1.5 max-w-md text-sm text-muted">
            Configure <code className="font-mono text-ice">VITE_PACKAGES_REGISTRY_URL</code> to load live packages from{' '}
            <code className="font-mono text-white">fpixel-packages-registry</code>.
          </p>
        </div>
      </section>
    )
  }

  const normalizedQuery = query.trim().toLowerCase()
  const visible = packages.filter((p) => {
    const matchesFilter =
      filter === 'All'
        ? true
        : filter === 'client'
          ? isClientPackage(p)
          : filter === 'world'
            ? isWorldPackage(p)
            : p.type === filter
    const matchesQuery =
      !normalizedQuery ||
      `${p.id} ${p.name} ${p.author} ${p.description} ${p.type}`.toLowerCase().includes(normalizedQuery)
    return matchesFilter && matchesQuery
  })
  const selected = visible.find((p) => p.id === selectedId) ?? visible[0] ?? null
  const targetInstalledSet = new Set(targetWorld?.packages ?? [])
  const clientInstalledSet = new Set(installedClientIds)

  return (
    <section aria-label="Package manager" className="flex h-full min-h-0 flex-col gap-2.5 overflow-hidden">
      <div className={`${panel} flex shrink-0 flex-wrap items-center justify-between gap-2 p-2.5 text-xs`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-bold text-ice uppercase">Updates & Channels</span>
          <span className="border border-edge bg-slot px-1.5 py-0.5 font-mono text-white">
            v{appConfig.appVersion} · {appConfig.updateChannel.toUpperCase()}
          </span>
          {updateResult?.hasUpdate && updateResult.latestRelease ? (
            <span className="font-mono text-online">
              New: <strong>{updateResult.latestRelease.tag_name}</strong>
            </span>
          ) : updateResult?.latestRelease ? (
            <span className="font-mono text-muted">
              Latest: {updateResult.latestRelease.tag_name}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Update Channel"
            className={`${field} min-h-8! py-1! text-xs`}
            value={updateChannel}
            onChange={(e) => {
              const next = e.target.value as UpdateChannel
              setUpdateChannel(next)
              setSavedUpdateChannel(next)
              setUpdateResult(null)
              notify(`Update channel set to ${CHANNEL_LABELS[next]}`)
              void checkLauncherUpdate(next, true)
            }}
          >
            {UPDATE_CHANNELS.map((ch) => (
              <option key={ch} value={ch}>
                {CHANNEL_LABELS[ch]}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`${button} min-h-8! px-2.5! text-xs`}
            disabled={checkingUpdate}
            onClick={() => void checkLauncherUpdate(updateChannel, false)}
          >
            {checkingUpdate ? 'Checking...' : 'Check Updates'}
          </button>
          {updateResult?.hasUpdate && updateResult.latestRelease && (() => {
            const asset = findMatchingReleaseAsset(updateResult.latestRelease.assets)
            if (isTauriDesktop() && asset) {
              return (
                <button
                  type="button"
                  className={`${primary} min-h-8! px-2.5! text-xs`}
                  disabled={installingUpdate}
                  onClick={async () => {
                    setInstallingUpdate(true)
                    try {
                      await installLauncherUpdate(asset.browser_download_url, asset.name)
                      notify(`Updating to ${updateResult.latestRelease?.tag_name}...`)
                    } catch (err) {
                      notify(err instanceof Error ? err.message : String(err))
                      setInstallingUpdate(false)
                    }
                  }}
                >
                  {installingUpdate ? 'Updating...' : 'Update & Restart'}
                </button>
              )
            }
            return (
              <a
                href={asset?.browser_download_url || updateResult.latestRelease.html_url}
                target="_blank"
                rel="noreferrer"
                className={`${primary} inline-flex min-h-8! items-center px-2.5! text-xs`}
              >
                Download Update
              </a>
            )
          })()}
          {isTauriDesktop() && (
            <button
              type="button"
              className={`${button} min-h-8! px-2.5! text-xs text-ice`}
              disabled={syncingRuntime}
              onClick={async () => {
                setSyncingRuntime(true)
                try {
                  const synced = await syncRuntimePackages(updateChannel)
                  notify(
                    synced.length > 0
                      ? `Synced ${synced.length} runtime package(s) (${CHANNEL_LABELS[updateChannel]}).`
                      : `No ${CHANNEL_LABELS[updateChannel]} OTA runtime manifest available yet.`,
                  )
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Failed to sync runtime packages.')
                } finally {
                  setSyncingRuntime(false)
                }
              }}
            >
              {syncingRuntime ? 'Syncing...' : 'Sync Runtime'}
            </button>
          )}
        </div>
      </div>

      {targetWorld && (
        <div className="bevel flex shrink-0 flex-wrap items-center justify-between gap-2 border-[#38627a] bg-[#132635] px-3 py-2 text-xs">
          <span>
            Managing world packages for <strong className="text-ice">{targetWorld.name}</strong>{' '}
            <span className="font-mono text-muted">({targetInstalledSet.size} installed)</span>
          </span>
          {onClearTargetWorld && (
            <button
              type="button"
              className={`${button} min-h-7! px-2.5! text-xs`}
              onClick={onClearTargetWorld}
            >
              Done
            </button>
          )}
        </div>
      )}

      <div className={`${panel} flex shrink-0 flex-wrap items-center gap-1.5 p-2.5`}>
        <label className="relative min-w-[190px] flex-1">
          <Icon
            name="search"
            size={16}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            aria-label="Search packages"
            className={`${field} w-full pl-8!`}
            placeholder="Search registry packages..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div role="group" aria-label="Filter packages" className="flex flex-wrap gap-1 max-xl:order-last max-xl:w-full">
          {filters.map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              className={`${button} whitespace-nowrap px-2! capitalize ${
                filter === f ? 'border-ice! bg-[#183346] text-ice' : ''
              }`}
              onClick={() => setFilter(f)}
            >
              {f}
            </button>
          ))}
        </div>
        <button className={button} disabled={loading} onClick={() => void loadRegistry()}>
          <Icon name="rotate" size={15} /> {loading ? 'Syncing...' : 'Refresh'}
        </button>
      </div>

      <div className="grid min-h-0 flex-1 gap-2.5 max-md:grid-rows-[minmax(0,1fr)_minmax(140px,36%)] md:grid-cols-[minmax(0,1fr)_minmax(240px,32%)]">
        <section className={`${panel} flex min-h-0 min-w-0 flex-col`}>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-edge px-3 py-2">
            <h2 className="flex items-center gap-2 font-bold">
              <Icon name="box" size={17} className="text-ice" /> Remote Registry
            </h2>
            <span className="font-mono text-xs text-muted">
              {loading
                ? 'Loading...'
                : `${visible.length} of ${packages.length} packages`}
            </span>
          </div>

          <div className="min-h-0 overflow-y-auto overscroll-contain p-2">
            {error ? (
              <div className="recess border-[#9e4d54]! bg-[#3b1d24] p-3 text-sm text-[#ffc4c7]">
                {error}
              </div>
            ) : loading && packages.length === 0 ? (
              <p className="recess bg-slot p-4 text-sm text-muted">Fetching live registry.json...</p>
            ) : visible.length === 0 ? (
              <p className="recess bg-slot p-4 text-sm text-muted">
                No packages match the current filter.
              </p>
            ) : (
              <ul className="grid gap-1.5">
                {visible.map((p) => {
                  const isSelected = selected?.id === p.id
                  const clientScoped = isClientPackage(p)
                  const optionalClient = isOptionalClientPackage(p)
                  const isClientInstalled = optionalClient
                    ? clientInstalledSet.has(p.id)
                    : clientScoped
                  const worldScoped = isWorldPackage(p)
                  const isInstalledInTarget = targetInstalledSet.has(p.id)
                  return (
                    <li key={p.id}>
                      <div
                        className={`flex w-full items-start justify-between gap-3 border p-2.5 text-left transition-colors ${
                          isSelected
                            ? 'border-[#467d97] bg-[#19303e]'
                            : 'border-[#363640] bg-slot hover:border-[#4b5563]'
                        }`}
                      >
                        <button
                          type="button"
                          className="min-w-0 flex-1 text-left"
                          aria-pressed={isSelected}
                          onClick={() => setSelectedId(p.id)}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <strong className="truncate text-sm text-white">{p.name}</strong>
                            <span className={`font-mono text-[11px] font-bold uppercase ${typeTone[p.type]}`}>
                              {p.type}
                            </span>
                            {clientScoped && (
                              <span className="border border-[#6d4e9e] bg-[#241938] px-1 py-0.5 font-mono text-[9px] font-bold text-[#d6b8ff] uppercase">
                                Client
                              </span>
                            )}
                            {clientScoped && (optionalClient ? isClientInstalled : true) && (
                              <span className="border border-[#2f6f55] bg-[#132b22] px-1 py-0.5 font-mono text-[9px] font-bold text-online uppercase">
                                {optionalClient ? 'Installed' : 'Built-in'}
                              </span>
                            )}
                            {worldScoped && (
                              <span className="border border-[#38627a] bg-[#0d2533] px-1 py-0.5 font-mono text-[9px] font-bold text-ice uppercase">
                                World
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-xs text-muted">
                            {p.id} · by {p.author}
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-muted">{p.description}</p>
                        </button>
                        <div className="flex shrink-0 flex-col items-end gap-1.5 text-right font-mono text-xs">
                          <div className="text-ice">v{p.latest}</div>
                          <div className="text-muted">MC {p.target_version}</div>
                          {optionalClient && (
                            <button
                              type="button"
                              className={`${isClientInstalled ? button : primary} min-h-7! px-2! text-[11px]`}
                              disabled={busyPkgId === p.id}
                              onClick={() => void toggleClientPackage(p, !isClientInstalled)}
                            >
                              {isClientInstalled ? 'Uninstall' : 'Install'}
                            </button>
                          )}
                          {targetWorld && onToggleWorldPackage && worldScoped && (
                            <button
                              type="button"
                              className={`${isInstalledInTarget ? button : primary} min-h-7! px-2! text-[11px]`}
                              disabled={busyPkgId === p.id}
                              onClick={async () => {
                                setBusyPkgId(p.id)
                                try {
                                  await onToggleWorldPackage(targetWorld, p.id, !isInstalledInTarget)
                                } finally {
                                  setBusyPkgId('')
                                }
                              }}
                            >
                              {isInstalledInTarget ? 'Remove' : '+ Add'}
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          {updatedAt && (
            <div className="shrink-0 truncate border-t border-edge px-3 py-1.5 font-mono text-[11px] text-muted" title={registryUrl}>
              Updated {new Date(updatedAt).toLocaleString()} · {registryUrl}
            </div>
          )}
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
                <span className={`font-mono text-xs font-bold uppercase ${typeTone[selected.type]}`}>
                  {selected.type} · MC {selected.target_version}
                </span>
                <h3 className="text-lg leading-tight font-bold [overflow-wrap:anywhere]">{selected.name}</h3>
                <div className="font-mono text-xs text-muted">{selected.id}</div>
              </div>
              <p className="text-sm leading-snug text-muted">{selected.description}</p>
              <dl className="recess grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 bg-slot p-2.5 text-xs">
                <dt className="text-muted">Version</dt>
                <dd className="font-mono text-ice">v{selected.latest}</dd>
                <dt className="text-muted">Author</dt>
                <dd>
                  {selected.author_url ? (
                    <a
                      href={selected.author_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-ice underline hover:text-white"
                    >
                      {selected.author}
                    </a>
                  ) : (
                    selected.author
                  )}
                </dd>
                <dt className="text-muted">SHA-256</dt>
                <dd className="truncate font-mono text-[#d3dce6]" title={selected.sha256}>
                  {selected.sha256.slice(0, 16)}…
                </dd>
                {selected.entrypoint && (
                  <>
                    <dt className="text-muted">Entrypoint</dt>
                    <dd className="truncate font-mono text-ice">{selected.entrypoint}</dd>
                  </>
                )}
              </dl>

              {isOptionalClientPackage(selected) && (
                <button
                  type="button"
                  className={clientInstalledSet.has(selected.id) ? button : primary}
                  disabled={busyPkgId === selected.id}
                  onClick={() =>
                    void toggleClientPackage(selected, !clientInstalledSet.has(selected.id))
                  }
                >
                  {clientInstalledSet.has(selected.id)
                    ? `Uninstall ${selected.name}`
                    : `Install ${selected.name}`}
                </button>
              )}

              {targetWorld && onToggleWorldPackage && isWorldPackage(selected) && (
                <button
                  type="button"
                  className={targetInstalledSet.has(selected.id) ? button : primary}
                  disabled={busyPkgId === selected.id}
                  onClick={async () => {
                    setBusyPkgId(selected.id)
                    try {
                      await onToggleWorldPackage(
                        targetWorld,
                        selected.id,
                        !targetInstalledSet.has(selected.id),
                      )
                    } finally {
                      setBusyPkgId('')
                    }
                  }}
                >
                  {targetInstalledSet.has(selected.id)
                    ? `Remove from ${targetWorld.name}`
                    : `+ Add to ${targetWorld.name}`}
                </button>
              )}

              {selected.mojang_manifest && (
                <div className="recess grid gap-1.5 border-[#5a492c]! bg-[#241e16] p-2.5 text-xs">
                  <div className="font-mono font-bold text-gold uppercase">Mojang Manifest (EULA-safe)</div>
                  <div>
                    <span className="text-muted">Version: </span>
                    <span className="font-mono text-white">{selected.mojang_manifest.version_id}</span>
                  </div>
                  <div className="truncate" title={selected.mojang_manifest.manifest_url}>
                    <span className="text-muted">Source: </span>
                    <span className="font-mono text-ice">{selected.mojang_manifest.manifest_url}</span>
                  </div>
                  <div>
                    <span className="text-muted">Patch hooks:</span>
                    <ul className="mt-1 grid gap-1">
                      {selected.mojang_manifest.patch_hooks.map((hook) => (
                        <li key={hook} className="border border-edge bg-slot px-1.5 py-0.5 font-mono text-[11px] text-white">
                          {hook}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              <div>
                <h4 className="mb-1 text-xs font-bold uppercase text-muted">Dependencies</h4>
                {selected.dependencies.length > 0 ? (
                  <ul className="grid gap-1">
                    {selected.dependencies.map((dep) => (
                      <li key={dep} className="border border-edge bg-slot px-2 py-1 font-mono text-xs text-white">
                        {dep}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted">None</p>
                )}
              </div>
            </div>
          ) : (
            <p className="p-3 text-sm text-muted">Select a package to inspect its metadata and checksum.</p>
          )}
        </aside>
      </div>
    </section>
  )
}
