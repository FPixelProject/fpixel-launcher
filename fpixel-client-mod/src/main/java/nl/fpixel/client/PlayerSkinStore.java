package nl.fpixel.client;

import com.mojang.blaze3d.platform.NativeImage;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.resources.Identifier;

public final class PlayerSkinStore {
    public static final Identifier SKIN_ID = Identifier.fromNamespaceAndPath("fpixel", "showcase/skin");
    public static final Identifier CAPE_ID = Identifier.fromNamespaceAndPath("fpixel", "showcase/cape");

    private static final Pattern TEXTURES_VALUE = Pattern.compile("\"name\"\\s*:\\s*\"textures\"\\s*,\\s*\"value\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern SKIN_URL_PATTERN = Pattern.compile("\"SKIN\"\\s*:\\s*\\{[^}]*\"url\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern CAPE_URL_PATTERN = Pattern.compile("\"CAPE\"\\s*:\\s*\\{[^}]*\"url\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern SLIM_PATTERN = Pattern.compile("\"model\"\\s*:\\s*\"slim\"");

    private static volatile boolean skinLoaded = false;
    private static volatile boolean capeLoaded = false;
    private static volatile boolean slimModel = false;
    private static volatile int capeWidth = 64;
    private static volatile int capeHeight = 32;

    private PlayerSkinStore() {}

    public static void initialize(String initialSkinUrl, String initialCapeUrl, boolean initialSlim, String platformApiUrl) {
        slimModel = initialSlim;
        Thread t = new Thread(() -> {
            HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();

            String skinUrl = initialSkinUrl;
            String capeUrl = initialCapeUrl;
            boolean slim = initialSlim;

            // Always fall back to (or verify against) the live Yggdrasil profile so saved skins
            // survive launcher restarts even if the URL wasn't cached locally.
            if (skinUrl.isEmpty()) {
                try {
                    Minecraft mc = Minecraft.getInstance();
                    UUID uuid = mc.getUser().getProfileId();
                    String compact = uuid.toString().replace("-", "");
                    HttpRequest req = HttpRequest.newBuilder(
                        URI.create(platformApiUrl + "/sessionserver/session/minecraft/profile/" + compact + "?unsigned=false")
                    ).timeout(Duration.ofSeconds(6)).GET().build();
                    HttpResponse<String> resp = client.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                    if (resp.statusCode() == 200) {
                        Matcher valMatcher = TEXTURES_VALUE.matcher(resp.body());
                        if (valMatcher.find()) {
                            String decoded = new String(
                                Base64.getDecoder().decode(valMatcher.group(1)),
                                StandardCharsets.UTF_8
                            );
                            Matcher sm = SKIN_URL_PATTERN.matcher(decoded);
                            if (sm.find()) {
                                String candidate = sm.group(1);
                                if (candidate.contains("/textures/skin/")) {
                                    skinUrl = candidate;
                                }
                            }
                            if (capeUrl.isEmpty()) {
                                Matcher cm = CAPE_URL_PATTERN.matcher(decoded);
                                if (cm.find()) {
                                    capeUrl = cm.group(1);
                                }
                            }
                            slim = SLIM_PATTERN.matcher(decoded).find();
                        }
                    }
                } catch (Exception ignored) {
                    // Best-effort profile lookup
                }
            }

            slimModel = slim;

            if (!skinUrl.isEmpty()) {
                downloadAndRegister(client, skinUrl, SKIN_ID, true);
            }
            if (!capeUrl.isEmpty()) {
                downloadAndRegister(client, capeUrl, CAPE_ID, false);
            }
        }, "fpixel-skin-loader");
        t.setDaemon(true);
        t.start();
    }

    private static void downloadAndRegister(HttpClient client, String url, Identifier id, boolean isSkin) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(8))
                .GET()
                .build();
            HttpResponse<byte[]> resp = client.send(req, HttpResponse.BodyHandlers.ofByteArray());
            if (resp.statusCode() != 200 || resp.body().length == 0) {
                return;
            }
            byte[] png = resp.body();
            Minecraft.getInstance().execute(() -> {
                try {
                    NativeImage img = NativeImage.read(new ByteArrayInputStream(png));
                    if (!isSkin) {
                        capeWidth = img.getWidth();
                        capeHeight = img.getHeight();
                    }
                    DynamicTexture tex = new DynamicTexture(() -> id.toString(), img);
                    Minecraft.getInstance().getTextureManager().register(id, tex);
                    if (isSkin) {
                        skinLoaded = true;
                    } else {
                        capeLoaded = true;
                    }
                } catch (Exception ex) {
                    System.err.println("[FPixel] Failed registering showcase texture: " + ex.getMessage());
                }
            });
        } catch (Exception ex) {
            System.err.println("[FPixel] Failed downloading showcase texture from " + url + ": " + ex.getMessage());
        }
    }

    public static boolean hasSkin() {
        return skinLoaded;
    }

    public static boolean hasCape() {
        return capeLoaded;
    }

    public static boolean isSlim() {
        return slimModel;
    }

    public static int getCapeWidth() {
        return capeWidth;
    }

    public static int getCapeHeight() {
        return capeHeight;
    }
}
