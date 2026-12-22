package nl.fpixel.loader;

import java.util.Locale;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.inventory.ContainerScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.inventory.ChestMenu;
import net.minecraft.world.inventory.Slot;

/**
 * Custom FPixel v3 Default Dark Mode screen for all chest-based containers:
 * Single Chest, Double Chest, Trapped Chest, Ender Chest, Barrel, Minecart/Boat Chest, etc.
 */
public class FPixelContainerScreen extends ContainerScreen {
    static final int COL_BACKDROP_TOP = 0x880B0E14;
    static final int COL_BACKDROP_BOT = 0xBB0B0E14;
    static final int COL_PANEL = 0xF2181A20;
    static final int COL_PANEL_BORDER = 0xFF393E4A;
    static final int COL_SUB_BORDER = 0xFF2D323E;
    static final int COL_SLOT_BG = 0xFF101217;
    static final int COL_SLOT_BORDER = 0xFF2F3440;
    static final int COL_SLOT_TOP = 0xFF0A0B0F;
    static final int COL_ICE = 0xFF57C7FF;
    static final int COL_TEXT = 0xFFFFFFFF;
    static final int COL_MUTED = 0xFF9AA5B4;

    static final int FRAME_PAD_X = 10;
    static final int FRAME_PAD_TOP = 12;
    static final int FRAME_PAD_BOT = 22;

    public FPixelContainerScreen(ChestMenu menu, Inventory playerInventory, Component title) {
        super(menu, playerInventory, title);
    }

    @Override
    public void extractBackground(GuiGraphicsExtractor gui, int mouseX, int mouseY, float partialTick) {
        int rows = this.menu.getRowCount();
        int totalSlots = rows * 9;
        renderStorageChrome(
            gui,
            this.font,
            this.width,
            this.height,
            this.leftPos,
            this.topPos,
            this.imageWidth,
            this.imageHeight,
            this.title.getString(),
            totalSlots,
            this.menu.slots,
            this.hoveredSlot,
            this.inventoryLabelY
        );
    }

    @Override
    protected void extractLabels(GuiGraphicsExtractor gui, int mouseX, int mouseY) {
        gui.pose().pushMatrix();
        gui.pose().translate((float) this.inventoryLabelX, (float) (this.inventoryLabelY + 1));
        gui.pose().scale(0.85f, 0.85f);
        gui.text(this.font, "Player Inventory", 0, 0, COL_TEXT, false);
        gui.pose().popMatrix();
    }

    @Override
    protected boolean hasClickedOutside(double mouseX, double mouseY, int left, int top) {
        boolean outsideFrame = mouseX < left - FRAME_PAD_X
            || mouseY < top - FRAME_PAD_TOP
            || mouseX >= left + this.imageWidth + FRAME_PAD_X
            || mouseY >= top + this.imageHeight + FRAME_PAD_BOT;
        return outsideFrame && super.hasClickedOutside(mouseX, mouseY, left, top);
    }

