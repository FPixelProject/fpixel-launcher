package nl.fpixel.loader.map;

import com.mojang.blaze3d.platform.NativeImage;
import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.renderpearl.api.textures.AddressMode;
import com.mojang.renderpearl.api.textures.FilterMode;
import com.mojang.renderpearl.api.textures.GpuSampler;
import com.mojang.renderpearl.api.textures.GpuTextureView;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Properties;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.resources.Identifier;
import nl.fpixel.loader.FPixelClientRuntime;
import nl.fpixel.loader.FPixelContainerScreen;
import nl.fpixel.loader.waypoints.FPixelWaypointManager;
import nl.fpixel.loader.waypoints.FPixelWaypointManager.Waypoint;

/**
 * Circular top-left Minimap HUD package (fpixel-minimap).
 * Reuses FPixelWorldMapManager's explored terrain cache and FPixelWaypointManager's
 * per-world waypoints (with custom hex colors and initials badges clamped smoothly
 * to the circle rim when distant).
 */
public final class FPixelMinimapHud {
    private static final Identifier TEX_ID = Identifier.fromNamespaceAndPath("fpixel", "minimap_circle");
    private static final int TEX_SIZE = 128;
    private static final int MAP_X = 10;
    private static final int MAP_Y = 10;
    private static final int MAP_SIZE = 88;
    private static final float CENTER_X = MAP_X + MAP_SIZE / 2.0f; // 54
    private static final float CENTER_Y = MAP_Y + MAP_SIZE / 2.0f; // 54
    private static final float BLOCKS_PER_TEX_PX = 1.0f / 1.35f; // ~88 blocks diameter visible
    private static final double WAYPOINT_RIM_RADIUS = 39.0;

    private static final int COL_VOID = 0xD8090B10;
    private static final int COL_BEZEL = 0xEE0B0E14;
    private static final int COL_RIM = 0xCC3C4B64;
    private static final int COL_RIM_NORTH = 0xDD57C7FF;
    private static final int COL_ICE = 0xFF57C7FF;
    private static final int COL_MUTED = 0xFFB0BEC5;
    private static final int COL_TEXT = 0xFFFFFFFF;
    private static final int COL_PILL_BG = 0xB8090B10;
    private static final int COL_PILL_BORDER = 0x663A4356;

    private static boolean configLoaded = false;
    private static boolean enabled = true;

    private static DynamicTexture texture;
    private static int lastPx = Integer.MIN_VALUE;
    private static int lastPz = Integer.MIN_VALUE;
    private static int lastRev = -1;
    private static String lastDim = "";

    private FPixelMinimapHud() {}

    public static boolean isEnabled() {
        ensureConfigLoaded();
        return enabled;
    }

    public static void toggleEnabled() {
        ensureConfigLoaded();
        enabled = !enabled;
        saveConfig();
    }

    private static Path configPath(Minecraft mc) {
        return mc.gameDirectory.toPath().resolve("fpixel-data").resolve("client-packages.properties");
    }

    private static void ensureConfigLoaded() {
        if (configLoaded) {
            return;
        }
        Minecraft mc = Minecraft.getInstance();
        if (mc == null || mc.gameDirectory == null) {
            return;
        }
        configLoaded = true;
        Path path = configPath(mc);
        if (!Files.isRegularFile(path)) {
            return;
        }
        try (InputStream in = Files.newInputStream(path)) {
            Properties props = new Properties();
            props.load(in);
            String val = props.getProperty("fpixel-minimap");
            if (val != null) {
                enabled = Boolean.parseBoolean(val.trim());
            }
        } catch (Exception ignored) {
        }
    }

    private static void saveConfig() {
        Minecraft mc = Minecraft.getInstance();
        if (mc == null || mc.gameDirectory == null) {
            return;
        }
        Path path = configPath(mc);
        Properties props = new Properties();
        try {
            if (Files.isRegularFile(path)) {
                try (InputStream in = Files.newInputStream(path)) {
                    props.load(in);
                }
            }
            Files.createDirectories(path.getParent());
            props.setProperty("fpixel-minimap", Boolean.toString(enabled));
            try (OutputStream out = Files.newOutputStream(path)) {
                props.store(out, "FPixel v3 client package settings");
            }
        } catch (Exception ignored) {
        }
    }

