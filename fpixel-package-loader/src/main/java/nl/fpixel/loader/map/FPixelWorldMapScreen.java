package nl.fpixel.loader.map;

import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.blaze3d.platform.NativeImage;
import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.renderpearl.api.textures.AddressMode;
import com.mojang.renderpearl.api.textures.FilterMode;
import com.mojang.renderpearl.api.textures.GpuSampler;
import com.mojang.renderpearl.api.textures.GpuTextureView;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import nl.fpixel.loader.FPixelClientRuntime;
import nl.fpixel.loader.FPixelContainerScreen;
import nl.fpixel.loader.waypoints.FPixelWaypointManager;
import nl.fpixel.loader.waypoints.FPixelWaypointManager.SharedWaypoint;
import nl.fpixel.loader.waypoints.FPixelWaypointManager.Waypoint;

/**
 * Fullscreen Xaero-style World Map & Waypoints UI (M or controller DPAD-LEFT / Back).
 * - Edge-to-edge terrain canvas over pure black unexplored void with minimal floating HUD pills
 * - Top-center X / Y / Z + biome readout, top-left zoom readout & Waypoints drawer toggle,
 *   top-right compass rose + Center + Close, bottom-right +/- zoom buttons
 * - First-class controller navigation: Left Stick pans directly with a center crosshair reticle,
 *   Right Stick / LB / RB zooms, A adds waypoint / confirms, Y toggles drawer, L3/R3 centers,
 *   D-Pad Up/Down moves selection inside drawer/modal, X shares or cycles color, B backs out.
 */
public class FPixelWorldMapScreen extends Screen {
    private static final double[] ZOOM_LEVELS = { 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 4.0 };
    private static final int DRAWER_W = 224;
    private static final int MODAL_W = 232;
    private static final int MODAL_H = 136;
    private static final int ROW_H = 40;
    private static final int SHARED_ROW_H = 34;

    private static final int COL_VOID = 0xFF000000;
    private static final int COL_PILL_BG = 0xB8090B10;
    private static final int COL_PILL_BORDER = 0x663A4356;
    private static final int COL_DRAWER_BG = 0xF212151C;
    private static final int COL_BORDER = 0xFF393E4A;
    private static final int COL_ICE = 0xFF57C7FF;
    private static final int COL_TEXT = 0xFFFFFFFF;
    private static final int COL_MUTED = 0xFFB0BEC5;
    private static final int COL_GREEN = 0xFF52E5A8;
    private static final int COL_RED = 0xFFFF6B6B;
    private static final int COL_GOLD = 0xFFE8B949;

    private boolean sidebarOpen = false;
    private double currentZoom = 1.0;
    private boolean autoFitZoom = true;
    private boolean zoomMenuOpen = false;
    private double viewCenterX = 0.0;
    private double viewCenterZ = 0.0;
    private boolean viewInitialized = false;

    private boolean dragging = false;
    private double dragStartX = 0.0;
    private double dragStartY = 0.0;
    private double dragStartViewX = 0.0;
    private double dragStartViewZ = 0.0;

    private double sidebarScroll = 0.0;

    // Controller focus indices for drawer & modal navigation
    private int drawerSelectedIndex = 0;
    private int modalFocusIndex = 0; // 0=Save, 1=Color, 2=Cancel

    // Standalone centered Create/Edit Waypoint modal overlay
    private boolean formOpen = false;
    private String editingWaypointId = null;
    private int formColor = FPixelWaypointManager.COLOR_PALETTE[0];
    private EditBox nameBox;
    private EditBox xBox;
    private EditBox yBox;
    private EditBox zBox;
    private EditBox hexBox;

    // GPU Region-Tile cache (256x256 blocks per tile, uploaded only when a chunk changes)
    private static final class RegionTile {
        final DynamicTexture texture;
        final Identifier texId;
        int uploadedRev = -1;

        RegionTile(DynamicTexture texture, Identifier texId) {
            this.texture = texture;
            this.texId = texId;
        }
    }
    private final Map<Long, RegionTile> regionTiles = new HashMap<>();

    // Track last pointer position to switch dynamically between Keyboard & Mouse and Controller
    private int lastMouseX = Integer.MIN_VALUE;
    private int lastMouseY = Integer.MIN_VALUE;

    private record HintItem(String key, String label) {}

    private int modalX, modalY;

    private record ClickRect(int x, int y, int w, int h, Runnable action) {
        boolean contains(double mx, double my) {
            return mx >= x && mx < x + w && my >= y && my < y + h;
        }
    }
    private final List<ClickRect> baseClickRects = new ArrayList<>();
    private final List<ClickRect> modalClickRects = new ArrayList<>();

    public FPixelWorldMapScreen() {
        super(Component.literal("FPixel World Map"));
    }

    @Override
    public boolean isPauseScreen() {
        return false;
    }

    public boolean isModalOrDrawerOpen() {
        return formOpen || sidebarOpen;
    }

    public boolean isTypingInForm() {
        return formOpen && (
            (nameBox != null && nameBox.isFocused())
                || (xBox != null && xBox.isFocused())
                || (yBox != null && yBox.isFocused())
                || (zBox != null && zBox.isFocused())
                || (hexBox != null && hexBox.isFocused())
        );
    }

    @Override
    protected void init() {
        super.init();
        computeModalBounds();
        Minecraft mc = Minecraft.getInstance();
        if (!viewInitialized && mc.player != null) {
            viewCenterX = mc.player.getX();
            viewCenterZ = mc.player.getZ();
            currentZoom = computeAutoFitZoom();
            viewInitialized = true;
        }
        buildFormWidgets();
        updateFormWidgetPositions();
        updateFormWidgetVisibility();
    }

    private void computeModalBounds() {
        modalX = (this.width - MODAL_W) / 2;
        modalY = (this.height - MODAL_H) / 2;
    }

    private void buildFormWidgets() {
        Font font = this.font;
        nameBox = new EditBox(font, 0, 0, MODAL_W - 24, 16, Component.literal("Name"));
        nameBox.setMaxLength(32);
        nameBox.setHint(Component.literal("Waypoint name..."));

        int fw = MODAL_W - 24;
        int cw = (fw - 8) / 3;
        xBox = new EditBox(font, 0, 0, cw, 16, Component.literal("X"));
        yBox = new EditBox(font, 0, 0, cw, 16, Component.literal("Y"));
        zBox = new EditBox(font, 0, 0, fw - (cw + 4) * 2, 16, Component.literal("Z"));
        xBox.setMaxLength(8);
        yBox.setMaxLength(6);
        zBox.setMaxLength(8);

        hexBox = new EditBox(font, 0, 0, 74, 16, Component.literal("Hex"));
        hexBox.setMaxLength(9);
        hexBox.setHint(Component.literal("#57C7FF"));

        addRenderableWidget(nameBox);
        addRenderableWidget(xBox);
        addRenderableWidget(yBox);
        addRenderableWidget(zBox);
        addRenderableWidget(hexBox);
    }

    private void updateFormWidgetPositions() {
        if (nameBox == null) return;
        int fx = modalX + 12;
        int fw = MODAL_W - 24;
        int cw = (fw - 8) / 3;

        nameBox.setX(fx);
        nameBox.setY(modalY + 32);
        nameBox.setWidth(fw);

        int cy = modalY + 62;
        xBox.setX(fx);
        xBox.setY(cy);
        xBox.setWidth(cw);

        yBox.setX(fx + cw + 4);
        yBox.setY(cy);
        yBox.setWidth(cw);

        zBox.setX(fx + (cw + 4) * 2);
        zBox.setY(cy);
        zBox.setWidth(fw - (cw + 4) * 2);

        if (hexBox != null) {
            hexBox.setX(fx + 22);
            hexBox.setY(modalY + 86);
            hexBox.setWidth(fw - 22);
        }
    }

