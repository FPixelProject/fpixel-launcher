package nl.fpixel.client;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractButton;
import net.minecraft.client.gui.narration.NarrationElementOutput;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.client.gui.screens.options.OptionsScreen;
import net.minecraft.client.input.InputWithModifiers;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;

public class FPixelTitleScreen extends Screen {
    private static final Identifier PORTAL_BG = Identifier.fromNamespaceAndPath("fpixel", "textures/gui/portal.png");
    private static final int PORTAL_W = 1024;
    private static final int PORTAL_H = 576;

    private static final int COL_ICE = 0xFF57C7FF;
    private static final int COL_TEXT = 0xFFFFFFFF;
    private static final int COL_MUTED = 0xFF9FB0C4;
    private static final int COL_PANEL = 0xE6181A20;
    private static final int COL_PANEL_BORDER = 0xFF393E4A;
    private static final int COL_VIEWPORT_BG = 0xFF0E1B28;
    private static final int COL_GOLD = 0xFFE8B949;
    private static final int COL_GOLD_BG = 0xFF2B2212;
    private static final int COL_GREEN = 0xFF52E5A8;

    private boolean rotating = false;
    private boolean capeEnabled = true;
    private double rotationPhase = 0.0;
    private long lastFrameMs = System.currentTimeMillis();

    public FPixelTitleScreen() {
        super(Component.literal("FPixel v3"));
    }

    @Override
    protected void init() {
        super.init();
        int leftW = Math.min(220, Math.max(170, this.width / 3));
        int leftX = Math.max(24, this.width / 9);
        int menuTopY = Math.max(96, this.height / 2 - 22);
        int btnH = 26;
        int gap = 6;

        // Top-right Friends List button
        int friendsW = 106;
        int friendsX = this.width - friendsW - 16;
        addRenderableWidget(new FPixelButton(
            friendsX, 14, friendsW, 24,
            "Friends List",
            true,
            () -> openMultiplayer()
        ));

        // Left column main menu buttons
        addRenderableWidget(new FPixelButton(
            leftX, menuTopY, leftW, btnH,
            "Singleplayer",
            false,
            () -> openMultiplayer()
        ));
        addRenderableWidget(new FPixelButton(
            leftX, menuTopY + (btnH + gap), leftW, btnH,
            "Realms / Shared Worlds",
            false,
            () -> openMultiplayer()
        ));
        addRenderableWidget(new FPixelButton(
            leftX, menuTopY + (btnH + gap) * 2, leftW, btnH,
            "Minigames",
            false,
            () -> connectToProxy("FPixel Minigames")
        ));

        int halfW = (leftW - gap) / 2;
        int rowY = menuTopY + (btnH + gap) * 3;
        addRenderableWidget(new FPixelButton(
            leftX, rowY, halfW, btnH,
            "Options",
            false,
            () -> {
                Minecraft mc = Minecraft.getInstance();
                mc.gui.setScreen(new OptionsScreen(this, mc.options));
            }
        ));
        addRenderableWidget(new FPixelButton(
            leftX + halfW + gap, rowY, leftW - halfW - gap, btnH,
            "Quit Game",
            false,
            () -> Minecraft.getInstance().stop()
        ));

        // Right column PLAYER SHOWCASE toggle buttons
        int cardW = Math.min(200, Math.max(154, this.width / 4));
        int cardH = Math.min(240, Math.max(185, this.height - 96));
        int cardX = Math.max(leftX + leftW + 24, this.width - cardW - Math.max(24, this.width / 12));
        int cardY = (this.height - cardH) / 2 + 6;
        int innerPad = 10;
        int cardBtnW = (cardW - innerPad * 2 - 6) / 2;
        int cardBtnY = cardY + cardH - innerPad - 22;

        addRenderableWidget(new FPixelButton(
            cardX + innerPad, cardBtnY, cardBtnW, 22,
            rotating ? "Stop" : "Rotate",
            false,
            () -> {
                rotating = !rotating;
                this.rebuildWidgets();
            }
        ));
        addRenderableWidget(new FPixelButton(
            cardX + innerPad + cardBtnW + 6, cardBtnY, (cardW - innerPad * 2) - cardBtnW - 6, 22,
            capeEnabled ? "Cape On" : "Cape Off",
            false,
            () -> {
                capeEnabled = !capeEnabled;
                this.rebuildWidgets();
            },
            capeEnabled ? COL_ICE : COL_MUTED
        ));
    }

