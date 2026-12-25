package nl.fpixel.loader.waypoints;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import net.minecraft.ChatFormatting;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientPacketListener;
import net.minecraft.network.chat.ClickEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.Style;
import nl.fpixel.loader.FPixelClientRuntime;

/**
 * Per-world, per-player Waypoint manager for FPixel v3 (fpixel-waypoints).
 * Persists waypoints locally under:
 *   <gameDirectory>/fpixel-data/<playerId>/<worldKey>/waypoints.tsv
 * and supports chat sharing + one-click accepting of waypoints shared by other players.
 */
public final class FPixelWaypointManager {
    public record Waypoint(
        String id,
        String name,
        int x,
        int y,
        int z,
        String dimension,
        int color
    ) {}

    public record SharedWaypoint(
        String id,
        String sender,
        String name,
        int x,
        int y,
        int z,
        String dimension
    ) {}

    public static final int[] COLOR_PALETTE = {
        0xFF57C7FF, // Ice Blue
        0xFFE8B949, // Gold
        0xFF52E5A8, // Emerald
        0xFFFF6B6B, // Coral Red
        0xFFB388FF, // Violet
        0xFFFFFFFF  // White
    };

    public static final String[] COLOR_NAMES = {
        "Ice", "Gold", "Emerald", "Coral", "Violet", "White"
    };

    private static final Pattern SHARED_PATTERN = Pattern.compile(
        "\\[FPixel Waypoint\\]\\s+(.+?)\\s*\\|\\s*(-?\\d+)\\s*,\\s*(-?\\d+)\\s*,\\s*(-?\\d+)\\s*\\|\\s*([a-z0-9_:/-]+)",
        Pattern.CASE_INSENSITIVE
    );

    private static final int MAX_PENDING_SHARED = 12;

    private static Path loadedWorldDir;
    private static final List<Waypoint> waypoints = new ArrayList<>();
    private static final LinkedList<SharedWaypoint> pendingShared = new LinkedList<>();
    private static String lastNotice = "";
    private static long lastNoticeAtMs = 0L;

    private FPixelWaypointManager() {}

    public static synchronized void ensureLoaded(Minecraft mc) {
        Path worldDir = FPixelClientRuntime.resolveWorldStorageDir(mc);
        if (worldDir.equals(loadedWorldDir)) {
            return;
        }
        loadedWorldDir = worldDir;
        waypoints.clear();
        loadFromDisk(worldDir.resolve("waypoints.tsv"));
    }

    public static synchronized List<Waypoint> getWaypoints(Minecraft mc) {
        ensureLoaded(mc);
        return Collections.unmodifiableList(new ArrayList<>(waypoints));
    }

    public static synchronized List<SharedWaypoint> getPendingShared() {
        return Collections.unmodifiableList(new ArrayList<>(pendingShared));
    }

    public static synchronized String getLastNotice() {
        if (System.currentTimeMillis() - lastNoticeAtMs > 4500L) {
            return "";
        }
        return lastNotice;
    }

    private static void setNotice(String text) {
        lastNotice = text == null ? "" : text;
        lastNoticeAtMs = System.currentTimeMillis();
    }

    public static synchronized Waypoint addWaypoint(
        Minecraft mc,
        String rawName,
        int x,
        int y,
        int z,
        String dimension,
        int color
    ) {
        ensureLoaded(mc);
        String name = sanitizeName(rawName);
        String dim = (dimension == null || dimension.isBlank()) ? "minecraft:overworld" : dimension.trim();
        Waypoint wp = new Waypoint(UUID.randomUUID().toString(), name, x, y, z, dim, color == 0 ? COLOR_PALETTE[0] : color);
        waypoints.add(wp);
        saveToDisk();
        setNotice("Saved waypoint: " + wp.name());
        return wp;
    }

