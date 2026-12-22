package nl.fpixel.loader;

import java.lang.reflect.Field;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.LoadingOverlay;
import net.minecraft.server.packs.resources.ReloadInstance;
import net.minecraft.util.Util;

/**
 * Animated FPixel v3 startup splash overlay rendered over Minecraft's LoadingOverlay.
 * Kicks off async FPixel API bootstrapping while displaying an animated isometric voxel "F"
 * emblem, glowing wordmark, live status stage, and animated ice-blue loading bar.
 */
public final class FPixelSplashOverlay {
    private static Field reloadField;
    private static Field currentProgressField;
    private static Field fadeOutStartField;

    private static final long START_NANOS = System.nanoTime();

    private FPixelSplashOverlay() {}

    public static void onAfterExtractRenderState(
        LoadingOverlay overlay,
        GuiGraphicsExtractor gui,
        int mouseX,
        int mouseY,
        float partialTick
    ) {
        FPixelClientRuntime.ensureInitialized();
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

        // Full-screen Dark Mode background gradient
        gui.fillGradient(0, 0, screenW, screenH, withAlpha(0x080B11, alpha), withAlpha(0x101B29, alpha));

        // Subtle animated ice-blue ambient pulse band behind emblem
        int cx = screenW / 2;
        int cy = screenH / 2 - 14;
        float pulse = 0.5f + 0.5f * (float) Math.sin(t * 2.4);
        int glowR = 72 + (int) (pulse * 12);
        gui.fillGradient(
            cx - glowR,
            cy - 48,
            cx + glowR,
            cy + 26,
            withAlpha(0x1B3B54, alpha * (0.20f + pulse * 0.14f)),
            withAlpha(0x0B1320, 0.0f)
        );

        // Animated isometric voxel "F" emblem (floats smoothly)
        int bobY = (int) Math.round(Math.sin(t * 2.8) * 3.0);
        drawAnimatedVoxelF(gui, cx, cy - 34 + bobY, alpha, pulse);

        // Wordmark: "FPixel v3"
        Font font = mc.font;
        String brand = "FPixel ";
        String ver = "v3";
        float titleScale = Math.max(2.0f, Math.min(3.2f, screenW / 220.0f));
        float totalTitleW = (font.width(brand) + font.width(ver)) * titleScale;
        gui.pose().pushMatrix();
        gui.pose().translate(cx - totalTitleW / 2.0f, cy + 16.0f);
        gui.pose().scale(titleScale, titleScale);
        gui.text(font, brand, 0, 0, withAlpha(0xFFFFFF, alpha), false);
        gui.text(font, ver, font.width(brand), 0, withAlpha(0x57C7FF, alpha), false);
        gui.pose().popMatrix();

        // Subtitle: "NATIVE RUNTIME · API v3"
        String subtitle = "NATIVE RUNTIME · API v3";
        float subScale = 0.8f;
        float subW = font.width(subtitle) * subScale;
        gui.pose().pushMatrix();
        gui.pose().translate(cx - subW / 2.0f, cy + 16.0f + titleScale * 10.5f);
        gui.pose().scale(subScale, subScale);
        gui.text(font, subtitle, 0, 0, withAlpha(0x8CA2B8, alpha), false);
        gui.pose().popMatrix();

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

        // Live stage label (left) and percentage (right)
        String stage = FPixelClientRuntime.getBootstrapStage();
        if (!reloadDone && bootProgress >= 1.0f) {
            stage = "Loading Minecraft 26.3 resources...";
        } else if (reloadDone && bootProgress >= 1.0f) {
            stage = "Ready";
        }
        int pct = Math.round(combined * 100.0f);
        String pctText = pct + "%";

        float metaScale = 0.8f;
        gui.pose().pushMatrix();
        gui.pose().translate((float) barX, (float) (barY - 12));
        gui.pose().scale(metaScale, metaScale);
        gui.text(font, stage, 0, 0, withAlpha(0xC5D2E0, alpha), false);
        gui.pose().popMatrix();

        float pctW = font.width(pctText) * metaScale;
        gui.pose().pushMatrix();
        gui.pose().translate(barX + barW - pctW, (float) (barY - 12));
        gui.pose().scale(metaScale, metaScale);
        gui.text(font, pctText, 0, 0, withAlpha(0x57C7FF, alpha), false);
        gui.pose().popMatrix();
    }

    private static void drawAnimatedVoxelF(
        GuiGraphicsExtractor gui,
        int cx,
        int cy,
        float alpha,
        float pulse
    ) {
        // Pixel-crisp 4x5 voxel "F" emblem with isometric bevel & pulsing ice highlight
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

        // Soft drop shadow
        for (int[] b : blocks) {
            int x = startX + b[0] * cell;
            int y = startY + b[1] * cell;
            gui.fill(x + 2, y + 3, x + cell + 2, y + cell + 3, withAlpha(0x030508, alpha * 0.55f));
        }

        // Voxel faces (purple -> magenta gradient + animated ice highlight edge)
        for (int[] b : blocks) {
            int x = startX + b[0] * cell;
            int y = startY + b[1] * cell;
            int faceColor = (b[1] == 0) ? 0xA44BC9 : (b[1] == 2 && b[0] >= 1) ? 0xD93F7E : 0x7A3BA8;
            int sideColor = (b[1] == 2 && b[0] >= 1) ? 0x992856 : 0x4E2270;
            int topColor = (b[1] == 0) ? 0xD083F2 : 0xB862E0;

            gui.fill(x, y, x + cell, y + cell, withAlpha(faceColor, alpha));
            gui.fill(x, y, x + cell, y + 2, withAlpha(topColor, alpha));
            gui.fill(x + cell - 2, y + 2, x + cell, y + cell, withAlpha(sideColor, alpha));
            // Subtle crisp border
            gui.fill(x, y + cell - 1, x + cell, y + cell, withAlpha(0x28133B, alpha));
            // Pulsing ice accent on top-right tip of the F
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
