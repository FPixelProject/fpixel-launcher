import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'

export type JavaInfo = {
  available: boolean
  version_raw: string | null
  major_version: number | null
}

export type LaunchProgressEvent = {
  status: 'idle' | 'launching' | 'running' | 'error'
  stage: string
  message: string
  progress: number
  world_name: string
  connect_address: string
}

export type MinecraftExitedEvent = {
  pid: number
  world_name: string
  version_id: string
  exit_code: number | null
  crashed: boolean
  crash_summary: string | null
  crash_report_path: string | null
}

export type LaunchResult = {
  pid: number
  version_id: string
  connect_address: string
  minecraft_dir: string
  instance_dir: string
  already_running: boolean
}

export type ServerListEntry = {
  name: string
  ip: string
}

export type LaunchParams = {
  worldName: string
  connectAddress: string
  readinessAddress?: string
  username: string
  fpixelUuid: string
  accessToken: string
  registryUrl?: string
  platformApiUrl?: string
  relaunchIfRunning?: boolean
  serverList?: ServerListEntry[]
  playerRank?: string
  skinUrl?: string
  capeUrl?: string
  skinModel?: 'classic' | 'slim'
  inputMode?: string
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export async function checkJava(): Promise<JavaInfo> {
  if (!isTauriRuntime()) {
    throw new Error('Java check is only available in the FPixel desktop app.')
  }
  return invoke<JavaInfo>('check_java')
}

export async function getLaunchStatus(): Promise<LaunchProgressEvent | null> {
  if (!isTauriRuntime()) {
    return null
  }
  return invoke<LaunchProgressEvent>('get_launch_status')
}

export async function launchMinecraft(params: LaunchParams): Promise<LaunchResult> {
  if (!isTauriRuntime()) {
    throw new Error('Launching Minecraft is only supported inside the FPixel desktop app.')
  }
  return invoke<LaunchResult>('launch_minecraft', {
    request: {
      world_name: params.worldName,
      connect_address: params.connectAddress,
      readiness_address: params.readinessAddress || null,
      username: params.username,
      fpixel_uuid: params.fpixelUuid,
      access_token: params.accessToken,
      registry_url: params.registryUrl || null,
      platform_api_url: params.platformApiUrl || null,
      relaunch_if_running: Boolean(params.relaunchIfRunning),
      server_list: params.serverList || [],
      player_rank: params.playerRank || null,
      skin_url: params.skinUrl || null,
      cape_url: params.capeUrl || null,
      skin_model: params.skinModel || null,
      input_mode: params.inputMode || null,
    },
  })
}

export async function syncMultiplayerServers(servers: ServerListEntry[]): Promise<void> {
  if (!isTauriRuntime()) {
    return
  }
  await invoke('sync_multiplayer_servers', { servers })
}

export async function listenLaunchProgress(
  handler: (event: LaunchProgressEvent) => void,
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null
  }
  return listen<LaunchProgressEvent>('launch-progress', (event) => {
    handler(event.payload)
  })
}

export async function listenMinecraftExited(
  handler: (event: MinecraftExitedEvent) => void,
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null
  }
  return listen<MinecraftExitedEvent>('minecraft-exited', (event) => {
    handler(event.payload)
  })
}

export type LocalWorldEndpoint = {
  world_id: string
  container_name: string
  connect_host: string
  connect_port: number
  connect_address: string
  world_dir: string
  tunnel_active: boolean
  relay_port: number | null
  tunnel_error?: string | null
}

export type LocalWorldStartParams = {
  worldId: string
  templateId?: string
  seed?: string | null
  gamemode?: string
  difficulty?: string
  pvp?: boolean
  packages?: string[]
  runtimeImage?: string
  engineWsUrl?: string
  accessToken?: string
}

export async function startLocalSingleplayerWorld(
  params: LocalWorldStartParams,
): Promise<LocalWorldEndpoint> {
  if (!isTauriRuntime()) {
    throw new Error('Local singleplayer containers are only supported in the FPixel desktop app.')
  }
  return invoke<LocalWorldEndpoint>('start_local_singleplayer_world', {
    request: {
      world_id: params.worldId,
      template_id: params.templateId || null,
      seed: params.seed || null,
      gamemode: params.gamemode || null,
      difficulty: params.difficulty || null,
      pvp: typeof params.pvp === 'boolean' ? params.pvp : null,
      packages: params.packages || null,
      runtime_image: params.runtimeImage || null,
      engine_ws_url: params.engineWsUrl || null,
      access_token: params.accessToken || null,
    },
  })
}

export async function stopLocalSingleplayerWorld(worldId: string): Promise<void> {
  if (!isTauriRuntime()) {
    return
  }
  await invoke('stop_local_singleplayer_world', { worldId })
}
