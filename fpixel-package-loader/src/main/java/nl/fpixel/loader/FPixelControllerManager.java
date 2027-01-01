package nl.fpixel.loader;

import com.mojang.blaze3d.platform.InputConstants;
import java.lang.reflect.Field;
import java.nio.IntBuffer;
import java.util.Locale;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Options;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.input.MouseButtonInfo;
import net.minecraft.world.item.Items;
import org.lwjgl.sdl.SDLGamepad;
import org.lwjgl.sdl.SDLInit;
import org.lwjgl.sdl.SDLMouse;
import org.lwjgl.sdl.SDLStdinc;
import org.lwjgl.system.MemoryUtil;

/**
 * Native SDL3 controller/gamepad engine built directly into FPixel v3 (Minecraft 26.3).
 * Supports Xbox, PlayStation (DualShock 4 / DualSense), Nintendo Switch Pro / Joy-Con,
 * Steam Deck, and standard HID gamepads with hot-plug detection, smooth right-stick look,
 * full gameplay bindings, and a virtual cursor for menus, inventories, and chests.
 */
public final class FPixelControllerManager {
    private static final float MOVE_DEADZONE = 0.18f;
    private static final float LOOK_DEADZONE = 0.15f;
    private static final float TRIGGER_PRESS_THRESHOLD = 0.25f;
    private static final float TRIGGER_RELEASE_THRESHOLD = 0.15f;
    private static final float SPRINT_PUSH_THRESHOLD = -0.75f;
    private static final float SPRINT_NEUTRAL_THRESHOLD = -0.35f;
    private static final long SPRINT_DOUBLE_TAP_WINDOW_NANOS = 360_000_000L;
    private static final float LOOK_SPEED_DEG_PER_SEC = 185.0f;
    private static final float CURSOR_SPEED_PX_PER_SEC = 560.0f;
    private static final int RESCAN_INTERVAL_TICKS = 40;

    private static volatile boolean sdlInitialized = false;
    private static long activeGamepad = 0L;
    private static String detectedFamily = "Xbox Controller";
    private static int tickCounter = 0;
    private static long lastFrameNanos = 0L;

    private static boolean controllerOwnedMove = false;
    private static boolean controllerOwnedAttack = false;
    private static boolean controllerOwnedUse = false;
    private static int shieldResumeDelayTicks = 0;
    private static boolean toggleCrouch = false;
    private static boolean suppressEastUntilRelease = false;
    private static boolean prevForwardPush = false;
    private static boolean sawNeutralSinceFirstPush = false;
    private static long firstForwardPushNanos = 0L;
    private static boolean stickSprintLatched = false;
    private static boolean prevSouth = false;
    private static boolean prevEast = false;
    private static boolean prevWest = false;
    private static boolean prevNorth = false;
    private static boolean prevLb = false;
    private static boolean prevRb = false;
    private static boolean prevRt = false;
    private static boolean prevLt = false;
    private static boolean prevL3 = false;
    private static boolean prevR3 = false;
    private static long lastMapZoomNanos = 0L;
    private static boolean prevDpadUp = false;
    private static boolean prevDpadDown = false;
    private static boolean prevDpadLeft = false;
    private static boolean prevDpadRight = false;
    private static boolean prevBack = false;
    private static boolean prevStart = false;
    private static boolean prevMenuLeftDown = false;
    private static boolean prevMenuRightDown = false;
    private static boolean prevMenuShiftLeftDown = false;

    private static float cursorX = -1f;
    private static float cursorY = -1f;

    private static Field keyMappingKeyField;

    private FPixelControllerManager() {}

    public static void initialize() {
        if (sdlInitialized) {
            scanForGamepad();
            return;
        }
        try {
            boolean ok = SDLInit.SDL_InitSubSystem(SDLInit.SDL_INIT_GAMEPAD);
            sdlInitialized = ok;
            if (ok) {
                scanForGamepad();
            } else {
                System.err.println("[FPixelController] SDL_INIT_GAMEPAD returned false");
            }
        } catch (Throwable t) {
            System.err.println("[FPixelController] SDL3 gamepad init skipped: " + t.getMessage());
        }
    }