    static void renderStorageChrome(
        GuiGraphicsExtractor gui,
        Font font,
        int screenW,
        int screenH,
        int leftPos,
        int topPos,
        int imageWidth,
        int imageHeight,
        String title,
        int containerSlotCount,
        java.util.List<Slot> slots,
        Slot hoveredSlot,
        int inventoryLabelY
    ) {
        gui.fillGradient(0, 0, screenW, screenH, COL_BACKDROP_TOP, COL_BACKDROP_BOT);

        int x = leftPos - FRAME_PAD_X;
        int y = topPos - FRAME_PAD_TOP;
        int w = imageWidth + FRAME_PAD_X * 2;
        int h = imageHeight + FRAME_PAD_TOP + FRAME_PAD_BOT;

        // Outer Default Dark Mode panel with subtle top ice highlight
        gui.fill(x, y, x + w, y + h, COL_PANEL);
        drawOutline(gui, x, y, w, h, COL_PANEL_BORDER);
        gui.fill(x + 1, y + 1, x + w - 1, y + 2, 0x3357C7FF);

        // Header bar: crisp ice-blue chest icon + title + live "<used>/<total> slots" counter
        int iconX = x + 10;
        int iconY = y + 8;
        drawOutline(gui, iconX, iconY, 10, 9, COL_ICE);
        gui.fill(iconX + 1, iconY + 3, iconX + 9, iconY + 4, COL_ICE);
        gui.fill(iconX + 4, iconY + 3, iconX + 6, iconY + 6, COL_ICE);

        int usedSlots = 0;
        int limit = Math.min(containerSlotCount, slots.size());
        for (int i = 0; i < limit; i++) {
            if (slots.get(i).hasItem()) {
                usedSlots++;
            }
        }
        String countText = usedSlots + "/" + containerSlotCount + " slots";
        int countW = (int) Math.ceil(font.width(countText) * 0.8f);
        int maxTitleW = Math.max(20, (x + w - 10 - countW - 8) - (iconX + 14));
        String clampedTitle = font.width(title) > maxTitleW
            ? font.plainSubstrByWidth(title, Math.max(0, maxTitleW - font.width("..."))) + "..."
            : title;
        gui.text(font, clampedTitle, iconX + 14, y + 8, COL_TEXT, false);

        gui.pose().pushMatrix();
        gui.pose().translate((float) (x + w - 10), (float) (y + 9));
        gui.pose().scale(0.8f, 0.8f);
        gui.text(font, countText, -font.width(countText), 0, COL_MUTED, false);
        gui.pose().popMatrix();

        // Header divider
        gui.fill(x + 8, y + 21, x + w - 8, y + 22, COL_SUB_BORDER);

        // Divider between container grid and Player Inventory
        int invDivY = topPos + inventoryLabelY - 4;
        gui.fill(leftPos + 6, invDivY, leftPos + imageWidth - 6, invDivY + 1, COL_SUB_BORDER);

        // Divider between 3x9 inventory and Hotbar
        int hotbarDivY = topPos + imageHeight - 27;
        gui.fill(leftPos + 6, hotbarDivY, leftPos + imageWidth - 6, hotbarDivY + 1, COL_SUB_BORDER);

        // Recessed dark voxel slots for every active slot
        for (Slot slot : slots) {
            if (!slot.isActive()) {
                continue;
            }
            int sx = leftPos + slot.x - 1;
            int sy = topPos + slot.y - 1;
            boolean hovered = hoveredSlot == slot;
            gui.fill(sx, sy, sx + 18, sy + 18, hovered ? 0xFF1A2633 : COL_SLOT_BG);
            drawOutline(gui, sx, sy, 18, 18, hovered ? COL_ICE : COL_SLOT_BORDER);
            gui.fill(sx + 1, sy + 1, sx + 17, sy + 2, hovered ? 0x4457C7FF : COL_SLOT_TOP);
        }

        // Bottom-left device-aware control hints (auto-fitted to panel width)
        renderControlHints(gui, font, x + 10, topPos + imageHeight + 7, w - 20);
    }

    static void renderControlHints(GuiGraphicsExtractor gui, Font font, int x, int y, int maxWidth) {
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

        int totalW = font.width(selectKey)
            + font.width(" Select   ")
            + font.width(quickMoveKey)
            + font.width(" Quick Move   ")
            + font.width(splitKey)
            + font.width(" Split");
        float scale = Math.min(0.75f, maxWidth / Math.max(1f, (float) totalW));

        gui.pose().pushMatrix();
        gui.pose().translate((float) x, (float) y);
        gui.pose().scale(scale, scale);
        int cx = 0;
        cx = drawHint(gui, font, cx, selectKey, " Select   ");
        cx = drawHint(gui, font, cx, quickMoveKey, " Quick Move   ");
        drawHint(gui, font, cx, splitKey, " Split");
        gui.pose().popMatrix();
    }

    private static int drawHint(GuiGraphicsExtractor gui, Font font, int x, String key, String label) {
        gui.text(font, key, x, 0, COL_ICE, false);
        x += font.width(key);
        gui.text(font, label, x, 0, COL_MUTED, false);
        return x + font.width(label);
    }

    static void drawOutline(GuiGraphicsExtractor gui, int x, int y, int w, int h, int color) {
        gui.fill(x, y, x + w, y + 1, color);
        gui.fill(x, y + h - 1, x + w, y + h, color);
        gui.fill(x, y, x + 1, y + h, color);
        gui.fill(x + w - 1, y, x + w, y + h, color);
    }
}
