import { useState } from 'react'
import { button, primary } from '../../lib/styles'
import type { GuestInvite, PartyIncomingInvite, PartyState } from '../../lib/types'
import { Avatar } from '../ui/Avatar'
import { Icon } from '../ui/Icon'

function formatName(name: string | null, uuid: string, migrated: boolean): string {
  const base = name || `${uuid.slice(0, 8)}...`
  return migrated ? base : `${base} (Old)`
}

export function Party({
  currentUserUuid,
  party,
  incomingInvites,
  incomingGuestInvites = [],
  onAcceptInvite,
  onDeclineInvite,
  onCancelInvite,
  onKickMember,
  onLeaveParty,
  onJoinGuestInvite,
  onDeclineGuestInvite,
  onOpenFriends,
}: {
  currentUserUuid: string
  party: PartyState | null
  incomingInvites: PartyIncomingInvite[]
  incomingGuestInvites?: GuestInvite[]
  onAcceptInvite: (partyId: string) => Promise<void>
  onDeclineInvite: (partyId: string) => Promise<void>
  onCancelInvite: (partyId: string, targetUuid: string) => Promise<void>
  onKickMember: (targetUuid: string, name: string) => Promise<void>
  onLeaveParty: () => Promise<void>
  onJoinGuestInvite?: (invite: GuestInvite) => void
  onDeclineGuestInvite?: (invite: GuestInvite) => void
  onOpenFriends: () => void
}) {
  const [busyKey, setBusyKey] = useState('')
  const isLeader = Boolean(party && party.leader_uuid === currentUserUuid)

  return (
    <div className="grid gap-3">
      {incomingGuestInvites.length > 0 && (
        <section aria-label="Incoming World Invites" className="grid gap-1.5">
          <h3 className="flex items-center gap-2 text-xs font-bold tracking-wide text-ice uppercase">
            <span className="size-2 bg-ice" />
            Incoming World Invites ({incomingGuestInvites.length})
          </h3>
          {incomingGuestInvites.map((inv) => (
            <div key={inv.invite_id} className="recess grid gap-2 bg-[#132635] p-2.5 text-sm">
              <div className="min-w-0 truncate">
                <strong className="text-white">{inv.host_username || 'Friend'}</strong>{' '}
                <span className="text-xs text-muted">→</span>{' '}
                <strong className="text-ice">{inv.world_name}</strong>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  className={`${primary} min-h-8! text-xs`}
                  disabled={busyKey === `gjoin-${inv.invite_id}`}
                  onClick={() => onJoinGuestInvite?.(inv)}
                >
                  Join World
                </button>
                <button
                  className={`${button} min-h-8! text-xs`}
                  disabled={busyKey === `gdec-${inv.invite_id}`}
                  onClick={async () => {
                    setBusyKey(`gdec-${inv.invite_id}`)
                    try {
                      await onDeclineGuestInvite?.(inv)
                    } finally {
                      setBusyKey('')
                    }
                  }}
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {incomingInvites.length > 0 && (
        <section aria-label="Incoming Party Invites" className="grid gap-1.5">
          <h3 className="flex items-center gap-2 text-xs font-bold tracking-wide text-gold uppercase">
            <span className="size-2 bg-gold" />
            Incoming Invites ({incomingInvites.length})
          </h3>
          {incomingInvites.map((inv) => {
            const label = formatName(inv.leader_username, inv.leader_uuid, inv.leader_migrated)
            return (
              <div key={inv.party_id} className="recess grid gap-2 bg-[#1e1c14] p-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 truncate">
                    <strong className="text-white">{label}</strong>{' '}
                    <span className="text-xs text-muted">invited you</span>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-muted">
                    {inv.member_count}/{inv.max_members}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    className={`${primary} min-h-8! text-xs`}
                    disabled={busyKey === `acc-${inv.party_id}`}
                    onClick={async () => {
                      setBusyKey(`acc-${inv.party_id}`)
                      try {
                        await onAcceptInvite(inv.party_id)
                      } finally {
                        setBusyKey('')
                      }
                    }}
                  >
                    Join Party
                  </button>
                  <button
                    className={`${button} min-h-8! text-xs`}
                    disabled={busyKey === `dec-${inv.party_id}`}
                    onClick={async () => {
                      setBusyKey(`dec-${inv.party_id}`)
                      try {
                        await onDeclineInvite(inv.party_id)
                      } finally {
                        setBusyKey('')
                      }
                    }}
                  >
                    Decline
                  </button>
                </div>
              </div>
            )
          })}
        </section>
      )}

      {party ? (
        <>
          <section aria-label="Party Members" className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-bold tracking-wide text-ice uppercase">
                <span className="size-2 bg-online" />
                Members
              </h3>
              <span className="font-mono text-xs text-muted">
                {party.members.length}/{party.max_members}
              </span>
            </div>
            <ul className="grid gap-1.5">
              {party.members.map((m, idx) => {
                const displayName = formatName(m.username, m.fpixel_uuid, m.migrated)
                return (
                  <li
                    key={m.fpixel_uuid}
                    className="flex items-center justify-between gap-2 border border-edge bg-slot p-2 text-sm"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <Avatar index={idx} size={24} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-bold text-white" title={m.fpixel_uuid}>
                            {displayName}
                          </span>
                          {m.is_leader && (
                            <span className="shrink-0 text-gold" title="Party leader" aria-label="Party leader">
                              ◆
                            </span>
                          )}
                          {m.rank_id && (
                            <span className="shrink-0 border border-[#72532b] bg-[#322719] px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold">
                              {m.rank_id.toUpperCase()}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {isLeader && m.fpixel_uuid !== currentUserUuid && (
                      <button
                        className={`${button} min-h-8! shrink-0 px-2! text-xs hover:text-[#ffb5b8]`}
                        disabled={busyKey === `kick-${m.fpixel_uuid}`}
                        onClick={async () => {
                          setBusyKey(`kick-${m.fpixel_uuid}`)
                          try {
                            await onKickMember(m.fpixel_uuid, displayName)
                          } finally {
                            setBusyKey('')
                          }
                        }}
                      >
                        Kick
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>

          {party.pending_invites.length > 0 && (
            <section aria-label="Pending Party Invites" className="grid gap-1.5">
              <h3 className="text-xs font-bold tracking-wide text-muted uppercase">
                Pending Invites ({party.pending_invites.length})
              </h3>
              <ul className="grid gap-1.5">
                {party.pending_invites.map((inv) => {
                  const displayName = formatName(inv.username, inv.fpixel_uuid, inv.migrated)
                  return (
                    <li
                      key={inv.fpixel_uuid}
                      className="flex items-center justify-between gap-2 border border-edge bg-slot p-2 text-xs"
                    >
                      <span className="min-w-0 truncate text-[#d5d8df]">{displayName}</span>
                      {isLeader && (
                        <button
                          className={`${button} min-h-7! shrink-0 px-2! text-[11px]`}
                          disabled={busyKey === `can-${inv.fpixel_uuid}`}
                          onClick={async () => {
                            setBusyKey(`can-${inv.fpixel_uuid}`)
                            try {
                              await onCancelInvite(party.party_id, inv.fpixel_uuid)
                            } finally {
                              setBusyKey('')
                            }
                          }}
                        >
                          Cancel
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <div className="flex flex-wrap gap-2 border-t border-[#303039] pt-2">
            <button className={`${primary} min-h-9! flex-1 text-xs`} onClick={onOpenFriends}>
              <Icon name="plus" size={13} /> Invite Friend
            </button>
            <button
              className={`${button} min-h-9! shrink-0 px-3! text-xs hover:text-[#ffb5b8]`}
              disabled={busyKey === 'leave'}
              onClick={async () => {
                setBusyKey('leave')
                try {
                  await onLeaveParty()
                } finally {
                  setBusyKey('')
                }
              }}
            >
              {isLeader && party.members.length === 1 ? 'Disband Party' : 'Leave Party'}
            </button>
          </div>
        </>
      ) : (
        incomingInvites.length === 0 && (
          <div className="recess grid gap-2 bg-slot p-3 text-center text-sm text-muted">
            <p>No active party.</p>
            <button className={`${primary} min-h-9! w-full text-xs`} onClick={onOpenFriends}>
              <Icon name="plus" size={13} /> Invite Friend
            </button>
          </div>
        )
      )}
    </div>
  )
}