    private static void scanForGamepad() {
        if (!sdlInitialized) {
            return;
        }
        if (activeGamepad != 0L && SDLGamepad.SDL_GamepadConnected(activeGamepad)) {
            return;
        }
        activeGamepad = 0L;

        IntBuffer ids = null;
        try {
            ids = SDLGamepad.SDL_GetGamepads();
            if (ids == null || !ids.hasRemaining()) {
                return;
            }
            int firstId = ids.get(ids.position());
            long opened = SDLGamepad.SDL_OpenGamepad(firstId);
            if (opened != 0L) {
                activeGamepad = opened;
                detectedFamily = detectFamily(opened);
                String name = SDLGamepad.SDL_GetGamepadName(opened);
                System.out.println("[FPixelController] Connected native SDL3 gamepad: " + name + " (" + detectedFamily + ")");
            }
        } catch (Throwable t) {
            System.err.println("[FPixelController] Gamepad scan failed: " + t.getMessage());
        } finally {
            if (ids != null) {
                SDLStdinc.nSDL_free(MemoryUtil.memAddress(ids));
            }
        }
    }

    private static String detectFamily(long gamepad) {
        int type = SDLGamepad.SDL_GetGamepadType(gamepad);
        if (type == SDLGamepad.SDL_GAMEPAD_TYPE_PS3
            || type == SDLGamepad.SDL_GAMEPAD_TYPE_PS4
            || type == SDLGamepad.SDL_GAMEPAD_TYPE_PS5) {
            return "PlayStation Controller";
        }
        if (type == SDLGamepad.SDL_GAMEPAD_TYPE_NINTENDO_SWITCH_PRO
            || type == SDLGamepad.SDL_GAMEPAD_TYPE_NINTENDO_SWITCH_JOYCON_LEFT
            || type == SDLGamepad.SDL_GAMEPAD_TYPE_NINTENDO_SWITCH_JOYCON_RIGHT
            || type == SDLGamepad.SDL_GAMEPAD_TYPE_NINTENDO_SWITCH_JOYCON_PAIR) {
            return "Nintendo Switch Controller";
        }
        String name = SDLGamepad.SDL_GetGamepadName(gamepad);
        if (name != null) {
            String lower = name.toLowerCase(Locale.ROOT);
            if (lower.contains("playstation") || lower.contains("dualsense") || lower.contains("dualshock")) {
                return "PlayStation Controller";
            }
            if (lower.contains("nintendo") || lower.contains("switch") || lower.contains("joy-con")) {
                return "Nintendo Switch Controller";
            }
        }
        return "Xbox Controller";
    }

