package nl.fpixel.loader.map;

import com.mojang.blaze3d.platform.InputConstants;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Stream;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.renderer.BiomeColors;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Holder;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.material.MapColor;
import nl.fpixel.loader.FPixelClientRuntime;

/**
 * Xaero-style World Map engine (fpixel-world-map).
 * Uses real Minecraft 26.3 BiomeColors (grass, foliage, water), transparent water
 * blended smoothly over the real riverbed/ocean floor (exponential absorption, no
 * seagrass speckles), continuous NW directional slope lighting with canopy AO,
 * per-region GPU tile revision tracking, and caches explored chunks under:
 *   <gameDirectory>/fpixel-data/<playerId>/<worldKey>/explored-chunks-v4/<dim>/<cx>_<cz>.bin
 */
public final class FPixelWorldMapManager {
    public static final int CHUNK_SIZE = 16;
    public static final int REGION_CHUNKS = 16;
    public static final int REGION_BLOCKS = CHUNK_SIZE * REGION_CHUNKS; // 256
    private static final int EXPLORE_INTERVAL_TICKS = 10;
    private static final int SAVE_INTERVAL_TICKS = 100;
    private static final int CHUNK_FILE_BYTES = 256 * 4 + 256 * 2; // 1536 bytes

    public static final class ExploredChunk {
        public final int chunkX;
        public final int chunkZ;
        public final int[] argb = new int[256];
        public final short[] heights = new short[256];
        public volatile boolean dirty = false;

        public ExploredChunk(int chunkX, int chunkZ) {
            this.chunkX = chunkX;
            this.chunkZ = chunkZ;
        }
    }

    private static Path activeChunksDir;
    private static String activeDimension = "";
    private static final Map<Long, ExploredChunk> explored = new ConcurrentHashMap<>();
    private static final Map<Long, Integer> regionRevisions = new ConcurrentHashMap<>();
    private static volatile int revision = 0;

    private static boolean prevKeyM = false;
    private static int suppressOpenUntilTick = 0;
    private static int tickCounter = 0;

    private FPixelWorldMapManager() {}

    public static long chunkKey(int cx, int cz) {
        return (((long) cx) << 32) | (cz & 0xFFFFFFFFL);
    }

    public static long regionKey(int rx, int rz) {
        return (((long) rx) << 32) | (rz & 0xFFFFFFFFL);
    }

    public static int getRegionRevision(int rx, int rz) {
        return regionRevisions.getOrDefault(regionKey(rx, rz), 0);
    }

    private static void bumpRegionForChunk(int cx, int cz) {
        int rx = Math.floorDiv(cx, REGION_CHUNKS);
        int rz = Math.floorDiv(cz, REGION_CHUNKS);
        regionRevisions.merge(regionKey(rx, rz), 1, Integer::sum);
    }

    public static int getRevision() {
        return revision;
    }

    public static String getCurrentDimensionKey(Minecraft mc) {
        if (mc == null || mc.level == null) {
            return "minecraft:overworld";
        }
        return mc.level.dimension().identifier().toString();
    }

    public static void consumeMKey() {
        prevKeyM = true;
        suppressOpenUntilTick = tickCounter + 6;
    }

    public static void onClientTick(Minecraft mc) {
        if (mc == null) {
            return;
        }
        boolean keyM = InputConstants.isKeyDown(InputConstants.KEY_M);
        if (keyM && !prevKeyM) {
            if (mc.gui.screen() instanceof FPixelWorldMapScreen screen) {
                if (!screen.isTypingInForm()) {
                    consumeMKey();
                    screen.onClose();
                }
            } else if (mc.gui.screen() == null && mc.player != null && mc.level != null && tickCounter >= suppressOpenUntilTick) {
                openMapScreen(mc);
            }
        }
        prevKeyM = keyM;

        if (mc.level == null || mc.player == null) {
            return;
        }
        tickCounter++;
        ensureStorageMatches(mc);

        if (tickCounter % EXPLORE_INTERVAL_TICKS == 0) {
            exploreAroundPlayer(mc, 16);
        }
        if (tickCounter % SAVE_INTERVAL_TICKS == 0) {
            flushDirtyChunks();
        }
    }

