import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

const DEFAULT_PLATFORM_API_URL = 'http://fpixel.nl:3000'
const DEFAULT_ENGINE_WS_URL = 'ws://fpixel.nl:3001/ws'
const DEFAULT_PACKAGES_REGISTRY_URL =
  'https://raw.githubusercontent.com/FPixelProject/fpixel-packages-registry/main/registry.json'
const DEVICE_ID_STORAGE_KEY = 'fpixel-device-id-v1'
const UPDATE_CHANNEL_STORAGE_KEY = 'fpixel-update-channel-v1'
const LAUNCHER_RELEASES_API_URL =
  'https://api.github.com/repos/FPixelProject/fpixel-launcher/releases?per_page=30'

export type PlatformOs = 'windows' | 'macos' | 'linux'
export type UpdateChannel = 'stable' | 'beta' | 'canary'
export const UPDATE_CHANNELS: UpdateChannel[] = ['stable', 'beta', 'canary']

function inferUpdateChannelFromVersion(version: string): UpdateChannel {
  const lower = version.toLowerCase()
  if (lower.includes('-canary')) return 'canary'
  if (lower.includes('-beta')) return 'beta'
  return 'stable'
}

function parseUpdateChannel(raw: string | undefined, fallbackVersion: string): UpdateChannel {
  const normalized = (raw || '').trim().toLowerCase()
  if (normalized === 'stable' || normalized === 'beta' || normalized === 'canary') {
    return normalized
  }
  return inferUpdateChannelFromVersion(fallbackVersion)
}

const resolvedAppVersion = (import.meta.env.VITE_APP_VERSION || '1.0.0-canary.1').trim()
const resolvedUpdateChannel = parseUpdateChannel(import.meta.env.VITE_UPDATE_CHANNEL, resolvedAppVersion)

export function isProductionBlocked(_url: string): boolean {
  return false
}

export function assertStagingUrl(rawUrl: string | undefined, fallback: string, _label: string): string {
  return (rawUrl || fallback).trim()
}

export const appConfig = {
  environment: 'production' as const,
  buildLabel: 'FPIXEL v3 / LIVE',
  appVersion: resolvedAppVersion,
  updateChannel: resolvedUpdateChannel,
  platformApiUrl: assertStagingUrl(
    import.meta.env.VITE_PLATFORM_API_URL,
    DEFAULT_PLATFORM_API_URL,
    'VITE_PLATFORM_API_URL',
  ),
  engineWsUrl: assertStagingUrl(
    import.meta.env.VITE_ENGINE_WS_URL,
    DEFAULT_ENGINE_WS_URL,
    'VITE_ENGINE_WS_URL',
  ),
  packagesRegistryUrl: (import.meta.env.VITE_PACKAGES_REGISTRY_URL || DEFAULT_PACKAGES_REGISTRY_URL).trim(),
}

export function getSavedUpdateChannel(): UpdateChannel {
  try {
    const raw = localStorage.getItem(UPDATE_CHANNEL_STORAGE_KEY)?.trim().toLowerCase()
    if (raw === 'stable' || raw === 'beta' || raw === 'canary') return raw
  } catch {
    // ignore storage errors
  }
  return appConfig.updateChannel
}

export function setSavedUpdateChannel(channel: UpdateChannel): void {
  try {
    localStorage.setItem(UPDATE_CHANNEL_STORAGE_KEY, channel)
  } catch {
    // ignore storage errors
  }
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
  fpixel_uuid: string
  username: string
  email: string
  created_at: string
  rank_id: string | null
  rank_weight: number | null
  coins: number
  level: number
  experience: number
  stats: Record<string, Record<string, number>>
}

export type SkinResponse = {
  fpixel_uuid?: string
  skin_model: 'classic' | 'slim'
  skin_sha256?: string
  skin_url: string | null
  cape_sha256?: string | null
  cape_url: string | null
  updated_at: string | null
}

export type CloudWorldOwnerApi = {
  fpixel_uuid: string
  username: string | null
  rank_id: string | null
  rank_weight: number | null
  migrated: boolean
}

export type CloudWorldMemberApi = CloudWorldOwnerApi & {
  role: string
}

