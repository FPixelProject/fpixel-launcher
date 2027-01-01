package nl.fpixel.loader;

import com.mojang.blaze3d.platform.InputConstants;
import java.util.Locale;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;

/**
 * Built-in FPixel Core optical zoom package (fpixel-zoom).
 * - Keyboard: hold Z during gameplay (+ mouse scroll wheel to fine-tune zoom level)
 * - Controller: press R3 (Right Stick Click) to toggle zoom on/off
 * Smooth exponential FOV interpolation + proportional camera sensitivity scaling.
 */
public final class FPixelZoomManager {
    private static final float DEFAULT_ZOOM_FACTOR = 0.23f; // ~4.3x optical zoom
    private static final float MIN_ZOOM_FACTOR = 0.10f;     // ~10.0x max zoom
    private static final float MAX_ZOOM_FACTOR = 0.55f;     // ~1.8x min zoom
    private static final float LERP_SPEED = 15.0f;

    private static boolean keyZoomHeld = false;
    private static boolean controllerZoomActive = false;
    private static float targetZoomFactor = DEFAULT_ZOOM_FACTOR;
    private static float currentFactor = 1.0f;
    private static long lastNanos = 0L;

    private FPixelZoomManager() {}

    public static boolean isZooming() {
        return keyZoomHeld || controllerZoomActive;
    }

    public static void onClientTick(Minecraft mc) {
        if (mc == null || mc.player == null || mc.level == null || mc.gui.screen() != null) {
            if (keyZoomHeld || controllerZoomActive) {
                keyZoomHeld = false;
                controllerZoomActive = false;
                targetZoomFactor = DEFAULT_ZOOM_FACTOR;
            }
            return;
        }
        boolean held = InputConstants.isKeyDown(InputConstants.KEY_Z);
        if (!held && keyZoomHeld && !controllerZoomActive) {
            targetZoomFactor = DEFAULT_ZOOM_FACTOR;
        }
        keyZoomHeld = held;
    }

    public static void toggleControllerZoom() {
        controllerZoomActive = !controllerZoomActive;
        if (controllerZoomActive) {
            targetZoomFactor = DEFAULT_ZOOM_FACTOR;
        } else if (!keyZoomHeld) {
            targetZoomFactor = DEFAULT_ZOOM_FACTOR;
        }
    }

    public static float modifyFov(float baseFov) {
        long now = System.nanoTime();
        float dt;
        if (lastNanos == 0L) {
            dt = 0.016f;
        } else {
            dt = Math.min(0.05f, Math.max(0.0f, (now - lastNanos) / 1_000_000_000.0f));
        }
        lastNanos = now;

        float desired = isZooming() ? targetZoomFactor : 1.0f;
        float alpha = (float) (1.0 - Math.exp(-dt * LERP_SPEED));
        currentFactor += (desired - currentFactor) * alpha;
        if (Math.abs(currentFactor - desired) < 0.002f) {
            currentFactor = desired;
        }
        if (currentFactor >= 0.998f) {
            return baseFov;
        }
        return Math.max(5.0f, baseFov * currentFactor);
    }

    public static double getSensitivityMultiplier() {
        return Math.max(0.12, currentFactor);
    }

    public static double scaleSensitivity(double baseMult) {
        if (currentFactor >= 0.998f) {
            return baseMult;
        }
        return baseMult * getSensitivityMultiplier();
    }

    public static boolean tryConsumeScroll(double yOffset) {
        if (!isZooming() || Math.abs(yOffset) < 1e-4) {
            return false;
        }
        Minecraft mc = Minecraft.getInstance();
        if (mc == null || mc.gui.screen() != null || mc.player == null) {
            return false;
        }
        float step = yOffset > 0 ? 0.84f : 1.19f;
        targetZoomFactor = Math.max(MIN_ZOOM_FACTOR, Math.min(MAX_ZOOM_FACTOR, targetZoomFactor * step));
        return true;
    }

    public static void renderHudOverlay(GuiGraphicsExtractor gui) {
        if (gui == null || currentFactor >= 0.92f) {
            return;
        }
        Minecraft mc = Minecraft.getInstance();
        if (mc == null || mc.player == null || mc.gui.screen() != null) {
            return;
        }
        Font font = mc.font;
        float mag = 1.0f / Math.max(0.05f, currentFactor);
        String label = String.format(Locale.ROOT, "%.1fx", mag);
        int pw = font.width(label) + 12;
        int ph = 14;
        int screenW = mc.getWindow().getGuiScaledWidth();
        int screenH = mc.getWindow().getGuiScaledHeight();
        int x = (screenW - pw) / 2;
        int y = screenH - 72;

        gui.fill(x, y, x + pw, y + ph, 0xB8090B10);
        FPixelContainerScreen.drawOutline(gui, x, y, pw, ph, FPixelContainerScreen.COL_ICE);
        gui.text(font, label, x + 6, y + 3, FPixelContainerScreen.COL_ICE, false);
    }
}
