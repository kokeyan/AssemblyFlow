package org.kokeyan.assemblyflow;

import com.mojang.logging.LogUtils;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.GameShuttingDownEvent;
import net.minecraftforge.eventbus.api.SubscribeEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.event.lifecycle.FMLClientSetupEvent;
import net.minecraftforge.fml.javafmlmod.FMLJavaModLoadingContext;
import org.kokeyan.assemblyflow.server.BridgeHttpServer;
import org.slf4j.Logger;

import java.io.IOException;

@Mod(AssemblyFlowBridgeMod.MOD_ID)
public class AssemblyFlowBridgeMod {
    public static final String MOD_ID = "assemblyflow_bridge";
    public static final int DEFAULT_PORT = 24810;
    private static final Logger LOGGER = LogUtils.getLogger();

    private static BridgeHttpServer httpServer;

    // 1.20.1(47.2+) / 1.21.1+ 対応のコンストラクタ注入
    public AssemblyFlowBridgeMod(FMLJavaModLoadingContext context) {
        var modEventBus = context.getModEventBus();
        modEventBus.addListener(this::onClientSetup);
        MinecraftForge.EVENT_BUS.register(this);
    }

    private void onClientSetup(final FMLClientSetupEvent event) {
        event.enqueueWork(() -> {
            httpServer = new BridgeHttpServer();
            try {
                httpServer.start(DEFAULT_PORT);
                LOGGER.info("[AssemblyFlow Bridge] Local API server started on http://127.0.0.1:{}", DEFAULT_PORT);
            } catch (IOException e) {
                LOGGER.error("[AssemblyFlow Bridge] Failed to start local API server on port {}", DEFAULT_PORT, e);
            }
        });
    }

    @SubscribeEvent
    public void onGameShutdown(GameShuttingDownEvent event) {
        if (httpServer != null) {
            httpServer.stop();
            LOGGER.info("[AssemblyFlow Bridge] Local API server stopped.");
        }
    }
}