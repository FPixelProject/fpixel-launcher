package nl.fpixel.loader;

import java.util.Locale;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.inventory.InventoryScreen;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.inventory.Slot;

/**
 * Custom FPixel v3 Default Dark Mode Inventory screen ("E").
 * Keeps 100% of vanilla survival inventory, crafting, armor, offhand, tooltips,
 * and Recipe Book behavior while replacing the bright vanilla backdrop with
 * the dark FPixel v3 UI (no Sort button, "Crafting" label, device-aware hints).
 */
public class FPixelInventoryScreen extends InventoryScreen {
    private static final int COL_BACKDROP_TOP = 0x880B0E14;
    private static final int COL_BACKDROP_BOT = 0xBB0B0E14;
    private static final int COL_PANEL = 0xF2181A20;
    private static final int COL_PANEL_BORDER = 0xFF393E4A;
    private static final int COL_SUB_BG = 0xFF14161C;
    private static final int COL_SUB_BORDER = 0xFF2D323E;
    private static final int COL_SLOT_BG = 0xFF101217;
    private static final int COL_SLOT_BORDER = 0xFF2F3440;
    private static final int COL_SLOT_TOP = 0xFF0A0B0F;
    private static final int COL_VIEWPORT_TOP = 0xFF1A2838;
    private static final int COL_VIEWPORT_BOT = 0xFF101923;
    private static final int COL_ICE = 0xFF57C7FF;
    private static final int COL_TEXT = 0xFFFFFFFF;
    private static final int COL_MUTED = 0xFF9AA5B4;

    private static final int FRAME_PAD_X = 10;
    private static final int FRAME_PAD_TOP = 26;
    private static final int FRAME_PAD_BOT = 22;

    public FPixelInventoryScreen(Player player) {
        super(player);
    }

    @Override
    public void extractBackground(GuiGraphicsExtractor gui, int mouseX, int mouseY, float partialTick) {
        // Dark atmospheric dim behind the inventory frame
        gui.fillGradient(0, 0, this.width, this.height, COL_BACKDROP_TOP, COL_BACKDROP_BOT);

        // When the Recipe Book opens, Minecraft shifts leftPos right by 77px.
        // Tighten our left padding so the Dark Mode Recipe Book panel sits flush without overlapping our border.
        boolean recipeOpen = isRecipeBookOpen();
        int leftPad = recipeOpen ? 2 : FRAME_PAD_X;
        int x = this.leftPos - leftPad;
        int y = this.topPos - FRAME_PAD_TOP;
        int w = this.imageWidth + leftPad + FRAME_PAD_X;
        int h = this.imageHeight + FRAME_PAD_TOP + FRAME_PAD_BOT;

        // Outer Default Dark Mode panel with subtle top ice highlight
        gui.fill(x, y, x + w, y + h, COL_PANEL);
        drawOutline(gui, x, y, w, h, COL_PANEL_BORDER);
        gui.fill(x + 1, y + 1, x + w - 1, y + 2, 0x3357C7FF);

        // Header bar icon (2x2 ice grid) + clamped title + divider
        int iconX = x + 10;
        int iconY = y + 8;
        drawOutline(gui, iconX, iconY, 4, 4, COL_ICE);
        drawOutline(gui, iconX + 5, iconY, 4, 4, COL_ICE);
        drawOutline(gui, iconX, iconY + 5, 4, 4, COL_ICE);
        drawOutline(gui, iconX + 5, iconY + 5, 4, 4, COL_ICE);
        int maxTitleW = Math.max(20, (x + w - 10) - (iconX + 14));
        String headerTitle = this.font.width("Player Inventory & Crafting") > maxTitleW
            ? this.font.plainSubstrByWidth("Player Inventory & Crafting", Math.max(0, maxTitleW - this.font.width("..."))) + "..."
            : "Player Inventory & Crafting";
        gui.text(this.font, headerTitle, iconX + 14, y + 8, COL_TEXT, false);
        gui.fill(x + 8, y + 21, x + w - 8, y + 22, COL_SUB_BORDER);

        // Recessed dark blue-slate player viewport
        int vpX = this.leftPos + 25;
        int vpY = this.topPos + 7;
        int vpW = 51;
        int vpH = 72;
        gui.fillGradient(vpX, vpY, vpX + vpW, vpY + vpH, COL_VIEWPORT_TOP, COL_VIEWPORT_BOT);
        drawOutline(gui, vpX, vpY, vpW, vpH, COL_SUB_BORDER);

        // Crafting inset box (label is drawn as "Crafting" in extractLabels; no Sort button)
        int craftX = this.leftPos + 93;
        int craftY = this.topPos + 4;
        int craftW = 79;
        int craftH = 54;
        gui.fill(craftX, craftY, craftX + craftW, craftY + craftH, COL_SUB_BG);
        drawOutline(gui, craftX, craftY, craftW, craftH, COL_SUB_BORDER);

        // Crisp '>' crafting arrow between 2x2 grid and output slot
        gui.text(this.font, ">", this.leftPos + 138, this.topPos + 32, COL_MUTED, false);

        // Subtle divider between main 3x9 inventory and hotbar
        gui.fill(this.leftPos + 6, this.topPos + 139, this.leftPos + this.imageWidth - 6, this.topPos + 140, COL_SUB_BORDER);

        // Recessed dark voxel boxes for every active slot (keeps exact vanilla slot coordinates)
        for (Slot slot : this.menu.slots) {
            if (!slot.isActive()) {
                continue;
            }
            int sx = this.leftPos + slot.x - 1;
            int sy = this.topPos + slot.y - 1;
            boolean hovered = this.hoveredSlot == slot;
            gui.fill(sx, sy, sx + 18, sy + 18, hovered ? 0xFF1A2633 : COL_SLOT_BG);
            drawOutline(gui, sx, sy, 18, 18, hovered ? COL_ICE : COL_SLOT_BORDER);
            gui.fill(sx + 1, sy + 1, sx + 17, sy + 2, hovered ? 0x4457C7FF : COL_SLOT_TOP);
        }

        // Bottom-left device-aware control hints (auto-fitted to panel width)
        renderControlHints(gui, x + 10, this.topPos + this.imageHeight + 7, w - 20);

        // Live 3D player model following the mouse inside the dark viewport
        if (this.minecraft != null && this.minecraft.player != null) {
            InventoryScreen.extractEntityInInventoryFollowsMouse(
                gui,
                this.leftPos + 26,
                this.topPos + 8,
                this.leftPos + 75,
                this.topPos + 78,
                30,
                0.0625f,
                (float) mouseX,
                (float) mouseY,
                this.minecraft.player
            );
        }
    }

