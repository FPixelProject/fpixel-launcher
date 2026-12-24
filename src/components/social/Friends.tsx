import { useCallback, useEffect, useRef, useState } from 'react'
import { platformApi } from '../../lib/config'
import { button, field, primary } from '../../lib/styles'
import type {
  FriendEntry,
  GuestInvite,
  Notify,
  PartyIncomingInvite,
  PartyState,
  World,
} from '../../lib/types'
import { Avatar } from '../ui/Avatar'
import { Icon } from '../ui/Icon'

function formatPlayerName(entry: FriendEntry): string {
  const base = entry.username || `${entry.fpixel_uuid.slice(0, 8)}...`
  return entry.migrated ? base : `${base} (Old)`
}

function PresenceLine({ entry }: { entry: FriendEntry }) {
  const presence = entry.presence
  if (presence?.online && presence.status === 'in_game') {
    const label = presence.activity_label || 'In Game'
    return (
      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-ice">
        <span className="size-1.5 shrink-0 bg-online" />
        <span className="truncate">Playing {label}</span>
      </div>
    )
  }
  if (presence?.online) {
    return (
      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#9bd6bd]">
        <span className="size-1.5 shrink-0 bg-online" />
        <span className="truncate">Online · In Launcher</span>
      </div>
    )
  }
  return (
    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
      <span className="size-1.5 shrink-0 bg-[#525663]" />
      <span>Offline</span>
    </div>
  )
}

function PlayerBadge({ entry, showPresence = false }: { entry: FriendEntry; showPresence?: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <Avatar index={0} size={28} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-bold text-white" title={entry.fpixel_uuid}>
            {formatPlayerName(entry)}
          </span>
          {entry.rank_id && (
            <span className="shrink-0 border border-[#72532b] bg-[#322719] px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold">
              {entry.rank_id.toUpperCase()}
            </span>
          )}
        </div>
        {showPresence && <PresenceLine entry={entry} />}
      </div>
    </div>
  )
}

