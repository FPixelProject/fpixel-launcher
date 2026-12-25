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
 * - Opens at 1 px/block default scale with the Waypoints drawer collapsed by default
 * - Explores each chunk upon entry; live hover coordinates above the map
 * - Left-drag pans; Right-click opens a standalone centered New Waypoint overlay modal
 * - Floating left Waypoints drawer casts a soft drop shadow over the map when open
 */
public class FPixelWorldMapScreen extends Screen {
    private static final Identifier MAP_TEX_ID = Identifier.fromNamespaceAndPath("fpixel", "gui/world_map");
    private static final int[] ZOOM_LEVELS = { 1, 2, 3, 4 };
    private static final int SIDEBAR_W = 208;
    private static final int TOP_BAR_H = 28;
    private static final int BOT_BAR_H = 18;
    private static final int MARGIN = 14;
    private static final int MODAL_W = 228;
    private static final int MODAL_H = 132;
    private static final int ROW_H = 38;
    private static final int SHARED_ROW_H = 32;

    private static final int COL_BG = 0xEE12141A;
    private static final int COL_PANEL = 0xF2181A20;
    private static final int COL_SIDEBAR = 0xFA12151C;
    private static final int COL_MAP_FOG = 0xFF0A0D13;
    private static final int COL_GRID = 0xFF111722;
    private static final int COL_BORDER = 0xFF393E4A;
    private static final int COL_ICE = 0xFF57C7FF;
    private static final int COL_TEXT = 0xFFFFFFFF;
    private static final int COL_MUTED = 0xFF9FB0C4;
    private static final int COL_GREEN = 0xFF52E5A8;
    private static final int COL_RED = 0xFFFF6B6B;
    private static final int COL_GOLD = 0xFFE8B949;

    private boolean sidebarOpen = false;
    private int zoomIndex = 0; // 1 px/block default (wide zoomed-out view)
    private double viewCenterX = 0.0;
    private double viewCenterZ = 0.0;
    private boolean viewInitialized = false;

    private boolean dragging = false;
    private double dragStartX = 0.0;
    private double dragStartY = 0.0;
    private double dragStartViewX = 0.0;
    private double dragStartViewZ = 0.0;

