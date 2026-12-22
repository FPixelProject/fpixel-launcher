package nl.fpixel.loader;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.inventory.ShulkerBoxScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.inventory.ShulkerBoxMenu;

/**
 * Custom FPixel v3 Default Dark Mode screen for Shulker Boxes (27 slots).
 * Places the Shulker panel (left) and Player Inventory + Hotbar panel (right) side-by-side.
 */
public class FPixelShulkerBoxScreen extends ShulkerBoxScreen {
    private static final int SHULKER_ROWS = 3;
    private static final int SHULKER_SLOTS = SHULKER_ROWS * 9;

    private int[] origSlotX;
    private int[] origSlotY;
    private boolean sideBySide;

    public FPixelShulkerBoxScreen(ShulkerBoxMenu menu, Inventory playerInventory, Component title) {
        super(menu, playerInventory, title);
    }

    @Override
    protected void init() {
        super.init();
        if (this.origSlotX == null || this.origSlotX.length != this.menu.slots.size()) {
            int[][] snap = FPixelContainerScreen.snapshotSlotPositions(this.menu.slots);
            this.origSlotX = snap[0];
            this.origSlotY = snap[1];
        }
        this.sideBySide = this.width >= FPixelContainerScreen.SIDE_MIN_SCREEN_W;
        FPixelContainerScreen.applyStorageSlotLayout(
            this.menu.slots,
            SHULKER_SLOTS,
            this.sideBySide,
            this.origSlotX,
            this.origSlotY
        );
        if (this.sideBySide) {
            this.leftPos = (this.width - FPixelContainerScreen.SIDE_TOTAL_W) / 2;
            this.topPos = (this.height - Math.max(
                FPixelContainerScreen.leftPanelHeight(SHULKER_ROWS),
                FPixelContainerScreen.SIDE_RIGHT_H
            )) / 2;
        }
    }

    @Override
    public void extractBackground(GuiGraphicsExtractor gui, int mouseX, int mouseY, float partialTick) {
        FPixelContainerScreen.renderStorageChrome(
            gui,
            this.font,
            this.width,
            this.height,
            this.leftPos,
            this.topPos,
            this.imageWidth,
            this.imageHeight,
            this.title.getString(),
            SHULKER_SLOTS,
            SHULKER_ROWS,
            this.sideBySide,
            this.menu.slots,
            this.hoveredSlot,
            this.inventoryLabelY
        );
    }

    @Override
    protected void extractLabels(GuiGraphicsExtractor gui, int mouseX, int mouseY) {
        if (this.sideBySide) {
            return;
        }
        gui.pose().pushMatrix();
        gui.pose().translate((float) this.inventoryLabelX, (float) (this.inventoryLabelY + 1));
        gui.pose().scale(0.85f, 0.85f);
        gui.text(
            this.font,
            "Player Inventory",
            0,
            0,
            FPixelContainerScreen.COL_TEXT,
            false
        );
        gui.pose().popMatrix();
    }

    @Override
    protected boolean hasClickedOutside(double mouseX, double mouseY, int left, int top) {
        if (this.sideBySide) {
            return FPixelContainerScreen.isOutsideSideBySide(mouseX, mouseY, left, top, SHULKER_ROWS)
                && super.hasClickedOutside(mouseX, mouseY, left, top);
        }
        boolean outsideFrame = mouseX < left - FPixelContainerScreen.FRAME_PAD_X
            || mouseY < top - FPixelContainerScreen.FRAME_PAD_TOP
            || mouseX >= left + this.imageWidth + FPixelContainerScreen.FRAME_PAD_X
            || mouseY >= top + this.imageHeight + FPixelContainerScreen.FRAME_PAD_BOT;
        return outsideFrame && super.hasClickedOutside(mouseX, mouseY, left, top);
    }
}
