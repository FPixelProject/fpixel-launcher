package nl.fpixel.loader;

import java.lang.reflect.Field;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.components.toasts.SystemToast;
import net.minecraft.client.gui.components.toasts.Toast;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.client.gui.screens.inventory.AbstractFurnaceScreen;
import net.minecraft.client.gui.screens.inventory.AbstractRecipeBookScreen;
import net.minecraft.client.gui.screens.inventory.ContainerScreen;
import net.minecraft.client.gui.screens.inventory.CreativeModeInventoryScreen;
import net.minecraft.client.gui.screens.inventory.InventoryScreen;
import net.minecraft.client.gui.screens.inventory.ShulkerBoxScreen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.client.gui.screens.recipebook.RecipeBookComponent;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.minecraft.resources.Identifier;
import net.minecraft.util.Mth;
import net.minecraft.world.inventory.AbstractFurnaceMenu;
import net.minecraft.world.inventory.Slot;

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
    private static Field hoveredSlotField;
    private static Field recipeBookField;
    private static Field rbWidthField;
    private static Field rbHeightField;
    private static Field rbXOffsetField;
    private static Field rbWidthTooNarrowField;
    private static Field furnaceLitSpriteField;
    private static Field furnaceBurnSpriteField;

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
            int leftPad = GENERIC_FRAME_PAD_X;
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
            // Keep local variable used for clarity
            if (recipeOpen) {
                gui.fill(x + 1, y + 1, x + 2, y + h - 1, 0x1A57C7FF);
            }
        } catch (ReflectiveOperationException ignored) {
        }
    }

    /**
     * Draws crisp recessed dark voxel boxes for every active slot in non-custom
     * interactable block screens (Furnace, Crafting Table, Smithing, Grindstone, etc.)
     * right after AbstractContainerScreen translates the pose by (leftPos, topPos).
     */
    public static void onBeforeContainerSlots(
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
            int imageWidth = imageWidthField.getInt(screen);
            int imageHeight = imageHeightField.getInt(screen);
            Slot hovered = (Slot) hoveredSlotField.get(screen);

            // Dynamic vertical split between workstation area and player inventory
            int invTopY = imageHeight - 84;
            int workTop = 14;
            int workBot = Math.max(workTop + 18, invTopY - 11);

            // Workstation inset backdrop card (keeps animated flames/arrows visible)
            int cardX = 6;
            int cardW = imageWidth - 12;
            gui.fill(cardX, workTop, cardX + cardW, workBot, 0x480A0C12);
            FPixelContainerScreen.drawOutline(gui, cardX, workTop, cardW, workBot - workTop, 0xFF3A4354);
            gui.fill(cardX + 1, workTop + 1, cardX + cardW - 1, workTop + 2, 0x2857C7FF);

            // Player Inventory inset backdrop card separated from workstation above
            int invTop = invTopY - 1;
            int invBot = imageHeight - 4;
            gui.fill(cardX, invTop, cardX + cardW, invBot, 0x380A0C12);
            FPixelContainerScreen.drawOutline(gui, cardX, invTop, cardW, invBot - invTop, 0xFF333B4A);

            // Subtle divider between 3x9 player inventory and hotbar
            gui.fill(cardX + 1, imageHeight - 27, cardX + cardW - 1, imageHeight - 26, FPixelContainerScreen.COL_SUB_BORDER);

            for (Slot slot : screen.getMenu().slots) {
                if (!slot.isActive()) {
                    continue;
                }
                int sx = slot.x - 1;
                int sy = slot.y - 1;
                boolean isHovered = hovered == slot;
                gui.fill(sx, sy, sx + 18, sy + 18, isHovered ? 0xFF1A2633 : 0xFF0C0E13);
                FPixelContainerScreen.drawOutline(
                    gui,
                    sx,
                    sy,
                    18,
                    18,
                    isHovered ? FPixelContainerScreen.COL_ICE : 0xFF475266
                );
                gui.fill(sx + 1, sy + 1, sx + 17, sy + 2, isHovered ? 0x4457C7FF : 0xFF07080C);
            }

            if (screen instanceof AbstractFurnaceScreen<?> furnaceScreen) {
                renderFurnaceProgress(furnaceScreen, gui);
            }
        } catch (ReflectiveOperationException ignored) {
        }
    }

    /**
     * Re-draws the unlit flame/arrow tracks and live animated litProgress/burnProgress
     * sprites above our opaque dark-mode workstation card for Furnace, Blast Furnace,
     * and Smoker screens.
     */
    private static void renderFurnaceProgress(AbstractFurnaceScreen<?> screen, GuiGraphicsExtractor gui) {
        try {
            ensureFurnaceFields();
            Identifier litSprite = (Identifier) furnaceLitSpriteField.get(screen);
            Identifier burnSprite = (Identifier) furnaceBurnSpriteField.get(screen);

            int trackCol = 0xFF282F3D;
            // Subtle unlit flame track at (56, 36), 14x14
            int fx = 56;
            int fy = 36;
            gui.fill(fx + 5, fy + 1, fx + 9, fy + 4, trackCol);
            gui.fill(fx + 3, fy + 4, fx + 11, fy + 8, trackCol);
            gui.fill(fx + 1, fy + 7, fx + 13, fy + 13, trackCol);

            // Subtle unlit right-pointing arrow track at (79, 34), 24x16
            int ax = 79;
            int ay = 34;
            gui.fill(ax, ay + 6, ax + 16, ay + 10, trackCol);
            gui.fill(ax + 16, ay + 2, ax + 18, ay + 14, trackCol);
            gui.fill(ax + 18, ay + 4, ax + 20, ay + 12, trackCol);
            gui.fill(ax + 20, ay + 6, ax + 22, ay + 10, trackCol);
            gui.fill(ax + 22, ay + 7, ax + 24, ay + 9, trackCol);

            AbstractFurnaceMenu menu = screen.getMenu();
            if (menu.isLit() && litSprite != null) {
                int litH = Math.max(1, Math.min(14, Mth.ceil(menu.getLitProgress() * 13.0f) + 1));
                gui.blitSprite(
                    RenderPipelines.GUI_TEXTURED,
                    litSprite,
                    14,
                    14,
                    0,
                    14 - litH,
                    fx,
                    fy + 14 - litH,
                    14,
                    litH
                );
            }
            if (burnSprite != null) {
                int burnW = Math.max(0, Math.min(24, Mth.ceil(menu.getBurnProgress() * 24.0f)));
                if (burnW > 0) {
                    gui.blitSprite(
                        RenderPipelines.GUI_TEXTURED,
                        burnSprite,
                        24,
                        16,
                        0,
                        0,
                        ax,
                        ay,
                        burnW,
                        16
                    );
                }
            }
        } catch (ReflectiveOperationException ignored) {
        }
    }

    /**
     * Adds a clean ~16px gap between the Recipe Book panel and the Inventory/Block panel.
     */
    public static int adjustRecipeBookScreenX(int vanillaLeftPos, RecipeBookComponent<?> component) {
        try {
            ensureRecipeBookFields();
            boolean narrow = rbWidthTooNarrowField.getBoolean(component);
            if (component.isVisible() && !narrow) {
                return vanillaLeftPos + 16;
            }
        } catch (ReflectiveOperationException ignored) {
        }
        return vanillaLeftPos;
    }

    /**
     * Renders a height-matched FPixel v3 Default Dark Mode outer frame & header bar
     * behind the Recipe Book so it aligns top-to-bottom with the Inventory/Furnace panel.
     */
    public static void onBeforeRecipeBookRender(RecipeBookComponent<?> component, GuiGraphicsExtractor gui) {
        if (!component.isVisible()) {
            return;
        }
        try {
            ensureRecipeBookFields();
            int rbWidth = rbWidthField.getInt(component);
            int rbHeight = rbHeightField.getInt(component);
            int xOffset = rbXOffsetField.getInt(component);

            int xOrigin = (rbWidth - 147) / 2 - xOffset;
            int yOrigin = (rbHeight - 166) / 2;

            int x = xOrigin - 2;
            int y = yOrigin - GENERIC_FRAME_PAD_TOP;
            int w = 151;
            int h = 166 + GENERIC_FRAME_PAD_TOP + GENERIC_FRAME_PAD_BOT;

            gui.fill(x, y, x + w, y + h, FPixelContainerScreen.COL_PANEL);
            FPixelContainerScreen.drawOutline(gui, x, y, w, h, FPixelContainerScreen.COL_PANEL_BORDER);
            gui.fill(x + 1, y + 1, x + w - 1, y + 2, 0x3357C7FF);

            // Crisp ice-blue book icon + "Recipe Book" header + divider
            int iconX = x + 10;
            int iconY = y + 8;
            FPixelContainerScreen.drawOutline(gui, iconX, iconY, 9, 9, FPixelContainerScreen.COL_ICE);
            gui.fill(iconX + 2, iconY + 1, iconX + 3, iconY + 8, FPixelContainerScreen.COL_ICE);
            Font font = Minecraft.getInstance().font;
            gui.text(font, "Recipe Book", x + 24, y + 8, FPixelContainerScreen.COL_TEXT, false);
            gui.fill(x + 8, y + 21, x + w - 8, y + 22, FPixelContainerScreen.COL_SUB_BORDER);
        } catch (ReflectiveOperationException ignored) {
        }
    }

    /**
     * Suppresses Minecraft's false "Chat messages can't be verified" toast on FPixel's
     * self-hosted Yggdrasil network.
     */
    public static boolean shouldSuppressToast(Toast toast) {
        return toast instanceof SystemToast st
            && st.getToken() == SystemToast.SystemToastId.UNSECURE_SERVER_WARNING;
    }

    public static void onClientTick(Minecraft mc) {
        FPixelControllerManager.onClientTick(mc);
        try {
            FPixelZoomManager.onClientTick(mc);
        } catch (Throwable t) {
            System.err.println("[FPixelZoom] tick error: " + t.getMessage());
        }
        try {
            nl.fpixel.loader.map.FPixelWorldMapManager.onClientTick(mc);
        } catch (Throwable t) {
            System.err.println("[FPixelWorldMap] tick error: " + t.getMessage());
        }
    }

    public static void onChatMessage(Component message) {
        try {
            nl.fpixel.loader.waypoints.FPixelWaypointManager.onChatMessageReceived(message);
        } catch (Throwable t) {
            System.err.println("[FPixelWaypoints] chat hook error: " + t.getMessage());
        }
    }

    public static boolean tryHandleClientCommand(String command) {
        try {
            return nl.fpixel.loader.waypoints.FPixelWaypointManager.tryHandleClientCommand(command);
        } catch (Throwable t) {
            System.err.println("[FPixelWaypoints] command hook error: " + t.getMessage());
            return false;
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
        Field hs = AbstractContainerScreen.class.getDeclaredField("hoveredSlot");
        lp.setAccessible(true);
        tp.setAccessible(true);
        iw.setAccessible(true);
        ih.setAccessible(true);
        hs.setAccessible(true);
        leftPosField = lp;
        topPosField = tp;
        imageWidthField = iw;
        imageHeightField = ih;
        hoveredSlotField = hs;
    }

    private static synchronized void ensureRecipeBookFields() throws ReflectiveOperationException {
        if (rbWidthField != null) {
            return;
        }
        Field w = RecipeBookComponent.class.getDeclaredField("width");
        Field h = RecipeBookComponent.class.getDeclaredField("height");
        Field xo = RecipeBookComponent.class.getDeclaredField("xOffset");
        Field wn = RecipeBookComponent.class.getDeclaredField("widthTooNarrow");
        w.setAccessible(true);
        h.setAccessible(true);
        xo.setAccessible(true);
        wn.setAccessible(true);
        rbWidthField = w;
        rbHeightField = h;
        rbXOffsetField = xo;
        rbWidthTooNarrowField = wn;
    }

    private static synchronized void ensureFurnaceFields() throws ReflectiveOperationException {
        if (furnaceLitSpriteField != null) {
            return;
        }
        Field lit = AbstractFurnaceScreen.class.getDeclaredField("litProgressSprite");
        Field burn = AbstractFurnaceScreen.class.getDeclaredField("burnProgressSprite");
        lit.setAccessible(true);
        burn.setAccessible(true);
        furnaceLitSpriteField = lit;
        furnaceBurnSpriteField = burn;
    }
}