    public static void onClientTick(Minecraft mc) {
        if (!sdlInitialized || mc == null) {
            return;
        }
        tickCounter++;
        if (activeGamepad == 0L || !SDLGamepad.SDL_GamepadConnected(activeGamepad)) {
            if (tickCounter % RESCAN_INTERVAL_TICKS == 0) {
                scanForGamepad();
            }
            releaseMovementIfOwned(mc.options);
            return;
        }

        SDLGamepad.SDL_UpdateGamepads();

        float lx = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_LEFTX);
        float ly = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_LEFTY);
        float rx = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_RIGHTX);
        float ry = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_RIGHTY);
        float lt = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_LEFT_TRIGGER);
        float rt = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_RIGHT_TRIGGER);

        boolean south = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_SOUTH);
        boolean east = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_EAST);
        boolean west = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_WEST);
        boolean north = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_NORTH);
        boolean lb = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_LEFT_SHOULDER);
        boolean rb = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_RIGHT_SHOULDER);
        boolean l3 = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_LEFT_STICK);
        boolean r3 = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_RIGHT_STICK);
        boolean dpadUp = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_DPAD_UP);
        boolean dpadDown = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_DPAD_DOWN);
        boolean dpadLeft = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_DPAD_LEFT);
        boolean dpadRight = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_DPAD_RIGHT);
        boolean back = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_BACK);
        boolean start = SDLGamepad.SDL_GetGamepadButton(activeGamepad, SDLGamepad.SDL_GAMEPAD_BUTTON_START);

        boolean rtHeld = prevRt ? (rt > TRIGGER_RELEASE_THRESHOLD) : (rt > TRIGGER_PRESS_THRESHOLD);
        boolean ltHeld = prevLt ? (lt > TRIGGER_RELEASE_THRESHOLD) : (lt > TRIGGER_PRESS_THRESHOLD);

        boolean anyActive = Math.abs(lx) > MOVE_DEADZONE || Math.abs(ly) > MOVE_DEADZONE
            || Math.abs(rx) > LOOK_DEADZONE || Math.abs(ry) > LOOK_DEADZONE
            || south || east || west || north || lb || rb || rtHeld || ltHeld || l3 || r3
            || dpadUp || dpadDown || dpadLeft || dpadRight || back || start;
        if (anyActive) {
            FPixelClientRuntime.setInputMode(detectedFamily);
        }

        if (mc.gui.screen() instanceof nl.fpixel.loader.map.FPixelWorldMapScreen mapScreen) {
            releaseMovementIfOwned(mc.options);
            prevMenuLeftDown = false;
            prevMenuRightDown = false;
            prevMenuShiftLeftDown = false;

            if (south && !prevSouth) mapScreen.controllerActionA();
            if (west && !prevWest) mapScreen.controllerSecondaryX();
            if (north && !prevNorth) mapScreen.controllerToggleDrawer();
            if (lb && !prevLb) {
                if (mapScreen.isModalOrDrawerOpen()) {
                    mapScreen.controllerDeleteSelected();
                } else {
                    mapScreen.controllerZoomStep(-1);
                }
            }
            if (rb && !prevRb) {
                if (mapScreen.isModalOrDrawerOpen()) {
                    mapScreen.controllerEditSelected();
                } else {
                    mapScreen.controllerZoomStep(1);
                }
            }
            if ((l3 && !prevL3) || (r3 && !prevR3)) mapScreen.controllerCenterOnPlayer();
            if (dpadUp && !prevDpadUp) mapScreen.controllerStepFocus(-1);
            if (dpadDown && !prevDpadDown) mapScreen.controllerStepFocus(1);
            if (east) {
                suppressEastUntilRelease = true;
            }
            if (east && !prevEast) {
                mapScreen.controllerBack();
            }
            if ((back && !prevBack) || (start && !prevStart)) {
                mapScreen.onClose();
            }
        } else if (mc.gui.screen() != null) {
            releaseMovementIfOwned(mc.options);
            long win = mc.getWindow().handle();

            // A / Cross -> Left Click
            if (south != prevMenuLeftDown) {
                mc.mouseHandler.onButton(
                    win,
                    new MouseButtonInfo(InputConstants.MOUSE_BUTTON_LEFT, 0),
                    south ? InputConstants.PRESS : InputConstants.RELEASE
                );
                prevMenuLeftDown = south;
            }
            // X / Square -> Right Click
            if (west != prevMenuRightDown) {
                mc.mouseHandler.onButton(
                    win,
                    new MouseButtonInfo(InputConstants.MOUSE_BUTTON_RIGHT, 0),
                    west ? InputConstants.PRESS : InputConstants.RELEASE
                );
                prevMenuRightDown = west;
            }
            // Y / Triangle -> Shift + Left Click (Quick Move)
            if (north != prevMenuShiftLeftDown) {
                mc.mouseHandler.onButton(
                    win,
                    new MouseButtonInfo(InputConstants.MOUSE_BUTTON_LEFT, InputConstants.MOD_SHIFT),
                    north ? InputConstants.PRESS : InputConstants.RELEASE
                );
                prevMenuShiftLeftDown = north;
            }
            if (east) {
                suppressEastUntilRelease = true;
            }
            // B / Circle or Start (or Back / View when inside World Map) -> Close current menu
            boolean closeMapBtn = (mc.gui.screen() instanceof nl.fpixel.loader.map.FPixelWorldMapScreen)
                && (back && !prevBack);
            if (((east && !prevEast) || (start && !prevStart) || closeMapBtn) && mc.gui.screen() != null) {
                mc.gui.screen().onClose();
            }
            // D-Pad Up / Down -> Scroll
            if (dpadUp) {
                mc.mouseHandler.onScroll(win, 0.0, 1.0);
            } else if (dpadDown) {
                mc.mouseHandler.onScroll(win, 0.0, -1.0);
            }
        } else if (mc.player != null) {
            // Release any held menu clicks when entering gameplay
            prevMenuLeftDown = false;
            prevMenuRightDown = false;
            prevMenuShiftLeftDown = false;

            Options opts = mc.options;
            boolean moveActive = Math.abs(lx) > MOVE_DEADZONE || Math.abs(ly) > MOVE_DEADZONE;
            boolean forwardPush = ly < SPRINT_PUSH_THRESHOLD;
            boolean forwardReleased = ly > SPRINT_NEUTRAL_THRESHOLD;
            long now = System.nanoTime();

            if (forwardPush && !prevForwardPush) {
                if (sawNeutralSinceFirstPush
                    && firstForwardPushNanos != 0L
                    && (now - firstForwardPushNanos) <= SPRINT_DOUBLE_TAP_WINDOW_NANOS) {
                    stickSprintLatched = true;
                    sawNeutralSinceFirstPush = false;
                    firstForwardPushNanos = 0L;
                } else {
                    firstForwardPushNanos = now;
                    sawNeutralSinceFirstPush = false;
                }
            }
            if (forwardReleased) {
                if (firstForwardPushNanos != 0L) {
                    sawNeutralSinceFirstPush = true;
                }
                stickSprintLatched = false;
            }
            if (ly >= -MOVE_DEADZONE) {
                stickSprintLatched = false;
            }
            prevForwardPush = forwardPush;

            if (moveActive) {
                opts.keyUp.setDown(ly < -MOVE_DEADZONE);
                opts.keyDown.setDown(ly > MOVE_DEADZONE);
                opts.keyLeft.setDown(lx < -MOVE_DEADZONE);
                opts.keyRight.setDown(lx > MOVE_DEADZONE);
                opts.keySprint.setDown(l3 || stickSprintLatched);
                controllerOwnedMove = true;
            } else {
                if (controllerOwnedMove) {
                    opts.keyUp.setDown(false);
                    opts.keyDown.setDown(false);
                    opts.keyLeft.setDown(false);
                    opts.keyRight.setDown(false);
                    controllerOwnedMove = false;
                }
                opts.keySprint.setDown(l3);
            }

            // A -> Jump / Fly (double-tap triggers creative fly toggle cleanly)
            if (south && !prevSouth) {
                clickMapping(opts.keyJump);
            }
            opts.keyJump.setDown(south);
            // R3 (Right Stick Click) -> Toggleable crouch
            if (r3 && !prevR3) {
                toggleCrouch = !toggleCrouch;
            }
            // Prevent accidental crouch when closing a chest/furnace/crafting table/menu with B
            if (!east) {
                suppressEastUntilRelease = false;
            }
            boolean holdCrouch = east && !suppressEastUntilRelease;
            // B -> Temporary crouch (hold) | R3 -> Toggle crouch
            opts.keyShift.setDown(holdCrouch || toggleCrouch);

            // Y -> Inventory Open
            if (north && !prevNorth) {
                clickMapping(opts.keyInventory);
            }
            // X -> Swap item with offhand
            if (west && !prevWest) {
                clickMapping(opts.keySwapOffhand);
            }
            // LB -> Previous hotbar slot
            if (lb && !prevLb) {
                int slot = mc.player.getInventory().getSelectedSlot();
                mc.player.getInventory().setSelectedSlot((slot + 8) % 9);
            }
            // RB -> Next hotbar slot
            if (rb && !prevRb) {
                int slot = mc.player.getInventory().getSelectedSlot();
                mc.player.getInventory().setSelectedSlot((slot + 1) % 9);
            }

            // RT -> Break / Attack (seamlessly drops shield briefly when LT+RT pressed together)
            boolean attackedThisTick = false;
            if (rtHeld && !prevRt && mc.player.isUsingItem() && mc.player.getUseItem().is(Items.SHIELD)) {
                if (mc.gameMode != null) {
                    mc.gameMode.releaseUsingItem(mc.player);
                }
                opts.keyUse.setDown(false);
                controllerOwnedUse = false;
                shieldResumeDelayTicks = 2;
                clickMapping(opts.keyAttack);
                opts.keyAttack.setDown(true);
                controllerOwnedAttack = true;
                attackedThisTick = true;
            }

            if (rtHeld) {
                if (!prevRt && !attackedThisTick) {
                    clickMapping(opts.keyAttack);
                }
                opts.keyAttack.setDown(true);
                controllerOwnedAttack = true;
            } else if (controllerOwnedAttack) {
                opts.keyAttack.setDown(false);
                controllerOwnedAttack = false;
            }

            // LT -> Place / Use / Shield (automatically raises shield again after LT+RT attack)
            if (shieldResumeDelayTicks > 0) {
                shieldResumeDelayTicks--;
                opts.keyUse.setDown(false);
                controllerOwnedUse = false;
                if (shieldResumeDelayTicks == 0 && ltHeld) {
                    clickMapping(opts.keyUse);
                    opts.keyUse.setDown(true);
                    controllerOwnedUse = true;
                }
            } else if (ltHeld) {
                if (!prevLt) {
                    clickMapping(opts.keyUse);
                }
                opts.keyUse.setDown(true);
                controllerOwnedUse = true;
            } else if (controllerOwnedUse) {
                opts.keyUse.setDown(false);
                controllerOwnedUse = false;
            }

            // DPAD-UP -> Switch player vision (1st / 2nd / 3rd person)
            if (dpadUp && !prevDpadUp) {
                opts.setCameraType(opts.getCameraType().cycle());
            }
            // DPAD-DOWN -> Item Drop
            if (dpadDown && !prevDpadDown) {
                clickMapping(opts.keyDrop);
            }
            // Back (View / Menu-left) -> Open FPixel World Map
            if (back && !prevBack) {
                nl.fpixel.loader.map.FPixelWorldMapManager.openMapScreen(mc);
            }
            // DPAD-LEFT (Arrow Left) -> Toggle FPixel optical zoom (fpixel-zoom)
            if (dpadLeft && !prevDpadLeft) {
                FPixelZoomManager.toggleControllerZoom();
            }
            // DPAD-RIGHT -> Chat
            if (dpadRight && !prevDpadRight) {
                clickMapping(opts.keyChat);
            }
            // Start -> Pause Menu (Return to Game, Settings, Disconnect)
            if (start && !prevStart) {
                mc.pauseGame(false);
            }
        }

        prevSouth = south;
        prevEast = east;
        prevWest = west;
        prevNorth = north;
        prevLb = lb;
        prevRb = rb;
        prevRt = rtHeld;
        prevLt = ltHeld;
        prevL3 = l3;
        prevR3 = r3;
        prevDpadUp = dpadUp;
        prevDpadDown = dpadDown;
        prevDpadLeft = dpadLeft;
        prevDpadRight = dpadRight;
        prevBack = back;
        prevStart = start;
    }

    public static void onRenderFrame(Minecraft mc) {
        if (!sdlInitialized || activeGamepad == 0L || mc == null) {
            lastFrameNanos = System.nanoTime();
            return;
        }
        long now = System.nanoTime();
        if (lastFrameNanos == 0L) {
            lastFrameNanos = now;
            return;
        }
        float dt = Math.min(0.05f, (now - lastFrameNanos) / 1_000_000_000.0f);
        lastFrameNanos = now;

        if (!SDLGamepad.SDL_GamepadConnected(activeGamepad)) {
            return;
        }
        SDLGamepad.SDL_UpdateGamepads();

        if (mc.gui.screen() instanceof nl.fpixel.loader.map.FPixelWorldMapScreen mapScreen && !mapScreen.isModalOrDrawerOpen()) {
            float lx = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_LEFTX);
            float ly = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_LEFTY);
            if (Math.abs(lx) > MOVE_DEADZONE || Math.abs(ly) > MOVE_DEADZONE) {
                mapScreen.controllerPan(applyCurve(lx, MOVE_DEADZONE), applyCurve(ly, MOVE_DEADZONE), dt);
                FPixelClientRuntime.setInputMode(detectedFamily);
            }
            float ry = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_RIGHTY);
            if (Math.abs(ry) > 0.65f && now - lastMapZoomNanos > 220_000_000L) {
                mapScreen.controllerZoomStep(ry < 0 ? 1 : -1);
                lastMapZoomNanos = now;
            }
        } else if (mc.gui.screen() != null) {
            long win = mc.getWindow().handle();
            int w = Math.max(1, mc.getWindow().getScreenWidth());
            int h = Math.max(1, mc.getWindow().getScreenHeight());
            if (cursorX < 0f || cursorY < 0f) {
                cursorX = w / 2.0f;
                cursorY = h / 2.0f;
                SDLMouse.SDL_ShowCursor();
                SDLMouse.SDL_WarpMouseInWindow(win, cursorX, cursorY);
                mc.mouseHandler.onMove(win, cursorX, cursorY, 0.0, 0.0);
            }
            float lx = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_LEFTX);
            float ly = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_LEFTY);
            if (Math.abs(lx) > MOVE_DEADZONE || Math.abs(ly) > MOVE_DEADZONE) {
                float prevX = cursorX;
                float prevY = cursorY;
                cursorX = Math.max(0f, Math.min(w, cursorX + applyCurve(lx, MOVE_DEADZONE) * CURSOR_SPEED_PX_PER_SEC * dt));
                cursorY = Math.max(0f, Math.min(h, cursorY + applyCurve(ly, MOVE_DEADZONE) * CURSOR_SPEED_PX_PER_SEC * dt));
                SDLMouse.SDL_ShowCursor();
                SDLMouse.SDL_WarpMouseInWindow(win, cursorX, cursorY);
                mc.mouseHandler.onMove(win, cursorX, cursorY, cursorX - prevX, cursorY - prevY);
                FPixelClientRuntime.setInputMode(detectedFamily);
            }
            float ry = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_RIGHTY);
            if (Math.abs(ry) > LOOK_DEADZONE) {
                mc.mouseHandler.onScroll(win, 0.0, -applyCurve(ry, LOOK_DEADZONE) * dt * 8.0);
            }
        } else if (mc.player != null) {
            cursorX = -1f;
            cursorY = -1f;
            float rx = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_RIGHTX);
            float ry = readAxis(SDLGamepad.SDL_GAMEPAD_AXIS_RIGHTY);
            if (Math.abs(rx) > LOOK_DEADZONE || Math.abs(ry) > LOOK_DEADZONE) {
                double sens = FPixelZoomManager.getSensitivityMultiplier();
                double dx = applyCurve(rx, LOOK_DEADZONE) * LOOK_SPEED_DEG_PER_SEC * dt * sens;
                double dy = applyCurve(ry, LOOK_DEADZONE) * LOOK_SPEED_DEG_PER_SEC * dt * sens;
                mc.player.turn(dx * 6.5, dy * 6.5);
                FPixelClientRuntime.setInputMode(detectedFamily);
            }
        }
    }

    /**
     * Renders a crisp, always-visible virtual pointer cursor on top of every UI screen
     * (chests, furnaces, crafting tables, inventories, menus) when a controller is active,
     * so players can always see what they have selected even without touching a physical mouse.
     */
    public static void renderVirtualCursor(GuiGraphicsExtractor gui, int mouseX, int mouseY) {
        if (gui == null || activeGamepad == 0L) {
            return;
        }
        String mode = FPixelClientRuntime.getInputMode();
        if (mode == null) {
            return;
        }
        String lower = mode.toLowerCase(Locale.ROOT);
        boolean ctrlActive = lower.contains("controller")
            || lower.contains("xbox")
            || lower.contains("playstation")
            || lower.contains("gamepad");
        if (!ctrlActive) {
            return;
        }
        Minecraft mc = Minecraft.getInstance();
        if (mc == null || mc.gui.screen() == null) {
            return;
        }
        if (mc.gui.screen() instanceof nl.fpixel.loader.map.FPixelWorldMapScreen mapScreen
            && !mapScreen.isModalOrDrawerOpen()) {
            return;
        }

        int x = mouseX;
        int y = mouseY;
        if (x < 0 || y < 0) {
            if (cursorX >= 0f && cursorY >= 0f) {
                x = (int) Math.round(cursorX * mc.getWindow().getGuiScaledWidth() / Math.max(1.0, mc.getWindow().getScreenWidth()));
                y = (int) Math.round(cursorY * mc.getWindow().getGuiScaledHeight() / Math.max(1.0, mc.getWindow().getScreenHeight()));
            } else {
                x = mc.getWindow().getGuiScaledWidth() / 2;
                y = mc.getWindow().getGuiScaledHeight() / 2;
            }
        }

        gui.nextStratum();
        // Classic crisp arrow pointer with black outline, white body & ice-cyan accent
        int outline = 0xFF000000;
        int fill = 0xFFFFFFFF;
        int accent = 0xFF57C7FF;

        int[] widths = { 1, 2, 3, 4, 5, 6, 7, 8, 9, 5, 4, 3, 2 };
        for (int row = 0; row < widths.length; row++) {
            int w = widths[row];
            gui.fill(x - 1, y + row, x + w + 1, y + row + 1, outline);
        }
        gui.fill(x, y - 1, x + 2, y, outline);
        gui.fill(x, y + widths.length, x + 2, y + widths.length + 1, outline);

        for (int row = 1; row < widths.length - 1; row++) {
            int w = Math.max(1, widths[row] - 1);
            gui.fill(x, y + row, x + w, y + row + 1, fill);
            if (row >= 3 && row <= 8) {
                gui.fill(x, y + row, x + 1, y + row + 1, accent);
            }
        }
        // Bright tip pixel
        gui.fill(x, y, x + 1, y + 1, accent);
    }

    private static float readAxis(int axis) {
        return SDLGamepad.SDL_GetGamepadAxis(activeGamepad, axis) / 32767.0f;
    }

    private static float applyCurve(float raw, float deadzone) {
        float abs = Math.abs(raw);
        if (abs <= deadzone) {
            return 0f;
        }
        float norm = (abs - deadzone) / (1.0f - deadzone);
        return Math.copySign(norm * norm, raw);
    }

    private static void releaseMovementIfOwned(Options opts) {
        prevForwardPush = false;
        sawNeutralSinceFirstPush = false;
        firstForwardPushNanos = 0L;
        stickSprintLatched = false;
        shieldResumeDelayTicks = 0;
        boolean wasToggleCrouch = toggleCrouch;
        toggleCrouch = false;
        if (opts == null) {
            controllerOwnedAttack = false;
            controllerOwnedUse = false;
            return;
        }
        if (controllerOwnedAttack) {
            opts.keyAttack.setDown(false);
            controllerOwnedAttack = false;
        }
        if (controllerOwnedUse) {
            opts.keyUse.setDown(false);
            controllerOwnedUse = false;
        }
        if (wasToggleCrouch) {
            opts.keyShift.setDown(false);
        }
        if (!controllerOwnedMove) {
            return;
        }
        opts.keyUp.setDown(false);
        opts.keyDown.setDown(false);
        opts.keyLeft.setDown(false);
        opts.keyRight.setDown(false);
        opts.keySprint.setDown(false);
        controllerOwnedMove = false;
    }

    private static void clickMapping(KeyMapping mapping) {
        try {
            if (keyMappingKeyField == null) {
                Field f = KeyMapping.class.getDeclaredField("key");
                f.setAccessible(true);
                keyMappingKeyField = f;
            }
            InputConstants.Key key = (InputConstants.Key) keyMappingKeyField.get(mapping);
            if (key != null) {
                KeyMapping.click(key);
            }
        } catch (ReflectiveOperationException ignored) {
        }
    }
}
