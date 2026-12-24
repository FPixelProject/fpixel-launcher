import { useEffect, useRef, useState } from 'react'
import {
  appConfig,
  findMatchingReleaseAsset,
  getSavedUpdateChannel,
  installLauncherUpdate,
  setSavedUpdateChannel,
  UPDATE_CHANNELS,
  updatesApi,
  type ReleaseCheckResult,
  type UpdateChannel,
} from '../../lib/config'
import { fmt, presenceOptions } from '../../lib/data'
import { button, field, panel, primary } from '../../lib/styles'
import type { AuthProfile, Notify } from '../../lib/types'
import { Avatar } from '../ui/Avatar'
import { Modal } from '../ui/Modal'

const CHANNEL_LABELS: Record<UpdateChannel, string> = {
  stable: 'Stable',
  beta: 'Beta',
  canary: 'Canary',
}

function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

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
  const [updateChannel, setUpdateChannel] = useState<UpdateChannel>(() => getSavedUpdateChannel())
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [installingUpdate, setInstallingUpdate] = useState(false)
  const [updateResult, setUpdateResult] = useState<ReleaseCheckResult | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)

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
            <div className="grid gap-3">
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

              <div className="recess grid gap-2 bg-slot p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-muted uppercase">Update Channel</span>
                  <span className="border border-edge bg-panel px-1.5 py-0.5 font-mono text-ice">
                    v{appConfig.appVersion} · {appConfig.updateChannel.toUpperCase()}
                  </span>
                </div>
                <select
                  aria-label="Update Channel"
                  className={field}
                  value={updateChannel}
                  onChange={(e) => {
                    const next = e.target.value as UpdateChannel
                    setUpdateChannel(next)
                    setSavedUpdateChannel(next)
                    setUpdateResult(null)
                    setUpdateError(null)
                    notify(`Update channel set to ${CHANNEL_LABELS[next]}`)
                  }}
                >
                  {UPDATE_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {CHANNEL_LABELS[ch]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={button}
                  disabled={checkingUpdate}
                  onClick={async () => {
                    setCheckingUpdate(true)
                    setUpdateError(null)
                    try {
                      const result = await updatesApi.checkForUpdate(updateChannel)
                      setUpdateResult(result)
                      if (!result.latestRelease) {
                        notify(`No ${CHANNEL_LABELS[updateChannel]} release published yet`)
                      } else if (result.hasUpdate) {
                        notify(`Update available: ${result.latestRelease.tag_name}`)
                      } else {
                        notify(`Up to date on ${CHANNEL_LABELS[updateChannel]}`)
                      }
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : 'Failed to check for updates.'
                      setUpdateError(msg)
                    } finally {
                      setCheckingUpdate(false)
                    }
                  }}
                >
                  {checkingUpdate ? 'Checking...' : 'Check for Updates'}
                </button>

                {updateError && <p className="text-xs text-[#ffb5b8]">{updateError}</p>}

                {updateResult && (
                  <div className="border-t border-edge pt-2 text-xs">
                    {!updateResult.latestRelease ? (
                      <p className="text-muted">
                        No <strong className="text-white">{CHANNEL_LABELS[updateResult.channel]}</strong> release
                        found yet.
                      </p>
                    ) : updateResult.hasUpdate ? (
                      <div className="grid gap-1.5">
                        <p className="text-online">
                          New {CHANNEL_LABELS[updateResult.channel]} build available:{' '}
                          <strong className="font-mono text-white">{updateResult.latestRelease.tag_name}</strong>
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {(() => {
                            const asset = findMatchingReleaseAsset(updateResult.latestRelease.assets)
                            if (!asset) return null
                            return (
                              <>
                                {isTauriDesktop() && (
                                  <button
                                    type="button"
                                    className={`${primary} min-h-8! px-2.5! text-xs`}
                                    disabled={installingUpdate}
                                    onClick={async () => {
                                      setInstallingUpdate(true)
                                      setUpdateError(null)
                                      try {
                                        await installLauncherUpdate(asset.browser_download_url, asset.name)
                                        notify(`Updating to ${updateResult.latestRelease?.tag_name}...`)
                                      } catch (err) {
                                        const msg = err instanceof Error ? err.message : String(err)
                                        setUpdateError(msg)
                                        setInstallingUpdate(false)
                                      }
                                    }}
                                  >
                                    {installingUpdate ? 'Updating...' : 'Update & Restart'}
                                  </button>
                                )}
                                <a
                                  href={asset.browser_download_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-ice underline hover:text-white"
                                >
                                  Download {asset.name}
                                </a>
                              </>
                            )
                          })()}
                          <a
                            href={updateResult.latestRelease.html_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-muted underline hover:text-white"
                          >
                            View release
                          </a>
                        </div>
                      </div>
                    ) : (
                      <p className="text-muted">
                        You are on the latest {CHANNEL_LABELS[updateResult.channel]} build (
                        <span className="font-mono text-white">{updateResult.latestRelease.tag_name}</span>).
                      </p>
                    )}
                  </div>
                )}
              </div>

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
