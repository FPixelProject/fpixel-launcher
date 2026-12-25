import { useEffect, useState } from 'react'
import { isWorldPackage, packagesApi, platformApi } from '../../lib/config'
import { button, field, primary } from '../../lib/styles'
import type { RegistryPackage, WorldPluginEntry } from '../../lib/types'
import { Icon } from '../ui/Icon'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function WorldPluginsList({
  worldId,
  accessToken,
  installedPackageIds = [],
  canEdit = false,
  onTogglePackage,
  onAddMorePackages,
}: {
  worldId?: string
  accessToken?: string
  installedPackageIds?: string[]
  canEdit?: boolean
  onTogglePackage?: (packageId: string, add: boolean) => Promise<void>
  onAddMorePackages?: () => void
}) {
  const [plugins, setPlugins] = useState<WorldPluginEntry[]>([])
  const [registryPackages, setRegistryPackages] = useState<RegistryPackage[]>([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState('')

  useEffect(() => {
    let active = true
    packagesApi
      .fetchRegistry()
      .then((res) => {
        if (active) setRegistryPackages(res.packages.filter(isWorldPackage))
      })
      .catch(() => {
        if (active) setRegistryPackages([])
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!worldId || !accessToken || accessToken === 'dev-offline-preview-token') {
      setPlugins([])
      return
    }
    let active = true
    setLoading(true)
    platformApi
      .getWorldPlugins(accessToken, worldId)
      .then((res) => {
        if (active) setPlugins(res.plugins)
      })
      .catch(() => {
        if (active) setPlugins([])
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [worldId, accessToken])

  const installedSet = new Set(installedPackageIds)
  const normalizedQuery = search.trim().toLowerCase()
  const availableMatches = registryPackages.filter((pkg) => {
    if (installedSet.has(pkg.id)) return false
    if (!normalizedQuery) return true
    return `${pkg.id} ${pkg.name} ${pkg.author} ${pkg.description}`
      .toLowerCase()
      .includes(normalizedQuery)
  })

  return (
    <div className="grid gap-3">
      <section className="recess grid gap-2 bg-slot p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
            <Icon name="box" size={15} className="text-ice" />
            World Packages
            <span className="font-mono text-xs text-muted">{installedPackageIds.length}</span>
          </h3>
          {onAddMorePackages && (
            <button
              type="button"
              className={`${button} min-h-7! px-2.5! text-xs text-ice`}
              onClick={onAddMorePackages}
            >
              <Icon name="plus" size={12} /> Add More
            </button>
          )}
        </div>

        {installedPackageIds.length === 0 ? (
          <p className="text-xs text-muted">
            No world packages enabled yet. Search below or click <strong className="text-white">Add More</strong>.
          </p>
        ) : (
          <ul className="grid gap-1.5">
            {installedPackageIds.map((pkgId) => {
              const meta = registryPackages.find((p) => p.id === pkgId)
              return (
                <li
                  key={pkgId}
                  className="flex items-center justify-between gap-2 border border-edge bg-[#1a1b22] px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className="truncate text-white">{meta?.name || pkgId}</strong>
                      {meta && (
                        <span className="font-mono text-[10px] text-ice">v{meta.latest}</span>
                      )}
                    </div>
                    <div className="truncate font-mono text-[10px] text-muted">
                      {pkgId}
                      {meta?.author ? ` · by ${meta.author}` : ''}
                    </div>
                  </div>
                  {canEdit && onTogglePackage && (
                    <button
                      type="button"
                      className={`${button} min-h-7! shrink-0 px-2! text-[11px] hover:text-[#ffb5b8]`}
                      disabled={busyId === pkgId}
                      onClick={async () => {
                        setBusyId(pkgId)
                        try {
                          await onTogglePackage(pkgId, false)
                        } finally {
                          setBusyId('')
                        }
                      }}
                    >
                      Remove
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {canEdit && onTogglePackage && (
          <div className="grid gap-1.5 border-t border-edge pt-2">
            <label className="relative">
              <Icon
                name="search"
                size={13}
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                aria-label="Search world packages"
                className={`${field} w-full py-1.5! pl-7! text-xs`}
                placeholder="Search world packages (e.g. Villager News)..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {availableMatches.length > 0 ? (
              <ul className="grid max-h-36 gap-1 overflow-y-auto">
                {availableMatches.map((pkg) => (
                  <li
                    key={pkg.id}
                    className="flex items-center justify-between gap-2 border border-edge/70 bg-[#14151b] px-2 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-white">{pkg.name}</div>
                      <div className="truncate font-mono text-[10px] text-muted">
                        by {pkg.author} · v{pkg.latest}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`${primary} min-h-7! shrink-0 px-2.5! text-[11px]`}
                      disabled={busyId === pkg.id}
                      onClick={async () => {
                        setBusyId(pkg.id)
                        try {
                          await onTogglePackage(pkg.id, true)
                        } finally {
                          setBusyId('')
                        }
                      }}
                    >
                      + Add
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-muted">
                {normalizedQuery ? 'No matching world packages found.' : 'All available world packages are added.'}
              </p>
            )}
          </div>
        )}
      </section>

      <section className="recess grid gap-1.5 bg-slot p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold text-muted uppercase">
            <Icon name="terminal" size={13} className="text-ice" />
            Server Plugins &amp; Lua Files
          </h3>
          <span className="font-mono text-[11px] text-muted">{plugins.length}</span>
        </div>
        {loading ? (
          <p className="text-xs text-muted">Scanning installed files...</p>
        ) : plugins.length === 0 ? (
          <p className="text-xs text-muted">No server plugin JARs or Lua files detected yet.</p>
        ) : (
          <ul className="grid gap-1">
            {plugins.map((p) => (
              <li
                key={`${p.kind}-${p.filename}`}
                className="flex items-center justify-between gap-2 border border-edge bg-[#1a1b22] px-2 py-1 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-bold text-white">{p.name}</div>
                  <div className="truncate font-mono text-[10px] text-muted">{p.filename}</div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="border border-ice/40 bg-[#0d2533] px-1.5 py-0.5 font-mono text-[10px] font-bold text-ice">
                    {p.kind === 'lua_mod' ? 'LUA MOD' : 'PLUGIN'}
                  </span>
                  <span className="font-mono text-[10px] text-muted">{formatBytes(p.size_bytes)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
