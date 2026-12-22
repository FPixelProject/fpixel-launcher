package nl.fpixel.loader;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.inventory.ContainerScreen;
import net.minecraft.client.gui.screens.inventory.InventoryScreen;
import net.minecraft.client.gui.screens.inventory.ShulkerBoxScreen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.contents.TranslatableContents;

/**
 * Runtime hook entrypoints invoked by our pure-ASM FPixelClassTransformer.
 */
public final class FPixelClientHooks {
    private FPixelClientHooks() {}

    public static Screen onSetScreen(Screen screen) {
        FPixelClientRuntime.ensureInitialized();
        if (screen instanceof TitleScreen) {
            return new FPixelTitleScreen();
        }
        Minecraft mc = Minecraft.getInstance();
        if (mc.player != null) {
            if (screen instanceof InventoryScreen && !(screen instanceof FPixelInventoryScreen)) {
                return new FPixelInventoryScreen(mc.player);
            }
            if (screen instanceof ContainerScreen cs && !(screen instanceof FPixelContainerScreen)) {
                return new FPixelContainerScreen(cs.getMenu(), mc.player.getInventory(), cs.getTitle());
            }
            if (screen instanceof ShulkerBoxScreen sb && !(screen instanceof FPixelShulkerBoxScreen)) {
                return new FPixelShulkerBoxScreen(sb.getMenu(), mc.player.getInventory(), sb.getTitle());
            }
        }
        return screen;
    }

    public static void onMultiplayerInit(JoinMultiplayerScreen screen) {
        FPixelClientRuntime.ensureInitialized();
        for (GuiEventListener child : screen.children()) {
            if (child instanceof AbstractWidget widget) {
                Component msg = widget.getMessage();
                boolean hide;
                if (msg.getContents() instanceof TranslatableContents tc) {
                    String key = tc.getKey();
                    hide = "selectServer.direct".equals(key) || "selectServer.add".equals(key);
                } else {
                    String plain = msg.getString();
                    hide = "Direct Connection".equalsIgnoreCase(plain)
                        || "Add Server".equalsIgnoreCase(plain);
                }
                if (hide) {
                    widget.visible = false;
                    widget.active = false;
                }
            }
        }
    }
}