export function Friends({
  accessToken,
  notify,
  onCountsChange,
  party = null,
  incomingPartyInvites = [],
  activeWorld = null,
  guestInvites,
  onInviteGuest,
  onInviteToParty,
  onAcceptPartyInvite,
  onDeclinePartyInvite,
  onJoinGuestInvite,
  onRevokeGuestInvite,
}: {
  accessToken?: string
  notify: Notify
  onCountsChange?: (counts: { friends: number; incoming: number }) => void
  party?: PartyState | null
  incomingPartyInvites?: PartyIncomingInvite[]
  activeWorld?: World | null
  guestInvites?: { incoming: GuestInvite[]; outgoing: GuestInvite[] }
  onInviteGuest?: (worldId: string, friendUuid: string, friendName: string) => Promise<void>
  onInviteToParty?: (friendUuid: string, friendName: string) => Promise<void>
  onAcceptPartyInvite?: (partyId: string) => Promise<void>
  onDeclinePartyInvite?: (partyId: string) => Promise<void>
  onJoinGuestInvite?: (invite: GuestInvite) => void
  onRevokeGuestInvite?: (invite: GuestInvite) => Promise<void>
}) {
  const [friends, setFriends] = useState<FriendEntry[]>([])
  const [incoming, setIncoming] = useState<FriendEntry[]>([])
  const [outgoing, setOutgoing] = useState<FriendEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [statusBanner, setStatusBanner] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const bannerTimerRef = useRef<number | undefined>(undefined)

  const isLiveToken = Boolean(accessToken && accessToken !== 'dev-offline-preview-token')
  const notifyRef = useRef(notify)
  const onCountsChangeRef = useRef(onCountsChange)
  notifyRef.current = notify
  onCountsChangeRef.current = onCountsChange

  const showFeedback = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    setStatusBanner({ kind, text })
    if (bannerTimerRef.current !== undefined) {
      window.clearTimeout(bannerTimerRef.current)
    }
    bannerTimerRef.current = window.setTimeout(() => {
      setStatusBanner(null)
    }, 4500)
    notifyRef.current(text)
  }, [])

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current !== undefined) {
        window.clearTimeout(bannerTimerRef.current)
      }
    }
  }, [])

  const refresh = useCallback(
    async (silent = false) => {
      if (!isLiveToken || !accessToken) {
        setFriends([])
        setIncoming([])
        setOutgoing([])
        onCountsChangeRef.current?.({ friends: 0, incoming: 0 })
        setLoading(false)
        return
      }
      if (!silent) setLoading(true)
      try {
        const data = await platformApi.getFriends(accessToken)
        setFriends(data.friends)
        setIncoming(data.incoming)
        setOutgoing(data.outgoing)
        onCountsChangeRef.current?.({ friends: data.friends.length, incoming: data.incoming.length })
      } catch (err) {
        if (!silent) {
          showFeedback(
            err instanceof Error ? err.message : 'Failed to load friends list.',
            'error',
          )
        }
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [accessToken, isLiveToken, showFeedback],
  )

  useEffect(() => {
    void refresh(false)
    if (!isLiveToken) return
    const timer = window.setInterval(() => {
      void refresh(true)
    }, 5000)
    return () => window.clearInterval(timer)
  }, [refresh, isLiveToken])

  async function handleAccept(entry: FriendEntry) {
    if (!accessToken) return
    setBusyId(entry.id)
    try {
      await platformApi.acceptFriendRequest(accessToken, entry.id)
      showFeedback(`Accepted friend request from ${formatPlayerName(entry)}`)
      await refresh(true)
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Failed to accept request.', 'error')
    } finally {
      setBusyId('')
    }
  }

  async function handleDecline(entry: FriendEntry, isCancel: boolean) {
    if (!accessToken) return
    setBusyId(entry.id)
    try {
      await platformApi.declineFriendRequest(accessToken, entry.id)
      showFeedback(
        isCancel
          ? `Cancelled request to ${formatPlayerName(entry)}`
          : `Declined request from ${formatPlayerName(entry)}`,
      )
      await refresh(true)
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Failed to update request.', 'error')
    } finally {
      setBusyId('')
    }
  }

  async function handleRemove(entry: FriendEntry) {
    if (!accessToken) return
    setBusyId(entry.fpixel_uuid)
    try {
      await platformApi.removeFriend(accessToken, entry.fpixel_uuid)
      showFeedback(`Removed ${formatPlayerName(entry)} from friends`)
      await refresh(true)
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Failed to remove friend.', 'error')
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="grid gap-4">
      {statusBanner && (
        <div
          role="status"
          className={`border px-3 py-2 text-xs font-semibold ${
            statusBanner.kind === 'error'
              ? 'border-[#9e4d54] bg-[#3b1d24] text-[#ffc4c7]'
              : 'border-[#38627a] bg-[#132635] text-ice'
          }`}
        >
          {statusBanner.text}
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!isLiveToken || !accessToken || submitting) return
          const form = e.currentTarget
          const identifier = String(new FormData(form).get('friend') || '').trim()
          if (!identifier) return
          setSubmitting(true)
          try {
            const res = await platformApi.sendFriendRequest(accessToken, identifier)
            form.reset()
            if (res.accepted) {
              showFeedback(`You are now friends with ${formatPlayerName(res.request)}`)
            } else {
              showFeedback(`Friend request sent to ${formatPlayerName(res.request)}`)
            }
            await refresh(true)
          } catch (err) {
            showFeedback(
              err instanceof Error ? err.message : 'Could not send friend request.',
              'error',
            )
          } finally {
            setSubmitting(false)
          }
        }}
      >
        <input
          className={`${field} flex-1`}
          aria-label="Friend username or UUID"
          name="friend"
          placeholder="Username or FPixel UUID"
          maxLength={40}
          disabled={!isLiveToken || submitting}
          required
        />
        <button className={primary} disabled={!isLiveToken || submitting}>
          <Icon name="plus" size={14} />
          {submitting ? 'Sending...' : 'Send Request'}
        </button>
      </form>

      {!isLiveToken ? (
        <p className="recess bg-slot p-3 text-sm text-muted">
          Sign in with a live platform-core connection to manage friends and requests.
        </p>
      ) : loading && friends.length === 0 && incoming.length === 0 && outgoing.length === 0 ? (
        <p className="recess bg-slot p-3 text-sm text-muted">Loading friends...</p>
      ) : (
        <>
          <section aria-label="Incoming Requests">
            <h3 className="mb-2 flex items-center gap-2 font-bold">
              <span className={`size-2 ${incoming.length > 0 ? 'bg-gold' : 'bg-muted'}`} />
              Incoming Requests <span className="font-mono text-xs text-muted">{incoming.length}</span>
            </h3>
            {incoming.length > 0 ? (
              <ul className="grid gap-1.5">
                {incoming.map((entry) => (
                  <li key={entry.id} className="recess grid gap-2 bg-slot p-2.5">
                    <PlayerBadge entry={entry} />
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        className={`${primary} min-h-9 text-xs`}
                        disabled={busyId === entry.id}
                        onClick={() => void handleAccept(entry)}
                      >
                        Accept
                      </button>
                      <button
                        className={`${button} min-h-9 text-xs`}
                        disabled={busyId === entry.id}
                        onClick={() => void handleDecline(entry, false)}
                      >
                        Decline
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="recess bg-slot p-3 text-sm text-muted">No incoming requests.</p>
            )}
          </section>

          <section aria-label="Friends">
            <h3 className="mb-2 flex items-center gap-2 font-bold">
              <span className={`size-2 ${friends.length > 0 ? 'bg-online' : 'bg-muted'}`} />
              Friends <span className="font-mono text-xs text-muted">{friends.length}</span>
            </h3>
            {friends.length > 0 ? (
              <ul className="grid gap-1.5">
                {friends.map((entry) => {
                  const isOnline = Boolean(entry.presence?.online)
                  const inParty = Boolean(
                    party?.members.some((m) => m.fpixel_uuid === entry.fpixel_uuid),
                  )
                  const partyInvitePending = Boolean(
                    party?.pending_invites.some((inv) => inv.fpixel_uuid === entry.fpixel_uuid),
                  )
                  const activeWorldId = activeWorld?.worldId || ''
                  const worldInvitePending = Boolean(
                    activeWorldId &&
                      guestInvites?.outgoing.some(
                        (inv) =>
                          inv.world_id === activeWorldId &&
                          inv.guest_fpixel_uuid === entry.fpixel_uuid &&
                          inv.status === 'pending',
                      ),
                  )
                  const incomingWorldInvite = guestInvites?.incoming.find(
                    (inv) => inv.host_fpixel_uuid === entry.fpixel_uuid && inv.status === 'pending',
                  )
                  const incomingPartyInvite = incomingPartyInvites.find(
                    (inv) => inv.leader_uuid === entry.fpixel_uuid,
                  )
                  return (
                    <li
                      key={entry.fpixel_uuid}
                      className="grid gap-2 border border-edge bg-slot p-2.5 text-sm"
                    >
                      <PlayerBadge entry={entry} showPresence />
                      {incomingWorldInvite && (
                        <div className="recess flex flex-wrap items-center justify-between gap-2 bg-[#132635] px-2.5 py-2 text-xs">
                          <span className="min-w-0 truncate text-white">
                            Invited you to <strong className="text-ice">{incomingWorldInvite.world_name}</strong>
                          </span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              className={`${primary} min-h-8! px-3! text-xs`}
                              onClick={() => onJoinGuestInvite?.(incomingWorldInvite)}
                            >
                              Join
                            </button>
                            <button
                              type="button"
                              className={`${button} min-h-8! px-2! text-xs`}
                              onClick={async () => {
                                try {
                                  await onRevokeGuestInvite?.(incomingWorldInvite)
                                  showFeedback(`Declined world invite for ${incomingWorldInvite.world_name}.`)
                                } catch (err) {
                                  showFeedback(
                                    err instanceof Error ? err.message : 'Failed to decline world invite.',
                                    'error',
                                  )
                                }
                              }}
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {incomingPartyInvite && onAcceptPartyInvite ? (
                          <>
                            <button
                              type="button"
                              className={`${primary} min-h-8! px-2.5! text-xs`}
                              disabled={busyId === `pacc-${incomingPartyInvite.party_id}`}
                              onClick={async () => {
                                setBusyId(`pacc-${incomingPartyInvite.party_id}`)
                                try {
                                  await onAcceptPartyInvite(incomingPartyInvite.party_id)
                                  showFeedback(`Joined ${formatPlayerName(entry)}'s party.`)
                                } catch (err) {
                                  showFeedback(
                                    err instanceof Error ? err.message : 'Failed to join party.',
                                    'error',
                                  )
                                } finally {
                                  setBusyId('')
                                }
                              }}
                            >
                              Join Party
                            </button>
                            {onDeclinePartyInvite && (
                              <button
                                type="button"
                                className={`${button} min-h-8! px-2! text-xs`}
                                disabled={busyId === `pdec-${incomingPartyInvite.party_id}`}
                                onClick={async () => {
                                  setBusyId(`pdec-${incomingPartyInvite.party_id}`)
                                  try {
                                    await onDeclinePartyInvite(incomingPartyInvite.party_id)
                                    showFeedback(`Declined party invite from ${formatPlayerName(entry)}.`)
                                  } catch (err) {
                                    showFeedback(
                                      err instanceof Error ? err.message : 'Failed to decline party invite.',
                                      'error',
                                    )
                                  } finally {
                                    setBusyId('')
                                  }
                                }}
                              >
                                Decline
                              </button>
                            )}
                          </>
                        ) : (
                          onInviteToParty && (
                            inParty ? (
                              <span className="inline-flex min-h-8 items-center border border-[#2c483e] bg-[#172722] px-2.5 font-mono text-xs font-semibold text-online">
                                In Party
                              </span>
                            ) : partyInvitePending ? (
                              <button
                                type="button"
                                className={`${button} min-h-8! px-2.5! text-xs`}
                                disabled
                              >
                                Party Invite Pending
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={`${isOnline ? primary : button} min-h-8! px-2.5! text-xs`}
                                title={!isOnline ? 'Player is offline' : undefined}
                                disabled={!isOnline || busyId === `party-${entry.fpixel_uuid}`}
                                onClick={async () => {
                                  setBusyId(`party-${entry.fpixel_uuid}`)
                                  try {
                                    await onInviteToParty(entry.fpixel_uuid, formatPlayerName(entry))
                                    showFeedback(`Invited ${formatPlayerName(entry)} to your party.`)
                                    await refresh(true)
                                  } catch (err) {
                                    showFeedback(
                                      err instanceof Error ? err.message : 'Failed to invite friend to party.',
                                      'error',
                                    )
                                  } finally {
                                    setBusyId('')
                                  }
                                }}
                              >
                                Invite to Party
                              </button>
                            )
                          )
                        )}
                        {onInviteGuest && activeWorldId && (
                          worldInvitePending ? (
                            <button
                              type="button"
                              className={`${button} min-h-8! px-2.5! text-xs`}
                              disabled
                            >
                              World Invite Pending
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={`${button} min-h-8! px-2.5! text-xs text-ice`}
                              title={`Invite to ${activeWorld?.name || 'current world'}`}
                              disabled={busyId === `inv-${entry.fpixel_uuid}`}
                              onClick={async () => {
                                setBusyId(`inv-${entry.fpixel_uuid}`)
                                try {
                                  await onInviteGuest(activeWorldId, entry.fpixel_uuid, formatPlayerName(entry))
                                  showFeedback(`Invited ${formatPlayerName(entry)} to ${activeWorld?.name || 'your world'}.`)
                                  await refresh(true)
                                } catch (err) {
                                  showFeedback(
                                    err instanceof Error ? err.message : 'Failed to send world invite.',
                                    'error',
                                  )
                                } finally {
                                  setBusyId('')
                                }
                              }}
                            >
                              Invite to World
                            </button>
                          )
                        )}
                        <button
                          type="button"
                          className={`${button} min-h-8! shrink-0 px-2.5! text-xs hover:text-[#ffb5b8]`}
                          disabled={busyId === entry.fpixel_uuid}
                          onClick={() => void handleRemove(entry)}
                        >
                          Remove
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="recess bg-slot p-3 text-sm text-muted">No friends yet.</p>
            )}
          </section>

          {guestInvites && (guestInvites.incoming.length > 0 || guestInvites.outgoing.length > 0) && (
            <section aria-label="World Invites" className="grid gap-2">
              <h3 className="flex items-center gap-2 font-bold">
                <span className="size-2 bg-ice" />
                World Invites
              </h3>
              {guestInvites.incoming.map((inv) => (
                <div key={inv.invite_id} className="recess grid gap-2 bg-[#132635] p-2.5 text-xs">
                  <div>
                    <strong className="text-white">{inv.host_username || 'Friend'}</strong> invited you to{' '}
                    <strong className="text-ice">{inv.world_name}</strong>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      className={`${primary} min-h-8! text-xs`}
                      onClick={() => onJoinGuestInvite?.(inv)}
                    >
                      Join World
                    </button>
                    <button
                      className={`${button} min-h-8! text-xs`}
                      onClick={() => void onRevokeGuestInvite?.(inv)}
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
              {guestInvites.outgoing.map((inv) => (
                <div
                  key={inv.invite_id}
                  className="flex items-center justify-between gap-2 border border-edge bg-slot p-2 text-xs"
                >
                  <div className="min-w-0 truncate">
                    <strong className="text-white">{inv.guest_username || 'Friend'}</strong> → {inv.world_name}
                  </div>
                  <button
                    className={`${button} min-h-8! shrink-0 px-2! text-xs`}
                    onClick={() => void onRevokeGuestInvite?.(inv)}
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </section>
          )}

          <section aria-label="Sent Requests">
            <h3 className="mb-2 flex items-center gap-2 font-bold">
              Sent Requests <span className="font-mono text-xs text-muted">{outgoing.length}</span>
            </h3>
            {outgoing.length > 0 ? (
              <ul className="grid gap-1.5">
                {outgoing.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-2 border border-edge bg-slot p-2 text-sm"
                  >
                    <PlayerBadge entry={entry} />
                    <button
                      className={`${button} min-h-9 shrink-0 px-2.5! text-xs`}
                      disabled={busyId === entry.id}
                      onClick={() => void handleDecline(entry, true)}
                    >
                      Cancel
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="recess bg-slot p-3 text-sm text-muted">No sent requests.</p>
            )}
          </section>
        </>
      )}
    </div>
  )
}
