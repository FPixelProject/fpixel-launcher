import { offlineFriends, onlineFriends } from '../../lib/data'
import { button, field, primary } from '../../lib/styles'
import type { Recent } from '../../lib/types'
import { Avatar } from '../ui/Avatar'
import { Icon } from '../ui/Icon'

export function Friends({
  added,
  add,
  invited,
  invite,
  play,
}: {
  added: string[]
  add: (n: string) => void
  invited: string[]
  invite: (n: string) => void
  play: (r: Recent) => void
}) {
  return (
    <>
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          const name = String(new FormData(form).get('friend')).trim()
          if (name) {
            add(name)
            form.reset()
          }
        }}
      >
        <input
          className={`${field} flex-1`}
          aria-label="Friend username"
          name="friend"
          placeholder="Player username"
          maxLength={24}
          required
        />
        <button className={primary}>
          <Icon name="plus" size={14} />
          Add Friend
        </button>
      </form>

      <h3 className="mb-2 flex items-center gap-2 font-bold">
        <span className="size-2 bg-online" />
        Online Friends <span className="font-mono text-xs text-muted">{onlineFriends.length}</span>
      </h3>
      <div className="grid gap-2">
        {onlineFriends.map((f, i) => (
          <div className="recess bg-slot p-2" key={f.name}>
            <div className="mb-2 flex items-center gap-2">
              <Avatar index={i + 1} />
              <div>
                <strong>{f.name}</strong>
                <p className="text-sm text-muted">{f.activity}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button className={button} onClick={() => play({ name: f.game, art: f.art, mode: f.mode, time: Date.now() })}>
                <Icon name="play" size={14} className="text-ice" />
                Join
              </button>
              <button className={button} disabled={invited.includes(f.name)} onClick={() => invite(f.name)}>
                {invited.includes(f.name) ? 'Invite staged' : 'Invite to Party'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <h3 className="mt-4 mb-2 font-bold">
        Offline Friends <span className="font-mono text-xs text-muted">{offlineFriends.length + added.length}</span>
      </h3>
      <ul className="grid gap-1">
        {[...offlineFriends, ...added].map((n, i) => (
          <li key={n} className="flex items-center gap-2 border border-edge bg-slot p-2 text-sm">
            <Avatar index={i + 1} size={24} />
            <span className="flex-1">{n}</span>
            <span className="text-muted">Offline</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">
        Friends you add are stored in this browser. Presence, joins, and invites are simulated.
      </p>
    </>
  )
}
