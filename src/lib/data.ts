import type { GameInfo, Inventory, Item, Kind, Member, OnlineFriend, World, WorldRules } from './types'

export const games: GameInfo[] = [
  { name: 'Bedwars', count: 1284, color: '#ff8a77', tag: 'TEAM PVP' },
  { name: 'TNTRun', count: 643, color: '#ffc584', tag: 'ARCADE' },
  { name: 'Sumo', count: 312, color: '#d5a9ff', tag: 'DUELS' },
  { name: 'MurderMystery', count: 897, color: '#7dd8ff', tag: 'MYSTERY' },
  { name: 'PropHunt', count: 476, color: '#94e6aa', tag: 'HIDE & SEEK' },
]

export const fmt = (n: number) => n.toLocaleString('en-US')

export const members: Member[] = [
  { name: 'Jay_V0', type: 'PC', input: 'keyboard', tone: '#46d4dc', color: '#382723', skin: '#dba57c', status: 'Party leader' },
  { name: 'VoidBuilder', type: 'Java', input: 'keyboard', tone: '#a997f1', color: '#37275c', skin: '#ce9ddc', status: 'In lobby' },
  { name: 'PixelRift', type: 'Bedrock', input: 'pad', tone: '#81c99b', color: '#24523a', skin: '#b8dfab', status: 'In lobby' },
]

export const launcherTabs = [
  { name: 'Home', label: 'Home', icon: 'home' },
  { name: 'Skin & Cape Studio', label: 'Skin', icon: 'skin' },
  { name: 'Cloud Worlds', label: 'Realms', icon: 'cloud' },
  { name: 'Controls', label: 'Controls', icon: 'pad' },
  { name: 'Minigame Map Maker', label: 'Map Maker', icon: 'grid' },
  { name: 'Packages', label: 'Packages', icon: 'box' },
]

export const overlayTabs = [
  { name: 'In-Game Title & Main Menu', icon: 'home' },
  { name: 'Player Inventory & Crafting', icon: 'grid' },
  { name: 'Double Chest Storage', icon: 'box' },
  { name: 'In-Game HUD & Radial Wheel', icon: 'pad' },
]

export const playModes = [
  { name: 'Singleplayer', detail: 'Local Worlds', icon: 'cube', tone: '#a4ebb0' },
  { name: 'Realms', detail: 'Shared Cloud Worlds', icon: 'cloud', tone: '#74d5ff' },
  { name: 'Minigames', detail: 'Lobbies & Queues', icon: 'pad', tone: '#d6b8ff' },
] as const

export const timeAgo = (time: number) => {
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000))
  return minutes === 0
    ? 'Just now'
    : minutes < 60
      ? `${minutes}m ago`
      : minutes < 1440
        ? `${Math.floor(minutes / 60)}h ago`
        : minutes < 2880
          ? 'Yesterday'
          : `${Math.floor(minutes / 1440)}d ago`
}

export const descriptions = [
  'Your gateway to the FPixel network.',
  'Customize your look for the next adventure.',
  'Build, explore, and manage your shared worlds.',
  'Tune and remap your input devices.',
  'Build and test custom arenas for the FPixel minigame network.',
  'Manage the modules and mods in your FPixel preview.',
]

export const onlineFriends: OnlineFriend[] = [
  { name: 'VoidBuilder', activity: 'Playing Bedwars', game: 'Bedwars', art: 0, mode: 'Minigames' },
  { name: 'PixelRift', activity: "In Jay's Survival Base", game: "Jay's Survival Base", art: 5, mode: 'Realms' },
]

export const offlineFriends = ['RedstoneKit', 'Blocksmith']

export const presenceOptions = ['Online', 'Away', 'Do Not Disturb']

export const defaultRules: WorldRules = {
  gamemode: 'Survival',
  difficulty: 'Normal',
  sleep: '5m',
  pvp: true,
  keep: false,
  grief: true,
  daylight: true,
}

export const initialWorlds: World[] = [
  { name: "Jay's Survival Base", status: 'ACTIVE', info: '2/8 players', type: 'Survival', size: 42, art: 5 },
  { name: 'Void Arena', status: 'SLEEPING', info: 'Auto-sleep 5m', type: 'Void Arena', size: 42, art: 2 },
  { name: 'Creative Plot', status: 'SAVING', info: 'Syncing snapshot', type: 'Creative Flat', size: 42, art: 4 },
]

export const sleepText = (sleep: string) => (sleep === 'Never' ? 'Auto-sleep off' : `Auto-sleep ${sleep}`)

export const keyboardDefaults: string[][] = [
  ['Move Forward', 'KeyW', 'W'],
  ['Move Left', 'KeyA', 'A'],
  ['Move Back', 'KeyS', 'S'],
  ['Move Right', 'KeyD', 'D'],
  ['Jump', 'Space', 'Space'],
  ['Attack', 'Mouse0', 'LMB'],
  ['Use / Place', 'Mouse2', 'RMB'],
  ['Sprint', 'ControlLeft', 'Left Ctrl'],
  ['Sneak', 'ShiftLeft', 'Left Shift'],
  ['Inventory', 'KeyE', 'E'],
  ['Radial Wheel', 'KeyR', 'R'],
  ['Friends List', 'KeyF', 'F'],
  ...Array.from({ length: 9 }, (_, i) => [`Hotbar ${i + 1}`, `Digit${i + 1}`, String(i + 1)]),
]

