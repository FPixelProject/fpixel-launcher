import { useEffect, useState } from 'react'
import { platformApi } from '../../lib/config'
import type { WorldPluginEntry } from '../../lib/types'
import { Icon } from '../ui/Icon'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function WorldPluginsList({
  worldId,
  accessToken,
}: {
  worldId?: string
  accessToken?: string
}) {
  const [plugins, setPlugins] = useState<WorldPluginEntry[]>([])
  const [loading, setLoading] = useState(false)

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

  return (
    <section className="recess grid gap-2 bg-slot p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
          <Icon name="box" size={15} className="text-ice" />
          Installed Plugins &amp; Mods
        </h3>
        <span className="font-mono text-xs text-muted">{plugins.length}</span>
      </div>
      {loading ? (
        <p className="text-xs text-muted">Scanning installed plugins...</p>
      ) : plugins.length === 0 ? (
        <p className="text-xs text-muted">No plugins or Lua mods installed in this world yet.</p>
      ) : (
        <ul className="grid gap-1.5">
          {plugins.map((p) => (
            <li
              key={`${p.kind}-${p.filename}`}
              className="flex items-center justify-between gap-2 border border-edge bg-[#1a1b22] px-2.5 py-1.5 text-xs"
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
  )
}
