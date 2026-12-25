package nl.fpixel.loader;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;

/**
 * Lightweight daemon HTTP/1.1 IPC listener on 127.0.0.1 for zero-restart server switches.
 * Uses only daemon threads so it never blocks Minecraft JVM shutdown.
 */
public final class LauncherIpcServer {
    private static final Pattern JSON_ADDRESS = Pattern.compile("\"address\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern JSON_NAME = Pattern.compile("\"name\"\\s*:\\s*\"([^\"]*)\"");
    private static final int MAX_BODY_BYTES = 16 * 1024;
    private static volatile ServerSocket serverSocket;

    private LauncherIpcServer() {}

    public static synchronized void start(int port, String expectedToken) {
        if (serverSocket != null) {
            return;
        }
        try {
            ServerSocket ss = new ServerSocket(port, 16, InetAddress.getByName("127.0.0.1"));
            serverSocket = ss;

            Thread listener = new Thread(() -> acceptLoop(ss, expectedToken), "fpixel-ipc-listener");
            listener.setDaemon(true);
            listener.start();

            Thread hook = new Thread(() -> closeQuietly(ss), "fpixel-ipc-shutdown");
            hook.setDaemon(true);
            Runtime.getRuntime().addShutdownHook(hook);
        } catch (IOException ex) {
            System.err.println("[FPixelLoader] Failed to start IPC server on 127.0.0.1:" + port + ": " + ex.getMessage());
        }
    }

    public static synchronized void stop() {
        ServerSocket ss = serverSocket;
        serverSocket = null;
        if (ss != null) {
            closeQuietly(ss);
        }
    }

    private static void closeQuietly(ServerSocket ss) {
        try {
            ss.close();
        } catch (IOException ignored) {
            // ignore shutdown close errors
        }
    }

    private static void acceptLoop(ServerSocket ss, String expectedToken) {
        while (!ss.isClosed()) {
            try {
                Socket client = ss.accept();
                Thread worker = new Thread(() -> handleClient(client, expectedToken), "fpixel-ipc-worker");
                worker.setDaemon(true);
                worker.start();
            } catch (IOException ex) {
                if (ss.isClosed()) {
                    return;
                }
            }
        }
    }

    private static void handleClient(Socket socket, String expectedToken) {
        try (Socket s = socket) {
            s.setSoTimeout(3000);
            InputStream in = new BufferedInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();

            String requestLine = readLine(in);
            if (requestLine == null || requestLine.isEmpty()) {
                return;
            }
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                sendJson(out, 400, "Bad Request", "{\"ok\":false,\"error\":\"bad_request\"}");
                return;
            }
            String method = parts[0].trim().toUpperCase(Locale.ROOT);
            String path = parts[1].trim();
            int qIdx = path.indexOf('?');
            if (qIdx >= 0) {
                path = path.substring(0, qIdx);
            }

            Map<String, String> headers = new HashMap<>();
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon > 0) {
                    headers.put(
                        line.substring(0, colon).trim().toLowerCase(Locale.ROOT),
                        line.substring(colon + 1).trim()
                    );
                }
            }

            String token = headers.getOrDefault("x-fpixel-token", "");
            if (!expectedToken.equals(token)) {
                sendJson(out, 401, "Unauthorized", "{\"ok\":false,\"error\":\"unauthorized\"}");
                return;
            }

            if ("/ping".equals(path)) {
                if (!"GET".equals(method)) {
                    sendJson(out, 405, "Method Not Allowed", "{\"ok\":false,\"error\":\"method_not_allowed\"}");
                    return;
                }
                sendJson(out, 200, "OK", "{\"ok\":true}");
                return;
            }

            if ("/connect".equals(path)) {
                if (!"POST".equals(method)) {
                    sendJson(out, 405, "Method Not Allowed", "{\"ok\":false,\"error\":\"method_not_allowed\"}");
                    return;
                }
                int contentLength = 0;
                try {
                    contentLength = Math.max(0, Integer.parseInt(headers.getOrDefault("content-length", "0")));
                } catch (NumberFormatException ignored) {
                    contentLength = 0;
                }
                if (contentLength > MAX_BODY_BYTES) {
                    sendJson(out, 413, "Payload Too Large", "{\"ok\":false,\"error\":\"payload_too_large\"}");
                    return;
                }
                byte[] bodyBytes = in.readNBytes(contentLength);
                String body = new String(bodyBytes, StandardCharsets.UTF_8);
                String address = extractJson(JSON_ADDRESS, body).trim();
                String name = extractJson(JSON_NAME, body).trim();
                if (address.isEmpty()) {
                    sendJson(out, 400, "Bad Request", "{\"ok\":false,\"error\":\"missing_address\"}");
                    return;
                }
                if (name.isEmpty()) {
                    name = "FPixel v3";
                }
                final String targetAddress = address;
                final String targetName = name;
                Minecraft mc = Minecraft.getInstance();
                mc.execute(() -> {
                    FPixelClientRuntime.setCurrentWorldName(targetName);
                    FPixelTitleScreen parent = new FPixelTitleScreen();
                    if (mc.level != null) {
                        mc.disconnect(parent, false);
                    }
                    ServerAddress parsed = ServerAddress.parseString(targetAddress);
                    ServerData data = new ServerData(targetName, targetAddress, ServerData.Type.OTHER);
                    ConnectScreen.startConnecting(parent, mc, parsed, data, false, null);
                });
                sendJson(out, 200, "OK", "{\"ok\":true}");
                return;
            }

            sendJson(out, 404, "Not Found", "{\"ok\":false,\"error\":\"not_found\"}");
        } catch (IOException ignored) {
            // Client closed early or timed out
        }
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream(64);
        int b;
        boolean any = false;
        while ((b = in.read()) != -1) {
            any = true;
            if (b == '\n') {
                break;
            }
            if (b != '\r') {
                buf.write(b);
                if (buf.size() > 8192) {
                    break;
                }
            }
        }
        return any ? buf.toString(StandardCharsets.UTF_8) : null;
    }

    private static String extractJson(Pattern pattern, String json) {
        Matcher m = pattern.matcher(json);
        return m.find() ? m.group(1).replace("\\\"", "\"").replace("\\\\", "\\") : "";
    }

    private static void sendJson(OutputStream out, int status, String reason, String json) throws IOException {
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        String header = "HTTP/1.1 " + status + " " + reason + "\r\n"
            + "Content-Type: application/json; charset=utf-8\r\n"
            + "Content-Length: " + body.length + "\r\n"
            + "Connection: close\r\n\r\n";
        out.write(header.getBytes(StandardCharsets.UTF_8));
        out.write(body);
        out.flush();
    }
}
