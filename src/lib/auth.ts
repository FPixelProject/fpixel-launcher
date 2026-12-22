import { platformApi, PlatformApiError, type ProfileSummaryResponse } from './config'
import type { AuthProfile, AuthSession } from './types'

const SESSION_STORAGE_KEY = 'fpixel-auth-session-v1'

function mergeProfile(base: AuthProfile, remote: ProfileSummaryResponse): AuthProfile {
  const rank = remote.rank_id ? remote.rank_id.toUpperCase() : null
  return {
    ...base,
    fpixel_uuid: remote.fpixel_uuid || base.fpixel_uuid,
    username: remote.username || base.username,
    email: remote.email ?? base.email,
    rank,
    rankWeight: typeof remote.rank_weight === 'number' ? remote.rank_weight : null,
    coins: typeof remote.coins === 'number' ? remote.coins : base.coins,
    level: typeof remote.level === 'number' ? remote.level : base.level,
    experience: typeof remote.experience === 'number' ? remote.experience : base.experience,
    stats: remote.stats && typeof remote.stats === 'object' ? remote.stats : base.stats,
    isOfflinePreview: false,
  }
}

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
      if (!Number.isNaN(expiresMs) && expiresMs <= Date.now() && !parsed.refreshToken) {
        localStorage.removeItem(SESSION_STORAGE_KEY)
        return null
      }
    }
    return {
      profile: {
        fpixel_uuid: parsed.profile.fpixel_uuid,
        username: parsed.profile.username,
        email: parsed.profile.email || '',
        rank: typeof parsed.profile.rank === 'string' && parsed.profile.rank ? parsed.profile.rank : null,
        rankWeight: typeof parsed.profile.rankWeight === 'number' ? parsed.profile.rankWeight : null,
        coins: typeof parsed.profile.coins === 'number' ? parsed.profile.coins : 0,
        level: typeof parsed.profile.level === 'number' ? parsed.profile.level : undefined,
        experience: typeof parsed.profile.experience === 'number' ? parsed.profile.experience : undefined,
        stats: parsed.profile.stats && typeof parsed.profile.stats === 'object' ? parsed.profile.stats : undefined,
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
      username: 'Offline Dev',
      email: '',
      rank: null,
      coins: 0,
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

  const baseProfile: AuthProfile = {
    fpixel_uuid: result.account.fpixel_uuid,
    username: result.account.username,
    email: result.account.email,
    rank: result.account.rank ? result.account.rank.toUpperCase() : null,
    coins: typeof result.account.coins === 'number' ? result.account.coins : 0,
    isOfflinePreview: false,
  }

  const profile = extraProfile ? mergeProfile(baseProfile, extraProfile) : baseProfile

  const session: AuthSession = {
    profile,
    accessToken: result.session.access_token,
    refreshToken: result.refresh_token,
    expiresAt: result.session.expires_at,
  }

  saveStoredSession(session)
  return session
}

export async function refreshStoredProfile(session: AuthSession): Promise<AuthSession> {
  if (session.profile.isOfflinePreview || !session.accessToken) {
    return session
  }
  const remote = await platformApi.getOptionalProfile(session.accessToken)
  if (!remote) {
    return session
  }
  const next: AuthSession = {
    ...session,
    profile: mergeProfile(session.profile, remote),
  }
  saveStoredSession(next)
  return next
}

export async function ensureFreshSession(session: AuthSession, force = false): Promise<AuthSession> {
  if (session.profile.isOfflinePreview || !session.refreshToken) {
    return session
  }
  if (!force && session.expiresAt) {
    const expiresMs = Date.parse(session.expiresAt)
    if (!Number.isNaN(expiresMs) && expiresMs - Date.now() > 60_000) {
      return session
    }
  }
  try {
    const refreshed = await platformApi.refresh(session.refreshToken)
    const next: AuthSession = {
      ...session,
      accessToken: refreshed.session.access_token,
      refreshToken: refreshed.refresh_token,
      expiresAt: refreshed.session.expires_at,
    }
    saveStoredSession(next)
    return next
  } catch (err) {
    if (err instanceof PlatformApiError && (err.statusCode === 401 || err.statusCode === 403)) {
      clearStoredSession()
    }
    return session
  }
}

export async function verifyStoredSession(session: AuthSession): Promise<AuthSession | null> {
  if (session.profile.isOfflinePreview) {
    return session
  }
  let current = session
  const needsRefresh =
    !current.expiresAt ||
    (() => {
      const expiresMs = Date.parse(current.expiresAt)
      return Number.isNaN(expiresMs) || expiresMs - Date.now() <= 60_000
    })()

  if (needsRefresh) {
    if (!current.refreshToken) {
      clearStoredSession()
      return null
    }
    try {
      const refreshed = await platformApi.refresh(current.refreshToken)
      current = {
        ...current,
        accessToken: refreshed.session.access_token,
        refreshToken: refreshed.refresh_token,
        expiresAt: refreshed.session.expires_at,
      }
      saveStoredSession(current)
    } catch (err) {
      if (err instanceof PlatformApiError && (err.statusCode === 401 || err.statusCode === 403)) {
        clearStoredSession()
        return null
      }
      if (err instanceof PlatformApiError && err.code === 'NETWORK_UNREACHABLE') {
        const expiresMs = current.expiresAt ? Date.parse(current.expiresAt) : NaN
        return !Number.isNaN(expiresMs) && expiresMs > Date.now() ? current : null
      }
      clearStoredSession()
      return null
    }
  }

  try {
    const remote = await platformApi.getProfile(current.accessToken)
    const verified: AuthSession = {
      ...current,
      profile: mergeProfile(current.profile, remote),
    }
    saveStoredSession(verified)
    return verified
  } catch (err) {
    if (err instanceof PlatformApiError && (err.statusCode === 401 || err.statusCode === 403)) {
      if (!current.refreshToken) {
        clearStoredSession()
        return null
      }
      try {
        const refreshed = await platformApi.refresh(current.refreshToken)
        const remote = await platformApi.getProfile(refreshed.session.access_token)
        const verified: AuthSession = {
          ...current,
          profile: mergeProfile(current.profile, remote),
          accessToken: refreshed.session.access_token,
          refreshToken: refreshed.refresh_token,
          expiresAt: refreshed.session.expires_at,
        }
        saveStoredSession(verified)
        return verified
      } catch {
        clearStoredSession()
        return null
      }
    }
    if (err instanceof PlatformApiError && err.code === 'NETWORK_UNREACHABLE') {
      const expiresMs = current.expiresAt ? Date.parse(current.expiresAt) : NaN
      return !Number.isNaN(expiresMs) && expiresMs > Date.now() ? current : null
    }
    clearStoredSession()
    return null
  }
}
