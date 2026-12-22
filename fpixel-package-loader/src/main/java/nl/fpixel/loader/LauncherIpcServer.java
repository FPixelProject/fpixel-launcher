package nl.fpixel.loader;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;

public final class LauncherIpcServer {
    private static final Pattern JSON_ADDRESS = Pattern.compile("\"address\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern JSON_NAME = Pattern.compile("\"name\"\\s*:\\s*\"([^\"]*)\"");
    private static HttpServer server;

    private LauncherIpcServer() {}

    public static synchronized void start(int port, String expectedToken) {
        if (server != null) {
            return;
        }
        try {
            HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
            s.setExecutor(Executors.newSingleThreadExecutor(r -> {
                Thread t = new Thread(r, "fpixel-ipc-server");
                t.setDaemon(true);
                return t;
            }));
            s.createContext("/ping", ex -> {
                if (!checkToken(ex, expectedToken)) {
                    sendJson(ex, 401, "{\"ok\":false,\"error\":\"unauthorized\"}");
                    return;
                }
                sendJson(ex, 200, "{\"ok\":true}");
            });
            s.createContext("/connect", ex -> handleConnect(ex, expectedToken));
            s.start();
            server = s;
        } catch (IOException ex) {
            System.err.println("[FPixelLoader] Failed to start IPC server on 127.0.0.1:" + port + ": " + ex.getMessage());
        }
    }

    private static void handleConnect(HttpExchange ex, String expectedToken) throws IOException {
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            sendJson(ex, 405, "{\"ok\":false,\"error\":\"method_not_allowed\"}");
            return;
        }
        if (!checkToken(ex, expectedToken)) {
            sendJson(ex, 401, "{\"ok\":false,\"error\":\"unauthorized\"}");
            return;
        }
        String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        String address = extractJson(JSON_ADDRESS, body).trim();
        String name = extractJson(JSON_NAME, body).trim();
        if (address.isEmpty()) {
            sendJson(ex, 400, "{\"ok\":false,\"error\":\"missing_address\"}");
            return;
        }
        if (name.isEmpty()) {
            name = "FPixel v3";
        }
        final String targetAddress = address;
        final String targetName = name;
        Minecraft mc = Minecraft.getInstance();
        mc.execute(() -> {
            FPixelTitleScreen parent = new FPixelTitleScreen();
            if (mc.level != null) {
                mc.disconnect(parent, false);
            }
            ServerAddress parsed = ServerAddress.parseString(targetAddress);
            ServerData data = new ServerData(targetName, targetAddress, ServerData.Type.OTHER);
            ConnectScreen.startConnecting(parent, mc, parsed, data, false, null);
        });
        sendJson(ex, 200, "{\"ok\":true}");
    }

    private static boolean checkToken(HttpExchange ex, String expected) {
        String provided = ex.getRequestHeaders().getFirst("X-FPixel-Token");
        return provided != null && provided.equals(expected);
    }

    private static String extractJson(Pattern pattern, String json) {
        Matcher m = pattern.matcher(json);
        return m.find() ? m.group(1).replace("\\\"", "\"").replace("\\\\", "\\") : "";
    }

    private static void sendJson(HttpExchange ex, int status, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(bytes);
        }
    }
}
