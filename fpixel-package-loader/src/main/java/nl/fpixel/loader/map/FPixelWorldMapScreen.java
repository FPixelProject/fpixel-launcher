package nl.fpixel.loader.map;

import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.blaze3d.platform.NativeImage;
import java.util.ArrayList;
import java.util.List;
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
 * Interactive FPixel v3 World Map & Waypoints screen (opened with M or controller DPAD-LEFT / Back).
 * - Displays explored 3x3 chunk terrain with live hover coordinates above the map
 * - Click any location on the map to create a waypoint at those exact coordinates
 * - Left Waypoints sidebar lets you create, list, center, edit (name & coords), delete, and share waypoints in chat
 */
public class FPixelWorldMapScreen extends Screen {
    private static final Identifier MAP_TEX_ID = Identifier.fromNamespaceAndPath("fpixel", "gui/world_map");
    private static final int[] ZOOM_LEVELS = { 1, 2, 3, 4 };
    private static final int SIDEBAR_W = 212;
    private static final int TOP_BAR_H = 28;
    private static final int BOT_BAR_H = 18;
    private static final int MARGIN = 14;
    private static final int FORM_H = 108;
    private static final int ROW_H = 38;
    private static final int SHARED_ROW_H = 32;

    private static final int COL_BG = 0xEE12141A;
    private static final int COL_PANEL = 0xF2181A20;
    private static final int COL_SIDEBAR = 0xFF14161C;
    private static final int COL_MAP_FOG = 0xFF0B0E14;
    private static final int COL_GRID = 0xFF151C28;
    private static final int COL_BORDER = 0xFF393E4A;
    private static final int COL_ICE = 0xFF57C7FF;
    private static final int COL_TEXT = 0xFFFFFFFF;
    private static final int COL_MUTED = 0xFF9FB0C4;
    private static final int COL_GREEN = 0xFF52E5A8;
    private static final int COL_RED = 0xFFFF6B6B;
    private static final int COL_GOLD = 0xFFE8B949;

    private boolean sidebarOpen = true;
    private int zoomIndex = 2; // 3 px/block default (nice view of 3x3 chunks!)
    private double viewCenterX = 0.0;
    private double viewCenterZ = 0.0;
    private boolean viewInitialized = false;

    private boolean dragging = false;
    private double dragStartX = 0.0;
    private double dragStartY = 0.0;
    private double dragStartViewX = 0.0;
    private double dragStartViewZ = 0.0;
    private double dragDist = 0.0;

    private double sidebarScroll = 0.0;

    // Inline Create/Edit Waypoint form state
    private boolean formOpen = false;
    private String editingWaypointId = null;
    private int formColor = FPixelWaypointManager.COLOR_PALETTE[0];
    private EditBox nameBox;
    private EditBox xBox;
    private EditBox yBox;
    private EditBox zBox;

    // Reusable map texture buffer
    private DynamicTexture mapTexture;
    private int texBlocksW = 0;
    private int texBlocksH = 0;
    private int lastUploadedRev = -1;
    private double lastUploadedCenterX = Double.NaN;
    private double lastUploadedCenterZ = Double.NaN;
    private int lastUploadedZoom = -1;

    // Computed layout bounds
    private int panelX, panelY, panelW, panelH;
    private int sideX, sideY, sideW, sideH;
    private int mapX, mapY, mapW, mapH;

    // Hitbox list refreshed every render for clean clickable regions
    private record ClickRect(int x, int y, int w, int h, Runnable action) {
        boolean contains(double mx, double my) {
            return mx >= x && mx < x + w && my >= y && my < y + h;
        }
    }
    private final List<ClickRect> clickRects = new ArrayList<>();

    public FPixelWorldMapScreen() {
        super(Component.literal("FPixel World Map"));
    }

    @Override
    public boolean isPauseScreen() {
        return false;
    }

    @Override
    protected void init() {
        super.init();
        computeLayout();
        Minecraft mc = Minecraft.getInstance();
        if (!viewInitialized && mc.player != null) {
            viewCenterX = mc.player.getX();
            viewCenterZ = mc.player.getZ();
            viewInitialized = true;
        }
        buildFormWidgets();
        updateFormWidgetVisibility();
    }

