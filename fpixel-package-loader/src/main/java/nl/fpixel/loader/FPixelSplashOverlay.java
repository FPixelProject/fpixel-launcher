package nl.fpixel.loader;

import java.lang.reflect.Field;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.LoadingOverlay;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.server.packs.resources.ReloadInstance;
import net.minecraft.util.Util;

/**
 * Animated FPixel v3 startup splash overlay rendered over Minecraft's LoadingOverlay.
 * Uses a built-in 5x7 pixel-art bitmap font via gui.fill(...) so every letter renders
 * razor-sharp from frame 1 before Minecraft's FontManager finishes loading glyph atlases.
 */
public final class FPixelSplashOverlay {
    private static Field reloadField;
    private static Field currentProgressField;
    private static Field fadeOutStartField;

    private static final long START_NANOS = System.nanoTime();
    private static final Map<Character, String[]> GLYPHS = buildGlyphs();

    private FPixelSplashOverlay() {}

    public static void onAfterExtractRenderState(
        LoadingOverlay overlay,
        GuiGraphicsExtractor gui,
        int mouseX,
        int mouseY,
        float partialTick
    ) {
        FPixelClientRuntime.ensureInitialized();
        FPixelClientRuntime.ensurePortalTextureOnRenderThread();
        Minecraft mc = Minecraft.getInstance();
        if (mc == null) {
            return;
        }

        int screenW = gui.guiWidth();
        int screenH = gui.guiHeight();

        float vanillaProgress = 0.0f;
        boolean reloadDone = false;
        long fadeOutStart = -1L;

        try {
            ensureFields();
            vanillaProgress = currentProgressField.getFloat(overlay);
            fadeOutStart = fadeOutStartField.getLong(overlay);
            Object rel = reloadField.get(overlay);
            if (rel instanceof ReloadInstance ri) {
                reloadDone = ri.isDone();
            }
        } catch (ReflectiveOperationException ignored) {
        }

        float alpha = 1.0f;
        if (fadeOutStart > -1L) {
            float elapsed = (Util.getMillis() - fadeOutStart) / 500.0f;
            alpha = 1.0f - Math.max(0.0f, Math.min(1.0f, elapsed));
        }
        if (alpha <= 0.01f) {
            return;
        }

        double t = (System.nanoTime() - START_NANOS) / 1_000_000_000.0;
        float bootProgress = FPixelClientRuntime.getBootstrapProgress();
        float combined = (reloadDone && bootProgress >= 1.0f)
            ? 1.0f
            : Math.max(0.0f, Math.min(1.0f, vanillaProgress * 0.75f + bootProgress * 0.25f));

        // Portal backdrop (matching TitleScreen) with dark atmospheric vignette
        if (FPixelClientRuntime.hasPortalTexture()) {
            float screenRatio = (float) screenW / Math.max(1, screenH);
            float texRatio = (float) FPixelClientRuntime.PORTAL_W / FPixelClientRuntime.PORTAL_H;
            float u = 0f;
            float v = 0f;
            int rw = FPixelClientRuntime.PORTAL_W;
            int rh = FPixelClientRuntime.PORTAL_H;
            if (screenRatio > texRatio) {
                rh = Math.round(FPixelClientRuntime.PORTAL_W / screenRatio);
                v = (FPixelClientRuntime.PORTAL_H - rh) / 2f;
            } else {
                rw = Math.round(FPixelClientRuntime.PORTAL_H * screenRatio);
                u = (FPixelClientRuntime.PORTAL_W - rw) / 2f;
            }
            gui.blit(
                RenderPipelines.GUI_TEXTURED,
                FPixelClientRuntime.PORTAL_ID,
                0, 0, u, v, screenW, screenH, rw, rh,
                FPixelClientRuntime.PORTAL_W, FPixelClientRuntime.PORTAL_H
            );
            gui.fillGradient(
                0, 0, screenW, screenH,
                withAlpha(0x0A0F18, alpha * 0.62f),
                withAlpha(0x0A0F18, alpha * 0.82f)
            );
        } else {
            gui.fillGradient(0, 0, screenW, screenH, withAlpha(0x080B11, alpha), withAlpha(0x101B29, alpha));
        }

        // Subtle animated ice-blue ambient pulse band behind emblem
        int cx = screenW / 2;
        int cy = screenH / 2 - 14;
        float pulse = 0.5f + 0.5f * (float) Math.sin(t * 2.4);
        int glowR = 78 + (int) (pulse * 12);
        gui.fillGradient(
            cx - glowR,
            cy - 48,
            cx + glowR,
            cy + 26,
            withAlpha(0x1B3B54, alpha * (0.22f + pulse * 0.14f)),
            withAlpha(0x0B1320, 0.0f)
        );

        // Animated isometric voxel "F" emblem
        int bobY = (int) Math.round(Math.sin(t * 2.8) * 3.0);
        drawAnimatedVoxelF(gui, cx, cy - 34 + bobY, alpha, pulse);

        // Crisp built-in 5x7 pixel wordmark: "FPIXEL " (white) + "V3" (ice blue)
        int titlePx = screenW >= 420 ? 3 : 2;
        String brand = "FPIXEL ";
        String ver = "V3";
        int totalTitleW = measurePixelText(brand, titlePx) + measurePixelText(ver, titlePx);
        int titleX = cx - totalTitleW / 2;
        int titleY = cy + 18;
        drawPixelText(gui, brand, titleX, titleY, titlePx, withAlpha(0xFFFFFF, alpha));
        drawPixelText(gui, ver, titleX + measurePixelText(brand, titlePx), titleY, titlePx, withAlpha(0x57C7FF, alpha));

        // Bottom loading bar track
        int barW = Math.max(180, Math.min(360, screenW - 80));
        int barH = 10;
        int barX = cx - barW / 2;
        int barY = Math.min(screenH - 42, cy + 72);

        gui.fill(barX - 1, barY - 1, barX + barW + 1, barY + barH + 1, withAlpha(0x393E4A, alpha));
        gui.fill(barX, barY, barX + barW, barY + barH, withAlpha(0x101217, alpha));

        int fillW = Math.round(barW * combined);
        if (fillW > 0) {
            gui.fillGradient(
                barX,
                barY,
                barX + fillW,
                barY + barH,
                withAlpha(0x2DA8F0, alpha),
                withAlpha(0x7CE0FF, alpha)
            );
            // Animated shimmer sweep across filled portion
            int shimmerW = Math.min(fillW, 38);
            int travel = fillW + shimmerW;
            int sx = barX + (int) (((t * 140.0) % Math.max(1, travel)) - shimmerW);
            int clipL = Math.max(barX, sx);
            int clipR = Math.min(barX + fillW, sx + shimmerW);
            if (clipR > clipL) {
                gui.fill(clipL, barY, clipR, barY + barH, withAlpha(0xFFFFFF, alpha * 0.28f));
            }
        }

        // Live stage label (left) and percentage (right) rendered with built-in bitmap font
        String stage = FPixelClientRuntime.getBootstrapStage();
        if (!reloadDone && bootProgress >= 1.0f) {
            stage = "LOADING MINECRAFT 26.3 RESOURCES...";
        } else if (reloadDone && bootProgress >= 1.0f) {
            stage = "READY";
        }
        String stageUpper = stage.toUpperCase(Locale.ROOT);
        String pctText = Math.round(combined * 100.0f) + "%";
        int pctW = measurePixelText(pctText, 1);

        // Clamp stage text so it never collides with percentage
        int maxStageW = Math.max(30, barW - pctW - 10);
        while (stageUpper.length() > 3 && measurePixelText(stageUpper, 1) > maxStageW) {
            stageUpper = stageUpper.substring(0, stageUpper.length() - 1);
        }

        drawPixelText(gui, stageUpper, barX, barY - 11, 1, withAlpha(0xC5D2E0, alpha));
        drawPixelText(gui, pctText, barX + barW - pctW, barY - 11, 1, withAlpha(0x57C7FF, alpha));
    }