export const itemData: Record<Kind, readonly [string, string, string, string]> = {
  sword: ['Diamond Sword', '7 attack damage · 1.6 attack speed', '#59e7d3', 'Combat'],
  pick: ['Diamond Pickaxe', '5 attack damage · Mining tool', '#5bded4', 'Tools'],
  bow: ['Bow', 'Ranged weapon · Draw to charge', '#dbac73', 'Combat'],
  stone: ['Cobblestone', 'Building block · Stack limit 64', '#9fabb1', 'Building'],
  wood: ['Oak Planks', 'Building block · Stack limit 64', '#d6a66c', 'Building'],
  grass: ['Grass Block', 'Building block · Stack limit 64', '#83ba61', 'Building'],
  apple: ['Golden Apple', 'Food · Absorption and regeneration', '#ffd64f', 'Combat'],
  red: ['Redstone Dust', 'Signal component · Stack limit 64', '#ec5c5b', 'Redstone'],
  torch: ['Torch', 'Light level 14 · Stack limit 64', '#ffd491', 'Tools'],
  diamond: ['Diamond', 'Crafting material · Stack limit 64', '#82f9ea', 'Tools'],
  helmet: ['Iron Helmet', '+2 armor · Head slot', '#d1d8e3', 'Combat'],
  chest: ['Iron Chestplate', '+6 armor · Chest slot', '#d1d8e3', 'Combat'],
  legs: ['Iron Leggings', '+5 armor · Legs slot', '#d1d8e3', 'Combat'],
  boots: ['Iron Boots', '+2 armor · Feet slot', '#d1d8e3', 'Combat'],
  shield: ['Shield', 'Blocks frontal attacks · Offhand', '#c7aa83', 'Combat'],
  ingot: ['Iron Ingot', 'Crafting material · Stack limit 64', '#d1d8e3', 'Tools'],
  stick: ['Stick', 'Crafting material · Stack limit 64', '#c38b53', 'Tools'],
  bench: ['Crafting Table', 'Crafting station · Stack limit 64', '#d6a66c', 'Building'],
  repeater: ['Redstone Repeater', 'Repeats a redstone signal', '#f18079', 'Redstone'],
}

export const item = (id: Kind, n = 1, durability?: number): Item => ({ id, n, durability })

export const stackMax = (it: Item) =>
  it.durability !== undefined || ['sword', 'pick', 'bow', 'helmet', 'chest', 'legs', 'boots', 'shield'].includes(it.id)
    ? 1
    : 64

export const empty = (n: number) => Array<Item | null>(n).fill(null)

export function makeInventory(): Inventory {
  return {
    bag: [
      item('stone', 32),
      item('wood', 36),
      item('grass', 8),
      item('diamond', 12),
      item('ingot', 22),
      item('red', 28),
      item('wood', 14),
      item('stick', 16),
      item('red', 5),
      item('stone', 18),
      item('torch', 24),
      item('apple', 3),
      ...empty(15),
      item('sword', 1, 83),
      item('pick', 1, 63),
      item('bow', 1, 52),
      item('stone', 10),
      item('wood', 12),
      item('apple', 4),
      item('torch', 10),
      null,
      null,
    ],
    chest: [
      item('stone', 44),
      item('wood', 20),
      item('torch', 35),
      item('diamond', 17),
      item('grass', 32),
      item('red', 56),
      item('ingot', 64),
      item('stick', 34),
      item('apple', 12),
      item('stone', 64),
      item('stone', 36),
      item('wood', 64),
      item('ingot', 18),
      item('bow', 1, 93),
      item('shield', 1, 75),
      item('bench', 5),
      item('repeater', 8),
      item('red', 20),
      ...empty(36),
    ],
    kit: [item('helmet', 1, 80), item('chest', 1, 76), item('legs', 1, 67), item('boots', 1, 85), item('shield', 1, 64)],
    craft: empty(4),
  }
}

export const recipes: { out: Kind; requires: [Kind, number][]; count: number }[] = [
  { out: 'bench', requires: [['wood', 4]], count: 1 },
  { out: 'stick', requires: [['wood', 2]], count: 4 },
  { out: 'sword', requires: [['diamond', 2], ['stick', 1]], count: 1 },
  { out: 'torch', requires: [['red', 1], ['stick', 1]], count: 2 },
  { out: 'repeater', requires: [['red', 2], ['stone', 2]], count: 1 },
  { out: 'shield', requires: [['wood', 3], ['ingot', 1]], count: 1 },
]

export function sorted(items: (Item | null)[], merge: boolean) {
  const result: Item[] = []
  items
    .filter((x): x is Item => Boolean(x))
    .sort((a, b) => itemData[a.id][0].localeCompare(itemData[b.id][0]))
    .forEach((entry) => {
      let remaining = entry.n
      if (merge) {
        for (const r of result) {
          if (r.id === entry.id) {
            const n = Math.min(remaining, stackMax(r) - r.n)
            r.n += n
            remaining -= n
          }
        }
      }
      if (remaining) result.push({ ...entry, n: remaining })
    })
  return [...result, ...empty(items.length - result.length)]
}