    private void openMultiplayer() {
        Minecraft.getInstance().gui.setScreen(new JoinMultiplayerScreen(this));
    }

    private void connectToProxy(String label) {
        Minecraft mc = Minecraft.getInstance();
        String addr = FPixelClientMod.getProxyAddress();
        ServerAddress parsed = ServerAddress.parseString(addr);
        ServerData data = new ServerData(label, addr, ServerData.Type.OTHER);
        ConnectScreen.startConnecting(this, mc, parsed, data, false, null);
    }

    @Override
    public void extractBackground(GuiGraphicsExtractor gui, int mouseX, int mouseY, float partialTick) {
        // Cover-scale portal.png to fill the screen
        float screenRatio = (float) this.width / Math.max(1, this.height);
        float texRatio = (float) PORTAL_W / PORTAL_H;
        float u = 0f;
        float v = 0f;
        int rw = PORTAL_W;
        int rh = PORTAL_H;
        if (screenRatio > texRatio) {
            rh = Math.round(PORTAL_W / screenRatio);
            v = (PORTAL_H - rh) / 2f;
        } else {
            rw = Math.round(PORTAL_H * screenRatio);
            u = (PORTAL_W - rw) / 2f;
        }
        gui.blit(RenderPipelines.GUI_TEXTURED, PORTAL_BG, 0, 0, u, v, this.width, this.height, rw, rh, PORTAL_W, PORTAL_H);
        // Subtle dark atmospheric vignette matching the FPixel dark style
        gui.fillGradient(0, 0, this.width, this.height, 0x990A0F18, 0xCC0A0F18);
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor gui, int mouseX, int mouseY, float partialTick) {
        long now = System.currentTimeMillis();
        double dt = Math.min(0.1, (now - lastFrameMs) / 1000.0);
        lastFrameMs = now;
        if (rotating) {
            rotationPhase += dt * 1.45;
        }

        super.extractRenderState(gui, mouseX, mouseY, partialTick);

        int leftW = Math.min(220, Math.max(170, this.width / 3));
        int leftX = Math.max(24, this.width / 9);
        int menuTopY = Math.max(96, this.height / 2 - 22);

        // Clean "FPixel v3" wordmark (NO staging edition, NO Java + Bedrock Hybrid)
        String mainWord = "FPixel ";
        String verWord = "v3";
        float titleScale = Math.max(2.2f, Math.min(3.0f, leftW / 70f));
        int titleTotalW = Math.round((this.font.width(mainWord) + this.font.width(verWord)) * titleScale);
        int titleX = leftX + (leftW - titleTotalW) / 2;
        int titleY = menuTopY - Math.round(14 * titleScale) - 10;

        gui.pose().pushMatrix();
        gui.pose().translate(titleX, titleY);
        gui.pose().scale(titleScale, titleScale);
        gui.text(this.font, mainWord, 0, 0, COL_TEXT, true);
        gui.text(this.font, verWord, this.font.width(mainWord), 0, COL_ICE, true);
        gui.pose().popMatrix();

        // Right-hand PLAYER SHOWCASE card
        int cardW = Math.min(200, Math.max(154, this.width / 4));
        int cardH = Math.min(240, Math.max(185, this.height - 96));
        int cardX = Math.max(leftX + leftW + 24, this.width - cardW - Math.max(24, this.width / 12));
        int cardY = (this.height - cardH) / 2 + 6;
        int innerPad = 10;

        // Card outer panel & bevel border
        drawPanel(gui, cardX, cardY, cardW, cardH, COL_PANEL, COL_PANEL_BORDER);

        // Header text
        gui.text(this.font, "PLAYER SHOWCASE", cardX + innerPad, cardY + innerPad, COL_ICE, false);
        String username = Minecraft.getInstance().getUser().getName();
        gui.text(this.font, username, cardX + innerPad, cardY + innerPad + 12, COL_TEXT, true);

        // Rank badge (only when known)
        String rank = FPixelClientMod.getPlayerRank();
        if (!rank.isEmpty()) {
            int badgeW = this.font.width(rank) + 10;
            int badgeX = cardX + cardW - innerPad - badgeW;
            int badgeY = cardY + innerPad + 4;
            gui.fill(badgeX, badgeY, badgeX + badgeW, badgeY + 14, COL_GOLD_BG);
            drawOutline(gui, badgeX, badgeY, badgeW, 14, COL_GOLD);
            gui.text(this.font, rank, badgeX + 5, badgeY + 3, COL_GOLD, false);
        }

        // Skin viewport
        int vpX = cardX + innerPad;
        int vpY = cardY + innerPad + 28;
        int vpW = cardW - innerPad * 2;
        int vpH = cardH - innerPad * 2 - 58;
        gui.fillGradient(vpX, vpY, vpX + vpW, vpY + vpH, 0xFF15283B, COL_VIEWPORT_BG);
        drawOutline(gui, vpX, vpY, vpW, vpH, 0xFF283748);

        // Pedestal bar at the bottom of the viewport
        int pedY = vpY + vpH - 14;
        gui.fill(vpX + 10, pedY, vpX + vpW - 10, pedY + 7, 0xFF1F384A);
        gui.fill(vpX + 10, pedY, vpX + vpW - 10, pedY + 1, 0xFF3E6F8C);

        // Render player skin (front or back based on rotationPhase)
        renderPlayerSkin(gui, vpX + vpW / 2, pedY - 2, Math.max(2, Math.min(4, (vpH - 22) / 32)));
    }