    public static void openMapScreen(Minecraft mc) {
        if (mc == null || mc.level == null || mc.player == null) {
            return;
        }
        ensureStorageMatches(mc);
        exploreAroundPlayer(mc, 120);
        mc.gui.setScreen(new FPixelWorldMapScreen());
    }

    public static void toggleMapScreen(Minecraft mc) {
        if (mc == null) {
            return;
        }
        if (mc.gui.screen() instanceof FPixelWorldMapScreen) {
            mc.gui.screen().onClose();
        } else if (mc.gui.screen() == null && mc.player != null && mc.level != null) {
            openMapScreen(mc);
        }
    }

    public static ExploredChunk getExploredChunk(int cx, int cz) {
        return explored.get(chunkKey(cx, cz));
    }

    public static int getExploredChunkCount() {
        return explored.size();
    }

    /** Returns {minCx, maxCx, minCz, maxCz} across explored chunks, or null if none. */
    public static int[] getExploredBounds() {
        if (explored.isEmpty()) {
            return null;
        }
        int minCx = Integer.MAX_VALUE;
        int maxCx = Integer.MIN_VALUE;
        int minCz = Integer.MAX_VALUE;
        int maxCz = Integer.MIN_VALUE;
        for (ExploredChunk ec : explored.values()) {
            if (ec.chunkX < minCx) minCx = ec.chunkX;
            if (ec.chunkX > maxCx) maxCx = ec.chunkX;
            if (ec.chunkZ < minCz) minCz = ec.chunkZ;
            if (ec.chunkZ > maxCz) maxCz = ec.chunkZ;
        }
        return minCx <= maxCx ? new int[] { minCx, maxCx, minCz, maxCz } : null;
    }

    public static Integer getSurfaceY(int worldX, int worldZ) {
        int cx = Math.floorDiv(worldX, 16);
        int cz = Math.floorDiv(worldZ, 16);
        ExploredChunk chunk = explored.get(chunkKey(cx, cz));
        if (chunk == null) {
            return null;
        }
        int lx = Math.floorMod(worldX, 16);
        int lz = Math.floorMod(worldZ, 16);
        return (int) chunk.heights[lz * 16 + lx];
    }

    public static String getBiomeNameAt(Minecraft mc, int wx, int wz) {
        if (mc == null || mc.level == null) {
            return "";
        }
        int cx = Math.floorDiv(wx, 16);
        int cz = Math.floorDiv(wz, 16);
        LevelChunk chunk = mc.level.getChunkSource().getChunk(cx, cz, ChunkStatus.FULL, false);
        if (chunk == null) {
            return "";
        }
        Integer sy = getSurfaceY(wx, wz);
        int y = sy != null ? sy : (mc.player != null ? (int) Math.floor(mc.player.getY()) : 64);
        try {
            Holder<Biome> holder = mc.level.getBiome(new BlockPos(wx, y, wz));
            var keyOpt = holder.unwrapKey();
            if (keyOpt.isPresent()) {
                String path = keyOpt.get().identifier().getPath();
                return prettifyBiomeId(path);
            }
        } catch (Throwable ignored) {
        }
        return "";
    }

