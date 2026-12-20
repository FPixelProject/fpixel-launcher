import { useEffect, useRef, useState } from 'react'
import { fmt, presenceOptions } from '../../lib/data'
import { button, field, panel, primary } from '../../lib/styles'
import type { AuthProfile, Notify } from '../../lib/types'
import { Avatar } from '../ui/Avatar'
import { Modal } from '../ui/Modal'

export function ProfileMenu({
  user,
  profile,
  setProfile,
  onLogout,
  notify,
}: {
  user: AuthProfile
  profile: boolean
  setProfile: (open: boolean) => void
  onLogout: () => void
  notify: Notify
}) {
  const [profileDialog, setProfileDialog] = useState('')
  const [presence, setPresence] = useState('Online')
  const [notifications, setNotifications] = useState(true)

  const profileButton = useRef<HTMLButtonElement>(null)
  const profilePanel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!profile) return
    profilePanel.current?.querySelector('button')?.focus()
    function dismiss(e: PointerEvent) {
      if (
        e.target instanceof Node &&
        !profilePanel.current?.contains(e.target) &&
        !profileButton.current?.contains(e.target)
      ) {
        setProfile(false)
      }
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setProfile(false)
        profileButton.current?.focus()
      }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [profile, setProfile])

  return (
    <>
      <div className="relative">
        <button
          ref={profileButton}
          aria-label={`Open ${user.username} Profile Menu`}
          aria-expanded={profile}
          aria-controls={profile ? 'profile-menu' : undefined}
          onClick={() => setProfile(!profile)}
          className="grid min-h-11 min-w-11 place-items-center gap-1 px-1 pb-1 text-center hover:text-ice"
        >
          <span className="relative">
            <Avatar size={32} />
            <span
              className={`absolute -right-0.5 -bottom-0.5 size-2.5 border border-void ${
                presence === 'Online' ? 'bg-online' : presence === 'Away' ? 'bg-gold' : 'bg-[#ff9393]'
              }`}
            />
          </span>
          <span className="hidden max-w-[68px] truncate text-xs font-bold md:block">{user.username}</span>
          {user.rank && (
            <span className="hidden border border-[#72532b] bg-[#322719] px-1 font-mono text-xs font-bold text-gold md:block">
              {user.rank}
            </span>
          )}
        </button>

        {profile && (
          <div
            id="profile-menu"
            ref={profilePanel}
            aria-label="Profile Menu"
            role="region"
            className={`${panel} absolute top-full right-0 z-30 grid w-[min(260px,88vw)] gap-1.5 p-2.5 shadow-xl md:top-auto md:right-auto md:bottom-0 md:left-[calc(100%+10px)]`}
          >
            <div className="mb-1 border-b border-edge pb-2">
              <strong className="flex items-center justify-between gap-2">
                <span className="truncate">{user.username}</span>
                {user.rank && (
                  <span className="border border-[#72532b] bg-[#322719] px-1 font-mono text-xs text-gold">
                    {user.rank}
                  </span>
                )}
              </strong>
              <div className="text-sm text-muted">
                {fmt(user.coins)} Coins{user.isOfflinePreview ? ' · Offline DEV' : ''}
              </div>
            </div>
            <button
              className={`${button} justify-start!`}
              onClick={() => {
                setProfile(false)
                setProfileDialog('Account Info')
              }}
            >
              Account Info
            </button>
            <label className="grid gap-1 text-sm">
              Status
              <select
                className={field}
                value={presence}
                onChange={(e) => {
                  setPresence(e.target.value)
                  notify(`Status set to ${e.target.value}`)
                }}
              >
                {presenceOptions.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <button
              className={`${button} justify-start!`}
              onClick={() => {
                setProfile(false)
                setProfileDialog('Profile Settings')
              }}
            >
              Profile Settings
            </button>
            <button
              className={`${button} justify-start! border-[#925259]! bg-[#3c2229] text-[#ffb5b8] hover:text-[#ffe7e7]`}
              onClick={() => {
                setProfile(false)
                setProfileDialog('Log Out')
              }}
            >
              Log Out
            </button>
          </div>
        )}
      </div>

      {profileDialog && (
        <Modal
          title={profileDialog}
          close={() => {
            setProfileDialog('')
            profileButton.current?.focus()
          }}
        >
          {profileDialog === 'Account Info' ? (
            <div className="recess grid gap-2 bg-slot p-3 text-sm">
              <div className="flex items-center gap-2">
                <Avatar />
                <strong className="text-base">{user.username}</strong>
                {user.rank && (
                  <span className="border border-[#72532b] bg-[#322719] px-1.5 py-0.5 font-mono text-xs font-bold text-gold">
                    {user.rank}
                  </span>
                )}
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-edge pt-2">
                <dt className="text-muted">Coins</dt>
                <dd className="font-mono text-gold">{fmt(user.coins)}</dd>
                {typeof user.level === 'number' && (
                  <>
                    <dt className="text-muted">Level</dt>
                    <dd className="font-mono text-ice">{user.level}</dd>
                  </>
                )}
                <dt className="text-muted">Status</dt>
                <dd>{presence}</dd>
                {user.email && (
                  <>
                    <dt className="text-muted">Email</dt>
                    <dd className="truncate">{user.email}</dd>
                  </>
                )}
                <dt className="text-muted">FPixel UUID</dt>
                <dd className="truncate font-mono text-xs text-ice" title={user.fpixel_uuid}>
                  {user.fpixel_uuid}
                </dd>
              </dl>
              {user.stats && Object.keys(user.stats).length > 0 && (
                <div className="border-t border-edge pt-2">
                  <div className="mb-1 font-mono text-xs font-bold text-muted uppercase">Migrated Stats</div>
                  <div className="grid gap-1 text-xs">
                    {Object.entries(user.stats).map(([mode, values]) => {
                      const summary = Object.entries(values)
                        .filter(([, v]) => typeof v === 'number' && v > 0)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(' · ')
                      if (!summary) return null
                      return (
                        <div key={mode} className="flex justify-between gap-2">
                          <span className="font-bold text-white capitalize">{mode}</span>
                          <span className="font-mono text-muted">{summary}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
              {user.isOfflinePreview && (
                <p className="border border-[#5a492c] bg-[#322819] px-2 py-1 text-xs text-[#f4ce92]">
                  Offline DEV preview active (not connected to staging platform-core).
                </p>
              )}
            </div>
          ) : profileDialog === 'Profile Settings' ? (
            <div className="grid gap-2">
              <label className="recess flex min-h-11 cursor-pointer items-center justify-between bg-slot px-2">
                Profile activity notices{' '}
                <input
                  type="checkbox"
                  role="switch"
                  className="size-4 accent-ice"
                  checked={notifications}
                  onChange={(e) => setNotifications(e.target.checked)}
                />
              </label>
              <button
                className={primary}
                onClick={() => {
                  setProfileDialog('')
                  profileButton.current?.focus()
                  if (notifications) notify('Profile settings saved for this session')
                }}
              >
                Done
              </button>
            </div>
          ) : (
            <>
              <p className="mb-3 text-sm text-muted">
                Sign out <strong className="text-white">{user.username}</strong> and return to the FPixel v3 login
                screen?
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  className={button}
                  onClick={() => {
                    setProfileDialog('')
                    profileButton.current?.focus()
                  }}
                >
                  Cancel
                </button>
                <button
                  className={`${button} border-[#a24e55]! bg-[#47242b] text-[#ffb5b8]`}
                  onClick={() => {
                    setProfileDialog('')
                    onLogout()
                  }}
                >
                  Log Out
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  )
}