    private static int measurePixelText(String text, int px) {
        if (text == null || text.isEmpty()) {
            return 0;
        }
        return text.length() * (6 * px) - px;
    }

    private static void drawPixelText(
        GuiGraphicsExtractor gui,
        String text,
        int x,
        int y,
        int px,
        int argb
    ) {
        if (text == null || text.isEmpty() || ((argb >>> 24) & 0xFF) == 0) {
            return;
        }
        int cx = x;
        for (int i = 0; i < text.length(); i++) {
            char ch = Character.toUpperCase(text.charAt(i));
            String[] rows = GLYPHS.get(ch);
            if (rows != null) {
                for (int r = 0; r < rows.length; r++) {
                    String row = rows[r];
                    for (int c = 0; c < row.length(); c++) {
                        if (row.charAt(c) == '#') {
                            int gx = cx + c * px;
                            int gy = y + r * px;
                            gui.fill(gx, gy, gx + px, gy + px, argb);
                        }
                    }
                }
            }
            cx += 6 * px;
        }
    }

    private static Map<Character, String[]> buildGlyphs() {
        Map<Character, String[]> m = new HashMap<>();
        m.put('A', new String[]{" ### ", "#   #", "#   #", "#####", "#   #", "#   #", "#   #"});
        m.put('B', new String[]{"#### ", "#   #", "#   #", "#### ", "#   #", "#   #", "#### "});
        m.put('C', new String[]{" ####", "#    ", "#    ", "#    ", "#    ", "#    ", " ####"});
        m.put('D', new String[]{"#### ", "#   #", "#   #", "#   #", "#   #", "#   #", "#### "});
        m.put('E', new String[]{"#####", "#    ", "#    ", "#### ", "#    ", "#    ", "#####"});
        m.put('F', new String[]{"#####", "#    ", "#    ", "#### ", "#    ", "#    ", "#    "});
        m.put('G', new String[]{" ####", "#    ", "#    ", "# ###", "#   #", "#   #", " ####"});
        m.put('H', new String[]{"#   #", "#   #", "#   #", "#####", "#   #", "#   #", "#   #"});
        m.put('I', new String[]{" ### ", "  #  ", "  #  ", "  #  ", "  #  ", "  #  ", " ### "});
        m.put('J', new String[]{"  ###", "   # ", "   # ", "   # ", "#  # ", "#  # ", " ##  "});
        m.put('K', new String[]{"#   #", "#  # ", "# #  ", "##   ", "# #  ", "#  # ", "#   #"});
        m.put('L', new String[]{"#    ", "#    ", "#    ", "#    ", "#    ", "#    ", "#####"});
        m.put('M', new String[]{"#   #", "## ##", "# # #", "#   #", "#   #", "#   #", "#   #"});
        m.put('N', new String[]{"#   #", "##  #", "# # #", "#  ##", "#   #", "#   #", "#   #"});
        m.put('O', new String[]{" ### ", "#   #", "#   #", "#   #", "#   #", "#   #", " ### "});
        m.put('P', new String[]{"#### ", "#   #", "#   #", "#### ", "#    ", "#    ", "#    "});
        m.put('Q', new String[]{" ### ", "#   #", "#   #", "#   #", "# # #", "#  # ", " ## #"});
        m.put('R', new String[]{"#### ", "#   #", "#   #", "#### ", "# #  ", "#  # ", "#   #"});
        m.put('S', new String[]{" ####", "#    ", "#    ", " ### ", "    #", "    #", "#### "});
        m.put('T', new String[]{"#####", "  #  ", "  #  ", "  #  ", "  #  ", "  #  ", "  #  "});
        m.put('U', new String[]{"#   #", "#   #", "#   #", "#   #", "#   #", "#   #", " ### "});
        m.put('V', new String[]{"#   #", "#   #", "#   #", "#   #", "#   #", " # # ", "  #  "});
        m.put('W', new String[]{"#   #", "#   #", "#   #", "#   #", "# # #", "## ##", "#   #"});
        m.put('X', new String[]{"#   #", "#   #", " # # ", "  #  ", " # # ", "#   #", "#   #"});
        m.put('Y', new String[]{"#   #", "#   #", " # # ", "  #  ", "  #  ", "  #  ", "  #  "});
        m.put('Z', new String[]{"#####", "    #", "   # ", "  #  ", " #   ", "#    ", "#####"});
        m.put('0', new String[]{" ### ", "#  ##", "# # #", "# # #", "##  #", "#   #", " ### "});
        m.put('1', new String[]{"  #  ", " ##  ", "  #  ", "  #  ", "  #  ", "  #  ", " ### "});
        m.put('2', new String[]{" ### ", "#   #", "    #", "  ## ", " #   ", "#    ", "#####"});
        m.put('3', new String[]{"#### ", "    #", "    #", " ### ", "    #", "    #", "#### "});
        m.put('4', new String[]{"   # ", "  ## ", " # # ", "#  # ", "#####", "   # ", "   # "});
        m.put('5', new String[]{"#####", "#    ", "#### ", "    #", "    #", "#   #", " ### "});
        m.put('6', new String[]{" ### ", "#    ", "#### ", "#   #", "#   #", "#   #", " ### "});
        m.put('7', new String[]{"#####", "    #", "   # ", "  #  ", " #   ", " #   ", " #   "});
        m.put('8', new String[]{" ### ", "#   #", "#   #", " ### ", "#   #", "#   #", " ### "});
        m.put('9', new String[]{" ### ", "#   #", "#   #", " ####", "    #", "    #", " ### "});
        m.put('%', new String[]{"##  #", "## # ", "  #  ", " #   ", "# ## ", "# ## ", "     "});
        m.put('.', new String[]{"     ", "     ", "     ", "     ", "     ", " ##  ", " ##  "});
        m.put('·', new String[]{"     ", "     ", "  #  ", " ### ", "  #  ", "     ", "     "});
        m.put('-', new String[]{"     ", "     ", "     ", " ### ", "     ", "     ", "     "});
        m.put('/', new String[]{"    #", "   # ", "   # ", "  #  ", " #   ", " #   ", "#    "});
        m.put(':', new String[]{"     ", " ##  ", " ##  ", "     ", " ##  ", " ##  ", "     "});
        m.put('&', new String[]{" ##  ", "#  # ", " ##  ", " # # ", "#   #", "#  # ", " ## #"});
        m.put(' ', new String[]{"     ", "     ", "     ", "     ", "     ", "     ", "     "});
        return m;
    }