    public static void render(GuiGraphicsExtractor gui) {
        if (gui == null) {
            return;
        }
        Minecraft mc = Minecraft.getInstance();
        if (mc == null || mc.level == null || mc.player == null || mc.gui.screen() != null) {
            return;
        }
        if (!isEnabled()) {
            return;
        }

        int px = (int) Math.floor(mc.player.getX());
        int py = (int) Math.floor(mc.player.getY());
        int pz = (int) Math.floor(mc.player.getZ());
        int rev = FPixelWorldMapManager.getRevision();
        String dim = FPixelWorldMapManager.getCurrentDimensionKey(mc);

        if (texture == null || px != lastPx || pz != lastPz || rev != lastRev || !dim.equals(lastDim)) {
            rebuildTexture(mc, px, pz, rev, dim);
        }

        GpuTextureView view = texture != null ? texture.getTextureView() : null;
        if (view != null) {
            GpuSampler sampler = RenderSystem.getSamplerCache().getSampler(
                AddressMode.CLAMP_TO_EDGE,
                AddressMode.CLAMP_TO_EDGE,
                FilterMode.LINEAR,
                FilterMode.NEAREST,
                false
            );
            gui.blit(
                view,
                sampler,
                MAP_X,
                MAP_Y,
                MAP_X + MAP_SIZE,
                MAP_Y + MAP_SIZE,
                0.0f,
                1.0f,
                0.0f,
                1.0f
            );
        }

        Font font = mc.font;
        int cx = Math.round(CENTER_X);
        int cy = Math.round(CENTER_Y);

        // Cardinal markers around the circle rim
        gui.text(font, "N", cx - 2, MAP_Y + 2, COL_ICE, true);
        gui.text(font, "S", cx - 2, MAP_Y + MAP_SIZE - 10, COL_MUTED, true);
        gui.text(font, "W", MAP_X + 3, cy - 3, COL_MUTED, true);
        gui.text(font, "E", MAP_X + MAP_SIZE - 8, cy - 3, COL_MUTED, true);

        // Waypoints (in-circle or smoothly clamped to rim edge)
        List<Waypoint> wps = FPixelWaypointManager.getWaypoints(mc);
        double guiPxPerBlock = (MAP_SIZE / (double) TEX_SIZE) / BLOCKS_PER_TEX_PX;
        double playerX = mc.player.getX();
        double playerZ = mc.player.getZ();

        for (Waypoint wp : wps) {
            if (!wp.dimension().equalsIgnoreCase(dim)) {
                continue;
            }
            double dx = (wp.x() - playerX) * guiPxPerBlock;
            double dz = (wp.z() - playerZ) * guiPxPerBlock;
            double dist = Math.hypot(dx, dz);
            if (dist > WAYPOINT_RIM_RADIUS) {
                double scale = WAYPOINT_RIM_RADIUS / dist;
                dx *= scale;
                dz *= scale;
            }
            int wx = (int) Math.round(CENTER_X + dx);
            int wz = (int) Math.round(CENTER_Y + dz);

            String initials = FPixelWaypointManager.waypointInitials(wp.name());
            int textCol = FPixelWaypointManager.contrastingTextColor(wp.color());
            int badgeW = Math.max(10, font.width(initials) + 4);
            int badgeH = 10;
            int bx1 = wx - badgeW / 2;
            int by1 = wz - badgeH / 2;

            gui.fill(bx1 - 1, by1 - 1, bx1 + badgeW + 1, by1 + badgeH + 1, 0xFF000000);
            gui.fill(bx1, by1, bx1 + badgeW, by1 + badgeH, wp.color());
            gui.text(font, initials, bx1 + (badgeW - font.width(initials)) / 2, by1 + 1, textCol, false);
        }

        // Directional player arrow at minimap center
        double yawRad = Math.toRadians(mc.player.getYRot());
        double dirX = -Math.sin(yawRad);
        double dirZ = Math.cos(yawRad);
        int tipX = cx + (int) Math.round(dirX * 6.0);
        int tipZ = cy + (int) Math.round(dirZ * 6.0);
        double perpX = -dirZ;
        double perpZ = dirX;
        int w1x = cx + (int) Math.round(dirX * 1.5 + perpX * 3.0);
        int w1z = cy + (int) Math.round(dirZ * 1.5 + perpZ * 3.0);
        int w2x = cx + (int) Math.round(dirX * 1.5 - perpX * 3.0);
        int w2z = cy + (int) Math.round(dirZ * 1.5 - perpZ * 3.0);

        drawTinyLine(gui, w1x, w1z, tipX, tipZ, 0xFF000000, 2);
        drawTinyLine(gui, w2x, w2z, tipX, tipZ, 0xFF000000, 2);
        drawTinyLine(gui, w1x, w1z, tipX, tipZ, COL_TEXT, 1);
        drawTinyLine(gui, w2x, w2z, tipX, tipZ, COL_TEXT, 1);
        drawTinyLine(gui, cx, cy, tipX, tipZ, COL_TEXT, 1);
        gui.fill(cx - 2, cy - 2, cx + 2, cy + 2, 0xFF000000);
        gui.fill(cx - 1, cy - 1, cx + 1, cy + 1, COL_ICE);
        gui.fill(tipX, tipZ, tipX + 1, tipZ + 1, 0xFFFF5E6C);

        // Compact coordinate pill directly below the circle
        String coords = px + "  " + py + "  " + pz;
        int pw = font.width(coords) + 10;
        int pxLeft = Math.max(4, cx - pw / 2);
        int pyTop = MAP_Y + MAP_SIZE + 4;
        gui.fill(pxLeft, pyTop, pxLeft + pw, pyTop + 13, COL_PILL_BG);
        FPixelContainerScreen.drawOutline(gui, pxLeft, pyTop, pw, 13, COL_PILL_BORDER);
        gui.text(font, coords, pxLeft + 5, pyTop + 3, COL_TEXT, false);
    }

