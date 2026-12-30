package nl.fpixel.loader.map;

import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.blaze3d.platform.NativeImage;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.renderer.RenderPipelines;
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
    private static final Identifier MAP_TEX_ID = Identifier.fromNamespaceAndPath("fpixel", "gui/world_map");
    private static final double[] ZOOM_LEVELS = { 0.5, 1.0, 2.0, 3.0, 4.0 };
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
    private int zoomIndex = 1; // 1.0x default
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

    // Reusable map texture buffer
    private DynamicTexture mapTexture;
    private int texW = 0;
    private int texH = 0;
    private int lastUploadedRev = -1;
    private double lastUploadedCenterX = Double.NaN;
    private double lastUploadedCenterZ = Double.NaN;
    private int lastUploadedZoom = -1;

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

    public void controllerZoomStep(int dir) {
        if (dir > 0 && zoomIndex < ZOOM_LEVELS.length - 1) {
            zoomIndex++;
        } else if (dir < 0 && zoomIndex > 0) {
            zoomIndex--;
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
        return ZOOM_LEVELS[zoomIndex];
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

        Minecraft mc = Minecraft.getInstance();
        Font font = this.font;
        boolean ctrl = isControllerActive();

        int effMouseX = formOpen ? -9999 : mouseX;
        int effMouseY = formOpen ? -9999 : mouseY;

        // 1. Edge-to-edge Xaero-style terrain canvas over pure black void
        renderMapCanvas(gui, font, mc, effMouseX, effMouseY, ctrl);

        // 2. Minimal floating top HUD pills (zoom + Waypoints | X Y Z + Biome | Compass + Close)
        renderFloatingHud(gui, font, mc, effMouseX, effMouseY, ctrl);

        // 3. Floating bottom-right Center / + / - controls
        renderFloatingZoomButtons(gui, font, effMouseX, effMouseY);

        // 4. Floating bottom-center control hint pill
        renderBottomHintPill(gui, font, ctrl);

        // 5. Floating Left Waypoints Drawer with darkened map backdrop & soft drop shadow
        if (sidebarOpen) {
            gui.fill(0, 0, this.width, this.height, 0x72000000);
            renderSidebarDrawer(gui, font, mc, effMouseX, effMouseY, ctrl);
        }

        // 6. Standalone centered Create / Edit Waypoint modal overlay
        if (formOpen) {
            renderWaypointModalOverlay(gui, font, mouseX, mouseY, ctrl);
        }

        super.extractRenderState(gui, mouseX, mouseY, partialTick);
    }

    private void renderFloatingHud(GuiGraphicsExtractor gui, Font font, Minecraft mc, int mouseX, int mouseY, boolean ctrl) {
        // Top-Left: zoom readout + Waypoints toggle pill
        String zoomLabel = String.format(Locale.ROOT, "%.1fx", zoom());
        int zPillW = font.width(zoomLabel) + 12;
        gui.fill(10, 10, 10 + zPillW, 28, COL_PILL_BG);
        FPixelContainerScreen.drawOutline(gui, 10, 10, zPillW, 18, COL_PILL_BORDER);
        gui.text(font, zoomLabel, 16, 15, COL_TEXT, false);

        int wpCount = FPixelWaypointManager.getWaypoints(mc).size();
        int sharedCount = FPixelWaypointManager.getPendingShared().size();
        String wpLabel = sharedCount > 0 ? ("Waypoints (" + wpCount + ") •") : ("Waypoints (" + wpCount + ")");
        int wpW = font.width(wpLabel) + 14;
        int wpX = 10 + zPillW + 6;
        drawPillButton(gui, font, baseClickRects, wpX, 10, wpW, 18, wpLabel,
            sharedCount > 0 ? COL_GOLD : (sidebarOpen ? COL_ICE : COL_TEXT), mouseX, mouseY, () -> {
                sidebarOpen = !sidebarOpen;
                drawerSelectedIndex = 0;
            });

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
        if (cX > wpX + wpW + 6 && cX + cW < this.width - 42) {
            gui.fill(cX, 10, cX + cW, 10 + cH, COL_PILL_BG);
            FPixelContainerScreen.drawOutline(gui, cX, 10, cW, cH, COL_PILL_BORDER);
            gui.text(font, coordText, cX + (cW - font.width(coordText)) / 2, 15, COL_TEXT, false);
            if (!biome.isEmpty()) {
                gui.text(font, biome, cX + (cW - font.width(biome)) / 2, 26, COL_MUTED, false);
            }
        }

        // Top-Right: Close + minimal Compass Rose (N / E / S / W)
        drawPillButton(gui, font, baseClickRects, this.width - 28, 10, 18, 18, "×", COL_RED, mouseX, mouseY, this::onClose);

        int compCx = this.width - 26;
        int compCy = 52;
        gui.fill(compCx - 16, compCy - 16, compCx + 16, compCy + 16, COL_PILL_BG);
        FPixelContainerScreen.drawOutline(gui, compCx - 16, compCy - 16, 32, 32, COL_PILL_BORDER);
        gui.text(font, "N", compCx - 2, compCy - 14, COL_ICE, false);
        gui.text(font, "S", compCx - 2, compCy + 7, COL_MUTED, false);
        gui.text(font, "W", compCx - 13, compCy - 3, COL_MUTED, false);
        gui.text(font, "E", compCx + 8, compCy - 3, COL_MUTED, false);
        gui.fill(compCx, compCy - 4, compCx + 1, compCy + 5, COL_ICE);
        gui.fill(compCx - 4, compCy, compCx + 5, compCy + 1, 0x88FFFFFF);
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
        String text = !notice.isEmpty()
            ? notice
            : (ctrl
                ? "LS Pan  •  RS / LB-RB Zoom  •  A New Waypoint  •  Y Waypoints  •  L3 Center  •  B Close"
                : "Drag: Pan  •  Right-Click: New Waypoint  •  Scroll: Zoom  •  M / Esc: Close");
        int maxW = Math.max(80, this.width - 96);
        String clamped = clampText(font, text, maxW);
        int pw = font.width(clamped) + 16;
        int px = (this.width - pw) / 2;
        int py = this.height - 24;
        gui.fill(px, py, px + pw, py + 16, COL_PILL_BG);
        FPixelContainerScreen.drawOutline(gui, px, py, pw, 16, notice.isEmpty() ? COL_PILL_BORDER : COL_GREEN);
        gui.text(font, clamped, px + 8, py + 4, notice.isEmpty() ? COL_MUTED : COL_GREEN, false);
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
        int rev = FPixelWorldMapManager.getRevision();

        boolean needsUpload = mapTexture == null
            || texW != this.width
            || texH != this.height
            || lastUploadedRev != rev
            || lastUploadedZoom != zoomIndex
            || Math.abs(lastUploadedCenterX - viewCenterX) > 0.01
            || Math.abs(lastUploadedCenterZ - viewCenterZ) > 0.01;

        if (needsUpload) {
            rebuildMapTexture(this.width, this.height, z, rev);
        }

        if (mapTexture != null) {
            gui.blit(
                RenderPipelines.GUI_TEXTURED,
                MAP_TEX_ID,
                0,
                0,
                0.0f,
                0.0f,
                this.width,
                this.height,
                this.width,
                this.height,
                this.width,
                this.height
            );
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

        // Player arrow marker
        if (mc.player != null) {
            int px = worldToScreenX(mc.player.getX());
            int pz = worldToScreenZ(mc.player.getZ());
            double yawRad = Math.toRadians(mc.player.getYRot() + 90.0);
            int tipX = px + (int) Math.round(Math.cos(yawRad) * 8);
            int tipZ = pz + (int) Math.round(Math.sin(yawRad) * 8);
            gui.fill(px - 4, pz - 4, px + 4, pz + 4, 0xFF000000);
            gui.fill(px - 3, pz - 3, px + 3, pz + 3, COL_ICE);
            gui.fill(tipX - 2, tipZ - 2, tipX + 2, tipZ + 2, 0xFFFFFFFF);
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

    private void rebuildMapTexture(int w, int h, double z, int rev) {
        if (mapTexture == null || texW != w || texH != h) {
            if (mapTexture != null) mapTexture.close();
            NativeImage img = new NativeImage(w, h, false);
            mapTexture = new DynamicTexture(() -> MAP_TEX_ID.toString(), img);
            Minecraft.getInstance().getTextureManager().register(MAP_TEX_ID, mapTexture);
            texW = w;
            texH = h;
        }
        NativeImage pixels = mapTexture.getPixels();
        if (pixels == null) return;

        double originWorldX = viewCenterX - (w / 2.0) / z;
        double originWorldZ = viewCenterZ - (h / 2.0) / z;

        for (int py = 0; py < h; py++) {
            double wzF = originWorldZ + (py + 0.5) / z;
            int wz = (int) Math.floor(wzF);
            for (int px = 0; px < w; px++) {
                double wxF = originWorldX + (px + 0.5) / z;
                int wx = (int) Math.floor(wxF);

                int centerCol = sampleExploredPixel(wx, wz);
                int argb;
                if (centerCol == 0) {
                    argb = COL_VOID;
                } else if (z >= 2.0) {
                    argb = sampleBilinear(wxF - 0.5, wzF - 0.5, centerCol);
                } else {
                    argb = centerCol;
                }
                pixels.setPixel(px, py, argb);
            }
        }
        mapTexture.upload();
        lastUploadedRev = rev;
        lastUploadedCenterX = viewCenterX;
        lastUploadedCenterZ = viewCenterZ;
        lastUploadedZoom = zoomIndex;
    }

    private static int sampleExploredPixel(int wx, int wz) {
        int cx = Math.floorDiv(wx, 16);
        int cz = Math.floorDiv(wz, 16);
        FPixelWorldMapManager.ExploredChunk ec = FPixelWorldMapManager.getExploredChunk(cx, cz);
        if (ec == null) return 0;
        int lx = Math.floorMod(wx, 16);
        int lz = Math.floorMod(wz, 16);
        return ec.argb[lz * 16 + lx];
    }

    private static int sampleBilinear(double fx, double fz, int fallback) {
        int x0 = (int) Math.floor(fx);
        int z0 = (int) Math.floor(fz);
        float tx = (float) (fx - x0);
        float tz = (float) (fz - z0);

        int c00 = sampleExploredPixel(x0, z0);
        int c10 = sampleExploredPixel(x0 + 1, z0);
        int c01 = sampleExploredPixel(x0, z0 + 1);
        int c11 = sampleExploredPixel(x0 + 1, z0 + 1);

        if (c00 == 0) c00 = fallback;
        if (c10 == 0) c10 = fallback;
        if (c01 == 0) c01 = fallback;
        if (c11 == 0) c11 = fallback;

        int r = lerpChannel((c00 >>> 16) & 0xFF, (c10 >>> 16) & 0xFF, (c01 >>> 16) & 0xFF, (c11 >>> 16) & 0xFF, tx, tz);
        int g = lerpChannel((c00 >>> 8) & 0xFF, (c10 >>> 8) & 0xFF, (c01 >>> 8) & 0xFF, (c11 >>> 8) & 0xFF, tx, tz);
        int b = lerpChannel(c00 & 0xFF, c10 & 0xFF, c01 & 0xFF, c11 & 0xFF, tx, tz);
        return 0xFF000000 | (r << 16) | (g << 8) | b;
    }

    private static int lerpChannel(int v00, int v10, int v01, int v11, float tx, float tz) {
        float top = v00 + (v10 - v00) * tx;
        float bot = v01 + (v11 - v01) * tx;
        return Math.max(0, Math.min(255, Math.round(top + (bot - top) * tz)));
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
        return mode != null && mode.toLowerCase(Locale.ROOT).contains("controller");
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean isDoubleClick) {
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
        if (mapTexture != null) {
            mapTexture.close();
            mapTexture = null;
        }
        super.onClose();
    }
}