export type CloudWorldApi = {
  world_id: string
  owner_fpixel_uuid: string
  owner: CloudWorldOwnerApi
  name: string
  description: string | null
  template_id: string
  world_kind?: 'realm' | 'singleplayer'
  world_seed?: string | null
  state: 'sleeping' | 'starting' | 'active' | 'saving'
  max_players: number
  idle_sleep_seconds: number
  members: CloudWorldMemberApi[]
  settings?: {
    gamemode?: string
    difficulty?: string
    pvp?: boolean
    keep_inventory?: boolean
    mob_griefing?: boolean
    daylight_cycle?: boolean
    packages?: string[]
  } | null
  storage_size_bytes: number
  connect_host: string | null
  connect_port: number | null
  connect_address: string | null
  container_id: string | null
  last_active_at: string
  created_at: string
}

export type GuestInviteApi = {
  invite_id: string
  world_id: string
  world_name: string
  world_kind: 'realm' | 'singleplayer'
  world_state: 'sleeping' | 'starting' | 'active' | 'saving'
  host_fpixel_uuid: string
  host_username: string | null
  guest_fpixel_uuid: string
  guest_username: string | null
  tunnel_token: string
  status: 'pending' | 'consumed' | 'revoked'
  created_at: string
  expires_at: string
  consumed_at: string | null
}

export type MinigameMapApi = {
  map_id: string
  owner_fpixel_uuid: string
  build_world_id: string | null
  name: string
  gamemode: string
  min_players: number
  max_players: number
  status: 'draft' | 'in_review' | 'approved' | 'rejected'
  stage: 'building' | 'submitted' | 'live'
  live_version: number
  live_package_sha256: string | null
  live_package_path: string | null
  secondary_map_id: string | null
  secondary_status: 'in_review' | 'rejected' | null
  secondary_package_sha256: string | null
  secondary_package_path: string | null
  markers: Record<string, number>
  created_at: string
  updated_at: string
}

export type FriendEntryApi = {
  id: string
  fpixel_uuid: string
  username: string | null
  rank_id: string | null
  rank_weight: number | null
  migrated: boolean
  status: 'pending' | 'accepted' | 'declined'
  created_at: string
  updated_at: string
}

