export type PlayMode = 'Singleplayer' | 'Realms' | 'Minigames'

export type Recent = {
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

export type World = {
  name: string
  status: string
  info: string
  type: string
  size: number
  art: number
  rules?: WorldRules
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

export type AuthProfile = {
  fpixel_uuid: string
  username: string
  email: string
  rank: string
  coins: number
  isOfflinePreview?: boolean
}

export type AuthSession = {
  profile: AuthProfile
  accessToken: string
  refreshToken: string
  expiresAt: string
}

