package org.kokeyan.assemblyflow.server;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import net.minecraft.client.Minecraft;
import net.minecraftforge.fml.ModList;
import org.kokeyan.assemblyflow.AssemblyFlowBridgeMod;
import org.kokeyan.assemblyflow.dump.IconRenderer;
import org.kokeyan.assemblyflow.dump.RegistryDumper;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;

public class BridgeHttpServer {
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    private HttpServer server;

    public void start(int port) throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        server.setExecutor(Executors.newFixedThreadPool(4));

        server.createContext("/api/status", this::handleStatus);
        server.createContext("/api/registries", this::handleRegistries);
        server.createContext("/api/recipe-types", this::handleRecipeTypes);
        server.createContext("/api/recipes", this::handleRecipes);
        server.createContext("/api/icon", this::handleIcon);

        server.start();
    }

    public void stop() {
        if (server != null) {
            server.stop(0);
        }
        IconRenderer.clearCache();
    }

    private void handleStatus(HttpExchange exchange) throws IOException {
        Minecraft mc = Minecraft.getInstance();
        Map<String, Object> status = new HashMap<>();
        status.put("app", "AssemblyFlow Bridge");
        status.put("modId", AssemblyFlowBridgeMod.MOD_ID);
        status.put("ready", mc.level != null);
        status.put("mcVersion", mc.getLaunchedVersion());
        status.put("loader", "forge");
        status.put("loadedMods", ModList.get().getMods().stream().map(m -> m.getModId()).toList());

        sendJson(exchange, 200, GSON.toJson(status));
    }

    private void handleRegistries(HttpExchange exchange) throws IOException {
        Minecraft mc = Minecraft.getInstance();
        if (mc.level == null) {
            sendJson(exchange, 503, "{\"error\":\"World not loaded. Please join a world first.\"}");
            return;
        }
        Map<String, Object> data = CompletableFuture.supplyAsync(
                RegistryDumper::dumpRegistries,
                mc
        ).join();
        sendJson(exchange, 200, GSON.toJson(data));
    }

    private void handleRecipeTypes(HttpExchange exchange) throws IOException {
        Minecraft mc = Minecraft.getInstance();
        if (mc.level == null) {
            sendJson(exchange, 503, "{\"error\":\"World not loaded.\"}");
            return;
        }
        var types = CompletableFuture.supplyAsync(
                () -> RegistryDumper.dumpRecipeTypes(mc.level),
                mc
        ).join();
        sendJson(exchange, 200, GSON.toJson(types));
    }

    private void handleRecipes(HttpExchange exchange) throws IOException {
        Minecraft mc = Minecraft.getInstance();
        if (mc.level == null) {
            sendJson(exchange, 503, "{\"error\":\"World not loaded.\"}");
            return;
        }
        var recipes = CompletableFuture.supplyAsync(
                () -> RegistryDumper.dumpRecipes(mc.level),
                mc
        ).join();
        sendJson(exchange, 200, GSON.toJson(recipes));
    }

    private void handleIcon(HttpExchange exchange) throws IOException {
        Map<String, String> params = parseQuery(exchange.getRequestURI().getRawQuery());
        String kind = params.getOrDefault("kind", "item");
        String id = params.get("id");

        if (id == null || id.isEmpty()) {
            sendJson(exchange, 400, "{\"error\":\"Missing id parameter\"}");
            return;
        }

        Minecraft mc = Minecraft.getInstance();
        byte[] pngBytes = CompletableFuture.supplyAsync(
                () -> IconRenderer.getOrRenderIcon(kind, id, 64),
                mc
        ).join();

        if (pngBytes == null) {
            sendJson(exchange, 404, "{\"error\":\"Icon render failed for: " + id + "\"}");
            return;
        }

        exchange.getResponseHeaders().set("Content-Type", "image/png");
        exchange.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
        exchange.sendResponseHeaders(200, pngBytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(pngBytes);
        }
    }

    private void sendJson(HttpExchange exchange, int code, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
        exchange.sendResponseHeaders(code, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    private Map<String, String> parseQuery(String query) {
        Map<String, String> result = new HashMap<>();
        if (query == null) return result;
        for (String param : query.split("&")) {
            String[] entry = param.split("=", 2);
            if (entry.length == 2) {
                result.put(
                        URLDecoder.decode(entry[0], StandardCharsets.UTF_8),
                        URLDecoder.decode(entry[1], StandardCharsets.UTF_8)
                );
            }
        }
        return result;
    }
}