    private void updateFormWidgetVisibility() {
        if (nameBox != null) {
            nameBox.visible = formOpen;
            nameBox.active = formOpen;
            xBox.visible = formOpen;
            xBox.active = formOpen;
            yBox.visible = formOpen;
            yBox.active = formOpen;
            zBox.visible = formOpen;
            zBox.active = formOpen;
            if (hexBox != null) {
                hexBox.visible = formOpen;
                hexBox.active = formOpen;
            }
        }
    }

    private String suggestDefaultWaypointName(Minecraft mc, int x, int z) {
        String biome = FPixelWorldMapManager.getBiomeNameAt(mc, x, z);
        int nextNum = FPixelWaypointManager.getWaypoints(mc).size() + 1;
        if (!biome.isEmpty() && isControllerActive()) {
            return biome + " #" + nextNum;
        }
        return isControllerActive() ? ("Waypoint " + nextNum) : "";
    }

    private void openCreateForm(String defaultName, int x, int y, int z) {
        computeModalBounds();
        if (nameBox == null) rebuildWidgets();
        updateFormWidgetPositions();
        formOpen = true;
        modalFocusIndex = 0; // Default to Save so controller A -> A creates quickly!
        dragging = false;
        editingWaypointId = null;
        formColor = FPixelWaypointManager.COLOR_PALETTE[0];
        nameBox.setValue(defaultName == null ? "" : defaultName);
        xBox.setValue(Integer.toString(x));
        yBox.setValue(Integer.toString(y));
        zBox.setValue(Integer.toString(z));
        if (hexBox != null) {
            hexBox.setValue(FPixelWaypointManager.toHexColor(formColor));
        }
        updateFormWidgetVisibility();
        if (!isControllerActive()) {
            setFocused(nameBox);
            nameBox.setFocused(true);
        } else {
            setFocused(null);
        }
    }

    private void openEditForm(Waypoint wp) {
        computeModalBounds();
        updateFormWidgetPositions();
        formOpen = true;
        modalFocusIndex = 0;
        dragging = false;
        editingWaypointId = wp.id();
        formColor = wp.color();
        nameBox.setValue(wp.name());
        xBox.setValue(Integer.toString(wp.x()));
        yBox.setValue(Integer.toString(wp.y()));
        zBox.setValue(Integer.toString(wp.z()));
        if (hexBox != null) {
            hexBox.setValue(FPixelWaypointManager.toHexColor(formColor));
        }
        updateFormWidgetVisibility();
        if (!isControllerActive()) {
            setFocused(nameBox);
            nameBox.setFocused(true);
        } else {
            setFocused(null);
        }
    }

    private void closeForm() {
        formOpen = false;
        editingWaypointId = null;
        if (nameBox != null) {
            nameBox.setFocused(false);
            xBox.setFocused(false);
            yBox.setFocused(false);
            zBox.setFocused(false);
            if (hexBox != null) hexBox.setFocused(false);
        }
        setFocused(null);
        updateFormWidgetVisibility();
    }

    private void saveForm() {
        Minecraft mc = Minecraft.getInstance();
        String name = nameBox.getValue().trim();
        if (name.isEmpty()) {
            name = "Waypoint " + (FPixelWaypointManager.getWaypoints(mc).size() + 1);
        }
        int x = parseIntOr(xBox.getValue(), (int) Math.floor(viewCenterX));
        int y = parseIntOr(yBox.getValue(), mc.player != null ? (int) Math.floor(mc.player.getY()) : 64);
        int z = parseIntOr(zBox.getValue(), (int) Math.floor(viewCenterZ));
        if (hexBox != null) {
            formColor = FPixelWaypointManager.parseHexColor(hexBox.getValue(), formColor);
        }

        if (editingWaypointId != null) {
            FPixelWaypointManager.updateWaypoint(mc, editingWaypointId, name, x, y, z, formColor);
        } else {
            String dim = FPixelWorldMapManager.getCurrentDimensionKey(mc);
            FPixelWaypointManager.addWaypoint(mc, name, x, y, z, dim, formColor);
        }
        closeForm();
    }

    // === Dedicated Controller Navigation API ===

    public void controllerPan(double dx, double dy, float dt) {
        if (formOpen || sidebarOpen) return;
        double blocksPerSec = 190.0 / zoom();
        viewCenterX += dx * blocksPerSec * dt;
        viewCenterZ += dy * blocksPerSec * dt;
    }

    private double computeAutoFitZoom() {
        int[] bounds = FPixelWorldMapManager.getExploredBounds();
        if (bounds == null || this.width <= 0 || this.height <= 0) {
            return 1.0;
        }
        double exploredW = (bounds[1] - bounds[0] + 1) * (double) FPixelWorldMapManager.CHUNK_SIZE;
        double exploredH = (bounds[3] - bounds[2] + 1) * (double) FPixelWorldMapManager.CHUNK_SIZE;
        double fillZoom = Math.max(this.width / exploredW, this.height / exploredH);
        return Math.max(1.0, Math.min(4.0, fillZoom));
    }

    public void controllerZoomStep(int dir) {
        autoFitZoom = false;
        zoomMenuOpen = false;
        if (dir > 0) {
            for (double preset : ZOOM_LEVELS) {
                if (preset > currentZoom + 0.02) {
                    currentZoom = preset;
                    return;
                }
            }
            currentZoom = ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
        } else if (dir < 0) {
            for (int i = ZOOM_LEVELS.length - 1; i >= 0; i--) {
                if (ZOOM_LEVELS[i] < currentZoom - 0.02) {
                    currentZoom = ZOOM_LEVELS[i];
                    return;
                }
            }
            currentZoom = ZOOM_LEVELS[0];
        }
    }

    public void controllerCenterOnPlayer() {
        Minecraft mc = Minecraft.getInstance();
        if (mc.player != null) {
            viewCenterX = mc.player.getX();
            viewCenterZ = mc.player.getZ();
        }
    }

    public void controllerToggleDrawer() {
        if (formOpen) {
            return;
        }
        sidebarOpen = !sidebarOpen;
        drawerSelectedIndex = 0;
    }

    public void controllerStepFocus(int dir) {
        Minecraft mc = Minecraft.getInstance();
        if (formOpen) {
            modalFocusIndex = (modalFocusIndex + dir + 3) % 3;
            return;
        }
        if (sidebarOpen) {
            int total = 1 + FPixelWaypointManager.getPendingShared().size() + FPixelWaypointManager.getWaypoints(mc).size();
            drawerSelectedIndex = Math.max(0, Math.min(total - 1, drawerSelectedIndex + dir));
            // Keep selected item visible in scroll view
            int targetY = drawerSelectedIndex * ROW_H;
            int viewH = Math.max(60, this.height - 80);
            if (targetY < sidebarScroll) {
                sidebarScroll = targetY;
            } else if (targetY + ROW_H > sidebarScroll + viewH) {
                sidebarScroll = targetY + ROW_H - viewH;
            }
        }
    }

    public void controllerActionA() {
        Minecraft mc = Minecraft.getInstance();
        if (formOpen) {
            if (modalFocusIndex == 0) {
                saveForm();
            } else if (modalFocusIndex == 1) {
                cycleFormColor();
            } else {
                closeForm();
            }
            return;
        }
        if (sidebarOpen) {
            List<SharedWaypoint> shared = FPixelWaypointManager.getPendingShared();
            List<Waypoint> wps = FPixelWaypointManager.getWaypoints(mc);
            if (drawerSelectedIndex == 0) {
                int px = mc.player != null ? (int) Math.floor(mc.player.getX()) : 0;
                int py = mc.player != null ? (int) Math.floor(mc.player.getY()) : 64;
                int pz = mc.player != null ? (int) Math.floor(mc.player.getZ()) : 0;
                openCreateForm(suggestDefaultWaypointName(mc, px, pz), px, py, pz);
            } else if (drawerSelectedIndex - 1 < shared.size()) {
                FPixelWaypointManager.acceptSharedWaypoint(mc, shared.get(drawerSelectedIndex - 1).id());
            } else {
                int wpIdx = drawerSelectedIndex - 1 - shared.size();
                if (wpIdx >= 0 && wpIdx < wps.size()) {
                    Waypoint wp = wps.get(wpIdx);
                    viewCenterX = wp.x();
                    viewCenterZ = wp.z();
                    sidebarOpen = false;
                }
            }
            return;
        }
        // On map: create waypoint right at center crosshair!
        int wx = (int) Math.floor(viewCenterX);
        int wz = (int) Math.floor(viewCenterZ);
        Integer wy = FPixelWorldMapManager.getSurfaceY(wx, wz);
        int defaultY = wy != null ? wy : (mc.player != null ? (int) Math.floor(mc.player.getY()) : 64);
        openCreateForm(suggestDefaultWaypointName(mc, wx, wz), wx, defaultY, wz);
    }

