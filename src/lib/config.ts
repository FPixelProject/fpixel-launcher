const DEFAULT_STAGING_PLATFORM_API_URL = 'http://localhost:3000'
const DEFAULT_STAGING_ENGINE_WS_URL = 'ws://localhost:3001/ws'
const DEVICE_ID_STORAGE_KEY = 'fpixel-device-id-v1'

export type PlatformOs = 'windows' | 'macos' | 'linux'

/**
 * Blocks accidental targeting of live production fpixel.nl endpoints prior to Sprint 10 cutover.
 */
export function isProductionBlocked(url: string): boolean {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    return host === 'fpixel.nl' || (host.endsWith('.fpixel.nl') && !host.includes('staging'))
  } catch {
    return false
  }
}

export function assertStagingUrl(rawUrl: string | undefined, fallback: string, label: string): string {
  const candidate = (rawUrl || fallback).trim()
  if (isProductionBlocked(candidate)) {
    throw new Error(
      `[fpixel-launcher] ${label} (${candidate}) wijst naar productie fpixel.nl. Richt tot na Sprint 10 uitsluitend op de Fontys VPS staging environment.`,
    )
  }
  return candidate
}

export const appConfig = {
  environment: 'staging' as const,
  buildLabel: 'STAGING BUILD / 3.0',
  platformApiUrl: assertStagingUrl(
    import.meta.env.VITE_PLATFORM_API_URL,
    DEFAULT_STAGING_PLATFORM_API_URL,
    'VITE_PLATFORM_API_URL',
  ),
  engineWsUrl: assertStagingUrl(
    import.meta.env.VITE_ENGINE_WS_URL,
    DEFAULT_STAGING_ENGINE_WS_URL,
    'VITE_ENGINE_WS_URL',
  ),
}

export function detectPlatformOs(): PlatformOs {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : ''
  if (ua.includes('win')) return 'windows'
  if (ua.includes('mac')) return 'macos'
  return 'linux'
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY)
    if (existing) return existing
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `fpixel-desktop-${Date.now()}`
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created)
    return created
  } catch {
    return 'fpixel-desktop-client'
  }
}

export class PlatformApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message)
    this.name = 'PlatformApiError'
  }
}

export type LoginApiResponse = {
  account: {
    fpixel_uuid: string
    username: string
    email: string
    created_at?: string
    updated_at?: string
    rank?: string
    coins?: number
  }
  session: {
    token_id: string
    fpixel_uuid: string
    token_type: 'Bearer'
    access_token: string
    scopes: string[]
    device_id: string
    os: PlatformOs
    issued_at: string
    expires_at: string
  }
  refresh_token: string
}

export type ProfileSummaryResponse = {
  fpixel_uuid?: string
  username?: string
  rank?: string
  rank_id?: string
  coins?: number
}

async function requestPlatformJson<T>(path: string, init: RequestInit): Promise<T> {
  const url = `${appConfig.platformApiUrl.replace(/\/+$/, '')}${path}`
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    })
  } catch (err) {
    if (err instanceof TypeError) {
      throw new PlatformApiError(
        `Cannot reach staging server (${appConfig.platformApiUrl}). Check your connection or staging status.`,
        0,
        'NETWORK_UNREACHABLE',
      )
    }
    throw err
  }

  let payload: Record<string, unknown> = {}
  try {
    payload = (await response.json()) as Record<string, unknown>
  } catch {
    payload = {}
  }

  if (!response.ok) {
    const code = typeof payload.error === 'string' ? payload.error : `HTTP_${response.status}`
    const serverMsg = typeof payload.message === 'string' ? payload.message : response.statusText
    const details =
      payload.details && typeof payload.details === 'object'
        ? (payload.details as Record<string, unknown>)
        : undefined
    const retryAfter =
      typeof details?.retry_after_seconds === 'number' ? details.retry_after_seconds : undefined

    if (response.status === 401 || code === 'INVALID_CREDENTIALS') {
      throw new PlatformApiError('Invalid username/email or password.', response.status, code)
    }
    if (response.status === 429 || code === 'RATE_LIMITED') {
      const waitNote = retryAfter ? ` Try again in ${retryAfter}s.` : ' Please try again later.'
      throw new PlatformApiError(`Too many login attempts.${waitNote}`, 429, 'RATE_LIMITED', retryAfter)
    }
    if (response.status === 400) {
      throw new PlatformApiError(serverMsg || 'Invalid request.', 400, code)
    }
    throw new PlatformApiError(serverMsg || `Staging API error (${response.status}).`, response.status, code)
  }

  return payload as T
}

export const platformApi = {
  baseUrl: appConfig.platformApiUrl,

  login(identifier: string, password: string): Promise<LoginApiResponse> {
    return requestPlatformJson<LoginApiResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier: identifier.trim(),
        password,
        device_id: getOrCreateDeviceId(),
        os: detectPlatformOs(),
      }),
    })
  },

  async getOptionalProfile(accessToken: string): Promise<ProfileSummaryResponse | null> {
    try {
      return await requestPlatformJson<ProfileSummaryResponse>('/me/profile', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      })
    } catch {
      return null
    }
  },

  refresh(refreshToken: string) {
    return requestPlatformJson<{ session: LoginApiResponse['session']; refresh_token: string }>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({
        refresh_token: refreshToken,
        device_id: getOrCreateDeviceId(),
        os: detectPlatformOs(),
      }),
    })
  },
}

export const engineClient = {
  wsUrl: appConfig.engineWsUrl,
  connected: false,
}