export type FriendsListApiResponse = {
  friends: FriendEntryApi[]
  incoming: FriendEntryApi[]
  outgoing: FriendEntryApi[]
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

type PlatformHttpResult = {
  status: number
  ok: boolean
  body: string
}

async function executePlatformHttp(
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: string,
): Promise<PlatformHttpResult> {
  if (isTauriRuntime()) {
    return invoke<PlatformHttpResult>('platform_http_request', {
      req: {
        url,
        method,
        headers,
        body: body ?? null,
      },
    })
  }
  const response = await fetch(url, {
    method,
    headers,
    body,
  })
  const text = await response.text()
  return {
    status: response.status,
    ok: response.ok,
    body: text,
  }
}

async function requestPlatformJson<T>(path: string, init: RequestInit): Promise<T> {
  const url = `${appConfig.platformApiUrl.replace(/\/+$/, '')}${path}`
  let response: PlatformHttpResult
  try {
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
    }
    if (init.body !== undefined && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
      headers['Content-Type'] = 'application/json'
    }
    const method = (init.method || 'GET').toUpperCase()
    const body = typeof init.body === 'string' ? init.body : undefined
    response = await executePlatformHttp(url, method, headers, body)
  } catch (err) {
    if (err instanceof TypeError || (isTauriRuntime() && typeof err === 'string')) {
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
    payload = response.body ? (JSON.parse(response.body) as Record<string, unknown>) : {}
  } catch {
    payload = {}
  }

  if (!response.ok) {
    const code = typeof payload.error === 'string' ? payload.error : `HTTP_${response.status}`
    const serverMsg = typeof payload.message === 'string' ? payload.message : `HTTP ${response.status}`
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

  async getCloudWorlds(accessToken: string, kind?: 'realm' | 'singleplayer'): Promise<{ worlds: CloudWorldApi[] }> {
    const query = kind ? `?kind=${encodeURIComponent(kind)}` : ''
    return requestPlatformJson(`/cloud-worlds${query}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },

  async createCloudWorld(
    accessToken: string,
    payload: {
      name: string
      template_id?: string
      world_kind?: 'realm' | 'singleplayer'
      seed?: string | null
      max_players?: number
      description?: string | null
      settings?: {
        gamemode?: string
        difficulty?: string
        pvp?: boolean
        keep_inventory?: boolean
        mob_griefing?: boolean
        daylight_cycle?: boolean
        packages?: string[]
      }
    },
  ): Promise<{ world: CloudWorldApi }> {
    return requestPlatformJson('/cloud-worlds', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    })
  },

  async sendGuestInvite(
    accessToken: string,
    worldId: string,
    payload: { friend_uuid?: string; identifier?: string },
  ): Promise<{ invite: GuestInviteApi }> {
    return requestPlatformJson(`/cloud-worlds/${encodeURIComponent(worldId)}/guest-invite`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    })
  },

  async getGuestInvites(accessToken: string): Promise<{ incoming: GuestInviteApi[]; outgoing: GuestInviteApi[] }> {
    return requestPlatformJson('/guest-invites', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },

  async joinGuestInvite(
    accessToken: string,
    inviteId: string,
  ): Promise<{
    world: CloudWorldApi
    invite_id: string
    tunnel_consumed: boolean
    proxy_address?: string | null
    proxy_transferred?: boolean
  }> {
    return requestPlatformJson(`/guest-invites/${encodeURIComponent(inviteId)}/join`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    })
  },

  async revokeGuestInvite(accessToken: string, inviteId: string): Promise<{ invite_id: string; status: string }> {
    return requestPlatformJson(`/guest-invites/${encodeURIComponent(inviteId)}/revoke`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    })
  },

  async startCloudWorld(accessToken: string, worldId: string): Promise<{
    world: CloudWorldApi
    engine_synced: boolean
    proxy_address?: string | null
    proxy_transferred?: boolean
  }> {
    return requestPlatformJson(`/cloud-worlds/${encodeURIComponent(worldId)}/start`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    })
  },

  async sleepCloudWorld(accessToken: string, worldId: string): Promise<{
    world: CloudWorldApi
  }> {
    return requestPlatformJson(`/cloud-worlds/${encodeURIComponent(worldId)}/sleep`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    })
  },

  async getWorldPlugins(
    accessToken: string,
    worldId: string,
  ): Promise<{
    plugins: Array<{
      name: string
      kind: 'paper_plugin' | 'lua_mod'
      filename: string
      size_bytes: number
    }>
  }> {
    return requestPlatformJson(`/cloud-worlds/${encodeURIComponent(worldId)}/plugins`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },

  async updateCloudWorld(
    accessToken: string,
    worldId: string,
    payload: {
      name?: string
      description?: string | null
      max_players?: number
      idle_sleep_seconds?: number
      settings?: {
        gamemode?: string
        difficulty?: string
        pvp?: boolean
        keep_inventory?: boolean
        mob_griefing?: boolean
        daylight_cycle?: boolean
        packages?: string[]
      }
    },
  ): Promise<{ world: CloudWorldApi }> {
    return requestPlatformJson(`/cloud-worlds/${encodeURIComponent(worldId)}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    })
  },

  async getMaps(accessToken: string, gamemode?: string): Promise<{ maps: MinigameMapApi[] }> {
    const query = gamemode ? `?gamemode=${encodeURIComponent(gamemode)}` : ''
    return requestPlatformJson(`/maps${query}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },

  async createMap(
    accessToken: string,
    payload: { name: string; gamemode: string; min_players: number; max_players: number; markers?: Record<string, number> },
  ): Promise<{ map: MinigameMapApi }> {
    return requestPlatformJson('/maps', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    })
  },

  async startMapSession(
    accessToken: string,
    mapId: string,
  ): Promise<{ map: MinigameMapApi; build_world_id: string; session_status: string }> {
    return requestPlatformJson(`/maps/${encodeURIComponent(mapId)}/start`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    })
  },

  async submitMapForReview(
    accessToken: string,
    mapId: string,
  ): Promise<{
    map: MinigameMapApi
    publish?: { packagePath: string; sha256: string; committed: boolean; pushed: boolean; warning?: string } | null
  }> {
    return requestPlatformJson(`/maps/${encodeURIComponent(mapId)}/submit-review`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    })
  },

  async getFriends(accessToken: string): Promise<FriendsListApiResponse> {
    return requestPlatformJson('/friends', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },

  async sendFriendRequest(
    accessToken: string,
    identifier: string,
  ): Promise<{ request: FriendEntryApi; accepted: boolean }> {
    return requestPlatformJson('/friends/request', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ identifier: identifier.trim() }),
    })
  },

  async acceptFriendRequest(accessToken: string, requestId: string): Promise<{ friend: FriendEntryApi }> {
    return requestPlatformJson(`/friends/${encodeURIComponent(requestId)}/accept`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    })
  },

  async declineFriendRequest(accessToken: string, requestId: string): Promise<{ id: string; status: string }> {
    return requestPlatformJson(`/friends/${encodeURIComponent(requestId)}/decline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    })
  },

  async removeFriend(accessToken: string, friendUuid: string): Promise<{ removed: boolean; friend_uuid: string }> {
    return requestPlatformJson(`/friends/${encodeURIComponent(friendUuid)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },

  async getParty(accessToken: string): Promise<import('./types').PartyOverview> {
    return requestPlatformJson('/party', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },

  async inviteToParty(
    accessToken: string,
    payload: { target_uuid?: string; identifier?: string },
  ): Promise<{ party: import('./types').PartyState; already_member?: boolean }> {
    return requestPlatformJson('/party/invite', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    })
  },

  async acceptPartyInvite(
    accessToken: string,
    partyId: string,
  ): Promise<{ party: import('./types').PartyState }> {
    return requestPlatformJson(`/party/invites/${encodeURIComponent(partyId)}/accept`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    })
  },

  async declinePartyInvite(
    accessToken: string,
    partyId: string,
    targetUuid?: string,
  ): Promise<import('./types').PartyOverview> {
    return requestPlatformJson(`/party/invites/${encodeURIComponent(partyId)}/decline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(targetUuid ? { target_uuid: targetUuid } : {}),
    })
  },

  async leaveParty(accessToken: string): Promise<{ party: null }> {
    return requestPlatformJson('/party/leave', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    })
  },

  async kickPartyMember(
    accessToken: string,
    targetUuid: string,
  ): Promise<{ party: import('./types').PartyState }> {
    return requestPlatformJson('/party/kick', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ target_uuid: targetUuid }),
    })
  },

  async updatePresence(
    accessToken: string,
    payload: {
      status: 'online' | 'in_game' | 'offline'
      activity_kind: 'launcher' | 'singleplayer' | 'realm' | 'minigame'
      activity_label?: string | null
      world_id?: string | null
    },
  ): Promise<{ presence: import('./types').PlayerPresence }> {
    return requestPlatformJson('/me/presence', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    })
  },

  async clearPresence(accessToken: string): Promise<{ ok: boolean }> {
    return requestPlatformJson('/me/presence', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },

  async getMySkin(accessToken: string): Promise<SkinResponse> {
    return requestPlatformJson('/me/skin', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },

  async uploadMySkin(
    accessToken: string,
    payload: {
      skin_png_base64: string
      skin_model: 'classic' | 'slim'
      cape_png_base64?: string | null
    },
  ): Promise<SkinResponse> {
    return requestPlatformJson('/me/skin', {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    })
  },

  async getHealth(): Promise<boolean> {
    try {
      const url = `${appConfig.platformApiUrl.replace(/\/+$/, '')}/health`
      const response = await executePlatformHttp(url, 'GET', {})
      return response.ok
    } catch {
      return false
    }
  },

  getProfile(accessToken: string): Promise<ProfileSummaryResponse> {
    return requestPlatformJson<ProfileSummaryResponse>('/me/profile', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },

  async getOptionalProfile(accessToken: string): Promise<ProfileSummaryResponse | null> {
    try {
      return await this.getProfile(accessToken)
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

export type ReleaseAssetInfo = {
  name: string
  browser_download_url: string
  size: number
}

export type ReleaseCheckResult = {
  channel: UpdateChannel
  currentVersion: string
  latestRelease: {
    tag_name: string
    name: string
    html_url: string
    published_at: string
    assets: ReleaseAssetInfo[]
  } | null
  hasUpdate: boolean
}

function normalizeTagVersion(tag: string): string {
  return tag.trim().replace(/^v/i, '')
}

function prereleaseChannelRank(pre: string): number {
  const lower = pre.toLowerCase()
  if (!lower) return 4 // stable
  if (lower.startsWith('rc')) return 3
  if (lower.startsWith('beta')) return 2
  if (lower.startsWith('canary')) return 1
  return 0
}

export function compareVersions(a: string, b: string): number {
  const normA = normalizeTagVersion(a)
  const normB = normalizeTagVersion(b)
  const [coreA, preA = ''] = normA.split('-', 2)
  const [coreB, preB = ''] = normB.split('-', 2)

  const partsA = coreA.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const partsB = coreB.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const maxCore = Math.max(partsA.length, partsB.length)
  for (let i = 0; i < maxCore; i++) {
    const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0)
    if (diff !== 0) return diff
  }

  if (preA === preB) return 0
  const rankDiff = prereleaseChannelRank(preA) - prereleaseChannelRank(preB)
  if (rankDiff !== 0) return rankDiff

  const segA = preA.split('.')
  const segB = preB.split('.')
  const maxSeg = Math.max(segA.length, segB.length)
  for (let i = 0; i < maxSeg; i++) {
    const sa = segA[i] ?? ''
    const sb = segB[i] ?? ''
    if (sa === sb) continue
    const na = /^\d+$/.test(sa) ? Number.parseInt(sa, 10) : NaN
    const nb = /^\d+$/.test(sb) ? Number.parseInt(sb, 10) : NaN
    if (!Number.isNaN(na) && !Number.isNaN(nb)) {
      return na - nb
    }
    return sa.localeCompare(sb)
  }
  return 0
}

export const updatesApi = {
  async checkForUpdate(channel: UpdateChannel): Promise<ReleaseCheckResult> {
    const response = await fetch(LAUNCHER_RELEASES_API_URL, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
      },
    })
    if (!response.ok) {
      throw new Error(`Failed to check updates (HTTP ${response.status}).`)
    }
    const releases = (await response.json()) as Array<{
      tag_name?: string
      name?: string
      html_url?: string
      published_at?: string
      draft?: boolean
      prerelease?: boolean
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>
    }>

    const matching = (Array.isArray(releases) ? releases : [])
      .filter((rel) => {
        if (rel.draft || !rel.tag_name) return false
        const tag = rel.tag_name.toLowerCase()
        if (tag.startsWith('runtime-')) return false
        if (channel === 'canary') return tag.includes('-canary')
        if (channel === 'beta') return tag.includes('-beta')
        return !rel.prerelease && !tag.includes('-')
      })
      .sort((a, b) => compareVersions(b.tag_name || '', a.tag_name || ''))

    const latest = matching[0]
    if (!latest || !latest.tag_name || !latest.html_url) {
      return {
        channel,
        currentVersion: appConfig.appVersion,
        latestRelease: null,
        hasUpdate: false,
      }
    }

    const latestVersion = normalizeTagVersion(latest.tag_name)
    const currentVersion = normalizeTagVersion(appConfig.appVersion)
    const sameChannel = channel === appConfig.updateChannel
    const hasUpdate = sameChannel
      ? compareVersions(latestVersion, currentVersion) > 0
      : latestVersion !== currentVersion

    return {
      channel,
      currentVersion: appConfig.appVersion,
      latestRelease: {
        tag_name: latest.tag_name,
        name: latest.name || latest.tag_name,
        html_url: latest.html_url,
        published_at: latest.published_at || '',
        assets: (latest.assets || [])
          .filter((a): a is ReleaseAssetInfo => Boolean(a.name && a.browser_download_url))
          .map((a) => ({
            name: a.name,
            browser_download_url: a.browser_download_url,
            size: typeof a.size === 'number' ? a.size : 0,
          })),
      },
      hasUpdate,
    }
  },
}

export type LauncherUpdateProgress = {
  stage: string
  message: string
  progress: number
}

export function findMatchingReleaseAsset(assets: ReleaseAssetInfo[]): ReleaseAssetInfo | null {
  const os = detectPlatformOs()
  if (os === 'macos') {
    return (
      assets.find((a) => a.name.toLowerCase().endsWith('aarch64.dmg')) ||
      assets.find((a) => a.name.toLowerCase().endsWith('.dmg')) ||
      null
    )
  }
  if (os === 'windows') {
    return assets.find((a) => a.name.toLowerCase().endsWith('.exe')) || null
  }
  return (
    assets.find(
      (a) => a.name.toLowerCase().endsWith('.appimage') || a.name.toLowerCase().endsWith('.deb'),
    ) || null
  )
}

export async function installLauncherUpdate(downloadUrl: string, assetName: string): Promise<string> {
  return invoke<string>('install_launcher_update', {
    downloadUrl,
    assetName,
  })
}

export async function syncRuntimePackages(channel: UpdateChannel): Promise<string[]> {
  if (!isTauriRuntime()) {
    return []
  }
  return invoke<string[]>('sync_runtime_packages', { channel })
}

export async function onLauncherUpdateProgress(
  callback: (progress: LauncherUpdateProgress) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {}
  }
  return listen<LauncherUpdateProgress>('launcher-update-progress', (event) => {
    callback(event.payload)
  })
}

export function isWorldPackage(pkg: {
  scope?: 'world' | 'client' | 'launcher' | 'runtime'
  type: 'base' | 'loader' | 'core' | 'gameplay' | 'mod'
}): boolean {
  if (pkg.scope === 'client') return false
  return pkg.scope === 'world' || pkg.type === 'mod' || pkg.type === 'gameplay'
}

export function isClientPackage(pkg: {
  scope?: 'world' | 'client' | 'launcher' | 'runtime'
}): boolean {
  return pkg.scope === 'client'
}

export function isOptionalClientPackage(pkg: {
  scope?: 'world' | 'client' | 'launcher' | 'runtime'
  type: 'base' | 'loader' | 'core' | 'gameplay' | 'mod'
}): boolean {
  return pkg.scope === 'client' && pkg.type !== 'core'
}

const CLIENT_PACKAGES_STORAGE_KEY = 'fpixel-client-packages-v1'

export async function listClientPackages(): Promise<string[]> {
  if (isTauriRuntime()) {
    return invoke<string[]>('list_client_packages')
  }
  try {
    const raw = localStorage.getItem(CLIENT_PACKAGES_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

export async function setClientPackageInstalled(
  packageId: string,
  installed: boolean,
): Promise<string[]> {
  if (isTauriRuntime()) {
    return invoke<string[]>('set_client_package_installed', { packageId, installed })
  }
  const current = new Set(await listClientPackages())
  const id = packageId.trim().toLowerCase()
  if (installed) {
    current.add(id)
  } else {
    current.delete(id)
  }
  const next = Array.from(current).sort()
  try {
    localStorage.setItem(CLIENT_PACKAGES_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage errors
  }
  return next
}

export const packagesApi = {
  registryUrl: appConfig.packagesRegistryUrl,

  async fetchRegistry(): Promise<{
    schema_version: string
    updated_at: string
    packages: Array<{
      id: string
      name: string
      type: 'base' | 'loader' | 'core' | 'gameplay' | 'mod'
      scope?: 'world' | 'client' | 'launcher' | 'runtime'
      latest: string
      target_version: string
      description: string
      author: string
      author_url?: string
      dependencies: string[]
      sha256: string
      entrypoint?: string
      mojang_manifest?: {
        version_id: string
        manifest_url: string
        patch_hooks: string[]
      }
      download_url?: string
      updated_at: string
    }>
  }> {
    if (!appConfig.packagesRegistryUrl) {
      throw new Error('VITE_PACKAGES_REGISTRY_URL is not configured.')
    }
    const response = await fetch(appConfig.packagesRegistryUrl, {
      method: 'GET',
      cache: 'no-store',
    })
    if (!response.ok) {
      throw new Error(`Failed to fetch package registry (HTTP ${response.status}).`)
    }
    const data = (await response.json()) as {
      schema_version?: string
      updated_at?: string
      packages?: unknown
    }
    if (!Array.isArray(data.packages)) {
      throw new Error('Invalid registry.json format: missing packages array.')
    }
    return {
      schema_version: data.schema_version || '1.0.0',
      updated_at: data.updated_at || '',
      packages: data.packages as Array<{
        id: string
        name: string
        type: 'base' | 'loader' | 'core' | 'gameplay' | 'mod'
        scope?: 'world' | 'client' | 'launcher' | 'runtime'
        latest: string
        target_version: string
        description: string
        author: string
        author_url?: string
        dependencies: string[]
        sha256: string
        entrypoint?: string
        mojang_manifest?: {
          version_id: string
          manifest_url: string
          patch_hooks: string[]
        }
        download_url?: string
        updated_at: string
      }>,
    }
  },
}
