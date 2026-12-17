import { useState } from 'react'
import { defaultRules, sleepText } from '../../lib/data'
import { button, field, meta, panel, primary } from '../../lib/styles'
import type { Notify, World, WorldRules } from '../../lib/types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import { SceneArt } from '../ui/SceneArt'

function WorldSettings({ world, save }: { world: World; save: (r: WorldRules) => void }) {
  const [draft, setDraft] = useState(
    world.rules || { ...defaultRules, gamemode: world.type === 'Creative Flat' ? 'Creative' : 'Survival' },
  )
  return (
    <form
      className="recess grid gap-2 bg-slot p-3"
      onSubmit={(e) => {
        e.preventDefault()
        save(draft)
      }}
    >
      <h3 className="font-bold">Gamerules &amp; World Settings</h3>
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            { key: 'gamemode', name: 'Gamemode', values: ['Survival', 'Creative', 'Adventure', 'Spectator'] },
            { key: 'difficulty', name: 'Difficulty', values: ['Peaceful', 'Easy', 'Normal', 'Hard'] },
            { key: 'sleep', name: 'Auto-Sleep Timeout', values: ['5m', '15m', '30m', 'Never'] },
          ] as const
        ).map((f) => (
          <label key={f.key} className={`grid gap-1 text-sm ${f.key === 'sleep' ? 'col-span-2' : ''}`}>
            {f.name}
            <select
              className={field}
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
          <label key={f.key} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              role="switch"
              className="size-4 accent-ice"
              checked={draft[f.key]}
              onChange={(e) => setDraft({ ...draft, [f.key]: e.target.checked })}
            />
            {f.name}
          </label>
        ))}
      </div>
      <button className={primary}>Save World Settings</button>
    </form>
  )
}

export function Worlds({
  worlds,
  setWorlds,
  notify,
}: {
  worlds: World[]
  setWorlds: (v: World[]) => void
  notify: Notify
}) {
  const [create, setCreate] = useState(false)
  const [detail, setDetail] = useState('')
  const current = worlds.find((w) => w.name === detail)

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <span className={meta}>{worlds.length} private worlds / Session preview</span>
        <button className={primary} onClick={() => setCreate(true)}>
          <Icon name="plus" /> Create Cloud World
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {worlds.map((w) => (
          <article key={w.name} className={panel}>
            <SceneArt index={w.art} className="h-[clamp(92px,21dvh,170px)]" />
            <div className="p-3">
              <div
                className={`mb-1 font-mono text-xs font-bold ${
                  w.status === 'ACTIVE' ? 'text-online' : w.status === 'SAVING' ? 'text-gold' : 'text-ice'
                }`}
              >
                {w.status} • {w.info}
              </div>
              <h2 className="text-xl font-bold">{w.name}</h2>
              <p className="mt-1 text-sm text-muted">
                {w.type} template · {w.size} MB
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {['Owner', 'Builder', 'Visitor'].map((r) => (
                  <span
                    key={r}
                    className={`border border-edge bg-slot px-2 py-1 font-mono text-xs ${
                      r === 'Owner' ? 'text-gold' : 'text-muted'
                    }`}
                  >
                    {r}
                  </span>
                ))}
              </div>
              <button className={`${button} mt-2 w-full`} onClick={() => setDetail(w.name)}>
                Manage World <Icon name="right" size={15} />
              </button>
            </div>
          </article>
        ))}
      </div>

      {create && (
        <Modal title="Create Cloud World" close={() => setCreate(false)}>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              const name = String(data.get('world')).trim()
              const type = String(data.get('type'))
              if (!name) return
              if (worlds.some((w) => w.name.toLowerCase() === name.toLowerCase())) {
                notify('A world with that name already exists')
                return
              }
              setWorlds([
                ...worlds,
                {
                  name,
                  type,
                  status: 'SLEEPING',
                  info: 'Auto-sleep 5m',
                  size: 0,
                  art: type === 'Survival' ? 5 : type === 'Void Arena' ? 2 : 4,
                },
              ])
              setCreate(false)
              notify(`${name} created for this session`)
            }}
          >
            <label className="grid gap-2">
              World name
              <input name="world" className={field} required maxLength={32} />
            </label>
            <label className="grid gap-2">
              Template
              <select className={field} name="type">
                {['Survival', 'Void Arena', 'Creative Flat'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <button className={primary}>Create World</button>
          </form>
        </Modal>
      )}

      {current && (
        <Modal title={current.name} close={() => setDetail('')} wide>
          <div className="grid gap-3 sm:grid-cols-[.75fr_1.5fr]">
            <section className="recess bg-slot p-3">
              <h3 className="font-bold">Member Roles</h3>
              <p className="mt-1 text-sm text-muted">
                {current.type} · {current.size} MB · {current.status}
              </p>
              <dl className="my-3 grid grid-cols-[1fr_auto] gap-2 text-sm">
                <dt>Jay_V0</dt>
                <dd className="text-gold">Owner</dd>
                <dt>VoidBuilder</dt>
                <dd>Builder</dd>
                <dt>PixelRift</dt>
                <dd>Visitor</dd>
              </dl>
              <button
                className={`${button} w-full`}
                onClick={() => {
                  const active = current.status === 'ACTIVE'
                  setWorlds(
                    worlds.map((w) =>
                      w.name === detail
                        ? {
                            ...w,
                            status: active ? 'SLEEPING' : 'ACTIVE',
                            info: active ? sleepText(w.rules?.sleep || '5m') : '1/8 players',
                          }
                        : w,
                    ),
                  )
                  notify(active ? 'World put to sleep' : 'World started in preview')
                }}
              >
                {current.status === 'ACTIVE' ? 'Put World to Sleep' : 'Start World'}
              </button>
            </section>
            <WorldSettings
              world={current}
              save={(rules) => {
                setWorlds(
                  worlds.map((w) =>
                    w.name === detail
                      ? { ...w, rules, info: w.status === 'SLEEPING' ? sleepText(rules.sleep) : w.info }
                      : w,
                  ),
                )
                setDetail('')
                notify(`Settings saved for ${current.name}`)
              }}
            />
          </div>
        </Modal>
      )}
    </>
  )
}
