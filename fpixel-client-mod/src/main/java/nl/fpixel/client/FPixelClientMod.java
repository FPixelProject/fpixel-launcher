package nl.fpixel.client;

import net.fabricmc.api.ClientModInitializer;

public class FPixelClientMod implements ClientModInitializer {
    private static String proxyAddress = "fpixel.nl:25565";
    private static String platformApiUrl = "http://fpixel.nl:3000";
    private static String playerRank = "";

    @Override
    public void onInitializeClient() {
        String configuredProxy = System.getProperty("fpixel.proxy.address", "").trim();
        if (!configuredProxy.isEmpty()) {
            proxyAddress = configuredProxy;
        }
        String configuredApi = System.getProperty("fpixel.platform.url", "").trim();
        if (!configuredApi.isEmpty()) {
            platformApiUrl = configuredApi.replaceAll("/+$", "");
        }
        playerRank = System.getProperty("fpixel.rank", "").trim().toUpperCase();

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
    }

    public static String getProxyAddress() {
        return proxyAddress;
    }

    public static String getPlayerRank() {
        return playerRank;
    }
}