    public static synchronized boolean updateWaypoint(
        Minecraft mc,
        String id,
        String rawName,
        int x,
        int y,
        int z,
        int color
    ) {
        ensureLoaded(mc);
        String name = sanitizeName(rawName);
        for (int i = 0; i < waypoints.size(); i++) {
            Waypoint old = waypoints.get(i);
            if (old.id().equals(id)) {
                waypoints.set(i, new Waypoint(old.id(), name, x, y, z, old.dimension(), color == 0 ? old.color() : color));
                saveToDisk();
                setNotice("Updated: " + name);
                return true;
            }
        }
        return false;
    }

    public static synchronized boolean deleteWaypoint(Minecraft mc, String id) {
        ensureLoaded(mc);
        boolean removed = waypoints.removeIf(w -> w.id().equals(id));
        if (removed) {
            saveToDisk();
            setNotice("Waypoint deleted.");
        }
        return removed;
    }

    public static String formatShareMessage(Waypoint wp) {
        return String.format(
            Locale.ROOT,
            "[FPixel Waypoint] %s | %d, %d, %d | %s",
            sanitizeName(wp.name()),
            wp.x(),
            wp.y(),
            wp.z(),
            wp.dimension()
        );
    }

    public static void shareWaypoint(Minecraft mc, Waypoint wp) {
        if (mc == null || wp == null) {
            return;
        }
        ClientPacketListener conn = mc.getConnection();
        if (conn == null) {
            setNotice("Not connected to chat.");
            return;
        }
        conn.sendChat(formatShareMessage(wp));
        setNotice("Shared '" + wp.name() + "' in chat!");
    }

    public static void onChatMessageReceived(Component message) {
        if (message == null) {
            return;
        }
        String plain = message.getString();
        if (plain == null || !plain.contains("[FPixel Waypoint]")) {
            return;
        }
        // Ignore our own local system hint
        if (plain.startsWith("[FPixel Waypoints]")) {
            return;
        }
        Matcher m = SHARED_PATTERN.matcher(plain);
        if (!m.find()) {
            return;
        }
        String wpName = sanitizeName(m.group(1));
        int x;
        int y;
        int z;
        try {
            x = Integer.parseInt(m.group(2));
            y = Integer.parseInt(m.group(3));
            z = Integer.parseInt(m.group(4));
        } catch (NumberFormatException ignored) {
            return;
        }
        String dim = m.group(5).trim().toLowerCase(Locale.ROOT);
        String sender = extractSender(plain, m.start());

        String sharedId = UUID.randomUUID().toString();
        Minecraft mc = Minecraft.getInstance();
        synchronized (FPixelWaypointManager.class) {
            if (mc != null) {
                ensureLoaded(mc);
                for (Waypoint owned : waypoints) {
                    if (owned.x() == x && owned.y() == y && owned.z() == z
                        && owned.dimension().equalsIgnoreCase(dim)
                        && owned.name().equalsIgnoreCase(wpName)) {
                        return; // Already saved (or our own echoed share)
                    }
                }
            }
            for (SharedWaypoint existing : pendingShared) {
                if (existing.x() == x && existing.y() == y && existing.z() == z
                    && existing.dimension().equalsIgnoreCase(dim)
                    && existing.name().equalsIgnoreCase(wpName)) {
                    return;
                }
            }
            pendingShared.addFirst(new SharedWaypoint(sharedId, sender, wpName, x, y, z, dim));
            while (pendingShared.size() > MAX_PENDING_SHARED) {
                pendingShared.removeLast();
            }
        }

        if (mc != null && mc.gui != null && mc.gui.chatListener() != null) {
            Component addButton = Component.literal("[+ Add Waypoint]")
                .setStyle(
                    Style.EMPTY
                        .withColor(ChatFormatting.GREEN)
                        .withBold(true)
                        .withClickEvent(new ClickEvent.RunCommand("/fpixel_addwp " + sharedId))
                );
            mc.gui.chatListener().handleSystemMessage(
                Component.literal("[FPixel Waypoints] ").withStyle(ChatFormatting.AQUA, ChatFormatting.BOLD)
                    .append(Component.literal(sender + " shared '" + wpName + "' (" + x + ", " + y + ", " + z + ") ").withStyle(ChatFormatting.WHITE))
                    .append(addButton),
                false
            );
        }
    }

