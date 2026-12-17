import { useEffect, useRef, useState } from 'react'
import { presenceOptions } from '../../lib/data'
import { button, field, panel, primary } from '../../lib/styles'
import type { Notify } from '../../lib/types'
import { Avatar } from '../ui/Avatar'
import { Modal } from '../ui/Modal'

export function ProfileMenu({
  profile,
  setProfile,
  signedOut,
  setSignedOut,
  notify,
}: {
  profile: boolean
  setProfile: (open: boolean) => void
  signedOut: boolean
  setSignedOut: (signedOut: boolean) => void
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
          aria-label={signedOut ? 'Open guest Profile Menu' : 'Open Jay_V0 Profile Menu'}
          aria-expanded={profile}
          aria-controls={profile ? 'profile-menu' : undefined}
          onClick={() => setProfile(!profile)}
          className="grid min-h-11 min-w-11 place-items-center gap-1 px-1 pb-1 text-center hover:text-ice"
        >
          <span className="relative">
            <Avatar size={32} />
            <span
              className={`absolute -right-0.5 -bottom-0.5 size-2.5 border border-void ${
                signedOut
                  ? 'bg-muted'
                  : presence === 'Online'
                    ? 'bg-online'
                    : presence === 'Away'
                      ? 'bg-gold'
                      : 'bg-[#ff9393]'
              }`}
            />
          </span>
          <span className="hidden text-xs font-bold md:block">{signedOut ? 'Guest' : 'Jay_V0'}</span>
          {!signedOut && (
            <span className="hidden border border-[#72532b] bg-[#322719] px-1 font-mono text-xs font-bold text-gold md:block">
              OWNER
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
              <strong>Profile Menu</strong>
              <div className="text-sm text-muted">{signedOut ? 'Guest session' : 'Jay_V0 · 9,730 Coins'}</div>
            </div>
            {signedOut ? (
              <button
                className={primary}
                onClick={() => {
                  setSignedOut(false)
                  setPresence('Online')
                  setProfile(false)
                  profileButton.current?.focus()
                  notify('Jay_V0 preview profile restored')
                }}
              >
                Return as Jay_V0
              </button>
            ) : (
              <>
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
              </>
            )}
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
            <div className="recess bg-slot p-3">
              <div className="mb-2 flex items-center gap-2">
                <Avatar />
                <strong>Jay_V0</strong>
                <span className="text-gold">OWNER</span>
              </div>
              <p>
                9,730 Coins · {presence}
              </p>
              <p className="mt-1 text-sm text-muted">This is a local preview profile.</p>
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
                Switch this prototype to its guest profile. No real account will be signed out.
              </p>
              <button
                className={`${button} w-full border-[#a24e55]! bg-[#47242b] text-[#ffb5b8]`}
                onClick={() => {
                  setSignedOut(true)
                  setProfileDialog('')
                  profileButton.current?.focus()
                  if (notifications) notify('Switched to the guest preview profile')
                }}
              >
                Log Out of Preview
              </button>
            </>
          )}
        </Modal>
      )}
    </>
  )
}