    private static void drawAnimatedVoxelF(
        GuiGraphicsExtractor gui,
        int cx,
        int cy,
        float alpha,
        float pulse
    ) {
        int cell = 8;
        int startX = cx - 16;
        int startY = cy;
        int[][] blocks = {
            {0, 0}, {1, 0}, {2, 0}, {3, 0},
            {0, 1},
            {0, 2}, {1, 2}, {2, 2},
            {0, 3},
            {0, 4}
        };

        for (int[] b : blocks) {
            int x = startX + b[0] * cell;
            int y = startY + b[1] * cell;
            gui.fill(x + 2, y + 3, x + cell + 2, y + cell + 3, withAlpha(0x030508, alpha * 0.55f));
        }

        for (int[] b : blocks) {
            int x = startX + b[0] * cell;
            int y = startY + b[1] * cell;
            int faceColor = (b[1] == 0) ? 0xA44BC9 : (b[1] == 2 && b[0] >= 1) ? 0xD93F7E : 0x7A3BA8;
            int sideColor = (b[1] == 2 && b[0] >= 1) ? 0x992856 : 0x4E2270;
            int topColor = (b[1] == 0) ? 0xD083F2 : 0xB862E0;

            gui.fill(x, y, x + cell, y + cell, withAlpha(faceColor, alpha));
            gui.fill(x, y, x + cell, y + 2, withAlpha(topColor, alpha));
            gui.fill(x + cell - 2, y + 2, x + cell, y + cell, withAlpha(sideColor, alpha));
            gui.fill(x, y + cell - 1, x + cell, y + cell, withAlpha(0x28133B, alpha));
            if ((b[0] == 3 && b[1] == 0) || (b[0] == 2 && b[1] == 2)) {
                gui.fill(x + cell - 2, y, x + cell, y + 2, withAlpha(0x57C7FF, alpha * (0.45f + pulse * 0.55f)));
            }
        }
    }

    private static int withAlpha(int rgb, float alpha) {
        int a = Math.max(0, Math.min(255, Math.round(alpha * 255.0f)));
        return (a << 24) | (rgb & 0x00FFFFFF);
    }

    private static synchronized void ensureFields() throws ReflectiveOperationException {
        if (reloadField != null) {
            return;
        }
        Field rf = LoadingOverlay.class.getDeclaredField("reload");
        Field cf = LoadingOverlay.class.getDeclaredField("currentProgress");
        Field ff = LoadingOverlay.class.getDeclaredField("fadeOutStart");
        rf.setAccessible(true);
        cf.setAccessible(true);
        ff.setAccessible(true);
        reloadField = rf;
        currentProgressField = cf;
        fadeOutStartField = ff;
    }
}
