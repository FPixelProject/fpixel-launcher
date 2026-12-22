package nl.fpixel.loader;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.inventory.ShulkerBoxScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.inventory.ShulkerBoxMenu;

/**
 * Custom FPixel v3 Default Dark Mode screen for Shulker Boxes (27 slots).
 */
public class FPixelShulkerBoxScreen extends ShulkerBoxScreen {
    public FPixelShulkerBoxScreen(ShulkerBoxMenu menu, Inventory playerInventory, Component title) {
        super(menu, playerInventory, title);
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
            27,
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
        boolean outsideFrame = mouseX < left - FPixelContainerScreen.FRAME_PAD_X
            || mouseY < top - FPixelContainerScreen.FRAME_PAD_TOP
            || mouseX >= left + this.imageWidth + FPixelContainerScreen.FRAME_PAD_X
            || mouseY >= top + this.imageHeight + FPixelContainerScreen.FRAME_PAD_BOT;
        return outsideFrame && super.hasClickedOutside(mouseX, mouseY, left, top);
    }
}