    /**
     * Intercepts client-side clicks on shared waypoint chat buttons (/fpixel_addwp <id>)
     * before they are sent to the server.
     */
    public static boolean tryHandleClientCommand(String rawCommand) {
        if (rawCommand == null) {
            return false;
        }
        String trimmed = rawCommand.trim();
        if (trimmed.startsWith("/")) {
            trimmed = trimmed.substring(1).trim();
        }
        if (!trimmed.toLowerCase(Locale.ROOT).startsWith("fpixel_addwp ")) {
            return false;
        }
        String sharedId = trimmed.substring("fpixel_addwp ".length()).trim();
        Minecraft mc = Minecraft.getInstance();
        SharedWaypoint found = null;
        synchronized (FPixelWaypointManager.class) {
            for (SharedWaypoint sw : pendingShared) {
                if (sw.id().equals(sharedId)) {
                    found = sw;
                    break;
                }
            }
        }
        if (mc != null && found != null && acceptSharedWaypoint(mc, sharedId)) {
            if (mc.gui != null && mc.gui.chatListener() != null) {
                mc.gui.chatListener().handleSystemMessage(
                    Component.literal("[FPixel Waypoints] ").withStyle(ChatFormatting.AQUA, ChatFormatting.BOLD)
                        .append(Component.literal("Added '" + found.name() + "' (" + found.x() + ", " + found.y() + ", " + found.z() + ") to your waypoints!").withStyle(ChatFormatting.GREEN)),
                    false
                );
            }
        } else if (mc != null && mc.gui != null && mc.gui.chatListener() != null) {
            mc.gui.chatListener().handleSystemMessage(
                Component.literal("[FPixel Waypoints] ").withStyle(ChatFormatting.AQUA, ChatFormatting.BOLD)
                    .append(Component.literal("Waypoint was already added or expired.").withStyle(ChatFormatting.GRAY)),
                false
            );
        }
        return true;
    }

    public static synchronized boolean acceptSharedWaypoint(Minecraft mc, String sharedId) {
        SharedWaypoint found = null;
        for (SharedWaypoint sw : pendingShared) {
            if (sw.id().equals(sharedId)) {
                found = sw;
                break;
            }
        }
        if (found == null) {
            return false;
        }
        pendingShared.remove(found);
        addWaypoint(mc, found.name(), found.x(), found.y(), found.z(), found.dimension(), COLOR_PALETTE[2]);
        return true;
    }

    public static synchronized void dismissSharedWaypoint(String sharedId) {
        pendingShared.removeIf(sw -> sw.id().equals(sharedId));
    }

    public static synchronized void clearForTesting() {
        loadedWorldDir = null;
        waypoints.clear();
        pendingShared.clear();
    }

    public static String nextColorLabel(int color) {
        for (int i = 0; i < COLOR_PALETTE.length; i++) {
            if (COLOR_PALETTE[i] == color) {
                return COLOR_NAMES[i];
            }
        }
        return COLOR_NAMES[0];
    }

    public static int cycleColor(int current) {
        for (int i = 0; i < COLOR_PALETTE.length; i++) {
            if (COLOR_PALETTE[i] == current) {
                return COLOR_PALETTE[(i + 1) % COLOR_PALETTE.length];
            }
        }
        return COLOR_PALETTE[0];
    }