    private void renderPlayerSkin(GuiGraphicsExtractor gui, int centerX, int feetY, int px) {
        if (!PlayerSkinStore.hasSkin()) {
            // Subtle placeholder silhouette while texture downloads
            int w = 8 * px;
            gui.fill(centerX - w / 2, feetY - 32 * px, centerX + w / 2, feetY, 0x6657C7FF);
            return;
        }
        boolean showBack = Math.cos(rotationPhase) < 0.0;
        boolean slim = PlayerSkinStore.isSlim();
        int armW = slim ? 3 : 4;
        Identifier skin = PlayerSkinStore.SKIN_ID;

        int headY = feetY - 32 * px;
        int bodyY = feetY - 24 * px;
        int legY = feetY - 12 * px;

        // Draw cape behind player when facing front
        if (capeEnabled && PlayerSkinStore.hasCape() && !showBack) {
            int cw = 10 * px;
            int ch = 16 * px;
            gui.blit(
                RenderPipelines.GUI_TEXTURED, PlayerSkinStore.CAPE_ID,
                centerX - cw / 2 + px, bodyY + px,
                1f, 1f, cw, ch, 10, 16,
                PlayerSkinStore.getCapeWidth(), PlayerSkinStore.getCapeHeight()
            );
        }

        // Legs (front vs back UVs)
        if (!showBack) {
            blitPart(gui, skin, centerX - 4 * px, legY, 4, 20, 4, 12, px);       // right leg
            blitPart(gui, skin, centerX, legY, 20, 52, 4, 12, px);                // left leg
            blitPart(gui, skin, centerX - 4 * px, legY, 4, 36, 4, 12, px);        // right pant overlay
            blitPart(gui, skin, centerX, legY, 4, 52, 4, 12, px);                 // left pant overlay
        } else {
            blitPart(gui, skin, centerX - 4 * px, legY, 28, 52, 4, 12, px);       // left leg back
            blitPart(gui, skin, centerX, legY, 12, 20, 4, 12, px);                // right leg back
            blitPart(gui, skin, centerX - 4 * px, legY, 12, 52, 4, 12, px);       // left pant back
            blitPart(gui, skin, centerX, legY, 12, 36, 4, 12, px);                // right pant back
        }

        // Body
        if (!showBack) {
            blitPart(gui, skin, centerX - 4 * px, bodyY, 20, 20, 8, 12, px);      // torso front
            blitPart(gui, skin, centerX - 4 * px, bodyY, 20, 36, 8, 12, px);      // jacket overlay
        } else {
            blitPart(gui, skin, centerX - 4 * px, bodyY, 32, 20, 8, 12, px);      // torso back
            blitPart(gui, skin, centerX - 4 * px, bodyY, 32, 36, 8, 12, px);      // jacket back
        }

        // Arms
        if (!showBack) {
            blitPart(gui, skin, centerX - (4 + armW) * px, bodyY, 44, 20, armW, 12, px);      // right arm
            blitPart(gui, skin, centerX + 4 * px, bodyY, 36, 52, armW, 12, px);               // left arm
            blitPart(gui, skin, centerX - (4 + armW) * px, bodyY, 44, 36, armW, 12, px);      // right sleeve
            blitPart(gui, skin, centerX + 4 * px, bodyY, 52, 52, armW, 12, px);               // left sleeve
        } else {
            int backOffset = slim ? 4 : 4;
            blitPart(gui, skin, centerX - (4 + armW) * px, bodyY, 44 + backOffset + armW, 52, armW, 12, px);
            blitPart(gui, skin, centerX + 4 * px, bodyY, 44 + armW + 4, 20, armW, 12, px);
        }

        // Head + Hat overlay
        if (!showBack) {
            blitPart(gui, skin, centerX - 4 * px, headY, 8, 8, 8, 8, px);         // head front
            blitPart(gui, skin, centerX - 4 * px, headY, 40, 8, 8, 8, px);        // hat overlay
        } else {
            blitPart(gui, skin, centerX - 4 * px, headY, 24, 8, 8, 8, px);        // head back
            blitPart(gui, skin, centerX - 4 * px, headY, 56, 8, 8, 8, px);        // hat back
        }

        // Draw cape in front when facing back
        if (capeEnabled && PlayerSkinStore.hasCape() && showBack) {
            int cw = 10 * px;
            int ch = 16 * px;
            gui.blit(
                RenderPipelines.GUI_TEXTURED, PlayerSkinStore.CAPE_ID,
                centerX - cw / 2, bodyY,
                1f, 1f, cw, ch, 10, 16,
                PlayerSkinStore.getCapeWidth(), PlayerSkinStore.getCapeHeight()
            );
        }
    }