    private double sidebarScroll = 0.0;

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
        updateFormWidgetPositions();
        updateFormWidgetVisibility();
    }

    private void computeLayout() {
        panelX = MARGIN;
        panelY = MARGIN;
        panelW = Math.max(320, this.width - MARGIN * 2);
        panelH = Math.max(220, this.height - MARGIN * 2);

        // Full-width map canvas (drawer floats over it with a drop shadow)
        mapX = panelX + 1;
        mapY = panelY + TOP_BAR_H;
        mapW = Math.max(64, panelW - 2);
        mapH = panelH - TOP_BAR_H - BOT_BAR_H;

        sideX = panelX + 1;
        sideY = panelY + TOP_BAR_H;
        sideW = Math.min(SIDEBAR_W, Math.max(170, panelW / 3));
        sideH = panelH - TOP_BAR_H - BOT_BAR_H;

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
        if (nameBox == null) {
            return;
        }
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
            hexBox.setY(modalY + 84);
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

    private void openCreateForm(String defaultName, int x, int y, int z) {
        computeLayout();
        if (nameBox == null) {
            rebuildWidgets();
        }
        updateFormWidgetPositions();
        formOpen = true;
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
        setFocused(nameBox);
        nameBox.setFocused(true);
    }

    private void openEditForm(Waypoint wp) {
        computeLayout();
        updateFormWidgetPositions();
        formOpen = true;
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
            if (hexBox != null) {
                hexBox.setFocused(false);
            }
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
        updateFormWidgetPositions();
        updateFormWidgetVisibility();
        baseClickRects.clear();
        modalClickRects.clear();

        Minecraft mc = Minecraft.getInstance();
        Font font = this.font;

        int effMouseX = formOpen ? -9999 : mouseX;
        int effMouseY = formOpen ? -9999 : mouseY;

        // Outer frame
        gui.fill(panelX, panelY, panelX + panelW, panelY + panelH, COL_PANEL);
        FPixelContainerScreen.drawOutline(gui, panelX, panelY, panelW, panelH, COL_BORDER);
        gui.fill(panelX + 1, panelY + 1, panelX + panelW - 1, panelY + 2, 0x4457C7FF);

        // Top Bar
        renderTopBar(gui, font, mc, effMouseX, effMouseY);

        // Full-width Map Canvas
        renderMapCanvas(gui, font, mc, effMouseX, effMouseY);

        // Floating Zoom Controls (+ / -) in bottom-right corner of the map
        renderFloatingZoomButtons(gui, font, effMouseX, effMouseY);

        // Floating Left Waypoints Drawer with darkened map backdrop & soft drop shadow
        if (sidebarOpen) {
            gui.fill(mapX, mapY, mapX + mapW, mapY + mapH, 0x7805070C);
            renderSidebarDrawer(gui, font, mc, effMouseX, effMouseY);
        }

        // Bottom Control Hints (clamped so it never overflows)
        gui.fill(panelX + 1, panelY + panelH - BOT_BAR_H, panelX + panelW - 1, panelY + panelH - BOT_BAR_H + 1, COL_BORDER);
        String notice = FPixelWaypointManager.getLastNotice();
        int noticeReserve = notice.isEmpty() ? 0 : font.width(notice) + 14;
        String hint = isControllerActive()
            ? "LS Cursor | X New Waypoint | RS Zoom/Scroll | B / DPAD-L Close"
            : "Hover: Coords | Right-Click: New Waypoint | Drag: Pan | Scroll: Zoom | M / Esc";
        String clampedHint = clampText(font, hint, Math.max(40, panelW - 20 - noticeReserve));
        gui.text(font, clampedHint, panelX + 10, panelY + panelH - BOT_BAR_H + 5, COL_MUTED, false);
        if (!notice.isEmpty()) {
            int nw = font.width(notice);
            gui.text(font, notice, panelX + panelW - nw - 10, panelY + panelH - BOT_BAR_H + 5, COL_GREEN, false);
        }

        // Standalone centered modal overlay for Create / Edit Waypoint
        if (formOpen) {
            renderWaypointModalOverlay(gui, font, mouseX, mouseY);
        }

        // Render active EditBox widgets on top of the modal
        super.extractRenderState(gui, mouseX, mouseY, partialTick);
    }

    private void renderTopBar(GuiGraphicsExtractor gui, Font font, Minecraft mc, int mouseX, int mouseY) {
        gui.fill(panelX + 1, panelY + 2, panelX + panelW - 1, panelY + TOP_BAR_H, COL_BG);
        gui.fill(panelX + 1, panelY + TOP_BAR_H - 1, panelX + panelW - 1, panelY + TOP_BAR_H, COL_BORDER);

        int wpBtnW = 74;
        int wpBtnX = panelX + 6;
        int btnY = panelY + 5;
        drawMiniButton(gui, font, baseClickRects, wpBtnX, btnY, wpBtnW, 18, "Waypoints", sidebarOpen ? COL_ICE : COL_MUTED, mouseX, mouseY, () -> {
            sidebarOpen = !sidebarOpen;
        });

        int closeX = panelX + panelW - 24;
        drawMiniButton(gui, font, baseClickRects, closeX, btnY, 18, 18, "×", COL_RED, mouseX, mouseY, this::onClose);

        int centerX = closeX - 50;
        drawMiniButton(gui, font, baseClickRects, centerX, btnY, 46, 18, "Center", COL_ICE, mouseX, mouseY, () -> {
            if (mc.player != null) {
                viewCenterX = mc.player.getX();
                viewCenterZ = mc.player.getZ();
            }
        });

        int readX = wpBtnX + wpBtnW + 10;
        int maxReadW = Math.max(40, centerX - readX - 8);
        boolean hoveringDrawer = sidebarOpen && mouseX >= sideX && mouseX < sideX + sideW && mouseY >= sideY && mouseY < sideY + sideH;
        boolean hoveringMap = !hoveringDrawer && mouseX >= mapX && mouseX < mapX + mapW && mouseY >= mapY && mouseY < mapY + mapH;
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

    private void renderFloatingZoomButtons(GuiGraphicsExtractor gui, Font font, int mouseX, int mouseY) {
        int bx = mapX + mapW - 26;
        int plusY = mapY + mapH - 48;
        int minusY = mapY + mapH - 26;
        // Soft drop shadow behind floating zoom controls
        gui.fill(bx - 1, plusY + 1, bx + 22, minusY + 22, 0x55000000);
        drawMiniButton(gui, font, baseClickRects, bx, plusY, 20, 20, "+", COL_TEXT, mouseX, mouseY, () -> {
            if (zoomIndex < ZOOM_LEVELS.length - 1) zoomIndex++;
        });
        drawMiniButton(gui, font, baseClickRects, bx, minusY, 20, 20, "-", COL_TEXT, mouseX, mouseY, () -> {
            if (zoomIndex > 0) zoomIndex--;
        });
    }

    private void renderSidebarDrawer(GuiGraphicsExtractor gui, Font font, Minecraft mc, int mouseX, int mouseY) {
        // Multi-layer soft drop shadow cast onto the map to the right of the drawer
        int[] shadowAlphas = { 0x66000000, 0x4D000000, 0x33000000, 0x22000000, 0x16000000, 0x0D000000, 0x06000000 };
        for (int i = 0; i < shadowAlphas.length; i++) {
            int sx = sideX + sideW + 1 + i * 2;
            if (sx < mapX + mapW) {
                gui.fill(sx, sideY, Math.min(mapX + mapW, sx + 2), sideY + sideH, shadowAlphas[i]);
            }
        }

        gui.fill(sideX, sideY, sideX + sideW, sideY + sideH, COL_SIDEBAR);
        gui.fill(sideX + sideW, sideY, sideX + sideW + 1, sideY + sideH, COL_BORDER);

        int bx = sideX + 8;
        int bw = sideW - 16;
        drawMiniButton(gui, font, baseClickRects, bx, sideY + 6, bw, 20, "+ Create Waypoint", COL_ICE, mouseX, mouseY, () -> {
            int px = mc.player != null ? (int) Math.floor(mc.player.getX()) : 0;
            int py = mc.player != null ? (int) Math.floor(mc.player.getY()) : 64;
            int pz = mc.player != null ? (int) Math.floor(mc.player.getZ()) : 0;
            openCreateForm("New Waypoint", px, py, pz);
        });

        int listTop = sideY + 32;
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
                    drawMiniButton(gui, font, baseClickRects, bx + bw - 54, curY + 7, 34, 18, "Save", COL_GREEN, mouseX, mouseY,
                        () -> FPixelWaypointManager.acceptSharedWaypoint(mc, swId));
                    drawMiniButton(gui, font, baseClickRects, bx + bw - 18, curY + 7, 15, 18, "×", COL_MUTED, mouseX, mouseY,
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
            gui.text(font, "Right-click map or + Create.", bx, curY + 18, 0xFF6B778B, false);
        } else {
            for (Waypoint wp : wps) {
                if (curY + ROW_H >= listTop && curY <= sideY + sideH) {
                    boolean sameDim = wp.dimension().equalsIgnoreCase(currentDim);
                    gui.fill(bx, curY, bx + bw, curY + ROW_H, 0xFF1B1F28);
                    FPixelContainerScreen.drawOutline(gui, bx, curY, bw, ROW_H, 0xFF2E3545);
                    gui.fill(bx + 1, curY + 1, bx + 4, curY + ROW_H - 1, wp.color());

                    if (sameDim) {
                        baseClickRects.add(new ClickRect(bx + 4, curY, bw - 8, 18, () -> {
                            viewCenterX = wp.x();
                            viewCenterZ = wp.z();
                        }));
                    }

                    String label = clampText(font, wp.name(), bw - 30);
                    String initials = FPixelWaypointManager.waypointInitials(wp.name());
                    int initialsCol = FPixelWaypointManager.contrastingTextColor(wp.color());
                    int badgeW = Math.max(16, font.width(initials) + 4);
                    gui.fill(bx + 7, curY + 2, bx + 7 + badgeW, curY + 14, wp.color());
                    gui.text(font, initials, bx + 7 + (badgeW - font.width(initials)) / 2, curY + 4, initialsCol, false);
                    gui.text(font, label, bx + 10 + badgeW, curY + 4, sameDim ? COL_TEXT : COL_MUTED, false);

                    String meta = wp.x() + ", " + wp.y() + ", " + wp.z();
                    if (sameDim && mc.player != null) {
                        int dist = (int) Math.round(Math.hypot(wp.x() - mc.player.getX(), wp.z() - mc.player.getZ()));
                        meta = meta + " · " + dist + "m";
                    } else {
                        meta = meta + " · " + FPixelWaypointManager.shortDimensionLabel(wp.dimension());
                    }
                    gui.text(font, clampText(font, meta, bw - 12), bx + 8, curY + 14, COL_MUTED, false);

                    int actY = curY + 24;
                    int actW = (bw - 16) / 3;
                    drawMiniButton(gui, font, baseClickRects, bx + 7, actY, actW, 12, "Edit", COL_ICE, mouseX, mouseY, () -> openEditForm(wp));
                    drawMiniButton(gui, font, baseClickRects, bx + 7 + actW + 2, actY, actW, 12, "Share", COL_GREEN, mouseX, mouseY,
                        () -> FPixelWaypointManager.shareWaypoint(mc, wp));
                    drawMiniButton(gui, font, baseClickRects, bx + 7 + (actW + 2) * 2, actY, bw - 14 - (actW + 2) * 2, 12, "Del", COL_RED, mouseX, mouseY,
                        () -> FPixelWaypointManager.deleteWaypoint(mc, wp.id()));
                }
                curY += ROW_H + 3;
            }
        }
        gui.disableScissor();
    }

    private void renderWaypointModalOverlay(GuiGraphicsExtractor gui, Font font, int mouseX, int mouseY) {
        // Dimmed backdrop covering entire screen (extra rich so modal pops clearly)
        gui.fill(0, 0, this.width, this.height, 0xB805070C);

        // Soft multi-layer drop shadow around centered modal
        gui.fill(modalX - 6, modalY - 4, modalX + MODAL_W + 6, modalY + MODAL_H + 10, 0x22000000);
        gui.fill(modalX - 3, modalY - 2, modalX + MODAL_W + 3, modalY + MODAL_H + 6, 0x44000000);
        gui.fill(modalX - 1, modalY + 1, modalX + MODAL_W + 1, modalY + MODAL_H + 3, 0x66000000);

        // Modal card
        gui.fill(modalX, modalY, modalX + MODAL_W, modalY + MODAL_H, 0xFF181C24);
        FPixelContainerScreen.drawOutline(gui, modalX, modalY, MODAL_W, MODAL_H, COL_ICE);
        gui.fill(modalX + 1, modalY + 1, modalX + MODAL_W - 1, modalY + 2, 0x6657C7FF);

        // Header
        String title = editingWaypointId == null ? "New Waypoint" : "Edit Waypoint";
        gui.text(font, title, modalX + 12, modalY + 9, COL_ICE, false);
        drawMiniButton(gui, font, modalClickRects, modalX + MODAL_W - 24, modalY + 6, 16, 16, "×", COL_MUTED, mouseX, mouseY, this::closeForm);
        gui.fill(modalX + 10, modalY + 24, modalX + MODAL_W - 10, modalY + 25, COL_BORDER);

        // Labels for coord fields
        int fx = modalX + 12;
        int fw = MODAL_W - 24;
        int cw = (fw - 8) / 3;
        gui.text(font, "X", fx, modalY + 52, COL_MUTED, false);
        gui.text(font, "Y", fx + cw + 4, modalY + 52, COL_MUTED, false);
        gui.text(font, "Z", fx + (cw + 4) * 2, modalY + 52, COL_MUTED, false);

        // Live hex color preview swatch (click to cycle preset) + hex EditBox
        if (hexBox != null) {
            formColor = FPixelWaypointManager.parseHexColor(hexBox.getValue(), formColor);
        }
        int colorY = modalY + 84;
        boolean swatchHovered = mouseX >= fx && mouseX < fx + 18 && mouseY >= colorY && mouseY < colorY + 16;
        gui.fill(fx, colorY, fx + 18, colorY + 16, formColor);
        FPixelContainerScreen.drawOutline(gui, fx, colorY, 18, 16, swatchHovered ? COL_TEXT : COL_BORDER);
        modalClickRects.add(new ClickRect(fx, colorY, 18, 16, () -> {
            formColor = FPixelWaypointManager.cycleColor(formColor);
            if (hexBox != null) {
                hexBox.setValue(FPixelWaypointManager.toHexColor(formColor));
            }
        }));

        // Save / Cancel buttons
        int btnY = modalY + 108;
        int half = (fw - 6) / 2;
        drawMiniButton(gui, font, modalClickRects, fx, btnY, half, 17, "Save", COL_GREEN, mouseX, mouseY, this::saveForm);
        drawMiniButton(gui, font, modalClickRects, fx + half + 6, btnY, fw - half - 6, 17, "Cancel", COL_MUTED, mouseX, mouseY, this::closeForm);
    }

    private void renderMapCanvas(GuiGraphicsExtractor gui, Font font, Minecraft mc, int mouseX, int mouseY) {
        gui.fill(mapX, mapY, mapX + mapW, mapY + mapH, COL_MAP_FOG);

        int ppb = pxPerBlock();
        int texW = Math.max(16, mapW);
        int texH = Math.max(16, mapH);
        int rev = FPixelWorldMapManager.getRevision();

        boolean needsUpload = mapTexture == null
            || texBlocksW != texW
            || texBlocksH != texH
            || lastUploadedRev != rev
            || lastUploadedZoom != ppb
            || Math.abs(lastUploadedCenterX - viewCenterX) > 0.01
            || Math.abs(lastUploadedCenterZ - viewCenterZ) > 0.01;

        if (needsUpload) {
            rebuildMapTexture(texW, texH, ppb, rev);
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
                texW,
                texH,
                texW,
                texH,
                texW,
                texH
            );
        }
        // Subtle dark-mode tint so waypoints & labels stay crisp over bright biomes
        gui.fill(mapX, mapY, mapX + mapW, mapY + mapH, 0x1E05070C);

        // Subtle outline around the current chunk the player is standing in
        if (mc.player != null) {
            int pcx = Math.floorDiv((int) Math.floor(mc.player.getX()), 16);
            int pcz = Math.floorDiv((int) Math.floor(mc.player.getZ()), 16);
            int ax1 = worldToScreenX(pcx * 16);
            int az1 = worldToScreenZ(pcz * 16);
            int ax2 = worldToScreenX((pcx + 1) * 16);
            int az2 = worldToScreenZ((pcz + 1) * 16);
            FPixelContainerScreen.drawOutline(gui, ax1, az1, Math.max(1, ax2 - ax1), Math.max(1, az2 - az1), 0x5557C7FF);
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
            // Colored initials badge centered at waypoint position
            String initials = FPixelWaypointManager.waypointInitials(wp.name());
            int initialsCol = FPixelWaypointManager.contrastingTextColor(wp.color());
            int badgeW = Math.max(14, font.width(initials) + 6);
            int badgeH = 14;
            int bx1 = sx - badgeW / 2;
            int by1 = sz - badgeH / 2;
            gui.fill(bx1 - 1, by1 - 1, bx1 + badgeW + 1, by1 + badgeH + 1, 0xFF0A0D12);
            gui.fill(bx1, by1, bx1 + badgeW, by1 + badgeH, wp.color());
            gui.text(font, initials, bx1 + (badgeW - font.width(initials)) / 2, by1 + 3, initialsCol, false);

            // Full name pill above the initials badge
            String name = wp.name();
            int nw = font.width(name);
            int px = sx - nw / 2;
            int py = by1 - 11;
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

        // Hover crosshair (hidden when hovering floating drawer or modal)
        boolean hoveringDrawer = sidebarOpen && mouseX >= sideX && mouseX < sideX + sideW && mouseY >= sideY && mouseY < sideY + sideH;
        if (!hoveringDrawer && mouseX >= mapX && mouseX < mapX + mapW && mouseY >= mapY && mouseY < mapY + mapH) {
            gui.fill(mouseX - 5, mouseY, mouseX + 6, mouseY + 1, 0x88FFFFFF);
            gui.fill(mouseX, mouseY - 5, mouseX + 1, mouseY + 6, 0x88FFFFFF);
        }
        gui.disableScissor();
    }

    private void rebuildMapTexture(int texW, int texH, int ppb, int rev) {
        if (mapTexture == null || texBlocksW != texW || texBlocksH != texH) {
            if (mapTexture != null) {
                mapTexture.close();
            }
            NativeImage img = new NativeImage(texW, texH, false);
            mapTexture = new DynamicTexture(() -> MAP_TEX_ID.toString(), img);
            Minecraft.getInstance().getTextureManager().register(MAP_TEX_ID, mapTexture);
            texBlocksW = texW;
            texBlocksH = texH;
        }
        NativeImage pixels = mapTexture.getPixels();
        if (pixels == null) {
            return;
        }
        double originWorldX = viewCenterX - (mapW / 2.0) / ppb;
        double originWorldZ = viewCenterZ - (mapH / 2.0) / ppb;

        for (int py = 0; py < texH; py++) {
            double wzF = originWorldZ + (py + 0.5) / ppb;
            int wz = (int) Math.floor(wzF);
            int cz = Math.floorDiv(wz, 16);
            int lz = Math.floorMod(wz, 16);
            for (int px = 0; px < texW; px++) {
                double wxF = originWorldX + (px + 0.5) / ppb;
                int wx = (int) Math.floor(wxF);
                int cx = Math.floorDiv(wx, 16);
                int lx = Math.floorMod(wx, 16);

                int centerCol = sampleExploredPixel(wx, wz);
                int argb;
                if (centerCol == 0) {
                    argb = (lx == 0 || lz == 0) ? COL_GRID : COL_MAP_FOG;
                } else if (ppb >= 2) {
                    // Xaero-style smooth bilinear filtering across explored neighboring blocks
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
        lastUploadedZoom = ppb;
    }

    private static int sampleExploredPixel(int wx, int wz) {
        int cx = Math.floorDiv(wx, 16);
        int cz = Math.floorDiv(wz, 16);
        FPixelWorldMapManager.ExploredChunk ec = FPixelWorldMapManager.getExploredChunk(cx, cz);
        if (ec == null) {
            return 0;
        }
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

        // Keep sharp edges along unexplored boundaries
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

    private void drawMiniButton(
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
        gui.fill(x, y, x + w, y + h, hovered ? 0xFF273042 : 0xFF1D222E);
        FPixelContainerScreen.drawOutline(gui, x, y, w, h, hovered ? accentColor : 0xFF394256);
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
        return mode != null && mode.toLowerCase(java.util.Locale.ROOT).contains("controller");
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean isDoubleClick) {
        double mx = event.x();
        double my = event.y();

        // When the standalone modal is open, block clicks to map/drawer underneath
        if (formOpen) {
            if (super.mouseClicked(event, isDoubleClick)) {
                return true;
            }
            if (event.button() == InputConstants.MOUSE_BUTTON_LEFT) {
                for (int i = modalClickRects.size() - 1; i >= 0; i--) {
                    ClickRect rect = modalClickRects.get(i);
                    if (rect.contains(mx, my)) {
                        rect.action().run();
                        return true;
                    }
                }
                boolean insideModal = mx >= modalX && mx < modalX + MODAL_W && my >= modalY && my < modalY + MODAL_H;
                if (!insideModal) {
                    closeForm();
                }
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
            // Swallow clicks inside the floating drawer so they don't pan the map behind it
            if (sidebarOpen && mx >= sideX && mx < sideX + sideW && my >= sideY && my < sideY + sideH) {
                return true;
            }
            // Left-drag pans the map
            if (mx >= mapX && mx < mapX + mapW && my >= mapY && my < mapY + mapH) {
                dragging = true;
                dragStartX = mx;
                dragStartY = my;
                dragStartViewX = viewCenterX;
                dragStartViewZ = viewCenterZ;
                return true;
            }
        }

        // Right-click on the map opens the standalone New Waypoint modal at those coordinates
        if (event.button() == InputConstants.MOUSE_BUTTON_RIGHT) {
            for (int i = baseClickRects.size() - 1; i >= 0; i--) {
                if (baseClickRects.get(i).contains(mx, my)) {
                    return true;
                }
            }
            boolean insideDrawer = sidebarOpen && mx >= sideX && mx < sideX + sideW && my >= sideY && my < sideY + sideH;
            if (!insideDrawer && mx >= mapX && mx < mapX + mapW && my >= mapY && my < mapY + mapH) {
                int wx = screenToWorldX(mx);
                int wz = screenToWorldZ(my);
                Integer wy = FPixelWorldMapManager.getSurfaceY(wx, wz);
                int defaultY = wy != null ? wy : (Minecraft.getInstance().player != null ? (int) Math.floor(Minecraft.getInstance().player.getY()) : 64);
                openCreateForm("", wx, defaultY, wz);
                return true;
            }
        }
        return false;
    }

    @Override
    public boolean mouseDragged(MouseButtonEvent event, double dx, double dy) {
        if (dragging && !formOpen) {
            double totalDx = event.x() - dragStartX;
            double totalDy = event.y() - dragStartY;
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
            return true;
        }
        return super.mouseReleased(event);
    }

    @Override
    public boolean mouseScrolled(double mx, double my, double scrollX, double scrollY) {
        if (formOpen) {
            return true;
        }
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