    private void computeLayout() {
        panelX = MARGIN;
        panelY = MARGIN;
        panelW = Math.max(320, this.width - MARGIN * 2);
        panelH = Math.max(220, this.height - MARGIN * 2);

        sideX = panelX + 1;
        sideY = panelY + TOP_BAR_H;
        sideW = sidebarOpen ? Math.min(SIDEBAR_W, Math.max(170, panelW / 3)) : 0;
        sideH = panelH - TOP_BAR_H - BOT_BAR_H;

        mapX = sideX + sideW + (sidebarOpen ? 1 : 0);
        mapY = panelY + TOP_BAR_H;
        mapW = Math.max(64, (panelX + panelW - 1) - mapX);
        mapH = panelH - TOP_BAR_H - BOT_BAR_H;
    }

    private void buildFormWidgets() {
        Font font = this.font;
        int fx = sideX + 8;
        int fw = Math.max(100, sideW - 16);
        int fy = sideY + 34;

        nameBox = new EditBox(font, fx, fy + 10, fw, 16, Component.literal("Name"));
        nameBox.setMaxLength(32);
        nameBox.setHint(Component.literal("Waypoint name..."));

        int cw = Math.max(32, (fw - 8) / 3);
        int cy = fy + 40;
        xBox = new EditBox(font, fx, cy, cw, 16, Component.literal("X"));
        yBox = new EditBox(font, fx + cw + 4, cy, cw, 16, Component.literal("Y"));
        zBox = new EditBox(font, fx + (cw + 4) * 2, cy, fw - (cw + 4) * 2, 16, Component.literal("Z"));
        xBox.setMaxLength(8);
        yBox.setMaxLength(6);
        zBox.setMaxLength(8);

        addRenderableWidget(nameBox);
        addRenderableWidget(xBox);
        addRenderableWidget(yBox);
        addRenderableWidget(zBox);
    }

    private void updateFormWidgetVisibility() {
        boolean show = sidebarOpen && formOpen;
        if (nameBox != null) {
            nameBox.visible = show;
            nameBox.active = show;
            xBox.visible = show;
            xBox.active = show;
            yBox.visible = show;
            yBox.active = show;
            zBox.visible = show;
            zBox.active = show;
        }
    }

    private void openCreateForm(String defaultName, int x, int y, int z) {
        sidebarOpen = true;
        computeLayout();
        if (nameBox == null) {
            rebuildWidgets();
        }
        formOpen = true;
        editingWaypointId = null;
        formColor = FPixelWaypointManager.COLOR_PALETTE[0];
        nameBox.setValue(defaultName == null ? "" : defaultName);
        xBox.setValue(Integer.toString(x));
        yBox.setValue(Integer.toString(y));
        zBox.setValue(Integer.toString(z));
        updateFormWidgetVisibility();
        setFocused(nameBox);
        nameBox.setFocused(true);
    }

    private void openEditForm(Waypoint wp) {
        sidebarOpen = true;
        computeLayout();
        formOpen = true;
        editingWaypointId = wp.id();
        formColor = wp.color();
        nameBox.setValue(wp.name());
        xBox.setValue(Integer.toString(wp.x()));
        yBox.setValue(Integer.toString(wp.y()));
        zBox.setValue(Integer.toString(wp.z()));
        updateFormWidgetVisibility();
        setFocused(nameBox);
        nameBox.setFocused(true);
    }

    private void closeForm() {
        formOpen = false;
        editingWaypointId = null;
        if (nameBox != null) {
            nameBox.setFocused(false);
            xBox.setFocused(false);
            yBox.setFocused(false);
            zBox.setFocused(false);
        }
        setFocused(null);
        updateFormWidgetVisibility();
    }

    private void saveForm() {
        Minecraft mc = Minecraft.getInstance();
        String name = nameBox.getValue().trim();
        if (name.isEmpty()) {
            name = "Waypoint";
        }
        int x = parseIntOr(xBox.getValue(), (int) Math.floor(viewCenterX));
        int y = parseIntOr(yBox.getValue(), mc.player != null ? (int) Math.floor(mc.player.getY()) : 64);
        int z = parseIntOr(zBox.getValue(), (int) Math.floor(viewCenterZ));

        if (editingWaypointId != null) {
            FPixelWaypointManager.updateWaypoint(mc, editingWaypointId, name, x, y, z, formColor);
        } else {
            String dim = FPixelWorldMapManager.getCurrentDimensionKey(mc);
            FPixelWaypointManager.addWaypoint(mc, name, x, y, z, dim, formColor);
        }
        closeForm();
    }