    private static void blitPart(GuiGraphicsExtractor gui, Identifier tex, int x, int y, int u, int v, int w, int h, int px) {
        gui.blit(RenderPipelines.GUI_TEXTURED, tex, x, y, (float) u, (float) v, w * px, h * px, w, h, 64, 64);
    }

    private static void drawPanel(GuiGraphicsExtractor gui, int x, int y, int w, int h, int fill, int border) {
        gui.fill(x, y, x + w, y + h, fill);
        drawOutline(gui, x, y, w, h, border);
    }

    private static void drawOutline(GuiGraphicsExtractor gui, int x, int y, int w, int h, int color) {
        gui.fill(x, y, x + w, y + 1, color);
        gui.fill(x, y + h - 1, x + w, y + h, color);
        gui.fill(x, y, x + 1, y + h, color);
        gui.fill(x + w - 1, y, x + w, y + h, color);
    }

    @Override
    public boolean shouldCloseOnEsc() {
        return false;
    }

    private static class FPixelButton extends AbstractButton {
        private final Runnable action;
        private final boolean statusDot;
        private final int labelColor;

        FPixelButton(int x, int y, int w, int h, String label, boolean statusDot, Runnable action) {
            this(x, y, w, h, label, statusDot, action, COL_TEXT);
        }

        FPixelButton(int x, int y, int w, int h, String label, boolean statusDot, Runnable action, int labelColor) {
            super(x, y, w, h, Component.literal(label));
            this.statusDot = statusDot;
            this.action = action;
            this.labelColor = labelColor;
        }

        @Override
        public void onPress(InputWithModifiers input) {
            action.run();
        }

        @Override
        protected void extractContents(GuiGraphicsExtractor gui, int mouseX, int mouseY, float partialTick) {
            boolean hovered = this.isHoveredOrFocused();
            int x = this.getX();
            int y = this.getY();
            int w = this.getWidth();
            int h = this.getHeight();

            int bg = hovered ? 0xF02B313D : 0xE622252C;
            int border = hovered ? COL_ICE : 0xFF3E4452;
            gui.fill(x, y, x + w, y + h, bg);
            drawOutline(gui, x, y, w, h, border);
            // Subtle top highlight bevel
            gui.fill(x + 1, y + 1, x + w - 1, y + 2, hovered ? 0x4457C7FF : 0x1FFFFFFF);

            var font = Minecraft.getInstance().font;
            String text = this.getMessage().getString();
            int tw = font.width(text);
            int tx = x + (w - tw) / 2 - (statusDot ? 5 : 0);
            int ty = y + (h - 8) / 2;
            gui.text(font, text, tx, ty, hovered ? COL_TEXT : labelColor, true);

            if (statusDot) {
                int dotX = tx + tw + 5;
                int dotY = y + h / 2 - 2;
                gui.fill(dotX, dotY, dotX + 5, dotY + 5, COL_GREEN);
            }
        }

        @Override
        protected void updateWidgetNarration(NarrationElementOutput output) {
            // Minimal custom narration
        }
    }
}
