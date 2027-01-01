export type PlayMode = 'Singleplayer' | 'Realms' | 'Minigames'

export type Recent = {
  worldId?: string
  name: string
  mode: PlayMode
  time: number
  art: number
}

export type Notify = (message: string) => void

export type Look = {
  preset: number
  slim: boolean
  skin: string
  cape: string
}

export type WorldRules = {
  gamemode: string
  difficulty: string
  sleep: string
  pvp: boolean
  keep: boolean
  grief: boolean
  daylight: boolean
}

export type WorldMember = {
  fpixel_uuid: string
  role: string
  username: string | null
  rank_id: string | null
  rank_weight?: number | null
  migrated: boolean
}

export type WorldOwner = {
  fpixel_uuid: string
  username: string | null
  rank_id: string | null
  rank_weight?: number | null
  migrated: boolean
}

export type WorldPluginEntry = {
  name: string
  kind: 'paper_plugin' | 'lua_mod'
  filename: string
  size_bytes: number
}

export type World = {
  worldId?: string
  worldKind?: 'realm' | 'singleplayer'
  seed?: string | null
  name: string
  description?: string | null
  status: string
  info: string
  type: string
  size: number
  art: number
  maxPlayers?: number
  idleSleepSeconds?: number
  connectHost?: string | null
  connectPort?: number | null
  connectAddress?: string | null
  owner?: WorldOwner
  members?: WorldMember[]
  rules?: WorldRules
  packages?: string[]
}

export type GuestInvite = {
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

export type MinigameMapStatus = 'draft' | 'in_review' | 'approved' | 'rejected'
export type MinigameMapStage = 'building' | 'submitted' | 'live'

export type MinigameMap = {
  map_id: string
  owner_fpixel_uuid: string
  build_world_id: string | null
  name: string
  gamemode: string
  min_players: number
  max_players: number
  status: MinigameMapStatus
  stage: MinigameMapStage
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

export type PlayerPresence = {
  online: boolean
  status: 'offline' | 'online' | 'in_game'
  activity_kind: 'launcher' | 'singleplayer' | 'realm' | 'minigame' | null
  activity_label: string | null
  world_id: string | null
  updated_at: string | null
}

export type FriendEntry = {
  id: string
  fpixel_uuid: string
  username: string | null
  rank_id: string | null
  rank_weight: number | null
  migrated: boolean
  status: 'pending' | 'accepted' | 'declined'
  presence?: PlayerPresence
  created_at: string
  updated_at: string
}

export type FriendsResponse = {
  friends: FriendEntry[]
  incoming: FriendEntry[]
  outgoing: FriendEntry[]
}

export type PartyMember = {
  fpixel_uuid: string
  username: string | null
  rank_id: string | null
  rank_weight: number | null
  migrated: boolean
  is_leader: boolean
  presence?: PlayerPresence
}

export type PartyInviteEntry = {
  fpixel_uuid: string
  username: string | null
  rank_id: string | null
  rank_weight: number | null
  migrated: boolean
}

export type PartyState = {
  party_id: string
  leader_uuid: string
  max_members: number
  members: PartyMember[]
  pending_invites: PartyInviteEntry[]
  created_at: string
  updated_at: string
}

export type PartyIncomingInvite = {
  party_id: string
  leader_uuid: string
  leader_username: string | null
  leader_rank_id: string | null
  leader_migrated: boolean
  member_count: number
  max_members: number
  updated_at: string
}

export type PartyOverview = {
  party: PartyState | null
  incoming_invites: PartyIncomingInvite[]
}

export type StagedArena = {
  name: string
  game: string
  min: number
  max: number
  markers: Record<string, number>
}

export type GameInfo = {
  name: string
  count: number
  color: string
  tag: string
}

export type Member = {
  name: string
  type: string
  input: string
  tone: string
  color: string
  skin: string
  status: string
}

export type OnlineFriend = {
  name: string
  activity: string
  game: string
  art: number
  mode: PlayMode
}

export type Kind =
  | 'sword'
  | 'pick'
  | 'bow'
  | 'stone'
  | 'wood'
  | 'grass'
  | 'apple'
  | 'red'
  | 'torch'
  | 'diamond'
  | 'helmet'
  | 'chest'
  | 'legs'
  | 'boots'
  | 'shield'
  | 'ingot'
  | 'stick'
  | 'bench'
  | 'repeater'

export type Item = {
  id: Kind
  n: number
  durability?: number
}

export type Area = 'bag' | 'chest' | 'kit' | 'craft'

export type Inventory = Record<Area, (Item | null)[]>

export type SlotRef = {
  area: Area
  i: number
}

export type PackageKind = 'Core' | 'Gameplay' | 'Mod'

export type PackageEntry = {
  id: string
  kind: PackageKind
  version: string
  latest?: string
  active: boolean
  locked?: boolean
  description: string
  author: string
  size: string
  dependencies: string[]
}

export type RegistryPackageType = 'base' | 'loader' | 'core' | 'gameplay' | 'mod'

export type MojangManifestRef = {
  version_id: string
  manifest_url: string
  patch_hooks: string[]
}

export type RegistryPackage = {
  id: string
  name: string
  type: RegistryPackageType
  scope?: 'world' | 'client' | 'launcher' | 'runtime'
  latest: string
  target_version: string
  description: string
  author: string
  author_url?: string
  dependencies: string[]
  sha256: string
  entrypoint?: string
  mojang_manifest?: MojangManifestRef
  download_url?: string
  updated_at: string
}

export type PackagesRegistry = {
  schema_version: string
  updated_at: string
  packages: RegistryPackage[]
}

export type AuthProfile = {
  fpixel_uuid: string
  username: string
  email: string
  rank: string | null
  rankWeight?: number | null
  coins: number
  level?: number
  experience?: number
  stats?: Record<string, Record<string, number>>
  isOfflinePreview?: boolean
}

export type AuthSession = {
  profile: AuthProfile
  accessToken: string
  refreshToken: string
  expiresAt: string
}