    private static String prettifyBiomeId(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String[] parts = raw.split("_");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            String p = parts[i];
            if (p.isEmpty()) continue;
            if (i > 0) sb.append(' ');
            sb.append(Character.toUpperCase(p.charAt(0)));
            if (p.length() > 1) sb.append(p.substring(1));
        }
        return sb.toString();
    }

    private static synchronized void ensureStorageMatches(Minecraft mc) {
        String dim = getCurrentDimensionKey(mc);
        Path worldDir = FPixelClientRuntime.resolveWorldStorageDir(mc);
        Path targetDir = worldDir.resolve("explored-chunks-v4").resolve(FPixelClientRuntime.sanitizeKey(dim));
        if (targetDir.equals(activeChunksDir) && dim.equals(activeDimension)) {
            return;
        }
        flushDirtyChunks();
        explored.clear();
        regionRevisions.clear();
        activeChunksDir = targetDir;
        activeDimension = dim;
        loadChunksFromDisk(targetDir);
        revision++;
    }

    private static void exploreAroundPlayer(Minecraft mc, int maxNewChunksPerScan) {
        ClientLevel level = mc.level;
        if (level == null || mc.player == null) {
            return;
        }
        int playerChunkX = Math.floorDiv((int) Math.floor(mc.player.getX()), 16);
        int playerChunkZ = Math.floorDiv((int) Math.floor(mc.player.getZ()), 16);
        int playerY = (int) Math.floor(mc.player.getY());
        boolean isNether = activeDimension.toLowerCase(Locale.ROOT).contains("nether");

        boolean anyChanged = false;
        BlockPos.MutableBlockPos pos = new BlockPos.MutableBlockPos();

        // Always refresh the immediate 3x3 chunk area around the player so edits show live
        for (int dz = -1; dz <= 1; dz++) {
            for (int dx = -1; dx <= 1; dx++) {
                int cx = playerChunkX + dx;
                int cz = playerChunkZ + dz;
                LevelChunk chunk = level.getChunkSource().getChunk(cx, cz, ChunkStatus.FULL, false);
                if (chunk != null && sampleChunk(level, chunk, cx, cz, playerY, isNether, pos)) {
                    anyChanged = true;
                }
            }
        }

        // Map all newly loaded chunks radiating outward (budgeted per scan for smooth FPS)
        int renderDist = mc.options != null ? mc.options.getEffectiveRenderDistance() : 8;
        int radius = Math.min(12, Math.max(4, renderDist));
        int sampledNew = 0;
        for (int r = 2; r <= radius && sampledNew < maxNewChunksPerScan; r++) {
            for (int dx = -r; dx <= r && sampledNew < maxNewChunksPerScan; dx++) {
                if (dx == -r || dx == r) {
                    for (int dz = -r; dz <= r && sampledNew < maxNewChunksPerScan; dz++) {
                        int cx = playerChunkX + dx;
                        int cz = playerChunkZ + dz;
                        if (explored.containsKey(chunkKey(cx, cz))) continue;
                        LevelChunk chunk = level.getChunkSource().getChunk(cx, cz, ChunkStatus.FULL, false);
                        if (chunk != null) {
                            if (sampleChunk(level, chunk, cx, cz, playerY, isNether, pos)) anyChanged = true;
                            sampledNew++;
                        }
                    }
                } else {
                    for (int dz : new int[] { -r, r }) {
                        if (sampledNew >= maxNewChunksPerScan) break;
                        int cx = playerChunkX + dx;
                        int cz = playerChunkZ + dz;
                        if (explored.containsKey(chunkKey(cx, cz))) continue;
                        LevelChunk chunk = level.getChunkSource().getChunk(cx, cz, ChunkStatus.FULL, false);
                        if (chunk != null) {
                            if (sampleChunk(level, chunk, cx, cz, playerY, isNether, pos)) anyChanged = true;
                            sampledNew++;
                        }
                    }
                }
            }
        }

        if (anyChanged) {
            revision++;
        }
    }

    private static boolean sampleChunk(
        ClientLevel level,
        LevelChunk chunk,
        int cx,
        int cz,
        int playerY,
        boolean isNether,
        BlockPos.MutableBlockPos pos
    ) {
        long key = chunkKey(cx, cz);
        ExploredChunk ec = explored.computeIfAbsent(key, k -> new ExploredChunk(cx, cz));
        if (ec.chunkX != cx || ec.chunkZ != cz) {
            ec = new ExploredChunk(cx, cz);
            explored.put(key, ec);
        }

        boolean chunkChanged = false;
        int baseX = cx * 16;
        int baseZ = cz * 16;
        short[] prevHeights = ec.heights.clone();
        BlockState[] states = new BlockState[256];

        // Pass 1: collect surface heights and states
        for (int lz = 0; lz < 16; lz++) {
            for (int lx = 0; lx < 16; lx++) {
                int wx = baseX + lx;
                int wz = baseZ + lz;
                int surfaceY = findSurfaceY(level, wx, wz, playerY, isNether, pos);
                pos.set(wx, surfaceY, wz);
                int idx = lz * 16 + lx;
                states[idx] = level.getBlockState(pos);
                ec.heights[idx] = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, surfaceY));
            }
        }

        ExploredChunk northChunk = explored.get(chunkKey(cx, cz - 1));
        ExploredChunk westChunk = explored.get(chunkKey(cx - 1, cz));
        ExploredChunk northWestChunk = explored.get(chunkKey(cx - 1, cz - 1));
        boolean[] isLeaf = new boolean[256];
        for (int i = 0; i < 256; i++) {
            String desc = states[i].getBlock().getDescriptionId();
            isLeaf[i] = desc != null && desc.toLowerCase(Locale.ROOT).contains("leaves");
        }

        // Pass 2: real biome-tinted colors + transparent water + Xaero NW slope lighting + canopy AO
        for (int lz = 0; lz < 16; lz++) {
            for (int lx = 0; lx < 16; lx++) {
                int idx = lz * 16 + lx;
                int wx = baseX + lx;
                int wz = baseZ + lz;
                int surfaceY = ec.heights[idx];
                BlockState state = states[idx];
                pos.set(wx, surfaceY, wz);

                int northY = lz > 0
                    ? ec.heights[(lz - 1) * 16 + lx]
                    : (northChunk != null ? northChunk.heights[15 * 16 + lx] : surfaceY);
                int westY = lx > 0
                    ? ec.heights[lz * 16 + (lx - 1)]
                    : (westChunk != null ? westChunk.heights[lz * 16 + 15] : surfaceY);
                int northWestY;
                if (lz > 0 && lx > 0) {
                    northWestY = ec.heights[(lz - 1) * 16 + (lx - 1)];
                } else if (lz > 0) {
                    northWestY = westChunk != null ? westChunk.heights[(lz - 1) * 16 + 15] : northY;
                } else if (lx > 0) {
                    northWestY = northChunk != null ? northChunk.heights[15 * 16 + (lx - 1)] : westY;
                } else {
                    northWestY = northWestChunk != null ? northWestChunk.heights[15 * 16 + 15] : surfaceY;
                }

                int argb;
                if (isWaterOrSubmergedPlant(state)) {
                    argb = computeTransparentWaterColor(level, wx, surfaceY, wz, northY, westY, pos, state);
                } else {
                    int baseRgb = resolveBlockRgb(level, state, pos);
                    if (baseRgb < 0) {
                        argb = 0xFF0A0C10;
                    } else {
                        float r = (baseRgb >>> 16) & 0xFF;
                        float g = (baseRgb >>> 8) & 0xFF;
                        float b = baseRgb & 0xFF;

                        // Smooth Xaero-style NW directional slope shading
                        float dhN = surfaceY - northY;
                        float dhW = surfaceY - westY;
                        float dhNW = surfaceY - northWestY;
                        float slope = Math.max(-4.0f, Math.min(4.0f, dhN * 0.50f + dhW * 0.38f + dhNW * 0.12f));
                        float shade = 1.0f + slope * 0.058f;

                        // Natural cliff contour darkening for steep height changes
                        if (Math.abs(dhN) >= 3.0f || Math.abs(dhW) >= 3.0f) {
                            shade *= 0.86f;
                        }

                        // Subtle natural elevation contrast
                        shade *= (0.96f + Math.max(-0.07f, Math.min(0.09f, (surfaceY - 64) * 0.0016f)));

                        // Lush canopy micro-variation and 1px drop-shadow AO underneath canopies
                        if (isLeaf[idx]) {
                            int hash = ((wx * 734287) ^ (wz * 912271)) & 7;
                            shade *= (0.93f + hash * 0.015f);
                        } else {
                            boolean northIsLeaves = lz > 0 && isLeaf[(lz - 1) * 16 + lx];
                            boolean westIsLeaves = lx > 0 && isLeaf[lz * 16 + (lx - 1)];
                            if ((northIsLeaves && northY > surfaceY + 1) || (westIsLeaves && westY > surfaceY + 1)) {
                                shade *= 0.84f;
                            }
                        }

                        argb = 0xFF000000
                            | (clampByte(Math.round(r * shade)) << 16)
                            | (clampByte(Math.round(g * shade)) << 8)
                            | clampByte(Math.round(b * shade));
                    }
                }

                if (ec.argb[idx] != argb || prevHeights[idx] != ec.heights[idx]) {
                    ec.argb[idx] = argb;
                    chunkChanged = true;
                }
            }
        }
        if (chunkChanged) {
            ec.dirty = true;
            bumpRegionForChunk(cx, cz);
        }
        return chunkChanged;
    }

    private static boolean isWaterOrSubmergedPlant(BlockState state) {
        if (state.is(Blocks.WATER) || state.is(Blocks.BUBBLE_COLUMN)) {
            return true;
        }
        String desc = state.getBlock().getDescriptionId();
        if (desc == null) {
            return false;
        }
        String lower = desc.toLowerCase(Locale.ROOT);
        return lower.contains("seagrass") || lower.contains("kelp") || lower.endsWith(".water");
    }

    private static int computeTransparentWaterColor(
        ClientLevel level,
        int wx,
        int surfaceY,
        int wz,
        int northY,
        int westY,
        BlockPos.MutableBlockPos pos,
        BlockState surfaceState
    ) {
        int waterCol;
        try {
            waterCol = BiomeColors.getAverageWaterColor(level, pos) & 0xFFFFFF;
        } catch (Throwable ignored) {
            waterCol = 0x3564B8;
        }
        // Soften bright biome water slightly for deep, natural Xaero-style ocean/river tones
        int wr = Math.round(((waterCol >>> 16) & 0xFF) * 0.82f);
        int wg = Math.round(((waterCol >>> 8) & 0xFF) * 0.88f);
        int wb = Math.round((waterCol & 0xFF) * 0.96f);

        int depth = 1;
        boolean hasFlora = false;
        String surfaceDesc = surfaceState.getBlock().getDescriptionId();
        if (surfaceDesc != null) {
            String sl = surfaceDesc.toLowerCase(Locale.ROOT);
            if (sl.contains("seagrass") || sl.contains("kelp")) {
                hasFlora = true;
            }
        }
        int floorRgb = 0x1E3048;
        for (int y = surfaceY - 1; y >= Math.max(-64, surfaceY - 24); y--) {
            pos.set(wx, y, wz);
            BlockState below = level.getBlockState(pos);
            if (isWaterOrSubmergedPlant(below)) {
                depth++;
                String bd = below.getBlock().getDescriptionId();
                if (bd != null) {
                    String bl = bd.toLowerCase(Locale.ROOT);
                    if (bl.contains("seagrass") || bl.contains("kelp")) {
                        hasFlora = true;
                    }
                }
            } else {
                int resolved = resolveBlockRgb(level, below, pos);
                if (resolved >= 0) {
                    floorRgb = resolved;
                }
                break;
            }
        }

        int fr = (floorRgb >>> 16) & 0xFF;
        int fg = (floorRgb >>> 8) & 0xFF;
        int fb = floorRgb & 0xFF;

        // Smooth exponential Beer-Lambert water absorption curve
        float transmittance = (float) Math.exp(-depth * 0.135);
        float depthShade = Math.max(0.56f, 0.72f + transmittance * 0.28f);

        float rF = (fr * transmittance + wr * (1.0f - transmittance)) * depthShade;
        float gF = (fg * transmittance + wg * (1.0f - transmittance)) * depthShade;
        float bF = (fb * transmittance + wb * (1.0f - transmittance)) * depthShade;

        // Subtle dark-teal shift where seagrass/kelp grows instead of bright electric speckles
        if (hasFlora) {
            rF *= 0.90f;
            gF = gF * 0.96f + 4.0f;
            bF *= 0.93f;
        }

        int r = clampByte(Math.round(rF));
        int g = clampByte(Math.round(gF));
        int b = clampByte(Math.round(bF));

        // Subtle shallow shoreline edge highlight adjacent to higher land
        if (depth <= 1 && (northY > surfaceY || westY > surfaceY)) {
            r = Math.min(255, r + 10);
            g = Math.min(255, g + 14);
            b = Math.min(255, b + 16);
        }
        return 0xFF000000 | (r << 16) | (g << 8) | b;
    }

    private static int resolveBlockRgb(ClientLevel level, BlockState state, BlockPos pos) {
        String id = state.getBlock().getDescriptionId();
        if (id != null) {
            String lower = id.toLowerCase(Locale.ROOT);
            // Real biome-tinted grass & turf
            if (lower.endsWith("grass_block") || lower.endsWith("short_grass") || lower.endsWith("tall_grass")
                || lower.endsWith("fern") || lower.endsWith("sugar_cane")) {
                try {
                    return scaleRgb(BiomeColors.getAverageGrassColor(level, pos) & 0xFFFFFF, 0.90f);
                } catch (Throwable ignored) {
                    return 0x5E9E44;
                }
            }
            // Lush tree canopies with species distinction
            if (lower.contains("leaves")) {
                if (lower.contains("cherry")) return 0xE29FB8;
                if (lower.contains("spruce")) return 0x3F6144;
                if (lower.contains("birch")) return 0x678E50;
                if (lower.contains("dark_oak")) return 0x395B2B;
                if (lower.contains("jungle")) return 0x3F7A29;
                if (lower.contains("acacia")) return 0x6C7E32;
                if (lower.contains("mangrove")) return 0x4E6E2F;
                if (lower.contains("azalea")) return 0x5D8442;
                try {
                    return scaleRgb(BiomeColors.getAverageFoliageColor(level, pos) & 0xFFFFFF, 0.80f);
                } catch (Throwable ignored) {
                    return 0x467936;
                }
            }
            if (lower.endsWith("dirt_path")) return 0x9C844F;
            if (lower.endsWith("farmland")) return 0x6C4A2E;
            if (lower.endsWith("wheat") || lower.endsWith("carrots") || lower.endsWith("potatoes") || lower.endsWith("beetroots")) return 0x8F9640;
            if (lower.endsWith("coarse_dirt")) return 0x7A583B;
            if (lower.endsWith("dirt")) return 0x845D3E;
            if (lower.endsWith("red_sand")) return 0xB8662E;
            if (lower.endsWith("sand") || lower.endsWith("sandstone")) return 0xD3C698;
            if (lower.endsWith("gravel")) return 0x827F7E;
            if (lower.endsWith("clay")) return 0x9AA1AC;
            if (lower.endsWith("snow_block")) return 0xE3E8EC;
            if (lower.endsWith("blue_ice")) return 0x72A5E8;
            if (lower.endsWith("packed_ice")) return 0x84B0EA;
            if (lower.contains("ice")) return 0x92BAEC;
            if (lower.contains("deepslate")) return 0x4C4F56;
            if (lower.endsWith("andesite")) return 0x848689;
            if (lower.endsWith("diorite")) return 0xC4C3C1;
            if (lower.endsWith("granite")) return 0x9A6C5A;
            if (lower.endsWith("stone") || lower.endsWith("cobblestone")) return 0x7D7F82;
            if (lower.contains("terracotta")) return 0x9B5C45;
            if (lower.contains("planks") || lower.endsWith("_log")) return 0x8A6A43;
            if (lower.contains("podzol")) return 0x6B4B2A;
            if (lower.contains("mud")) return 0x3D3A3C;
        }
        MapColor mapColor = state.getMapColor(level, pos);
        if (mapColor == null || mapColor.col == 0) {
            return -1;
        }
        return scaleRgb(mapColor.col & 0xFFFFFF, 0.94f);
    }

    private static int scaleRgb(int rgb, float mult) {
        int r = clampByte(Math.round(((rgb >>> 16) & 0xFF) * mult));
        int g = clampByte(Math.round(((rgb >>> 8) & 0xFF) * mult));
        int b = clampByte(Math.round((rgb & 0xFF) * mult));
        return (r << 16) | (g << 8) | b;
    }

    private static int clampByte(int v) {
        return Math.max(0, Math.min(255, v));
    }

    private static int findSurfaceY(
        ClientLevel level,
        int wx,
        int wz,
        int playerY,
        boolean isNether,
        BlockPos.MutableBlockPos pos
    ) {
        if (isNether) {
            int startY = Math.min(122, playerY + 24);
            for (int y = startY; y >= 5; y--) {
                pos.set(wx, y, wz);
                BlockState s = level.getBlockState(pos);
                if (!s.isAir()) {
                    return y;
                }
            }
            return playerY;
        }
        int y = Math.max(-64, Math.min(319, level.getHeight(Heightmap.Types.WORLD_SURFACE, wx, wz) - 1));
        for (int step = 0; step < 8 && y > -64; step++) {
            pos.set(wx, y, wz);
            BlockState s = level.getBlockState(pos);
            if (s.isAir() || isSurfaceClutter(s)) {
                y--;
            } else {
                break;
            }
        }
        return y;
    }

    private static boolean isSurfaceClutter(BlockState state) {
        String desc = state.getBlock().getDescriptionId();
        if (desc == null) return false;
        String l = desc.toLowerCase(Locale.ROOT);
        if (l.endsWith("snow_block")) return false;
        return l.endsWith("short_grass") || l.endsWith("tall_grass") || l.endsWith("fern")
            || l.endsWith("dandelion") || l.endsWith("poppy") || l.contains("tulip")
            || l.contains("orchid") || l.endsWith("allium") || l.endsWith("azure_bluet")
            || l.endsWith("oxeye_daisy") || l.endsWith("cornflower") || l.endsWith("lily_of_the_valley")
            || l.endsWith("pink_petals") || l.endsWith("wildflowers") || l.endsWith("leaf_litter")
            || l.endsWith(".bush") || l.endsWith("dead_bush") || l.endsWith("firefly_bush")
            || l.contains("torch") || l.contains("lantern") || l.contains("button")
            || l.contains("pressure_plate") || l.contains("rail") || l.contains("sign")
            || l.endsWith("vine") || l.contains("sapling") || l.endsWith("cobweb")
            || l.endsWith(".snow") || l.contains("carpet");
    }

    public static synchronized void flushDirtyChunks() {
        Path dir = activeChunksDir;
        if (dir == null) {
            return;
        }
        for (ExploredChunk ec : explored.values()) {
            if (!ec.dirty) {
                continue;
            }
            try {
                Files.createDirectories(dir);
                ByteBuffer buf = ByteBuffer.allocate(CHUNK_FILE_BYTES).order(ByteOrder.LITTLE_ENDIAN);
                for (int c : ec.argb) {
                    buf.putInt(c);
                }
                for (short h : ec.heights) {
                    buf.putShort(h);
                }
                Files.write(dir.resolve(ec.chunkX + "_" + ec.chunkZ + ".bin"), buf.array());
                ec.dirty = false;
            } catch (Exception ignored) {
            }
        }
    }

    private static void loadChunksFromDisk(Path dir) {
        if (dir == null || !Files.isDirectory(dir)) {
            return;
        }
        try (Stream<Path> files = Files.list(dir)) {
            files.filter(p -> p.getFileName().toString().endsWith(".bin")).forEach(p -> {
                String name = p.getFileName().toString();
                String stem = name.substring(0, name.length() - 4);
                int sep = stem.indexOf('_');
                if (sep <= 0) {
                    return;
                }
                try {
                    int cx = Integer.parseInt(stem.substring(0, sep));
                    int cz = Integer.parseInt(stem.substring(sep + 1));
                    byte[] raw = Files.readAllBytes(p);
                    if (raw.length != CHUNK_FILE_BYTES) {
                        return;
                    }
                    ByteBuffer buf = ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN);
                    ExploredChunk ec = new ExploredChunk(cx, cz);
                    for (int i = 0; i < 256; i++) {
                        ec.argb[i] = buf.getInt();
                    }
                    for (int i = 0; i < 256; i++) {
                        ec.heights[i] = buf.getShort();
                    }
                    ec.dirty = false;
                    explored.put(chunkKey(cx, cz), ec);
                    bumpRegionForChunk(cx, cz);
                } catch (Exception ignored) {
                }
            });
        } catch (Exception ignored) {
        }
    }
}
