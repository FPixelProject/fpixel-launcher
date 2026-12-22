package nl.fpixel.loader;

import com.mojang.blaze3d.platform.NativeImage;
import java.io.InputStream;
import java.util.concurrent.atomic.AtomicBoolean;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.resources.Identifier;

/**
 * One-time runtime initializer for the FPixel Package Loader & Client API.
 * Bootstraps IPC, player skin/profile, and native SDL3 controller support asynchronously
 * during the animated FPixel startup splash screen.
 */
public final class FPixelClientRuntime {
    public static final Identifier PORTAL_ID = Identifier.fromNamespaceAndPath("fpixel", "gui/portal");
    public static final int PORTAL_W = 1024;
    public static final int PORTAL_H = 576;

    private static final AtomicBoolean INITIALIZED = new AtomicBoolean(false);
    private static volatile boolean portalLoaded = false;

    private static volatile String proxyAddress = "fpixel.nl:25565";
    private static volatile String platformApiUrl = "http://fpixel.nl:3000";
    private static volatile String playerRank = "";
    private static volatile String inputMode = "Keyboard & Mouse";

    private static volatile float bootstrapProgress = 0.0f;
    private static volatile String bootstrapStage = "Initializing FPixel API...";

    private FPixelClientRuntime() {}

    public static void ensureInitialized() {
        if (!INITIALIZED.compareAndSet(false, true)) {
            return;
        }

        bootstrapProgress = 0.10f;
        bootstrapStage = "Initializing FPixel API...";

        String configuredProxy = System.getProperty("fpixel.proxy.address", "").trim();
        if (!configuredProxy.isEmpty()) {
            proxyAddress = configuredProxy;
        }
        String configuredApi = System.getProperty("fpixel.platform.url", "").trim();
        if (!configuredApi.isEmpty()) {
            platformApiUrl = configuredApi.replaceAll("/+$", "");
        }
        playerRank = System.getProperty("fpixel.rank", "").trim().toUpperCase();
        String configuredInput = System.getProperty("fpixel.input.mode", "").trim();
        if (!configuredInput.isEmpty()) {
            inputMode = configuredInput;
        }

        final int ipcPort;
        final String ipcToken = System.getProperty("fpixel.ipc.token", "").trim();
        int parsedPort = 0;
        try {
            parsedPort = Integer.parseInt(System.getProperty("fpixel.ipc.port", "0").trim());
        } catch (NumberFormatException ignored) {
        }
        ipcPort = parsedPort;

        final String skinUrl = System.getProperty("fpixel.skin.url", "").trim();
        final String capeUrl = System.getProperty("fpixel.cape.url", "").trim();
        final boolean slim = "slim".equalsIgnoreCase(System.getProperty("fpixel.skin.model", "classic").trim());
        final String apiUrl = platformApiUrl;

        registerPortalTexture();

        Thread bootstrap = new Thread(() -> {
            try {
                bootstrapProgress = 0.30f;
                bootstrapStage = "Starting Launcher IPC...";
                if (ipcPort > 0 && !ipcToken.isEmpty()) {
                    LauncherIpcServer.start(ipcPort, ipcToken);
                }

                bootstrapProgress = 0.65f;
                bootstrapStage = "Loading player skin & profile...";
                PlayerSkinStore.initialize(skinUrl, capeUrl, slim, apiUrl);

                bootstrapProgress = 0.85f;
                bootstrapStage = "Initializing native SDL3 controller engine...";
                Minecraft mc = Minecraft.getInstance();
                if (mc != null) {
                    mc.execute(() -> {
                        FPixelControllerManager.initialize();
                        bootstrapProgress = 1.0f;
                        bootstrapStage = "Ready";
                    });
                } else {
                    bootstrapProgress = 1.0f;
                    bootstrapStage = "Ready";
                }
            } catch (Throwable t) {
                System.err.println("[FPixelLoader] API bootstrap warning: " + t.getMessage());
                bootstrapProgress = 1.0f;
                bootstrapStage = "Ready";
            }
        }, "fpixel-api-bootstrap");
        bootstrap.setDaemon(true);
        bootstrap.start();
    }

    private static void registerPortalTexture() {
        Minecraft mc = Minecraft.getInstance();
        if (mc == null) {
            return;
        }
        mc.execute(() -> {
            if (portalLoaded) {
                return;
            }
            try (InputStream is = FPixelClientRuntime.class.getResourceAsStream("/nl/fpixel/loader/assets/portal.png")) {
                if (is == null) {
                    return;
                }
                NativeImage img = NativeImage.read(is);
                DynamicTexture tex = new DynamicTexture(() -> PORTAL_ID.toString(), img);
                Minecraft.getInstance().getTextureManager().register(PORTAL_ID, tex);
                portalLoaded = true;
            } catch (Exception ex) {
                System.err.println("[FPixelLoader] Failed registering portal backdrop: " + ex.getMessage());
            }
        });
    }

    public static boolean hasPortalTexture() {
        return portalLoaded;
    }

    public static String getProxyAddress() {
        return proxyAddress;
    }

    public static String getPlayerRank() {
        return playerRank;
    }

    public static String getInputMode() {
        return inputMode;
    }

    public static void setInputMode(String mode) {
        if (mode != null && !mode.isBlank()) {
            inputMode = mode;
        }
    }

    public static float getBootstrapProgress() {
        return bootstrapProgress;
    }

    public static String getBootstrapStage() {
        return bootstrapStage;
    }
}
