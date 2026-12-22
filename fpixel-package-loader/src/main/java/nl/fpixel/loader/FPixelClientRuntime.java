package nl.fpixel.loader;

import com.mojang.blaze3d.platform.NativeImage;
import java.io.InputStream;
import java.util.concurrent.atomic.AtomicBoolean;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.resources.Identifier;

/**
 * One-time runtime initializer for the FPixel Package Loader & Client API.
 */
public final class FPixelClientRuntime {
    public static final Identifier PORTAL_ID = Identifier.fromNamespaceAndPath("fpixel", "gui/portal");
    public static final int PORTAL_W = 1024;
    public static final int PORTAL_H = 576;

    private static final AtomicBoolean INITIALIZED = new AtomicBoolean(false);
    private static volatile boolean portalLoaded = false;

    private static String proxyAddress = "fpixel.nl:25565";
    private static String platformApiUrl = "http://fpixel.nl:3000";
    private static String playerRank = "";
    private static String inputMode = "Keyboard & Mouse";

    private FPixelClientRuntime() {}

    public static void ensureInitialized() {
        if (!INITIALIZED.compareAndSet(false, true)) {
            return;
        }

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

        String ipcPortRaw = System.getProperty("fpixel.ipc.port", "0").trim();
        String ipcToken = System.getProperty("fpixel.ipc.token", "").trim();
        try {
            int ipcPort = Integer.parseInt(ipcPortRaw);
            if (ipcPort > 0 && !ipcToken.isEmpty()) {
                LauncherIpcServer.start(ipcPort, ipcToken);
            }
        } catch (NumberFormatException ignored) {
            // IPC disabled when port is invalid
        }

        String skinUrl = System.getProperty("fpixel.skin.url", "").trim();
        String capeUrl = System.getProperty("fpixel.cape.url", "").trim();
        boolean slim = "slim".equalsIgnoreCase(System.getProperty("fpixel.skin.model", "classic").trim());
        PlayerSkinStore.initialize(skinUrl, capeUrl, slim, platformApiUrl);

        registerPortalTexture();
    }

    private static void registerPortalTexture() {
        Minecraft.getInstance().execute(() -> {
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
}