    @Override
    protected void extractLabels(GuiGraphicsExtractor gui, int mouseX, int mouseY) {
        // "Crafting" label (no "2x2" prefix), cleanly scaled inside crafting box
        gui.pose().pushMatrix();
        gui.pose().translate(97f, 7f);
        gui.pose().scale(0.85f, 0.85f);
        gui.text(this.font, "Crafting", 0, 0, COL_TEXT, false);
        gui.pose().popMatrix();

        // "Offhand" centered strictly above the Offhand slot (x=77..93, center=85)
        float offhandScale = 0.58f;
        float offhandW = this.font.width("Offhand") * offhandScale;
        gui.pose().pushMatrix();
        gui.pose().translate(85f - offhandW / 2f, 54f);
        gui.pose().scale(offhandScale, offhandScale);
        gui.text(this.font, "Offhand", 0, 0, COL_MUTED, false);
        gui.pose().popMatrix();

        // "Inventory" right-aligned above the main grid so it never overlaps the Boots slot
        float invScale = 0.75f;
        int invX = this.imageWidth - 7 - (int) Math.ceil(this.font.width("Inventory") * invScale);
        gui.pose().pushMatrix();
        gui.pose().translate((float) invX, 74f);
        gui.pose().scale(invScale, invScale);
        gui.text(this.font, "Inventory", 0, 0, COL_MUTED, false);
        gui.pose().popMatrix();
    }

    private boolean isRecipeBookOpen() {
        return this.leftPos > (this.width - this.imageWidth) / 2 + 8;
    }

    @Override
    protected boolean hasClickedOutside(double mouseX, double mouseY, int left, int top) {
        int leftPad = isRecipeBookOpen() ? 2 : FRAME_PAD_X;
        boolean outsideFrame = mouseX < left - leftPad
            || mouseY < top - FRAME_PAD_TOP
            || mouseX >= left + this.imageWidth + FRAME_PAD_X
            || mouseY >= top + this.imageHeight + FRAME_PAD_BOT;
        return outsideFrame && super.hasClickedOutside(mouseX, mouseY, left, top);
    }

    private void renderControlHints(GuiGraphicsExtractor gui, int x, int y, int maxWidth) {
        String mode = FPixelClientRuntime.getInputMode().toLowerCase(Locale.ROOT);
        String selectKey;
        String quickMoveKey;
        String splitKey;

        if (mode.contains("playstation") || mode.contains("ps")) {
            selectKey = "Cross";
            quickMoveKey = "Triangle";
            splitKey = "Square";
        } else if (mode.contains("nintendo") || mode.contains("switch")) {
            selectKey = "B";
            quickMoveKey = "X";
            splitKey = "Y";
        } else if (mode.contains("controller") || mode.contains("xbox") || mode.contains("pad")) {
            selectKey = "A";
            quickMoveKey = "Y";
            splitKey = "X";
        } else {
            selectKey = "LMB";
            quickMoveKey = "Shift+Click";
            splitKey = "RMB";
        }

        int totalW = this.font.width(selectKey)
            + this.font.width(" Select   ")
            + this.font.width(quickMoveKey)
            + this.font.width(" Quick Move   ")
            + this.font.width(splitKey)
            + this.font.width(" Split");
        float scale = Math.min(0.75f, maxWidth / Math.max(1f, (float) totalW));

        gui.pose().pushMatrix();
        gui.pose().translate((float) x, (float) y);
        gui.pose().scale(scale, scale);
        int cx = 0;
        cx = drawHint(gui, cx, selectKey, " Select   ");
        cx = drawHint(gui, cx, quickMoveKey, " Quick Move   ");
        drawHint(gui, cx, splitKey, " Split");
        gui.pose().popMatrix();
    }

    private int drawHint(GuiGraphicsExtractor gui, int x, String key, String label) {
        gui.text(this.font, key, x, 0, COL_ICE, false);
        x += this.font.width(key);
        gui.text(this.font, label, x, 0, COL_MUTED, false);
        return x + this.font.width(label);
    }

    private static void drawOutline(GuiGraphicsExtractor gui, int x, int y, int w, int h, int color) {
        gui.fill(x, y, x + w, y + 1, color);
        gui.fill(x, y + h - 1, x + w, y + h, color);
        gui.fill(x, y, x + 1, y + h, color);
        gui.fill(x + w - 1, y, x + w, y + h, color);
    }
}
