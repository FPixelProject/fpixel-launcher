package nl.fpixel.loader;

import java.lang.reflect.Field;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.client.gui.screens.inventory.AbstractRecipeBookScreen;
import net.minecraft.client.gui.screens.inventory.ContainerScreen;
import net.minecraft.client.gui.screens.inventory.CreativeModeInventoryScreen;
import net.minecraft.client.gui.screens.inventory.InventoryScreen;
import net.minecraft.client.gui.screens.inventory.ShulkerBoxScreen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.client.gui.screens.recipebook.RecipeBookComponent;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.contents.TranslatableContents;

/**
 * Runtime hook entrypoints invoked by our pure-ASM FPixelClassTransformer.
 */
public final class FPixelClientHooks {
    private static final int DEFAULT_RECIPE_BOOK_MIN_WIDTH = 360;
    private static final int GENERIC_FRAME_PAD_X = 10;
    private static final int GENERIC_FRAME_PAD_TOP = 26;
    private static final int GENERIC_FRAME_PAD_BOT = 22;

    private static final Set<Class<?>> DEFAULT_RECIPE_BOOK_OPENED = ConcurrentHashMap.newKeySet();

    private static Field leftPosField;
    private static Field topPosField;
    private static Field imageWidthField;
    private static Field imageHeightField;
    private static Field recipeBookField;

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

    /**
     * Draws a matching FPixel v3 Default Dark Mode outer frame, header bar, and
     * device-aware control hints around every other interactable block screen
     * (Furnace, Blast Furnace, Smoker, Crafting Table, Smithing Table, Grindstone,
     * Anvil, Enchanting Table, Brewing Stand, Stonecutter, Loom, Cartography Table,
     * Dispenser, Dropper, Hopper, Crafter, Beacon, Villager, Mounts).
     */
    public static void onBeforeContainerContents(
        AbstractContainerScreen<?> screen,
        GuiGraphicsExtractor gui,
        int mouseX,
        int mouseY
    ) {
        if (screen instanceof FPixelInventoryScreen
            || screen instanceof FPixelContainerScreen
            || screen instanceof FPixelShulkerBoxScreen
            || screen instanceof CreativeModeInventoryScreen) {
            return;
        }
        try {
            ensureContainerFields();
            int leftPos = leftPosField.getInt(screen);
            int topPos = topPosField.getInt(screen);
            int imageWidth = imageWidthField.getInt(screen);
            int imageHeight = imageHeightField.getInt(screen);

            boolean recipeOpen = screen instanceof AbstractRecipeBookScreen<?>
                && leftPos > (screen.width - imageWidth) / 2 + 8;
            int leftPad = recipeOpen ? 2 : GENERIC_FRAME_PAD_X;
            int x = leftPos - leftPad;
            int y = topPos - GENERIC_FRAME_PAD_TOP;
            int w = imageWidth + leftPad + GENERIC_FRAME_PAD_X;
            int h = imageHeight + GENERIC_FRAME_PAD_TOP + GENERIC_FRAME_PAD_BOT;

            gui.fill(x, y, x + w, y + h, FPixelContainerScreen.COL_PANEL);
            FPixelContainerScreen.drawOutline(gui, x, y, w, h, FPixelContainerScreen.COL_PANEL_BORDER);
            gui.fill(x + 1, y + 1, x + w - 1, y + 2, 0x3357C7FF);

            // Header bar icon (2x2 ice grid) + clamped block title + divider
            int iconX = x + 10;
            int iconY = y + 8;
            FPixelContainerScreen.drawOutline(gui, iconX, iconY, 4, 4, FPixelContainerScreen.COL_ICE);
            FPixelContainerScreen.drawOutline(gui, iconX + 5, iconY, 4, 4, FPixelContainerScreen.COL_ICE);
            FPixelContainerScreen.drawOutline(gui, iconX, iconY + 5, 4, 4, FPixelContainerScreen.COL_ICE);
            FPixelContainerScreen.drawOutline(gui, iconX + 5, iconY + 5, 4, 4, FPixelContainerScreen.COL_ICE);

            Font font = Minecraft.getInstance().font;
            String title = screen.getTitle().getString();
            int maxTitleW = Math.max(20, (x + w - 10) - (iconX + 14));
            String clamped = font.width(title) > maxTitleW
                ? font.plainSubstrByWidth(title, Math.max(0, maxTitleW - font.width("..."))) + "..."
                : title;
            gui.text(font, clamped, iconX + 14, y + 8, FPixelContainerScreen.COL_TEXT, false);
            gui.fill(x + 8, y + 21, x + w - 8, y + 22, FPixelContainerScreen.COL_SUB_BORDER);

            FPixelContainerScreen.renderControlHints(
                gui,
                font,
                x + 10,
                topPos + imageHeight + 7,
                w - 20
            );
        } catch (ReflectiveOperationException ignored) {
        }
    }

    /**
     * Opens the Recipe Book by default the first time each RecipeBook screen type
     * opens (when the window is wide enough), while respecting manual toggles afterward.
     */
    public static void onRecipeBookScreenInit(AbstractRecipeBookScreen<?> screen) {
        if (screen.width < DEFAULT_RECIPE_BOOK_MIN_WIDTH) {
            return;
        }
        if (!DEFAULT_RECIPE_BOOK_OPENED.add(screen.getClass())) {
            return;
        }
        try {
            ensureContainerFields();
            if (recipeBookField == null) {
                Field f = AbstractRecipeBookScreen.class.getDeclaredField("recipeBookComponent");
                f.setAccessible(true);
                recipeBookField = f;
            }
            Object raw = recipeBookField.get(screen);
            if (!(raw instanceof RecipeBookComponent<?> component)) {
                return;
            }
            if (!component.isVisible()) {
                component.toggleVisibility();
                int imageWidth = imageWidthField.getInt(screen);
                int newLeft = component.updateScreenPosition(screen.width, imageWidth);
                leftPosField.setInt(screen, newLeft);
            }
        } catch (ReflectiveOperationException ignored) {
        }
    }

    private static synchronized void ensureContainerFields() throws ReflectiveOperationException {
        if (leftPosField != null) {
            return;
        }
        Field lp = AbstractContainerScreen.class.getDeclaredField("leftPos");
        Field tp = AbstractContainerScreen.class.getDeclaredField("topPos");
        Field iw = AbstractContainerScreen.class.getDeclaredField("imageWidth");
        Field ih = AbstractContainerScreen.class.getDeclaredField("imageHeight");
        lp.setAccessible(true);
        tp.setAccessible(true);
        iw.setAccessible(true);
        ih.setAccessible(true);
        leftPosField = lp;
        topPosField = tp;
        imageWidthField = iw;
        imageHeightField = ih;
    }
}
