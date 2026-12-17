import { platformApi } from './config'
import type { AuthProfile, AuthSession } from './types'

const SESSION_STORAGE_KEY = 'fpixel-auth-session-v1'

export function loadStoredSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<AuthSession>
    if (
      !parsed ||
      !parsed.profile ||
      typeof parsed.profile.fpixel_uuid !== 'string' ||
      typeof parsed.profile.username !== 'string' ||
      typeof parsed.accessToken !== 'string'
    ) {
      return null
    }
    if (parsed.expiresAt && !parsed.profile.isOfflinePreview) {
      const expiresMs = Date.parse(parsed.expiresAt)
      if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) {
        localStorage.removeItem(SESSION_STORAGE_KEY)
        return null
      }
    }
    return {
      profile: {
        fpixel_uuid: parsed.profile.fpixel_uuid,
        username: parsed.profile.username,
        email: parsed.profile.email || '',
        rank: parsed.profile.rank || 'PLAYER',
        coins: typeof parsed.profile.coins === 'number' ? parsed.profile.coins : 0,
        isOfflinePreview: Boolean(parsed.profile.isOfflinePreview),
      },
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken || '',
      expiresAt: parsed.expiresAt || '',
    }
  } catch {
    return null
  }
}

export function saveStoredSession(session: AuthSession): void {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session))
  } catch {
    /* ignore storage quota or privacy restrictions */
  }
}

export function clearStoredSession(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

export function createDevOfflineSession(): AuthSession {
  const session: AuthSession = {
    profile: {
      fpixel_uuid: '00000000-0000-4000-8000-000000000001',
      username: 'Jay_V0',
      email: 'jay@fpixel.local',
      rank: 'OWNER',
      coins: 9730,
      isOfflinePreview: true,
    },
    accessToken: 'dev-offline-preview-token',
    refreshToken: 'dev-offline-refresh-token',
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  }
  saveStoredSession(session)
  return session
}

export async function loginWithCredentials(identifier: string, password: string): Promise<AuthSession> {
  const result = await platformApi.login(identifier, password)
  const extraProfile = await platformApi.getOptionalProfile(result.session.access_token)

  const rank =
    extraProfile?.rank ||
    extraProfile?.rank_id ||
    result.account.rank ||
    'PLAYER'
  const coins =
    typeof extraProfile?.coins === 'number'
      ? extraProfile.coins
      : typeof result.account.coins === 'number'
        ? result.account.coins
        : 0

  const profile: AuthProfile = {
    fpixel_uuid: result.account.fpixel_uuid,
    username: result.account.username,
    email: result.account.email,
    rank: rank.toUpperCase(),
    coins,
    isOfflinePreview: false,
  }

  const session: AuthSession = {
    profile,
    accessToken: result.session.access_token,
    refreshToken: result.refresh_token,
    expiresAt: result.session.expires_at,
  }

  saveStoredSession(session)
  return session
}
