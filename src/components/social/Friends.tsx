import { useCallback, useEffect, useRef, useState } from 'react'
import { platformApi } from '../../lib/config'
import { button, field, primary } from '../../lib/styles'
import type { FriendEntry, GuestInvite, Notify, World } from '../../lib/types'
import { Avatar } from '../ui/Avatar'
import { Icon } from '../ui/Icon'

function formatPlayerName(entry: FriendEntry): string {
  const base = entry.username || `${entry.fpixel_uuid.slice(0, 8)}...`
  return entry.migrated ? base : `${base} (Old)`
}

function PlayerBadge({ entry }: { entry: FriendEntry }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <Avatar index={0} size={26} />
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
      </div>
    </div>
  )
}

export function Friends({
  accessToken,
  notify,
  onCountsChange,
  inviteableWorlds = [],
  defaultInviteWorldId = '',
  guestInvites,
  onInviteGuest,
  onInviteToParty,
  onJoinGuestInvite,
  onRevokeGuestInvite,
}: {
  accessToken?: string
  notify: Notify
  onCountsChange?: (counts: { friends: number; incoming: number }) => void
  inviteableWorlds?: World[]
  defaultInviteWorldId?: string
  guestInvites?: { incoming: GuestInvite[]; outgoing: GuestInvite[] }
  onInviteGuest?: (worldId: string, friendUuid: string, friendName: string) => Promise<void>
  onInviteToParty?: (friendUuid: string, friendName: string) => Promise<void>
  onJoinGuestInvite?: (invite: GuestInvite) => void
  onRevokeGuestInvite?: (invite: GuestInvite) => Promise<void>
}) {
  const [friends, setFriends] = useState<FriendEntry[]>([])
  const [incoming, setIncoming] = useState<FriendEntry[]>([])
  const [outgoing, setOutgoing] = useState<FriendEntry[]>([])
  const [selectedWorldId, setSelectedWorldId] = useState(defaultInviteWorldId)
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (defaultInviteWorldId) {
      setSelectedWorldId(defaultInviteWorldId)
    } else if (!selectedWorldId && inviteableWorlds[0]?.worldId) {
      setSelectedWorldId(inviteableWorlds[0].worldId)
    }
  }, [defaultInviteWorldId, inviteableWorlds, selectedWorldId])

  const isLiveToken = Boolean(accessToken && accessToken !== 'dev-offline-preview-token')
  const notifyRef = useRef(notify)
  const onCountsChangeRef = useRef(onCountsChange)
  notifyRef.current = notify
  onCountsChangeRef.current = onCountsChange

  const refresh = useCallback(async () => {
    if (!isLiveToken || !accessToken) {
      setFriends([])
      setIncoming([])
      setOutgoing([])
      onCountsChangeRef.current?.({ friends: 0, incoming: 0 })
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const data = await platformApi.getFriends(accessToken)
      setFriends(data.friends)
      setIncoming(data.incoming)
      setOutgoing(data.outgoing)
      onCountsChangeRef.current?.({ friends: data.friends.length, incoming: data.incoming.length })
    } catch (err) {
      notifyRef.current(err instanceof Error ? err.message : 'Failed to load friends list.')
    } finally {
      setLoading(false)
    }
  }, [accessToken, isLiveToken])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleAccept(entry: FriendEntry) {
    if (!accessToken) return
    setBusyId(entry.id)
    try {
      await platformApi.acceptFriendRequest(accessToken, entry.id)
      notify(`Accepted friend request from ${formatPlayerName(entry)}`)
      await refresh()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to accept request.')
    } finally {
      setBusyId('')
    }
  }

  async function handleDecline(entry: FriendEntry, isCancel: boolean) {
    if (!accessToken) return
    setBusyId(entry.id)
    try {
      await platformApi.declineFriendRequest(accessToken, entry.id)
      notify(
        isCancel
          ? `Cancelled request to ${formatPlayerName(entry)}`
          : `Declined request from ${formatPlayerName(entry)}`,
      )
      await refresh()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update request.')
    } finally {
      setBusyId('')
    }
  }

  async function handleRemove(entry: FriendEntry) {
    if (!accessToken) return
    setBusyId(entry.fpixel_uuid)
    try {
      await platformApi.removeFriend(accessToken, entry.fpixel_uuid)
      notify(`Removed ${formatPlayerName(entry)} from friends`)
      await refresh()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to remove friend.')
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="grid gap-4">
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
              notify(`You are now friends with ${formatPlayerName(res.request)}`)
            } else {
              notify(`Friend request sent to ${formatPlayerName(res.request)}`)
            }
            await refresh()
          } catch (err) {
            notify(err instanceof Error ? err.message : 'Could not send friend request.')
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
            {inviteableWorlds.length > 0 && onInviteGuest && friends.length > 0 && (
              <label className="mb-2 grid gap-1 text-xs text-muted">
                <span>1× Guest Tunnel World</span>
                <select
                  className={`${field} min-h-9! text-xs`}
                  value={selectedWorldId}
                  onChange={(e) => setSelectedWorldId(e.target.value)}
                >
                  {inviteableWorlds.map((w) => (
                    <option key={w.worldId} value={w.worldId}>
                      {w.name} ({w.worldKind === 'singleplayer' ? 'Solo' : 'Realm'})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {friends.length > 0 ? (
              <ul className="grid gap-1.5">
                {friends.map((entry) => (
                  <li
                    key={entry.fpixel_uuid}
                    className="grid gap-1.5 border border-edge bg-slot p-2 text-sm"
                  >
                    <PlayerBadge entry={entry} />
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {onInviteToParty && (
                        <button
                          className={`${primary} min-h-8! px-2.5! text-xs`}
                          disabled={busyId === `party-${entry.fpixel_uuid}`}
                          onClick={async () => {
                            setBusyId(`party-${entry.fpixel_uuid}`)
                            try {
                              await onInviteToParty(entry.fpixel_uuid, formatPlayerName(entry))
                            } finally {
                              setBusyId('')
                            }
                          }}
                        >
                          Invite to Party
                        </button>
                      )}
                      {onInviteGuest && selectedWorldId && (
                        <button
                          className={`${button} min-h-8! px-2.5! text-xs text-ice`}
                          disabled={busyId === `inv-${entry.fpixel_uuid}`}
                          onClick={async () => {
                            setBusyId(`inv-${entry.fpixel_uuid}`)
                            try {
                              await onInviteGuest(selectedWorldId, entry.fpixel_uuid, formatPlayerName(entry))
                            } finally {
                              setBusyId('')
                            }
                          }}
                        >
                          Invite 1× Guest
                        </button>
                      )}
                      <button
                        className={`${button} min-h-8! shrink-0 px-2.5! text-xs hover:text-[#ffb5b8]`}
                        disabled={busyId === entry.fpixel_uuid}
                        onClick={() => void handleRemove(entry)}
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="recess bg-slot p-3 text-sm text-muted">No friends yet.</p>
            )}
          </section>

          {guestInvites && (guestInvites.incoming.length > 0 || guestInvites.outgoing.length > 0) && (
            <section aria-label="Guest Tunnel Invites" className="grid gap-2">
              <h3 className="flex items-center gap-2 font-bold">
                <span className="size-2 bg-ice" />
                1× Guest Tunnel Invites
              </h3>
              {guestInvites.incoming.map((inv) => (
                <div key={inv.invite_id} className="recess grid gap-2 bg-[#132635] p-2.5 text-xs">
                  <div>
                    <span className="mr-1.5 border border-ice/50 bg-[#0d2533] px-1 py-0.5 font-mono text-[10px] font-bold text-ice">
                      1× GUEST
                    </span>
                    <strong className="text-white">{inv.host_username || 'Friend'}</strong> →{' '}
                    <strong className="text-ice">{inv.world_name}</strong>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      className={`${primary} min-h-8! text-xs`}
                      onClick={() => onJoinGuestInvite?.(inv)}
                    >
                      Join via Tunnel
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
                    <span className="mr-1.5 border border-ice/50 bg-[#0d2533] px-1 py-0.5 font-mono text-[10px] font-bold text-ice">
                      1× GUEST
                    </span>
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