    private static void rebuildTexture(Minecraft mc, int centerWx, int centerWz, int rev, String dim) {
        if (texture == null) {
            NativeImage img = new NativeImage(TEX_SIZE, TEX_SIZE, true);
            texture = new DynamicTexture(() -> TEX_ID.toString(), img);
            mc.getTextureManager().register(TEX_ID, texture);
        }
        NativeImage pixels = texture.getPixels();
        if (pixels == null) {
            return;
        }

        float half = (TEX_SIZE - 1) / 2.0f;
        for (int ty = 0; ty < TEX_SIZE; ty++) {
            float dy = ty - half;
            int wz = centerWz + (int) Math.floor(dy * BLOCKS_PER_TEX_PX);
            int cz = Math.floorDiv(wz, 16);
            int lz = Math.floorMod(wz, 16);
            int rowOff = lz * 16;

            for (int tx = 0; tx < TEX_SIZE; tx++) {
                float dx = tx - half;
                float dist = (float) Math.sqrt(dx * dx + dy * dy);
                if (dist > 63.5f) {
                    pixels.setPixel(tx, ty, 0x00000000);
                } else if (dist > 61.0f) {
                    pixels.setPixel(tx, ty, COL_BEZEL);
                } else if (dist > 59.2f) {
                    // Highlight top North arc in ice cyan
                    boolean northArc = dy < -40.0f && Math.abs(dx) < 28.0f;
                    pixels.setPixel(tx, ty, northArc ? COL_RIM_NORTH : COL_RIM);
                } else {
                    int wx = centerWx + (int) Math.floor(dx * BLOCKS_PER_TEX_PX);
                    int cx = Math.floorDiv(wx, 16);
                    FPixelWorldMapManager.ExploredChunk ec = FPixelWorldMapManager.getExploredChunk(cx, cz);
                    if (ec == null) {
                        pixels.setPixel(tx, ty, COL_VOID);
                    } else {
                        int lx = Math.floorMod(wx, 16);
                        int col = ec.argb[rowOff + lx];
                        pixels.setPixel(tx, ty, col == 0 ? COL_VOID : col);
                    }
                }
            }
        }

        texture.upload();
        lastPx = centerWx;
        lastPz = centerWz;
        lastRev = rev;
        lastDim = dim;
    }

    private static void drawTinyLine(GuiGraphicsExtractor gui, int x0, int y0, int x1, int y1, int color, int size) {
        int dx = Math.abs(x1 - x0);
        int dy = Math.abs(y1 - y0);
        int sx = x0 < x1 ? 1 : -1;
        int sy = y0 < y1 ? 1 : -1;
        int err = dx - dy;
        int half = size / 2;
        while (true) {
            gui.fill(x0 - half, y0 - half, x0 - half + size, y0 - half + size, color);
            if (x0 == x1 && y0 == y1) {
                break;
            }
            int e2 = err * 2;
            if (e2 > -dy) {
                err -= dy;
                x0 += sx;
            }
            if (e2 < dx) {
                err += dx;
                y0 += sy;
            }
        }
    }
}