    public void controllerSecondaryX() {
        Minecraft mc = Minecraft.getInstance();
        if (formOpen) {
            cycleFormColor();
            return;
        }
        if (sidebarOpen) {
            Waypoint wp = getSelectedDrawerWaypoint(mc);
            if (wp != null) {
                FPixelWaypointManager.shareWaypoint(mc, wp);
            }
        }
    }

    public void controllerEditSelected() {
        Minecraft mc = Minecraft.getInstance();
        if (!sidebarOpen || formOpen) return;
        Waypoint wp = getSelectedDrawerWaypoint(mc);
        if (wp != null) {
            openEditForm(wp);
        }
    }

    public void controllerDeleteSelected() {
        Minecraft mc = Minecraft.getInstance();
        if (!sidebarOpen || formOpen) return;
        Waypoint wp = getSelectedDrawerWaypoint(mc);
        if (wp != null) {
            FPixelWaypointManager.deleteWaypoint(mc, wp.id());
        }
    }

    public void controllerBack() {
        if (formOpen) {
            closeForm();
        } else if (zoomMenuOpen) {
            zoomMenuOpen = false;
        } else if (sidebarOpen) {
            sidebarOpen = false;
        } else {
            onClose();
        }
    }

    private Waypoint getSelectedDrawerWaypoint(Minecraft mc) {
        List<SharedWaypoint> shared = FPixelWaypointManager.getPendingShared();
        List<Waypoint> wps = FPixelWaypointManager.getWaypoints(mc);
        int wpIdx = drawerSelectedIndex - 1 - shared.size();
        if (wpIdx >= 0 && wpIdx < wps.size()) {
            return wps.get(wpIdx);
        }
        return null;
    }

    private void cycleFormColor() {
        formColor = FPixelWaypointManager.cycleColor(formColor);
        if (hexBox != null) {
            hexBox.setValue(FPixelWaypointManager.toHexColor(formColor));
        }
    }

