const DEFAULT_STAGING_PLATFORM_API_URL = 'http://localhost:3000'
const DEFAULT_STAGING_ENGINE_WS_URL = 'ws://localhost:4000/ws'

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

export type StubResult<T> = {
  mode: 'stub'
  target: string
  data: T
}

function stubResponse<T>(target: string, data: T): Promise<StubResult<T>> {
  return Promise.resolve({ mode: 'stub', target, data })
}

/**
 * Card 4.2 API-client stubs voor fpixel-platform-core (staging REST API).
 * Worden in Card 4.2 vervangen door echte fetch-calls met JWT refresh-flow.
 */
export const platformApi = {
  baseUrl: appConfig.platformApiUrl,

  login(_emailOrUsername: string, _password: string) {
    return stubResponse(`${appConfig.platformApiUrl}/auth/login`, {
      authenticated: false,
      message: 'Stubbed in Card 4.1 — wired in Card 4.2',
    })
  },

  register(_username: string, _email: string, _password: string) {
    return stubResponse(`${appConfig.platformApiUrl}/auth/register`, {
      registered: false,
      message: 'Stubbed in Card 4.1 — wired in Card 4.2',
    })
  },

  refresh(_refreshToken: string) {
    return stubResponse(`${appConfig.platformApiUrl}/auth/refresh`, {
      refreshed: false,
    })
  },

  getPreferences(_accessToken: string) {
    return stubResponse(`${appConfig.platformApiUrl}/me/preferences`, {
      preferences: null,
    })
  },

  putPreferences(_accessToken: string, _payload: unknown) {
    return stubResponse(`${appConfig.platformApiUrl}/me/preferences`, {
      saved: false,
    })
  },

  uploadSkin(_accessToken: string, _model: 'classic' | 'slim', _skinDataUrl: string, _capeDataUrl?: string) {
    return stubResponse(`${appConfig.platformApiUrl}/me/skin`, {
      skinUrl: null as string | null,
      capeUrl: null as string | null,
    })
  },

  listWorlds(_accessToken: string) {
    return stubResponse(`${appConfig.platformApiUrl}/worlds`, {
      worlds: [] as unknown[],
    })
  },
}

/**
 * Card 4.2 WebSocket-client stub voor fpixel-server-engine (staging WS gateway).
 */
export const engineClient = {
  wsUrl: appConfig.engineWsUrl,
  connected: false,

  connect(_accessToken: string) {
    return stubResponse(appConfig.engineWsUrl, {
      connected: false,
      message: 'Stubbed in Card 4.1 — wired in Card 4.2',
    })
  },

  disconnect() {
    this.connected = false
  },

  sendAction(action: string, payload?: Record<string, unknown>) {
    return stubResponse(appConfig.engineWsUrl, {
      accepted: false,
      action,
      payload: payload ?? {},
    })
  },
}