    private static int parseIntOr(String raw, int fallback) {
        try {
            return Integer.parseInt(raw.trim());
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    private int pxPerBlock() {
        return ZOOM_LEVELS[zoomIndex];
    }

    private int screenToWorldX(double sx) {
        return (int) Math.floor(viewCenterX + (sx - (mapX + mapW / 2.0)) / pxPerBlock());
    }

    private int screenToWorldZ(double sz) {
        return (int) Math.floor(viewCenterZ + (sz - (mapY + mapH / 2.0)) / pxPerBlock());
    }

    private int worldToScreenX(double wx) {
        return (int) Math.round(mapX + mapW / 2.0 + (wx - viewCenterX) * pxPerBlock());
    }

    private int worldToScreenZ(double wz) {
        return (int) Math.round(mapY + mapH / 2.0 + (wz - viewCenterZ) * pxPerBlock());
    }

    @Override
    public void extractBackground(GuiGraphicsExtractor gui, int mouseX, int mouseY, float partialTick) {
        gui.fill(0, 0, this.width, this.height, 0x88080A0F);
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor gui, int mouseX, int mouseY, float partialTick) {
        computeLayout();
        updateFormWidgetVisibility();
        clickRects.clear();

        Minecraft mc = Minecraft.getInstance();
        Font font = this.font;

        // Outer frame
        gui.fill(panelX, panelY, panelX + panelW, panelY + panelH, COL_PANEL);
        FPixelContainerScreen.drawOutline(gui, panelX, panelY, panelW, panelH, COL_BORDER);
        gui.fill(panelX + 1, panelY + 1, panelX + panelW - 1, panelY + 2, 0x4457C7FF);

        // Top Bar
        renderTopBar(gui, font, mc, mouseX, mouseY);

        // Left Waypoints Sidebar
        if (sidebarOpen) {
            renderSidebar(gui, font, mc, mouseX, mouseY);
            gui.fill(sideX + sideW, sideY, sideX + sideW + 1, sideY + sideH, COL_BORDER);
        }

        // Map Canvas
        renderMapCanvas(gui, font, mc, mouseX, mouseY);

        // Bottom Control Hints
        gui.fill(panelX + 1, panelY + panelH - BOT_BAR_H, panelX + panelW - 1, panelY + panelH - BOT_BAR_H + 1, COL_BORDER);
        String hint = isControllerActive()
            ? "LS Cursor  |  A Click/Add Waypoint  |  RS Zoom/Scroll  |  B / DPAD-L Close"
            : "Hover: Coords  |  Click Map: New Waypoint  |  Drag: Pan  |  Scroll: Zoom  |  M / Esc: Close";
        gui.text(font, hint, panelX + 10, panelY + panelH - BOT_BAR_H + 5, COL_MUTED, false);

        String notice = FPixelWaypointManager.getLastNotice();
        if (!notice.isEmpty()) {
            int nw = font.width(notice);
            gui.text(font, notice, panelX + panelW - nw - 10, panelY + panelH - BOT_BAR_H + 5, COL_GREEN, false);
        }

        // Render EditBox widgets on top when form is open
        super.extractRenderState(gui, mouseX, mouseY, partialTick);
    }

    private void renderTopBar(GuiGraphicsExtractor gui, Font font, Minecraft mc, int mouseX, int mouseY) {
        gui.fill(panelX + 1, panelY + 2, panelX + panelW - 1, panelY + TOP_BAR_H, COL_BG);
        gui.fill(panelX + 1, panelY + TOP_BAR_H - 1, panelX + panelW - 1, panelY + TOP_BAR_H, COL_BORDER);

        // Left button: toggle Waypoints sidebar
        int wpBtnW = 74;
        int wpBtnX = panelX + 6;
        int btnY = panelY + 5;
        drawMiniButton(gui, font, wpBtnX, btnY, wpBtnW, 18, "Waypoints", sidebarOpen ? COL_ICE : COL_MUTED, mouseX, mouseY, () -> {
            sidebarOpen = !sidebarOpen;
            if (!sidebarOpen) closeForm();
            computeLayout();
        });

        // Right buttons: Center, -, +, Close
        int closeX = panelX + panelW - 24;
        drawMiniButton(gui, font, closeX, btnY, 18, 18, "×", COL_RED, mouseX, mouseY, this::onClose);

        int plusX = closeX - 22;
        drawMiniButton(gui, font, plusX, btnY, 18, 18, "+", COL_TEXT, mouseX, mouseY, () -> {
            if (zoomIndex < ZOOM_LEVELS.length - 1) zoomIndex++;
        });

        int minusX = plusX - 22;
        drawMiniButton(gui, font, minusX, btnY, 18, 18, "-", COL_TEXT, mouseX, mouseY, () -> {
            if (zoomIndex > 0) zoomIndex--;
        });

        int centerX = minusX - 50;
        drawMiniButton(gui, font, centerX, btnY, 46, 18, "Center", COL_ICE, mouseX, mouseY, () -> {
            if (mc.player != null) {
                viewCenterX = mc.player.getX();
                viewCenterZ = mc.player.getZ();
            }
        });

        // Center readout: live hover coordinates above the map!
        int readX = wpBtnX + wpBtnW + 10;
        int maxReadW = Math.max(40, centerX - readX - 8);
        boolean hoveringMap = mouseX >= mapX && mouseX < mapX + mapW && mouseY >= mapY && mouseY < mapY + mapH;
        String readout;
        int readoutColor;
        if (hoveringMap) {
            int hx = screenToWorldX(mouseX);
            int hz = screenToWorldZ(mouseY);
            Integer hy = FPixelWorldMapManager.getSurfaceY(hx, hz);
            int hcx = Math.floorDiv(hx, 16);
            int hcz = Math.floorDiv(hz, 16);
            readout = hy != null
                ? String.format("X %d  Y %d  Z %d  (Chunk %d, %d)", hx, hy, hz, hcx, hcz)
                : String.format("X %d  Z %d  (Unexplored · Chunk %d, %d)", hx, hz, hcx, hcz);
            readoutColor = COL_ICE;
        } else if (mc.player != null) {
            readout = String.format(
                "World Map · You: %d, %d, %d  (%d chunks)",
                (int) Math.floor(mc.player.getX()),
                (int) Math.floor(mc.player.getY()),
                (int) Math.floor(mc.player.getZ()),
                FPixelWorldMapManager.getExploredChunkCount()
            );
            readoutColor = COL_TEXT;
        } else {
            readout = "World Map";
            readoutColor = COL_TEXT;
        }
        String clamped = clampText(font, readout, maxReadW);
        int textX = readX + Math.max(0, (maxReadW - font.width(clamped)) / 2);
        gui.text(font, clamped, textX, panelY + 10, readoutColor, false);
    }

    private void renderSidebar(GuiGraphicsExtractor gui, Font font, Minecraft mc, int mouseX, int mouseY) {
        gui.fill(sideX, sideY, sideX + sideW, sideY + sideH, COL_SIDEBAR);

        // Create Waypoint button at top of sidebar
        int bx = sideX + 8;
        int bw = sideW - 16;
        drawMiniButton(gui, font, bx, sideY + 6, bw, 20, "+ Create Waypoint", COL_ICE, mouseX, mouseY, () -> {
            int px = mc.player != null ? (int) Math.floor(mc.player.getX()) : 0;
            int py = mc.player != null ? (int) Math.floor(mc.player.getY()) : 64;
            int pz = mc.player != null ? (int) Math.floor(mc.player.getZ()) : 0;
            openCreateForm("New Waypoint", px, py, pz);
        });

        int listTop = sideY + 32;
        if (formOpen) {
            renderWaypointForm(gui, font, bx, listTop, bw, mouseX, mouseY);
            listTop += FORM_H + 6;
        }

        // Scrollable waypoints list
        List<SharedWaypoint> shared = FPixelWaypointManager.getPendingShared();
        List<Waypoint> wps = FPixelWaypointManager.getWaypoints(mc);
        String currentDim = FPixelWorldMapManager.getCurrentDimensionKey(mc);

        int totalContentH = 0;
        if (!shared.isEmpty()) {
            totalContentH += 14 + shared.size() * (SHARED_ROW_H + 3) + 4;
        }
        totalContentH += 14 + Math.max(1, wps.size()) * (ROW_H + 3);

        int viewH = Math.max(20, (sideY + sideH - 4) - listTop);
        int maxScroll = Math.max(0, totalContentH - viewH);
        sidebarScroll = Math.max(0, Math.min(maxScroll, sidebarScroll));

        gui.enableScissor(sideX, listTop, sideX + sideW, sideY + sideH);
        int curY = listTop - (int) sidebarScroll;

        if (!shared.isEmpty()) {
            gui.text(font, "Shared With You", bx, curY + 2, COL_GOLD, false);
            curY += 14;
            for (SharedWaypoint sw : shared) {
                if (curY + SHARED_ROW_H >= listTop && curY <= sideY + sideH) {
                    gui.fill(bx, curY, bx + bw, curY + SHARED_ROW_H, 0xFF1F222B);
                    FPixelContainerScreen.drawOutline(gui, bx, curY, bw, SHARED_ROW_H, 0xFF4A4225);
                    String title = clampText(font, sw.name(), bw - 62);
                    gui.text(font, title, bx + 5, curY + 4, COL_GOLD, false);
                    gui.text(font, sw.x() + ", " + sw.y() + ", " + sw.z(), bx + 5, curY + 17, COL_MUTED, false);

                    String swId = sw.id();
                    drawMiniButton(gui, font, bx + bw - 54, curY + 7, 34, 18, "Save", COL_GREEN, mouseX, mouseY,
                        () -> FPixelWaypointManager.acceptSharedWaypoint(mc, swId));
                    drawMiniButton(gui, font, bx + bw - 18, curY + 7, 15, 18, "×", COL_MUTED, mouseX, mouseY,
                        () -> FPixelWaypointManager.dismissSharedWaypoint(swId));
                }
                curY += SHARED_ROW_H + 3;
            }
            curY += 4;
        }

        gui.text(font, "Waypoints (" + wps.size() + ")", bx, curY + 2, COL_MUTED, false);
        curY += 14;

        if (wps.isEmpty()) {
            gui.text(font, "No waypoints yet.", bx, curY + 6, 0xFF6B778B, false);
            gui.text(font, "Click map or + Create.", bx, curY + 18, 0xFF6B778B, false);
        } else {
            for (Waypoint wp : wps) {
                if (curY + ROW_H >= listTop && curY <= sideY + sideH) {
                    boolean sameDim = wp.dimension().equalsIgnoreCase(currentDim);
                    gui.fill(bx, curY, bx + bw, curY + ROW_H, 0xFF1B1F28);
                    FPixelContainerScreen.drawOutline(gui, bx, curY, bw, ROW_H, 0xFF2E3545);
                    gui.fill(bx + 1, curY + 1, bx + 4, curY + ROW_H - 1, wp.color());

                    // Click row top area to center map on waypoint
                    if (sameDim) {
                        clickRects.add(new ClickRect(bx + 4, curY, bw - 8, 18, () -> {
                            viewCenterX = wp.x();
                            viewCenterZ = wp.z();
                        }));
                    }

                    String label = clampText(font, wp.name(), bw - 14);
                    gui.text(font, label, bx + 8, curY + 4, sameDim ? COL_TEXT : COL_MUTED, false);

                    String meta = wp.x() + ", " + wp.y() + ", " + wp.z();
                    if (sameDim && mc.player != null) {
                        int dist = (int) Math.round(Math.hypot(wp.x() - mc.player.getX(), wp.z() - mc.player.getZ()));
                        meta = meta + " · " + dist + "m";
                    } else {
                        meta = meta + " · " + FPixelWaypointManager.shortDimensionLabel(wp.dimension());
                    }
                    gui.text(font, clampText(font, meta, bw - 12), bx + 8, curY + 14, COL_MUTED, false);

                    // Action buttons: Edit | Share | Del
                    int actY = curY + 24;
                    int actW = (bw - 16) / 3;
                    drawMiniButton(gui, font, bx + 7, actY, actW, 12, "Edit", COL_ICE, mouseX, mouseY, () -> openEditForm(wp));
                    drawMiniButton(gui, font, bx + 7 + actW + 2, actY, actW, 12, "Share", COL_GREEN, mouseX, mouseY,
                        () -> FPixelWaypointManager.shareWaypoint(mc, wp));
                    drawMiniButton(gui, font, bx + 7 + (actW + 2) * 2, actY, bw - 14 - (actW + 2) * 2, 12, "Del", COL_RED, mouseX, mouseY,
                        () -> FPixelWaypointManager.deleteWaypoint(mc, wp.id()));
                }
                curY += ROW_H + 3;
            }
        }
        gui.disableScissor();
    }

    private void renderWaypointForm(GuiGraphicsExtractor gui, Font font, int x, int y, int w, int mouseX, int mouseY) {
        gui.fill(x, y, x + w, y + FORM_H, 0xFF1D222D);
        FPixelContainerScreen.drawOutline(gui, x, y, w, FORM_H, COL_ICE);

        gui.text(font, editingWaypointId == null ? "New Waypoint" : "Edit Waypoint", x + 5, y + 3, COL_ICE, false);
        gui.text(font, "X", x + 4, y + 32, COL_MUTED, false);
        int cw = Math.max(32, (w - 8) / 3);
        gui.text(font, "Y", x + cw + 8, y + 32, COL_MUTED, false);
        gui.text(font, "Z", x + (cw + 4) * 2 + 4, y + 32, COL_MUTED, false);

        // Color swatch cycle button
        int colorY = y + 62;
        gui.fill(x + 4, colorY + 2, x + 18, colorY + 16, formColor);
        FPixelContainerScreen.drawOutline(gui, x + 4, colorY + 2, 14, 14, COL_BORDER);
        drawMiniButton(gui, font, x + 22, colorY, w - 26, 18,
            "Color: " + FPixelWaypointManager.nextColorLabel(formColor), formColor, mouseX, mouseY,
            () -> formColor = FPixelWaypointManager.cycleColor(formColor));

        // Save / Cancel buttons
        int btnY = y + 84;
        int half = (w - 12) / 2;
        drawMiniButton(gui, font, x + 4, btnY, half, 18, "Save", COL_GREEN, mouseX, mouseY, this::saveForm);
        drawMiniButton(gui, font, x + 8 + half, btnY, w - 12 - half, 18, "Cancel", COL_MUTED, mouseX, mouseY, this::closeForm);
    }

    private void renderMapCanvas(GuiGraphicsExtractor gui, Font font, Minecraft mc, int mouseX, int mouseY) {
        gui.fill(mapX, mapY, mapX + mapW, mapY + mapH, COL_MAP_FOG);

        int ppb = pxPerBlock();
        int blocksW = Math.max(16, (mapW + ppb - 1) / ppb);
        int blocksH = Math.max(16, (mapH + ppb - 1) / ppb);
        int rev = FPixelWorldMapManager.getRevision();

        boolean needsUpload = mapTexture == null
            || texBlocksW != blocksW
            || texBlocksH != blocksH
            || lastUploadedRev != rev
            || lastUploadedZoom != ppb
            || Math.abs(lastUploadedCenterX - viewCenterX) > 0.01
            || Math.abs(lastUploadedCenterZ - viewCenterZ) > 0.01;

        if (needsUpload) {
            rebuildMapTexture(blocksW, blocksH, ppb, rev);
        }

        gui.enableScissor(mapX, mapY, mapX + mapW, mapY + mapH);
        if (mapTexture != null) {
            gui.blit(
                RenderPipelines.GUI_TEXTURED,
                MAP_TEX_ID,
                mapX,
                mapY,
                0.0f,
                0.0f,
                blocksW * ppb,
                blocksH * ppb,
                blocksW,
                blocksH,
                blocksW,
                blocksH
            );
        }

        // Highlight active 3x3 chunk exploration area around player
        if (mc.player != null) {
            int pcx = Math.floorDiv((int) Math.floor(mc.player.getX()), 16);
            int pcz = Math.floorDiv((int) Math.floor(mc.player.getZ()), 16);
            int ax1 = worldToScreenX((pcx - 1) * 16);
            int az1 = worldToScreenZ((pcz - 1) * 16);
            int ax2 = worldToScreenX((pcx + 2) * 16);
            int az2 = worldToScreenZ((pcz + 2) * 16);
            FPixelContainerScreen.drawOutline(gui, ax1, az1, ax2 - ax1, az2 - az1, 0x6657C7FF);
        }

        // Waypoint markers for current dimension
        String currentDim = FPixelWorldMapManager.getCurrentDimensionKey(mc);
        for (Waypoint wp : FPixelWaypointManager.getWaypoints(mc)) {
            if (!wp.dimension().equalsIgnoreCase(currentDim)) {
                continue;
            }
            int sx = worldToScreenX(wp.x());
            int sz = worldToScreenZ(wp.z());
            if (sx < mapX - 40 || sx > mapX + mapW + 40 || sz < mapY - 20 || sz > mapY + mapH + 20) {
                continue;
            }
            // Pin diamond/box
            gui.fill(sx - 4, sz - 4, sx + 4, sz + 4, 0xFF0A0D12);
            gui.fill(sx - 3, sz - 3, sx + 3, sz + 3, wp.color());
            // Name pill
            String name = wp.name();
            int nw = font.width(name);
            int px = sx - nw / 2;
            int py = sz - 15;
            gui.fill(px - 2, py - 1, px + nw + 2, py + 9, 0xCC0B0E14);
            gui.text(font, name, px, py, wp.color(), false);
        }

        // Player arrow / marker
        if (mc.player != null) {
            int px = worldToScreenX(mc.player.getX());
            int pz = worldToScreenZ(mc.player.getZ());
            double yawRad = Math.toRadians(mc.player.getYRot() + 90.0);
            int tipX = px + (int) Math.round(Math.cos(yawRad) * 8);
            int tipZ = pz + (int) Math.round(Math.sin(yawRad) * 8);
            gui.fill(px - 4, pz - 4, px + 4, pz + 4, 0xFF0A0D12);
            gui.fill(px - 3, pz - 3, px + 3, pz + 3, COL_ICE);
            gui.fill(tipX - 2, tipZ - 2, tipX + 2, tipZ + 2, 0xFFFFFFFF);
        }

        // Hover crosshair
        if (mouseX >= mapX && mouseX < mapX + mapW && mouseY >= mapY && mouseY < mapY + mapH) {
            gui.fill(mouseX - 5, mouseY, mouseX + 6, mouseY + 1, 0x88FFFFFF);
            gui.fill(mouseX, mouseY - 5, mouseX + 1, mouseY + 6, 0x88FFFFFF);
        }
        gui.disableScissor();
    }

    private void rebuildMapTexture(int blocksW, int blocksH, int ppb, int rev) {
        if (mapTexture == null || texBlocksW != blocksW || texBlocksH != blocksH) {
            if (mapTexture != null) {
                mapTexture.close();
            }
            NativeImage img = new NativeImage(blocksW, blocksH, false);
            mapTexture = new DynamicTexture(() -> MAP_TEX_ID.toString(), img);
            Minecraft.getInstance().getTextureManager().register(MAP_TEX_ID, mapTexture);
            texBlocksW = blocksW;
            texBlocksH = blocksH;
        }
        NativeImage pixels = mapTexture.getPixels();
        if (pixels == null) {
            return;
        }
        int startWorldX = (int) Math.floor(viewCenterX - (mapW / 2.0) / ppb);
        int startWorldZ = (int) Math.floor(viewCenterZ - (mapH / 2.0) / ppb);

        for (int pz = 0; pz < blocksH; pz++) {
            int wz = startWorldZ + pz;
            int cz = Math.floorDiv(wz, 16);
            int lz = Math.floorMod(wz, 16);
            for (int px = 0; px < blocksW; px++) {
                int wx = startWorldX + px;
                int cx = Math.floorDiv(wx, 16);
                int lx = Math.floorMod(wx, 16);
                FPixelWorldMapManager.ExploredChunk ec = FPixelWorldMapManager.getExploredChunk(cx, cz);
                int argb;
                if (ec != null) {
                    argb = ec.argb[lz * 16 + lx];
                    if (argb == 0) argb = COL_MAP_FOG;
                } else {
                    argb = (lx == 0 || lz == 0) ? COL_GRID : COL_MAP_FOG;
                }
                pixels.setPixel(px, pz, argb);
            }
        }
        mapTexture.upload();
        lastUploadedRev = rev;
        lastUploadedCenterX = viewCenterX;
        lastUploadedCenterZ = viewCenterZ;
        lastUploadedZoom = ppb;
    }

    private void drawMiniButton(
        GuiGraphicsExtractor gui,
        Font font,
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
        gui.fill(x, y, x + w, y + h, hovered ? 0xFF273042 : 0xFF1D222E);
        FPixelContainerScreen.drawOutline(gui, x, y, w, h, hovered ? accentColor : 0xFF394256);
        int tw = font.width(label);
        gui.text(font, label, x + (w - tw) / 2, y + (h - 7) / 2, hovered ? COL_TEXT : accentColor, false);
        clickRects.add(new ClickRect(x, y, w, h, onClick));
    }

    private static String clampText(Font font, String text, int maxW) {
        if (maxW <= 12) return "";
        if (font.width(text) <= maxW) return text;
        return font.plainSubstrByWidth(text, Math.max(0, maxW - font.width("..."))) + "...";
    }

    private static boolean isControllerActive() {
        String mode = FPixelClientRuntime.getInputMode();
        return mode != null && mode.toLowerCase(java.util.Locale.ROOT).contains("controller");
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean isDoubleClick) {
        double mx = event.x();
        double my = event.y();

        // Let active EditBoxes handle focus & clicks first
        if (super.mouseClicked(event, isDoubleClick)) {
            return true;
        }

        // Check buttons / sidebar rows
        if (event.button() == InputConstants.MOUSE_BUTTON_LEFT) {
            for (int i = clickRects.size() - 1; i >= 0; i--) {
                ClickRect rect = clickRects.get(i);
                if (rect.contains(mx, my)) {
                    rect.action().run();
                    return true;
                }
            }
            // Start potential pan or click-to-waypoint on the map canvas
            if (mx >= mapX && mx < mapX + mapW && my >= mapY && my < mapY + mapH) {
                dragging = true;
                dragStartX = mx;
                dragStartY = my;
                dragStartViewX = viewCenterX;
                dragStartViewZ = viewCenterZ;
                dragDist = 0.0;
                return true;
            }
        }
        return false;
    }

    @Override
    public boolean mouseDragged(MouseButtonEvent event, double dx, double dy) {
        if (dragging) {
            double totalDx = event.x() - dragStartX;
            double totalDy = event.y() - dragStartY;
            dragDist = Math.hypot(totalDx, totalDy);
            viewCenterX = dragStartViewX - totalDx / pxPerBlock();
            viewCenterZ = dragStartViewZ - totalDy / pxPerBlock();
            return true;
        }
        return super.mouseDragged(event, dx, dy);
    }

    @Override
    public boolean mouseReleased(MouseButtonEvent event) {
        if (dragging && event.button() == InputConstants.MOUSE_BUTTON_LEFT) {
            dragging = false;
            if (dragDist <= 5.0) {
                int wx = screenToWorldX(event.x());
                int wz = screenToWorldZ(event.y());
                Integer wy = FPixelWorldMapManager.getSurfaceY(wx, wz);
                int defaultY = wy != null ? wy : (Minecraft.getInstance().player != null ? (int) Math.floor(Minecraft.getInstance().player.getY()) : 64);
                openCreateForm("", wx, defaultY, wz);
            }
            return true;
        }
        return super.mouseReleased(event);
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double scrollX, double scrollY) {
        if (sidebarOpen && mx >= sideX && mx < sideX + sideW && my >= sideY && my < sideY + sideH) {
            sidebarScroll = Math.max(0.0, sidebarScroll - scrollY * 18.0);
            return true;
        }
        if (mx >= mapX && mx < mapX + mapW && my >= mapY && my < mapY + mapH) {
            if (scrollY > 0 && zoomIndex < ZOOM_LEVELS.length - 1) {
                zoomIndex++;
            } else if (scrollY < 0 && zoomIndex > 0) {
                zoomIndex--;
            }
            return true;
        }
        return super.mouseScrolled(mx, my, scrollX, scrollY);
    }

    @Override
    public boolean keyPressed(KeyEvent event) {
        int key = event.key();
        if (key == InputConstants.KEY_ESCAPE) {
            if (formOpen) {
                closeForm();
                return true;
            }
            onClose();
            return true;
        }
        boolean typing = formOpen && (
            (nameBox != null && nameBox.isFocused())
                || (xBox != null && xBox.isFocused())
                || (yBox != null && yBox.isFocused())
                || (zBox != null && zBox.isFocused())
        );
        if (typing && (key == InputConstants.KEY_RETURN || key == InputConstants.KEY_NUMPADENTER)) {
            saveForm();
            return true;
        }
        if (!typing && key == InputConstants.KEY_M) {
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
