package nl.fpixel.loader.map;

import com.mojang.blaze3d.platform.InputConstants;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Stream;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.material.MapColor;
import nl.fpixel.loader.FPixelClientRuntime;

/**
 * Per-world, per-player 3x3 chunk exploration World Map engine (fpixel-world-map).
 * Explores ONLY the 3x3 chunk area around the player as they travel, caches terrain
 * colors + surface heights to disk under:
 *   <gameDirectory>/fpixel-data/<playerId>/<worldKey>/explored-chunks/<dim>/<cx>_<cz>.bin
 */
public final class FPixelWorldMapManager {
    public static final int CHUNK_SIZE = 16;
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
    private static volatile int revision = 0;

    private static boolean prevKeyM = false;
    private static int suppressOpenUntilTick = 0;
    private static int tickCounter = 0;

    private FPixelWorldMapManager() {}

    public static long chunkKey(int cx, int cz) {
        return (((long) cx) << 32) | (cz & 0xFFFFFFFFL);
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
            exploreAroundPlayer(mc, 12);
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
        exploreAroundPlayer(mc, 48);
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

    private static synchronized void ensureStorageMatches(Minecraft mc) {
        String dim = getCurrentDimensionKey(mc);
        Path worldDir = FPixelClientRuntime.resolveWorldStorageDir(mc);
        Path targetDir = worldDir.resolve("explored-chunks-v2").resolve(FPixelClientRuntime.sanitizeKey(dim));
        if (targetDir.equals(activeChunksDir) && dim.equals(activeDimension)) {
            return;
        }
        flushDirtyChunks();
        explored.clear();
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
        boolean isNether = activeDimension.toLowerCase(java.util.Locale.ROOT).contains("nether");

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

        // Also map newly loaded chunks radiating outward around the player (budgeted per tick)
        int renderDist = mc.options != null ? mc.options.getEffectiveRenderDistance() : 8;
        int radius = Math.min(12, Math.max(4, renderDist));
        int sampledNew = 0;
        for (int r = 2; r <= radius && sampledNew < maxNewChunksPerScan; r++) {
            for (int dx = -r; dx <= r && sampledNew < maxNewChunksPerScan; dx++) {
                int[] dzList = (dx == -r || dx == r) ? null : new int[] { -r, r };
                if (dzList == null) {
                    for (int dz = -r; dz <= r && sampledNew < maxNewChunksPerScan; dz++) {
                        int cx = playerChunkX + dx;
                        int cz = playerChunkZ + dz;
                        if (explored.containsKey(chunkKey(cx, cz))) {
                            continue;
                        }
                        LevelChunk chunk = level.getChunkSource().getChunk(cx, cz, ChunkStatus.FULL, false);
                        if (chunk != null) {
                            if (sampleChunk(level, chunk, cx, cz, playerY, isNether, pos)) {
                                anyChanged = true;
                            }
                            sampledNew++;
                        }
                    }
                } else {
                    for (int dz : dzList) {
                        if (sampledNew >= maxNewChunksPerScan) {
                            break;
                        }
                        int cx = playerChunkX + dx;
                        int cz = playerChunkZ + dz;
                        if (explored.containsKey(chunkKey(cx, cz))) {
                            continue;
                        }
                        LevelChunk chunk = level.getChunkSource().getChunk(cx, cz, ChunkStatus.FULL, false);
                        if (chunk != null) {
                            if (sampleChunk(level, chunk, cx, cz, playerY, isNether, pos)) {
                                anyChanged = true;
                            }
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

        // Pass 1: collect surface heights and block states for smooth 2D directional shading
        for (int lz = 0; lz < 16; lz++) {
            for (int lx = 0; lx < 16; lx++) {
                int wx = baseX + lx;
                int wz = baseZ + lz;
                int surfaceY = findSurfaceY(level, wx, wz, playerY, isNether, pos);
                pos.set(wx, surfaceY, wz);
                int idx = lz * 16 + lx;
                states[idx] = level.getBlockState(pos);
                short sy = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, surfaceY));
                ec.heights[idx] = sy;
            }
        }

        // Cross-chunk neighbor caches for seamless borders
        ExploredChunk northChunk = explored.get(chunkKey(cx, cz - 1));
        ExploredChunk westChunk = explored.get(chunkKey(cx - 1, cz));

        // Pass 2: Xaero-style continuous topographic slope shading & smooth water depth gradient
        for (int lz = 0; lz < 16; lz++) {
            for (int lx = 0; lx < 16; lx++) {
                int idx = lz * 16 + lx;
                int wx = baseX + lx;
                int wz = baseZ + lz;
                int surfaceY = ec.heights[idx];
                BlockState state = states[idx];
                pos.set(wx, surfaceY, wz);
                MapColor mapColor = state.getMapColor(level, pos);

                int northY = lz > 0
                    ? ec.heights[(lz - 1) * 16 + lx]
                    : (northChunk != null ? northChunk.heights[15 * 16 + lx] : surfaceY);
                int westY = lx > 0
                    ? ec.heights[lz * 16 + (lx - 1)]
                    : (westChunk != null ? westChunk.heights[lz * 16 + 15] : surfaceY);

                int argb;
                if (mapColor == null || mapColor.col == 0) {
                    argb = 0xFF0E131D;
                } else if (state.is(Blocks.WATER)) {
                    int depth = computeWaterDepth(level, wx, surfaceY, wz, pos);
                    float t = Math.min(1.0f, depth / 14.0f);
                    // Smooth shallow-to-deep blue gradient (#3574B8 -> #183A72)
                    int r = Math.round(0x35 + (0x18 - 0x35) * t);
                    int g = Math.round(0x74 + (0x3A - 0x74) * t);
                    int b = Math.round(0xB8 + (0x72 - 0xB8) * t);
                    // Subtle shoreline brighten next to higher land
                    if (northY > surfaceY || westY > surfaceY) {
                        r = Math.min(255, r + 14);
                        g = Math.min(255, g + 16);
                        b = Math.min(255, b + 12);
                    }
                    argb = 0xFF000000 | (r << 16) | (g << 8) | b;
                } else {
                    int base = mapColor.col;
                    float r = ((base >>> 16) & 0xFF);
                    float g = ((base >>> 8) & 0xFF);
                    float b = (base & 0xFF);

                    // Dark-mode natural exposure balance + richer canopy contrast for leaves
                    String descId = state.getBlock().getDescriptionId();
                    float exposure = descId != null && descId.contains("leaves") ? 0.84f : 0.90f;

                    // Continuous 2D directional slope lighting
                    float dhN = surfaceY - northY;
                    float dhW = surfaceY - westY;
                    float slope = Math.max(-5.0f, Math.min(5.0f, dhN * 0.65f + dhW * 0.35f));
                    float shade = 1.0f + slope * 0.055f;

                    // Crisp cliff contour darkening for steep height drops
                    if (Math.abs(dhN) >= 3.0f || Math.abs(dhW) >= 3.0f) {
                        shade *= 0.84f;
                    }

                    // Gentle checkerboard-free micro-depth modulation on elevation
                    shade *= (0.94f + Math.max(-0.08f, Math.min(0.10f, (surfaceY - 64) * 0.0018f)));

                    int ri = clampByte(Math.round(r * exposure * shade));
                    int gi = clampByte(Math.round(g * exposure * shade));
                    int bi = clampByte(Math.round(b * exposure * shade));
                    argb = 0xFF000000 | (ri << 16) | (gi << 8) | bi;
                }

                if (ec.argb[idx] != argb || prevHeights[idx] != ec.heights[idx]) {
                    ec.argb[idx] = argb;
                    chunkChanged = true;
                }
            }
        }
        if (chunkChanged) {
            ec.dirty = true;
        }
        return chunkChanged;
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
        int y = level.getHeight(Heightmap.Types.WORLD_SURFACE, wx, wz) - 1;
        return Math.max(-64, Math.min(319, y));
    }

    private static int computeWaterDepth(ClientLevel level, int wx, int surfaceY, int wz, BlockPos.MutableBlockPos pos) {
        int depth = 0;
        for (int y = surfaceY - 1; y >= Math.max(-64, surfaceY - 12); y--) {
            pos.set(wx, y, wz);
            if (level.getBlockState(pos).is(Blocks.WATER)) {
                depth++;
            } else {
                break;
            }
        }
        return depth;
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
                } catch (Exception ignored) {
                }
            });
        } catch (Exception ignored) {
        }
    }
}