    private static int parseIntOr(String raw, int fallback) {
        try {
            return Integer.parseInt(raw.trim());
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    private double zoom() {
        return currentZoom;
    }

    private int screenToWorldX(double sx) {
        return (int) Math.floor(viewCenterX + (sx - this.width / 2.0) / zoom());
    }

    private int screenToWorldZ(double sz) {
        return (int) Math.floor(viewCenterZ + (sz - this.height / 2.0) / zoom());
    }

    private int worldToScreenX(double wx) {
        return (int) Math.round(this.width / 2.0 + (wx - viewCenterX) * zoom());
    }

    private int worldToScreenZ(double wz) {
        return (int) Math.round(this.height / 2.0 + (wz - viewCenterZ) * zoom());
    }

    @Override
    public void extractBackground(GuiGraphicsExtractor gui, int mouseX, int mouseY, float partialTick) {
        gui.fill(0, 0, this.width, this.height, COL_VOID);
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor gui, int mouseX, int mouseY, float partialTick) {
        computeModalBounds();
        updateFormWidgetPositions();
        updateFormWidgetVisibility();
        baseClickRects.clear();
        modalClickRects.clear();

        // Detect real mouse movement to switch hints to Keyboard & Mouse immediately
        if (lastMouseX != Integer.MIN_VALUE) {
            if (Math.abs(mouseX - lastMouseX) + Math.abs(mouseY - lastMouseY) > 4) {
                FPixelClientRuntime.setInputMode("Keyboard & Mouse");
            }
        }
        lastMouseX = mouseX;
        lastMouseY = mouseY;

        Minecraft mc = Minecraft.getInstance();
        Font font = this.font;
        boolean ctrl = isControllerActive();

        int effMouseX = formOpen ? -9999 : mouseX;
        int effMouseY = formOpen ? -9999 : mouseY;

        if (autoFitZoom) {
            currentZoom = computeAutoFitZoom();
        }

        // 1. Edge-to-edge Xaero-style terrain canvas over pure black void (GPU region tiles)
        renderMapCanvas(gui, font, mc, effMouseX, effMouseY, ctrl);

        // 2. Minimal floating top HUD pills (zoom + Waypoints | X Y Z + Biome | Compass + Close)
        renderFloatingHud(gui, font, mc, effMouseX, effMouseY, ctrl);

        // 3. Floating bottom-right Center / + / - controls
        renderFloatingZoomButtons(gui, font, effMouseX, effMouseY);

        // 4. Floating Left Waypoints Drawer with darkened map backdrop & soft drop shadow
        if (sidebarOpen) {
            gui.fill(0, 0, this.width, this.height, 0x72000000);
            renderSidebarDrawer(gui, font, mc, effMouseX, effMouseY, ctrl);
        }

        // 4b. Clickable zoom scale dropdown (rendered above map & drawer edge when open)
        if (zoomMenuOpen && !formOpen) {
            renderZoomDropdown(gui, font, effMouseX, effMouseY);
        }

        // 5. Standalone centered Create / Edit Waypoint modal overlay
        if (formOpen) {
            renderWaypointModalOverlay(gui, font, mouseX, mouseY, ctrl);
        }

        // 6. Floating bottom-center device-aware keycap control bar (rendered above backdrop)
        renderBottomHintPill(gui, font, ctrl);

        super.extractRenderState(gui, mouseX, mouseY, partialTick);
    }

    private void renderFloatingHud(GuiGraphicsExtractor gui, Font font, Minecraft mc, int mouseX, int mouseY, boolean ctrl) {
        // Top-Left: clickable zoom scale dropdown pill + Waypoints toggle pill
        String zoomLabel = String.format(Locale.ROOT, "%.1fx v", zoom());
        int zPillW = font.width(zoomLabel) + 12;
        drawPillButton(gui, font, baseClickRects, 10, 10, zPillW, 18, zoomLabel,
            zoomMenuOpen ? COL_ICE : (autoFitZoom ? COL_TEXT : COL_ICE), mouseX, mouseY, () -> {
                zoomMenuOpen = !zoomMenuOpen;
            });

        int wpCount = FPixelWaypointManager.getWaypoints(mc).size();
        int sharedCount = FPixelWaypointManager.getPendingShared().size();
        String wpLabel = sharedCount > 0 ? ("Waypoints (" + wpCount + ") •") : ("Waypoints (" + wpCount + ")");
        int wpW = font.width(wpLabel) + 14;
        int wpX = 10 + zPillW + 6;
        drawPillButton(gui, font, baseClickRects, wpX, 10, wpW, 18, wpLabel,
            sharedCount > 0 ? COL_GOLD : (sidebarOpen ? COL_ICE : COL_TEXT), mouseX, mouseY, () -> {
                zoomMenuOpen = false;
                sidebarOpen = !sidebarOpen;
                drawerSelectedIndex = 0;
            });

        boolean mmOn = FPixelMinimapHud.isEnabled();
        String mmLabel = mmOn ? "Minimap: ON" : "Minimap: OFF";
        int mmW = font.width(mmLabel) + 14;
        int mmX = wpX + wpW + 6;
        drawPillButton(gui, font, baseClickRects, mmX, 10, mmW, 18, mmLabel,
            mmOn ? COL_GREEN : COL_MUTED, mouseX, mouseY, FPixelMinimapHud::toggleEnabled);

        // Top-Center: crisp Xaero-style X / Y / Z + subtle Biome label
        int aimX = (ctrl && !sidebarOpen) ? (int) Math.floor(viewCenterX) : screenToWorldX(mouseX);
        int aimZ = (ctrl && !sidebarOpen) ? (int) Math.floor(viewCenterZ) : screenToWorldZ(mouseY);
        Integer aimY = FPixelWorldMapManager.getSurfaceY(aimX, aimZ);
        String coordText = aimY != null
            ? String.format("X: %d  Y: %d  Z: %d", aimX, aimY, aimZ)
            : String.format("X: %d  Z: %d", aimX, aimZ);
        String biome = FPixelWorldMapManager.getBiomeNameAt(mc, aimX, aimZ);

        int cW = Math.max(font.width(coordText), font.width(biome)) + 18;
        int cH = biome.isEmpty() ? 18 : 28;
        int cX = (this.width - cW) / 2;
        if (cX > mmX + mmW + 6 && cX + cW < this.width - 42) {
            gui.fill(cX, 10, cX + cW, 10 + cH, COL_PILL_BG);
            FPixelContainerScreen.drawOutline(gui, cX, 10, cW, cH, COL_PILL_BORDER);
            gui.text(font, coordText, cX + (cW - font.width(coordText)) / 2, 15, COL_TEXT, false);
            if (!biome.isEmpty()) {
                gui.text(font, biome, cX + (cW - font.width(biome)) / 2, 26, COL_MUTED, false);
            }
        }

        // Top-Right: Close + live rotating Compass Rose (N / E / S / W)
        drawPillButton(gui, font, baseClickRects, this.width - 28, 10, 18, 18, "×", COL_RED, mouseX, mouseY, this::onClose);

        int compCx = this.width - 28;
        int compCy = 54;
        double dirX = 0.0;
        double dirY = -1.0; // default North
        if (mc.player != null) {
            double yawRad = Math.toRadians(mc.player.getYRot());
            dirX = -Math.sin(yawRad);
            dirY = Math.cos(yawRad);
        }
        // Highlight cardinal direction closest to player facing vector
        int nCol = (dirY <= -0.5) ? COL_ICE : COL_MUTED;
        int sCol = (dirY >= 0.5) ? COL_ICE : COL_MUTED;
        int wCol = (dirX <= -0.5) ? COL_ICE : COL_MUTED;
        int eCol = (dirX >= 0.5) ? COL_ICE : COL_MUTED;

        gui.fill(compCx - 18, compCy - 18, compCx + 18, compCy + 18, COL_PILL_BG);
        FPixelContainerScreen.drawOutline(gui, compCx - 18, compCy - 18, 36, 36, COL_PILL_BORDER);
        gui.text(font, "N", compCx - 2, compCy - 16, nCol, false);
        gui.text(font, "S", compCx - 2, compCy + 9, sCol, false);
        gui.text(font, "W", compCx - 15, compCy - 3, wCol, false);
        gui.text(font, "E", compCx + 10, compCy - 3, eCol, false);

        // Rotating compass needle pointing where the player is looking
        int tipX = compCx + (int) Math.round(dirX * 8.0);
        int tipY = compCy + (int) Math.round(dirY * 8.0);
        int tailX = compCx - (int) Math.round(dirX * 4.5);
        int tailY = compCy - (int) Math.round(dirY * 4.5);
        drawLine(gui, tailX, tailY, compCx, compCy, 0xFF5D6B82, 1);
        drawLine(gui, compCx, compCy, tipX, tipY, COL_ICE, 1);
        gui.fill(tipX - 1, tipY - 1, tipX + 1, tipY + 1, 0xFFFF5E6C);
        gui.fill(compCx - 1, compCy - 1, compCx + 1, compCy + 1, COL_TEXT);
    }

    private void renderZoomDropdown(GuiGraphicsExtractor gui, Font font, int mouseX, int mouseY) {
        int dx = 10;
        int dy = 30;
        int dw = 64;
        int rowH = 15;
        int totalRows = 1 + ZOOM_LEVELS.length;
        int dh = totalRows * rowH + 4;

        gui.fill(dx + 2, dy + 2, dx + dw + 2, dy + dh + 2, 0x88000000);
        gui.fill(dx, dy, dx + dw, dy + dh, COL_DRAWER_BG);
        FPixelContainerScreen.drawOutline(gui, dx, dy, dw, dh, COL_BORDER);

        int ry = dy + 2;
        drawZoomOption(gui, font, dx + 2, ry, dw - 4, rowH, "Auto", autoFitZoom, mouseX, mouseY, () -> {
            autoFitZoom = true;
            currentZoom = computeAutoFitZoom();
            zoomMenuOpen = false;
        });
        ry += rowH;

        for (double preset : ZOOM_LEVELS) {
            boolean active = !autoFitZoom && Math.abs(currentZoom - preset) < 0.02;
            String label = (preset == 0.75) ? "0.75x" : String.format(Locale.ROOT, "%.1fx", preset);
            final double chosen = preset;
            drawZoomOption(gui, font, dx + 2, ry, dw - 4, rowH, label, active, mouseX, mouseY, () -> {
                autoFitZoom = false;
                currentZoom = chosen;
                zoomMenuOpen = false;
            });
            ry += rowH;
        }
    }

    private void drawZoomOption(
        GuiGraphicsExtractor gui,
        Font font,
        int x,
        int y,
        int w,
        int h,
        String label,
        boolean active,
        int mouseX,
        int mouseY,
        Runnable onClick
    ) {
        boolean hovered = mouseX >= x && mouseX < x + w && mouseY >= y && mouseY < y + h;
        if (hovered) {
            gui.fill(x, y, x + w, y + h, 0xFF1F2B3D);
        } else if (active) {
            gui.fill(x, y, x + w, y + h, 0xFF16202F);
        }
        int col = active ? COL_ICE : (hovered ? COL_TEXT : COL_MUTED);
        gui.text(font, label, x + 6, y + 4, col, false);
        baseClickRects.add(new ClickRect(x, y, w, h, onClick));
    }

    private void renderFloatingZoomButtons(GuiGraphicsExtractor gui, Font font, int mouseX, int mouseY) {
        int bx = this.width - 30;
        int centerY = this.height - 86;
        int plusY = this.height - 62;
        int minusY = this.height - 38;
        gui.fill(bx - 1, centerY + 1, bx + 22, minusY + 22, 0x66000000);
        drawCenterIconButton(gui, baseClickRects, bx, centerY, 20, 20, mouseX, mouseY, this::controllerCenterOnPlayer);
        drawPillButton(gui, font, baseClickRects, bx, plusY, 20, 20, "+", COL_TEXT, mouseX, mouseY, () -> controllerZoomStep(1));
        drawPillButton(gui, font, baseClickRects, bx, minusY, 20, 20, "-", COL_TEXT, mouseX, mouseY, () -> controllerZoomStep(-1));
    }

    private void drawCenterIconButton(
        GuiGraphicsExtractor gui,
        List<ClickRect> targetList,
        int x,
        int y,
        int w,
        int h,
        int mouseX,
        int mouseY,
        Runnable onClick
    ) {
        boolean hovered = mouseX >= x && mouseX < x + w && mouseY >= y && mouseY < y + h;
        gui.fill(x, y, x + w, y + h, hovered ? 0xD8222B3B : COL_PILL_BG);
        FPixelContainerScreen.drawOutline(gui, x, y, w, h, hovered ? COL_ICE : COL_PILL_BORDER);
        int iconCol = hovered ? COL_TEXT : COL_ICE;
        // Crisp target/crosshair icon centered inside 20x20 button
        FPixelContainerScreen.drawOutline(gui, x + 5, y + 5, 10, 10, iconCol);
        gui.fill(x + 9, y + 9, x + 11, y + 11, iconCol);
        gui.fill(x + 9, y + 3, x + 11, y + 6, iconCol);
        gui.fill(x + 9, y + 14, x + 11, y + 17, iconCol);
        gui.fill(x + 3, y + 9, x + 6, y + 11, iconCol);
        gui.fill(x + 14, y + 9, x + 17, y + 11, iconCol);
        targetList.add(new ClickRect(x, y, w, h, onClick));
    }

    private void renderBottomHintPill(GuiGraphicsExtractor gui, Font font, boolean ctrl) {
        String notice = FPixelWaypointManager.getLastNotice();
        int py = this.height - 24;
        if (!notice.isEmpty()) {
            int maxW = Math.max(80, this.width - 96);
            String clamped = clampText(font, notice, maxW);
            int pw = font.width(clamped) + 16;
            int px = (this.width - pw) / 2;
            gui.fill(px, py, px + pw, py + 17, COL_PILL_BG);
            FPixelContainerScreen.drawOutline(gui, px, py, pw, 17, COL_GREEN);
            gui.text(font, clamped, px + 8, py + 5, COL_GREEN, false);
            return;
        }

        List<HintItem> items = buildContextHints(ctrl);
        int maxBarW = Math.max(120, this.width - 96);
        int padX = 8;
        int gap = 10;

        List<HintItem> visible = new ArrayList<>();
        int totalContentW = 0;
        for (HintItem item : items) {
            int itemW = font.width(item.key()) + 8 + 3 + font.width(item.label());
            int needed = visible.isEmpty() ? itemW : (totalContentW + gap + itemW);
            if (needed + padX * 2 <= maxBarW || visible.isEmpty()) {
                visible.add(item);
                totalContentW = needed;
            } else {
                break;
            }
        }

        int barW = totalContentW + padX * 2;
        int barX = (this.width - barW) / 2;
        gui.fill(barX, py, barX + barW, py + 18, 0xCC090B10);
        FPixelContainerScreen.drawOutline(gui, barX, py, barW, 18, COL_PILL_BORDER);

        int curX = barX + padX;
        for (HintItem item : visible) {
            int keyW = font.width(item.key()) + 8;
            // Bordered keycap chip
            gui.fill(curX, py + 3, curX + keyW, py + 15, 0xFF1A2434);
            FPixelContainerScreen.drawOutline(gui, curX, py + 3, keyW, 12, COL_ICE);
            gui.text(font, item.key(), curX + 4, py + 5, COL_ICE, false);
            curX += keyW + 3;
            gui.text(font, item.label(), curX, py + 5, COL_TEXT, false);
            curX += font.width(item.label()) + gap;
        }
    }

    private List<HintItem> buildContextHints(boolean ctrl) {
        if (ctrl) {
            boolean ps = isPlayStationController();
            String btnA = ps ? "X" : "A";
            String btnB = ps ? "O" : "B";
            String btnX = ps ? "Sq" : "X";
            String btnY = ps ? "Tri" : "Y";
            String btnLb = ps ? "L1" : "LB";
            String btnRb = ps ? "R1" : "RB";
            if (formOpen) {
                return List.of(
                    new HintItem("D-Pad", "Focus"),
                    new HintItem(btnA, "Confirm"),
                    new HintItem(btnX, "Color"),
                    new HintItem(btnB, "Cancel")
                );
            }
            if (sidebarOpen) {
                return List.of(
                    new HintItem("D-Pad", "Select"),
                    new HintItem(btnA, "Jump"),
                    new HintItem(btnX, "Share"),
                    new HintItem(btnRb, "Edit"),
                    new HintItem(btnLb, "Del"),
                    new HintItem(btnB, "Back")
                );
            }
            return List.of(
                new HintItem("LS", "Pan"),
                new HintItem(btnLb + "/" + btnRb, "Zoom"),
                new HintItem(btnA, "Waypoint"),
                new HintItem(btnY, "List"),
                new HintItem("L3", "Center"),
                new HintItem(btnB, "Close")
            );
        }

        if (formOpen) {
            return List.of(
                new HintItem("Enter", "Save"),
                new HintItem("Esc", "Cancel")
            );
        }
        if (sidebarOpen) {
            return List.of(
                new HintItem("Click", "Jump"),
                new HintItem("Scroll", "List"),
                new HintItem("Esc", "Back"),
                new HintItem("M", "Close")
            );
        }
        return List.of(
            new HintItem("Drag", "Pan"),
            new HintItem("RMB", "Waypoint"),
            new HintItem("Scroll", "Zoom"),
            new HintItem("M", "Close")
        );
    }

    private void renderSidebarDrawer(GuiGraphicsExtractor gui, Font font, Minecraft mc, int mouseX, int mouseY, boolean ctrl) {
        int dw = Math.min(DRAWER_W, Math.max(180, this.width / 3));
        // Soft multi-layer drop shadow cast over the darkened map
        int[] shadowAlphas = { 0x77000000, 0x55000000, 0x38000000, 0x24000000, 0x16000000, 0x0C000000 };
        for (int i = 0; i < shadowAlphas.length; i++) {
            int sx = dw + 1 + i * 2;
            gui.fill(sx, 0, Math.min(this.width, sx + 2), this.height, shadowAlphas[i]);
        }

        gui.fill(0, 0, dw, this.height, COL_DRAWER_BG);
        gui.fill(dw, 0, dw + 1, this.height, COL_BORDER);

        // Header
        gui.text(font, "Waypoints", 12, 12, COL_ICE, false);
        drawPillButton(gui, font, baseClickRects, dw - 26, 8, 18, 18, "×", COL_MUTED, mouseX, mouseY, () -> sidebarOpen = false);
        gui.fill(10, 30, dw - 10, 31, COL_BORDER);

        int bx = 10;
        int bw = dw - 20;
        boolean createFocused = ctrl && drawerSelectedIndex == 0;
        drawPillButton(gui, font, baseClickRects, bx, 36, bw, 20, "+ Create Waypoint",
            createFocused ? COL_TEXT : COL_ICE, mouseX, mouseY, () -> {
                int px = mc.player != null ? (int) Math.floor(mc.player.getX()) : 0;
                int py = mc.player != null ? (int) Math.floor(mc.player.getY()) : 64;
                int pz = mc.player != null ? (int) Math.floor(mc.player.getZ()) : 0;
                openCreateForm(suggestDefaultWaypointName(mc, px, pz), px, py, pz);
            });
        if (createFocused) {
            FPixelContainerScreen.drawOutline(gui, bx - 1, 35, bw + 2, 22, COL_ICE);
        }

        int listTop = 64;
        int listBottom = ctrl ? this.height - 26 : this.height - 8;
        List<SharedWaypoint> shared = FPixelWaypointManager.getPendingShared();
        List<Waypoint> wps = FPixelWaypointManager.getWaypoints(mc);
        String currentDim = FPixelWorldMapManager.getCurrentDimensionKey(mc);

        int totalContentH = 0;
        if (!shared.isEmpty()) totalContentH += 14 + shared.size() * (SHARED_ROW_H + 3) + 4;
        totalContentH += 14 + Math.max(1, wps.size()) * (ROW_H + 3);

        int viewH = Math.max(20, listBottom - listTop);
        int maxScroll = Math.max(0, totalContentH - viewH);
        sidebarScroll = Math.max(0, Math.min(maxScroll, sidebarScroll));

        gui.enableScissor(0, listTop, dw, listBottom);
        int curY = listTop - (int) sidebarScroll;
        int focusCursor = 1;

        if (!shared.isEmpty()) {
            gui.text(font, "Shared With You", bx, curY + 2, COL_GOLD, false);
            curY += 14;
            for (SharedWaypoint sw : shared) {
                boolean rowFocused = ctrl && drawerSelectedIndex == focusCursor;
                focusCursor++;
                if (curY + SHARED_ROW_H >= listTop && curY <= listBottom) {
                    gui.fill(bx, curY, bx + bw, curY + SHARED_ROW_H, rowFocused ? 0xFF282419 : 0xFF1C2029);
                    FPixelContainerScreen.drawOutline(gui, bx, curY, bw, SHARED_ROW_H, rowFocused ? COL_GOLD : 0xFF4A4225);
                    gui.text(font, clampText(font, sw.name(), bw - 62), bx + 6, curY + 5, COL_GOLD, false);
                    gui.text(font, sw.x() + ", " + sw.y() + ", " + sw.z(), bx + 6, curY + 18, COL_MUTED, false);

                    String swId = sw.id();
                    drawPillButton(gui, font, baseClickRects, bx + bw - 54, curY + 8, 34, 18, "Save", COL_GREEN, mouseX, mouseY,
                        () -> FPixelWaypointManager.acceptSharedWaypoint(mc, swId));
                    drawPillButton(gui, font, baseClickRects, bx + bw - 18, curY + 8, 15, 18, "×", COL_MUTED, mouseX, mouseY,
                        () -> FPixelWaypointManager.dismissSharedWaypoint(swId));
                }
                curY += SHARED_ROW_H + 3;
            }
            curY += 4;
        }

        gui.text(font, "Saved (" + wps.size() + ")", bx, curY + 2, COL_MUTED, false);
        curY += 14;

        if (wps.isEmpty()) {
            gui.text(font, "No waypoints yet.", bx, curY + 6, 0xFF6B778B, false);
            gui.text(font, ctrl ? "Press A on the map." : "Right-click the map.", bx, curY + 18, 0xFF6B778B, false);
        } else {
            for (Waypoint wp : wps) {
                boolean rowFocused = ctrl && drawerSelectedIndex == focusCursor;
                focusCursor++;
                if (curY + ROW_H >= listTop && curY <= listBottom) {
                    boolean sameDim = wp.dimension().equalsIgnoreCase(currentDim);
                    gui.fill(bx, curY, bx + bw, curY + ROW_H, rowFocused ? 0xFF212B3B : 0xFF1A1E27);
                    FPixelContainerScreen.drawOutline(gui, bx, curY, bw, ROW_H, rowFocused ? COL_ICE : 0xFF2E3545);
                    gui.fill(bx + 1, curY + 1, bx + 4, curY + ROW_H - 1, wp.color());

                    if (sameDim) {
                        baseClickRects.add(new ClickRect(bx + 4, curY, bw - 8, 22, () -> {
                            viewCenterX = wp.x();
                            viewCenterZ = wp.z();
                            sidebarOpen = false;
                        }));
                    }

                    String initials = FPixelWaypointManager.waypointInitials(wp.name());
                    int initialsCol = FPixelWaypointManager.contrastingTextColor(wp.color());
                    int badgeW = Math.max(16, font.width(initials) + 4);
                    gui.fill(bx + 8, curY + 3, bx + 8 + badgeW, curY + 15, wp.color());
                    gui.text(font, initials, bx + 8 + (badgeW - font.width(initials)) / 2, curY + 5, initialsCol, false);

                    String label = clampText(font, wp.name(), bw - badgeW - 18);
                    gui.text(font, label, bx + 12 + badgeW, curY + 5, sameDim ? COL_TEXT : COL_MUTED, false);

                    String meta = wp.x() + ", " + wp.y() + ", " + wp.z();
                    if (sameDim && mc.player != null) {
                        int dist = (int) Math.round(Math.hypot(wp.x() - mc.player.getX(), wp.z() - mc.player.getZ()));
                        meta = meta + " · " + dist + "m";
                    } else {
                        meta = meta + " · " + FPixelWaypointManager.shortDimensionLabel(wp.dimension());
                    }
                    gui.text(font, clampText(font, meta, bw - 14), bx + 8, curY + 16, COL_MUTED, false);

                    int actY = curY + 26;
                    int actW = (bw - 16) / 3;
                    drawPillButton(gui, font, baseClickRects, bx + 8, actY, actW, 12, "Edit", COL_ICE, mouseX, mouseY, () -> openEditForm(wp));
                    drawPillButton(gui, font, baseClickRects, bx + 8 + actW + 2, actY, actW, 12, "Share", COL_GREEN, mouseX, mouseY,
                        () -> FPixelWaypointManager.shareWaypoint(mc, wp));
                    drawPillButton(gui, font, baseClickRects, bx + 8 + (actW + 2) * 2, actY, bw - 16 - (actW + 2) * 2, 12, "Del", COL_RED, mouseX, mouseY,
                        () -> FPixelWaypointManager.deleteWaypoint(mc, wp.id()));
                }
                curY += ROW_H + 3;
            }
        }
        gui.disableScissor();

        if (ctrl) {
            gui.fill(0, this.height - 22, dw, this.height, 0xFF0E1117);
            gui.fill(0, this.height - 22, dw, this.height - 21, COL_BORDER);
            gui.text(font, clampText(font, "A Go  X Share  RB Edit  LB Del  B Close", dw - 12), 8, this.height - 14, COL_MUTED, false);
        }
    }

    private void renderWaypointModalOverlay(GuiGraphicsExtractor gui, Font font, int mouseX, int mouseY, boolean ctrl) {
        gui.fill(0, 0, this.width, this.height, 0xB805070C);

        gui.fill(modalX - 6, modalY - 4, modalX + MODAL_W + 6, modalY + MODAL_H + 10, 0x26000000);
        gui.fill(modalX - 3, modalY - 2, modalX + MODAL_W + 3, modalY + MODAL_H + 6, 0x4D000000);
        gui.fill(modalX - 1, modalY + 1, modalX + MODAL_W + 1, modalY + MODAL_H + 3, 0x70000000);

        gui.fill(modalX, modalY, modalX + MODAL_W, modalY + MODAL_H, 0xFF181C24);
        FPixelContainerScreen.drawOutline(gui, modalX, modalY, MODAL_W, MODAL_H, COL_ICE);
        gui.fill(modalX + 1, modalY + 1, modalX + MODAL_W - 1, modalY + 2, 0x6657C7FF);

        String title = editingWaypointId == null ? "New Waypoint" : "Edit Waypoint";
        gui.text(font, title, modalX + 12, modalY + 9, COL_ICE, false);
        drawPillButton(gui, font, modalClickRects, modalX + MODAL_W - 24, modalY + 6, 16, 16, "×", COL_MUTED, mouseX, mouseY, this::closeForm);
        gui.fill(modalX + 10, modalY + 24, modalX + MODAL_W - 10, modalY + 25, COL_BORDER);

        int fx = modalX + 12;
        int fw = MODAL_W - 24;
        int cw = (fw - 8) / 3;
        gui.text(font, "X", fx, modalY + 52, COL_MUTED, false);
        gui.text(font, "Y", fx + cw + 4, modalY + 52, COL_MUTED, false);
        gui.text(font, "Z", fx + (cw + 4) * 2, modalY + 52, COL_MUTED, false);

        if (hexBox != null) {
            formColor = FPixelWaypointManager.parseHexColor(hexBox.getValue(), formColor);
        }
        int colorY = modalY + 86;
        boolean swatchHovered = mouseX >= fx && mouseX < fx + 18 && mouseY >= colorY && mouseY < colorY + 16;
        boolean colorFocused = ctrl && modalFocusIndex == 1;
        gui.fill(fx, colorY, fx + 18, colorY + 16, formColor);
        FPixelContainerScreen.drawOutline(gui, fx, colorY, 18, 16, (swatchHovered || colorFocused) ? COL_TEXT : COL_BORDER);
        modalClickRects.add(new ClickRect(fx, colorY, 18, 16, this::cycleFormColor));

        int btnY = modalY + 111;
        int half = (fw - 6) / 2;
        boolean saveFocused = ctrl && modalFocusIndex == 0;
        boolean cancelFocused = ctrl && modalFocusIndex == 2;
        drawPillButton(gui, font, modalClickRects, fx, btnY, half, 18, "Save", saveFocused ? COL_TEXT : COL_GREEN, mouseX, mouseY, this::saveForm);
        if (saveFocused) FPixelContainerScreen.drawOutline(gui, fx - 1, btnY - 1, half + 2, 20, COL_GREEN);

        drawPillButton(gui, font, modalClickRects, fx + half + 6, btnY, fw - half - 6, 18, "Cancel", cancelFocused ? COL_TEXT : COL_MUTED, mouseX, mouseY, this::closeForm);
        if (cancelFocused) FPixelContainerScreen.drawOutline(gui, fx + half + 5, btnY - 1, fw - half - 4, 20, COL_ICE);
    }

    private void renderMapCanvas(GuiGraphicsExtractor gui, Font font, Minecraft mc, int mouseX, int mouseY, boolean ctrl) {
        double z = zoom();
        int minWx = screenToWorldX(0);
        int maxWx = screenToWorldX(this.width);
        int minWz = screenToWorldZ(0);
        int maxWz = screenToWorldZ(this.height);

        int regBlocks = FPixelWorldMapManager.REGION_BLOCKS;
        int minRx = Math.floorDiv(minWx, regBlocks);
        int maxRx = Math.floorDiv(maxWx, regBlocks);
        int minRz = Math.floorDiv(minWz, regBlocks);
        int maxRz = Math.floorDiv(maxWz, regBlocks);

        // Crisp NEAREST magnification sampler (CLAMP_TO_EDGE) so zooming in stays pixel-sharp
        GpuSampler mapSampler = RenderSystem.getSamplerCache().getSampler(
            AddressMode.CLAMP_TO_EDGE,
            AddressMode.CLAMP_TO_EDGE,
            z < 1.0 ? FilterMode.LINEAR : FilterMode.NEAREST,
            FilterMode.NEAREST,
            false
        );

        // GPU-cached 256x256 region tiles: zero CPU pixel loops while panning or zooming
        for (int rz = minRz; rz <= maxRz; rz++) {
            for (int rx = minRx; rx <= maxRx; rx++) {
                int rev = FPixelWorldMapManager.getRegionRevision(rx, rz);
                if (rev == 0) continue;

                long rKey = FPixelWorldMapManager.regionKey(rx, rz);
                RegionTile tile = regionTiles.get(rKey);
                if (tile == null) {
                    String rxTag = rx < 0 ? ("m" + (-rx)) : Integer.toString(rx);
                    String rzTag = rz < 0 ? ("m" + (-rz)) : Integer.toString(rz);
                    Identifier texId = Identifier.fromNamespaceAndPath("fpixel", "worldmap_r_" + rxTag + "_" + rzTag);
                    NativeImage img = new NativeImage(regBlocks, regBlocks, true);
                    DynamicTexture tex = new DynamicTexture(() -> texId.toString(), img);
                    mc.getTextureManager().register(texId, tex);
                    tile = new RegionTile(tex, texId);
                    regionTiles.put(rKey, tile);
                }

                if (tile.uploadedRev != rev) {
                    uploadRegionTile(tile, rx, rz, rev);
                }

                int sx0 = worldToScreenX(rx * (double) regBlocks);
                int sz0 = worldToScreenZ(rz * (double) regBlocks);
                int sx1 = worldToScreenX((rx + 1) * (double) regBlocks);
                int sz1 = worldToScreenZ((rz + 1) * (double) regBlocks);
                int dw = sx1 - sx0;
                int dh = sz1 - sz0;
                if (dw > 0 && dh > 0) {
                    GpuTextureView view = tile.texture.getTextureView();
                    if (view != null) {
                        gui.blit(view, mapSampler, sx0, sz0, sx1, sz1, 0.0f, 1.0f, 0.0f, 1.0f);
                    }
                }
            }
        }

        // Waypoints for current dimension (Xaero-style initials badge + name pill)
        String currentDim = FPixelWorldMapManager.getCurrentDimensionKey(mc);
        List<Waypoint> wps = FPixelWaypointManager.getWaypoints(mc);
        boolean alwaysShowLabels = wps.size() <= 10;
        for (Waypoint wp : wps) {
            if (!wp.dimension().equalsIgnoreCase(currentDim)) continue;
            int sx = worldToScreenX(wp.x());
            int sz = worldToScreenZ(wp.z());
            if (sx < -40 || sx > this.width + 40 || sz < -20 || sz > this.height + 20) continue;

            String initials = FPixelWaypointManager.waypointInitials(wp.name());
            int initialsCol = FPixelWaypointManager.contrastingTextColor(wp.color());
            int badgeW = Math.max(14, font.width(initials) + 6);
            int badgeH = 14;
            int bx1 = sx - badgeW / 2;
            int by1 = sz - badgeH / 2;
            gui.fill(bx1 - 1, by1 - 1, bx1 + badgeW + 1, by1 + badgeH + 1, 0xFF000000);
            gui.fill(bx1, by1, bx1 + badgeW, by1 + badgeH, wp.color());
            gui.text(font, initials, bx1 + (badgeW - font.width(initials)) / 2, by1 + 3, initialsCol, false);

            boolean closeToAim = ctrl
                ? Math.hypot(sx - this.width / 2.0, sz - this.height / 2.0) < 42.0
                : Math.hypot(sx - mouseX, sz - mouseY) < 28.0;
            if (alwaysShowLabels || closeToAim) {
                String name = wp.name();
                int nw = font.width(name);
                int px = sx - nw / 2;
                int py = by1 - 11;
                gui.fill(px - 2, py - 1, px + nw + 2, py + 9, 0xC4000000);
                gui.text(font, name, px, py, wp.color(), false);
            }
        }

        // Directional player marker with live facing arrow
        if (mc.player != null) {
            int px = worldToScreenX(mc.player.getX());
            int pz = worldToScreenZ(mc.player.getZ());
            double yawRad = Math.toRadians(mc.player.getYRot());
            double dirX = -Math.sin(yawRad);
            double dirZ = Math.cos(yawRad);
            int tipX = px + (int) Math.round(dirX * 10.0);
            int tipZ = pz + (int) Math.round(dirZ * 10.0);
            double perpX = -dirZ;
            double perpZ = dirX;
            int wing1X = px + (int) Math.round(dirX * 3.0 + perpX * 4.0);
            int wing1Z = pz + (int) Math.round(dirZ * 3.0 + perpZ * 4.0);
            int wing2X = px + (int) Math.round(dirX * 3.0 - perpX * 4.0);
            int wing2Z = pz + (int) Math.round(dirZ * 3.0 - perpZ * 4.0);
            drawLine(gui, px, pz, tipX, tipZ, 0xFF000000, 3);
            drawLine(gui, wing1X, wing1Z, tipX, tipZ, 0xFF000000, 2);
            drawLine(gui, wing2X, wing2Z, tipX, tipZ, 0xFF000000, 2);
            drawLine(gui, wing1X, wing1Z, tipX, tipZ, COL_TEXT, 1);
            drawLine(gui, wing2X, wing2Z, tipX, tipZ, COL_TEXT, 1);
            drawLine(gui, px, pz, tipX, tipZ, COL_TEXT, 1);
            gui.fill(px - 4, pz - 4, px + 4, pz + 4, 0xFF000000);
            gui.fill(px - 3, pz - 3, px + 3, pz + 3, COL_ICE);
            gui.fill(tipX - 1, tipZ - 1, tipX + 1, tipZ + 1, 0xFFFF5E6C);
        }

        // Crisp center crosshair reticle for controller users (or faint cursor crosshair for mouse)
        if (!sidebarOpen && !formOpen) {
            int cx = ctrl ? this.width / 2 : mouseX;
            int cy = ctrl ? this.height / 2 : mouseY;
            if (cx >= 0 && cx < this.width && cy >= 0 && cy < this.height) {
                int col = ctrl ? 0xCC57C7FF : 0x77FFFFFF;
                gui.fill(cx - 6, cy, cx - 1, cy + 1, col);
                gui.fill(cx + 2, cy, cx + 7, cy + 1, col);
                gui.fill(cx, cy - 6, cx + 1, cy - 1, col);
                gui.fill(cx, cy + 2, cx + 1, cy + 7, col);
            }
        }
    }

    private void uploadRegionTile(RegionTile tile, int rx, int rz, int rev) {
        NativeImage pixels = tile.texture.getPixels();
        if (pixels == null) return;
        int regChunks = FPixelWorldMapManager.REGION_CHUNKS;
        int chunkSize = FPixelWorldMapManager.CHUNK_SIZE;
        int baseCx = rx * regChunks;
        int baseCz = rz * regChunks;

        for (int czOff = 0; czOff < regChunks; czOff++) {
            int pyBase = czOff * chunkSize;
            for (int cxOff = 0; cxOff < regChunks; cxOff++) {
                int pxBase = cxOff * chunkSize;
                FPixelWorldMapManager.ExploredChunk ec =
                    FPixelWorldMapManager.getExploredChunk(baseCx + cxOff, baseCz + czOff);
                if (ec == null) {
                    for (int lz = 0; lz < chunkSize; lz++) {
                        int py = pyBase + lz;
                        for (int lx = 0; lx < chunkSize; lx++) {
                            pixels.setPixel(pxBase + lx, py, 0x00000000);
                        }
                    }
                } else {
                    for (int lz = 0; lz < chunkSize; lz++) {
                        int py = pyBase + lz;
                        int row = lz * chunkSize;
                        for (int lx = 0; lx < chunkSize; lx++) {
                            pixels.setPixel(pxBase + lx, py, ec.argb[row + lx]);
                        }
                    }
                }
            }
        }
        tile.texture.upload();
        tile.uploadedRev = rev;
    }

    private static void drawLine(GuiGraphicsExtractor gui, int x0, int y0, int x1, int y1, int color, int size) {
        int dx = Math.abs(x1 - x0);
        int dy = Math.abs(y1 - y0);
        int sx = x0 < x1 ? 1 : -1;
        int sy = y0 < y1 ? 1 : -1;
        int err = dx - dy;
        int half = size / 2;
        while (true) {
            gui.fill(x0 - half, y0 - half, x0 - half + size, y0 - half + size, color);
            if (x0 == x1 && y0 == y1) break;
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

    private void drawPillButton(
        GuiGraphicsExtractor gui,
        Font font,
        List<ClickRect> targetList,
        int x,
        int y,
        int w,
        int h,
        String label,
        int accentColor,
        int mouseX,
        int mouseY,
        Runnable onClick
    ) {
        boolean hovered = mouseX >= x && mouseX < x + w && mouseY >= y && mouseY < y + h;
        gui.fill(x, y, x + w, y + h, hovered ? 0xD8222B3B : COL_PILL_BG);
        FPixelContainerScreen.drawOutline(gui, x, y, w, h, hovered ? accentColor : COL_PILL_BORDER);
        int tw = font.width(label);
        gui.text(font, label, x + (w - tw) / 2, y + (h - 7) / 2, hovered ? COL_TEXT : accentColor, false);
        targetList.add(new ClickRect(x, y, w, h, onClick));
    }

    private static String clampText(Font font, String text, int maxW) {
        if (maxW <= 12) return "";
        if (font.width(text) <= maxW) return text;
        return font.plainSubstrByWidth(text, Math.max(0, maxW - font.width("..."))) + "...";
    }

    private static boolean isControllerActive() {
        String mode = FPixelClientRuntime.getInputMode();
        if (mode == null) return false;
        String lower = mode.toLowerCase(Locale.ROOT);
        return lower.contains("controller") || lower.contains("gamepad") || lower.contains("xbox") || lower.contains("playstation");
    }

    private static boolean isPlayStationController() {
        String mode = FPixelClientRuntime.getInputMode();
        if (mode == null) return false;
        String lower = mode.toLowerCase(Locale.ROOT);
        return lower.contains("playstation") || lower.contains("ps4") || lower.contains("ps5") || lower.contains("dualsense") || lower.contains("dualshock");
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean isDoubleClick) {
        FPixelClientRuntime.setInputMode("Keyboard & Mouse");
        double mx = event.x();
        double my = event.y();

        if (formOpen) {
            if (super.mouseClicked(event, isDoubleClick)) return true;
            if (event.button() == InputConstants.MOUSE_BUTTON_LEFT) {
                for (int i = modalClickRects.size() - 1; i >= 0; i--) {
                    ClickRect rect = modalClickRects.get(i);
                    if (rect.contains(mx, my)) {
                        rect.action().run();
                        return true;
                    }
                }
                boolean insideModal = mx >= modalX && mx < modalX + MODAL_W && my >= modalY && my < modalY + MODAL_H;
                if (!insideModal) closeForm();
            }
            return true;
        }

        if (event.button() == InputConstants.MOUSE_BUTTON_LEFT) {
            for (int i = baseClickRects.size() - 1; i >= 0; i--) {
                ClickRect rect = baseClickRects.get(i);
                if (rect.contains(mx, my)) {
                    rect.action().run();
                    return true;
                }
            }
            if (zoomMenuOpen) {
                zoomMenuOpen = false;
                return true;
            }
            int dw = Math.min(DRAWER_W, Math.max(180, this.width / 3));
            if (sidebarOpen && mx < dw) {
                return true;
            }
            if (sidebarOpen && mx >= dw) {
                sidebarOpen = false;
                return true;
            }
            dragging = true;
            dragStartX = mx;
            dragStartY = my;
            dragStartViewX = viewCenterX;
            dragStartViewZ = viewCenterZ;
            return true;
        }

        if (event.button() == InputConstants.MOUSE_BUTTON_RIGHT) {
            for (int i = baseClickRects.size() - 1; i >= 0; i--) {
                if (baseClickRects.get(i).contains(mx, my)) return true;
            }
            int dw = Math.min(DRAWER_W, Math.max(180, this.width / 3));
            if (sidebarOpen && mx < dw) return true;

            int wx = screenToWorldX(mx);
            int wz = screenToWorldZ(my);
            Integer wy = FPixelWorldMapManager.getSurfaceY(wx, wz);
            int defaultY = wy != null ? wy : (Minecraft.getInstance().player != null ? (int) Math.floor(Minecraft.getInstance().player.getY()) : 64);
            openCreateForm(suggestDefaultWaypointName(Minecraft.getInstance(), wx, wz), wx, defaultY, wz);
            return true;
        }
        return false;
    }

    @Override
    public boolean mouseDragged(MouseButtonEvent event, double dx, double dy) {
        FPixelClientRuntime.setInputMode("Keyboard & Mouse");
        if (dragging && !formOpen) {
            viewCenterX = dragStartViewX - (event.x() - dragStartX) / zoom();
            viewCenterZ = dragStartViewZ - (event.y() - dragStartY) / zoom();
            return true;
        }
        return super.mouseDragged(event, dx, dy);
    }

    @Override
    public boolean mouseReleased(MouseButtonEvent event) {
        if (dragging && event.button() == InputConstants.MOUSE_BUTTON_LEFT) {
            dragging = false;
            return true;
        }
        return super.mouseReleased(event);
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double scrollX, double scrollY) {
        FPixelClientRuntime.setInputMode("Keyboard & Mouse");
        if (formOpen) return true;
        int dw = Math.min(DRAWER_W, Math.max(180, this.width / 3));
        if (sidebarOpen && mx < dw) {
            sidebarScroll = Math.max(0.0, sidebarScroll - scrollY * 18.0);
            return true;
        }
        controllerZoomStep(scrollY > 0 ? 1 : -1);
        return true;
    }

    @Override
    public boolean keyPressed(KeyEvent event) {
        FPixelClientRuntime.setInputMode("Keyboard & Mouse");
        int key = event.key();
        if (key == InputConstants.KEY_ESCAPE) {
            controllerBack();
            return true;
        }
        boolean typing = isTypingInForm();
        if (typing && (key == InputConstants.KEY_RETURN || key == InputConstants.KEY_NUMPADENTER)) {
            saveForm();
            return true;
        }
        if (!typing && (key == InputConstants.KEY_M || event.keycode() == InputConstants.KEY_M)) {
            FPixelWorldMapManager.consumeMKey();
            onClose();
            return true;
        }
        return super.keyPressed(event);
    }

    @Override
    public void onClose() {
        FPixelWorldMapManager.flushDirtyChunks();
        for (RegionTile tile : regionTiles.values()) {
            try {
                tile.texture.close();
            } catch (Throwable ignored) {
            }
        }
        regionTiles.clear();
        super.onClose();
    }
}