    public static int parseHexColor(String raw, int fallback) {
        if (raw == null) {
            return fallback;
        }
        String clean = raw.trim();
        if (clean.startsWith("#")) {
            clean = clean.substring(1);
        } else if (clean.startsWith("0x") || clean.startsWith("0X")) {
            clean = clean.substring(2);
        }
        if (clean.length() != 6 && clean.length() != 8) {
            return fallback;
        }
        try {
            long parsed = Long.parseLong(clean, 16);
            return 0xFF000000 | (int) (parsed & 0xFFFFFFL);
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    public static String toHexColor(int argb) {
        return String.format(Locale.ROOT, "#%06X", argb & 0xFFFFFF);
    }

    public static String waypointInitials(String rawName) {
        if (rawName == null) {
            return "W";
        }
        String trimmed = rawName.trim();
        if (trimmed.isEmpty()) {
            return "W";
        }
        String[] words = trimmed.split("\\s+");
        if (words.length >= 2 && !words[0].isEmpty() && !words[1].isEmpty()) {
            return (Character.toString(words[0].charAt(0)) + words[1].charAt(0)).toUpperCase(Locale.ROOT);
        }
        return Character.toString(words[0].charAt(0)).toUpperCase(Locale.ROOT);
    }

    public static int contrastingTextColor(int bgArgb) {
        int r = (bgArgb >>> 16) & 0xFF;
        int g = (bgArgb >>> 8) & 0xFF;
        int b = bgArgb & 0xFF;
        double luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        return luminance > 145.0 ? 0xFF0A0D12 : 0xFFFFFFFF;
    }

    public static String shortDimensionLabel(String dim) {
        if (dim == null) return "Overworld";
        String lower = dim.toLowerCase(Locale.ROOT);
        if (lower.contains("nether")) return "Nether";
        if (lower.contains("end")) return "The End";
        return "Overworld";
    }

    private static String extractSender(String full, int matchStart) {
        String prefix = full.substring(0, Math.max(0, matchStart)).trim();
        if (prefix.startsWith("<") && prefix.contains(">")) {
            return prefix.substring(1, prefix.indexOf('>')).trim();
        }
        int colon = prefix.indexOf(':');
        if (colon > 0 && colon < 28) {
            return prefix.substring(0, colon).trim();
        }
        return "Player";
    }

    private static String sanitizeName(String raw) {
        if (raw == null) {
            return "Waypoint";
        }
        String clean = raw.replace('\t', ' ').replace('\n', ' ').replace('\r', ' ').replace('|', ' ').trim();
        if (clean.length() > 32) {
            clean = clean.substring(0, 32).trim();
        }
        return clean.isEmpty() ? "Waypoint" : clean;
    }

    private static void loadFromDisk(Path file) {
        if (!Files.isRegularFile(file)) {
            return;
        }
        try {
            List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
            for (String line : lines) {
                if (line.isBlank() || line.startsWith("#")) {
                    continue;
                }
                String[] parts = line.split("\t", -1);
                if (parts.length < 7) {
                    continue;
                }
                try {
                    String id = parts[0].trim();
                    String name = sanitizeName(parts[1]);
                    int x = Integer.parseInt(parts[2].trim());
                    int y = Integer.parseInt(parts[3].trim());
                    int z = Integer.parseInt(parts[4].trim());
                    String dim = parts[5].trim();
                    int color = (int) Long.parseLong(parts[6].trim().replace("0x", ""), 16);
                    if (id.isEmpty()) id = UUID.randomUUID().toString();
                    waypoints.add(new Waypoint(id, name, x, y, z, dim, color));
                } catch (Exception ignored) {
                }
            }
        } catch (Exception ex) {
            System.err.println("[FPixelWaypoints] Failed reading waypoints: " + ex.getMessage());
        }
    }

    private static void saveToDisk() {
        if (loadedWorldDir == null) {
            return;
        }
        Path file = loadedWorldDir.resolve("waypoints.tsv");
        try {
            Files.createDirectories(loadedWorldDir);
            StringBuilder sb = new StringBuilder("# FPixel Waypoints v1 (id\tname\tx\ty\tz\tdimension\tcolorHex)\n");
            for (Waypoint wp : waypoints) {
                sb.append(wp.id()).append('\t')
                    .append(sanitizeName(wp.name())).append('\t')
                    .append(wp.x()).append('\t')
                    .append(wp.y()).append('\t')
                    .append(wp.z()).append('\t')
                    .append(wp.dimension()).append('\t')
                    .append(String.format(Locale.ROOT, "%08X", wp.color()))
                    .append('\n');
            }
            Files.writeString(file, sb.toString(), StandardCharsets.UTF_8);
        } catch (Exception ex) {
            System.err.println("[FPixelWaypoints] Failed saving waypoints: " + ex.getMessage());
        }
    }
}
