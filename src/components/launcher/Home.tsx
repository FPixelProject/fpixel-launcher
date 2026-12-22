import { appConfig } from '../../lib/config'
import { games, playModes, timeAgo } from '../../lib/data'
import { button, panel, primary } from '../../lib/styles'
import type { GuestInvite, PartyIncomingInvite, PartyState, PlayMode, Recent } from '../../lib/types'
import { Avatar } from '../ui/Avatar'
import { Icon } from '../ui/Icon'
import { SceneArt } from '../ui/SceneArt'

export function Home({
  recent,
  party = null,
  incomingPartyInvites = [],
  singleplayerCount,
  worldCount,
  incomingGuestInvites = [],
  launchingWorldName,
  openFriends,
  openParty,
  choose,
  play,
  onJoinGuestInvite,
  onDeclineGuestInvite,
}: {
  recent: Recent[]
  party?: PartyState | null
  incomingPartyInvites?: PartyIncomingInvite[]
  singleplayerCount: number
  worldCount: number
  incomingGuestInvites?: GuestInvite[]
  launchingWorldName?: string
  openFriends: () => void
  openParty?: () => void
  choose: (mode: PlayMode) => void
  play: (entry: Recent) => void
  onJoinGuestInvite?: (invite: GuestInvite) => void
  onDeclineGuestInvite?: (invite: GuestInvite) => void
}) {
  return (
    <div className="grid gap-2.5">
      <section className={`${panel} relative isolate flex h-[clamp(120px,20dvh,188px)] items-center overflow-hidden bg-[#10202a]`}>
        <img
          alt=""
          src="/fpixel/portal.webp"
          className="absolute inset-0 -z-20 h-full w-full object-cover object-[center_49%]"
          onError={(e) => {
            e.currentTarget.hidden = true
          }}
        />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#0b121b_0%,#0b121bea_16%,#0d1520aa_42%,#10162018_77%),linear-gradient(0deg,#0a121f9c,transparent_42%)]" />
        <div className="pointer-events-none absolute inset-3 border border-white/15 before:absolute before:-top-px before:-left-px before:size-3 before:border-t-2 before:border-l-2 before:border-ice after:absolute after:-right-px after:-bottom-px after:size-3 after:border-r-2 after:border-b-2 after:border-ice" />
        <div className="w-full px-6 sm:px-9">
          <span className="inline-flex items-center gap-2 border border-ice/40 bg-[#0d2533] px-2.5 py-1 font-mono text-xs font-bold tracking-[.16em] text-ice">
            <Icon name="terminal" size={14} /> {appConfig.buildLabel}
          </span>
          <h2 className="mt-1 text-[clamp(2.4rem,5vw,4.5rem)] leading-none font-bold tracking-[-.08em] text-white">
            FPixel <span className="text-ice">v3</span>
          </h2>
          <p className="mt-1 text-sm text-[#dde6f0]">Build your world. Play together across platforms.</p>
        </div>
        <div className="absolute right-7 bottom-6 hidden items-center gap-2 bg-[#101923dd] px-2.5 py-1 font-mono text-xs tracking-wider text-[#d9efff] sm:flex">
          <span className="size-1.5 bg-ice" /> THE STAGING GATEWAY
        </div>
      </section>

      <div className="grid gap-2 sm:grid-cols-3">
        {playModes.map((m, i) => (
          <div
            key={m.name}
            className={`${panel} relative isolate flex min-w-0 flex-col justify-between gap-2 overflow-hidden p-4 [@media(max-height:800px)]:p-2.5`}
          >
            <SceneArt index={[5, 4, 0][i]} className="absolute inset-y-0 right-0 -z-20 w-3/5" />
            <span className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#232328_22%,#232328df_55%,#181b239e)]" />
            <div className="flex items-center justify-between gap-1.5">
              <span className="recess grid size-8 shrink-0 place-items-center bg-slot" style={{ color: m.tone }}>
                <Icon name={m.icon} size={17} />
              </span>
              <span
                className="border border-edge bg-[#181a21] px-1.5 py-0.5 font-mono text-xs font-semibold whitespace-nowrap"
                style={{ color: m.tone }}
              >
                {['', `${worldCount} ${worldCount === 1 ? 'World' : 'Worlds'}`, `${games.length} Modes`][i] ||
                  `${singleplayerCount} ${singleplayerCount === 1 ? 'World' : 'Worlds'}`}
              </span>
            </div>
            <div>
              <h3 className="text-lg leading-tight font-bold">{m.name}</h3>
              <p className="text-sm leading-tight text-[#d5d8df]">{m.detail}</p>
            </div>
            <button className={`${primary} w-full text-sm`} aria-label={`Play ${m.name}`} onClick={() => choose(m.name)}>
              <Icon name="play" size={13} className="fill-current" /> Play
            </button>
          </div>
        ))}
      </div>

      {incomingGuestInvites.length > 0 && (
        <section aria-label="Guest Tunnel Invites" className="grid gap-1.5">
          {incomingGuestInvites.map((inv) => (
            <div
              key={inv.invite_id}
              className="bevel flex flex-wrap items-center justify-between gap-2 bg-[#162d3d] px-3 py-2 text-sm"
            >
              <div className="min-w-0 flex-1">
                <span className="mr-2 border border-ice/50 bg-[#0d2533] px-1.5 py-0.5 font-mono text-[10px] font-bold text-ice">
                  1× GUEST TUNNEL
                </span>
                <strong className="text-white">{inv.host_username || 'A friend'}</strong>{' '}
                <span className="text-[#cde6f5]">invited you to</span>{' '}
                <strong className="text-white">{inv.world_name}</strong>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  className={`${primary} min-h-9 px-3 text-xs`}
                  disabled={launchingWorldName === inv.world_name}
                  onClick={() => onJoinGuestInvite?.(inv)}
                >
                  {launchingWorldName === inv.world_name ? 'Tunneling...' : 'Join via Tunnel'}
                </button>
                <button
                  className={`${button} min-h-9 px-2.5 text-xs`}
                  onClick={() => onDeclineGuestInvite?.(inv)}
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      <section aria-label="Recently Played">
        <h2 className="mb-1 flex items-center gap-2 font-bold">
          <Icon name="rotate" size={16} className="text-ice" /> Recently Played
        </h2>
        {recent.length > 0 ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {recent.map((r) => (
              <div key={`${r.mode}-${r.name}`} className={`${panel} flex min-w-0 items-center gap-2 px-2`}>
                <SceneArt index={r.art} className="hidden size-8 shrink-0 lg:block" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold" title={r.name}>
                    {r.name}
                  </div>
                  <div className="truncate text-sm text-muted">
                    {r.mode} · {timeAgo(r.time)}
                  </div>
                </div>
                <button
                  className={`${button} border-transparent! bg-transparent! px-1! text-ice`}
                  aria-label={`${r.mode === 'Minigames' ? 'Join' : 'Play'} ${r.name}`}
                  disabled={launchingWorldName === r.name}
                  onClick={() => play(r)}
                >
                  {launchingWorldName === r.name
                    ? 'Launching...'
                    : r.mode === 'Minigames'
                      ? 'Join'
                      : 'Play'}
                  <Icon name="right" size={12} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className={`${panel} px-3 py-2.5 text-sm text-muted`}>
            No recently played sessions yet.
          </div>
        )}
      </section>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_245px] xl:grid-cols-[minmax(0,1fr)_284px]">
        <section>
          <div className="mb-1 flex items-center justify-between gap-1">
            <h2 className="flex items-center gap-2 font-bold">
              <Icon name="bolt" size={16} className="text-ice" /> Quick Join
            </h2>
            <span className="text-sm text-muted">{games.length} modes</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            {games.map((g, i) => (
              <button
                key={g.name}
                onClick={() => play({ name: g.name, mode: 'Minigames', art: i, time: Date.now() })}
                className={`${panel} group min-w-0 text-left hover:border-ice`}
              >
                <div className="relative">
                  <SceneArt index={i} className="h-[clamp(36px,8.5dvh,100px)]" />
                  <span
                    className="absolute bottom-0 left-0 hidden bg-[#14141bed] px-1.5 py-0.5 font-mono text-xs font-semibold min-[1180px]:inline"
                    style={{ color: g.color }}
                  >
                    {g.tag}
                  </span>
                </div>
                <div className="px-1.5 py-1.5">
                  <div className="flex items-center justify-between gap-0.5">
                    <span className="text-sm leading-tight font-bold break-words [overflow-wrap:anywhere]">
                      {g.name}
                    </span>
                    <Icon name="upRight" size={12} className="hidden text-muted group-hover:text-ice xl:block" />
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 font-mono text-xs text-muted">
                    Queue ready
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        <section>
          <div className="mb-1 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-bold">
              <Icon name="people" size={16} className="text-ice" /> Party
            </h2>
            <span className="text-sm text-muted">
              {party ? `${party.members.length}/${party.max_members}` : '0/8'}
              {party && party.pending_invites.length > 0 && ` · ${party.pending_invites.length} pending`}
              {!party && incomingPartyInvites.length > 0 && ` · ${incomingPartyInvites.length} invite`}
            </span>
          </div>
          <div className={`${panel} px-2`}>
            {party ? (
              <>
                {party.members.map((m, i) => (
                  <div key={m.fpixel_uuid} className="flex items-center gap-2 border-b border-[#38383f] py-[3px]">
                    <Avatar index={i} size={23} />
                    <div className="min-w-0 flex-1 truncate text-sm font-bold">
                      {m.username || `${m.fpixel_uuid.slice(0, 8)}...`}
                      {!m.migrated && ' (Old)'}
                      {m.is_leader && (
                        <span className="ml-1.5 text-gold" aria-label="Party leader">
                          ◆
                        </span>
                      )}
                    </div>
                    {m.rank_id && (
                      <span className="border border-[#43434e] bg-slot px-1.5 py-0.5 font-mono text-[10px] text-gold">
                        {m.rank_id.toUpperCase()}
                      </span>
                    )}
                  </div>
                ))}
                <button
                  className={`${button} w-full border-transparent! bg-transparent!`}
                  onClick={openParty || openFriends}
                >
                  <Icon name="people" size={16} className="text-ice" /> Open Party Menu
                </button>
              </>
            ) : incomingPartyInvites.length > 0 ? (
              <div className="py-2 text-center">
                <p className="mb-1.5 text-xs text-gold">
                  {incomingPartyInvites.length} incoming party invite{incomingPartyInvites.length === 1 ? '' : 's'}
                </p>
                <button className={`${primary} min-h-9! w-full text-xs`} onClick={openParty || openFriends}>
                  View Party Invite
                </button>
              </div>
            ) : (
              <div className="py-2 text-center">
                <div className="mb-1.5 flex items-center justify-center gap-2 text-sm text-muted">
                  <Avatar index={0} size={20} />
                  <span>No active party</span>
                </div>
                <button className={`${button} w-full border-transparent! bg-transparent!`} onClick={openFriends}>
                  <Icon name="plus" size={16} className="text-ice" /> Invite Friend
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
