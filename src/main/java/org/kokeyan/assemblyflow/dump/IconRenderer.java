package org.kokeyan.assemblyflow.dump;

import com.mojang.blaze3d.pipeline.RenderTarget;
import com.mojang.blaze3d.pipeline.TextureTarget;
import com.mojang.blaze3d.platform.Lighting;
import com.mojang.blaze3d.platform.NativeImage;
import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexSorting;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.renderer.texture.TextureAtlasSprite;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.inventory.InventoryMenu;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.material.Fluid;
import net.minecraftforge.client.extensions.common.IClientFluidTypeExtensions;
import net.minecraftforge.registries.ForgeRegistries;
import org.joml.Matrix4f;
import org.kokeyan.assemblyflow.dump.compat.ModCompatDumper;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public class IconRenderer {
    private static final Map<String, byte[]> CACHE = new ConcurrentHashMap<>();

    public static void clearCache() {
        CACHE.clear();
    }

    public static byte[] getOrRenderIcon(String kind, String id, int size) {
        String cacheKey = kind + ":" + id + ":" + size;
        if (CACHE.containsKey(cacheKey)) {
            return CACHE.get(cacheKey);
        }

        byte[] rendered = renderInternal(kind, id, size);
        if (rendered != null) {
            CACHE.put(cacheKey, rendered);
        }
        return rendered;
    }

    private static byte[] renderInternal(String kind, String id, int size) {
        Minecraft mc = Minecraft.getInstance();
        ResourceLocation rl = ResourceLocation.tryParse(id);
        if (rl == null) return null;

        ItemStack stack = ItemStack.EMPTY;
        TextureAtlasSprite sprite = null;
        int tintColor = 0xFFFFFFFF;

        if ("item".equals(kind)) {
            Item item = ForgeRegistries.ITEMS.getValue(rl);
            if (item == null || (item == Items.AIR && !"minecraft:air".equals(id))) return null;
            stack = new ItemStack(item);
        } else if ("fluid".equals(kind)) {
            Fluid fluid = ForgeRegistries.FLUIDS.getValue(rl);
            if (fluid == null) return null;
            IClientFluidTypeExtensions ext = IClientFluidTypeExtensions.of(fluid);
            ResourceLocation stillTex = ext.getStillTexture();
            if (stillTex != null) {
                sprite = mc.getTextureAtlas(InventoryMenu.BLOCK_ATLAS).apply(stillTex);
                tintColor = ext.getTintColor();
            }
        } else if ("gas".equals(kind)) {
            // Mekanismのガス・注入タイプ・顔料・スラリーのテクスチャと色を解決
            var chemVisual = ModCompatDumper.resolveMekanismChemicalVisual(rl);
            if (chemVisual != null) {
                sprite = mc.getTextureAtlas(InventoryMenu.BLOCK_ATLAS).apply(chemVisual.texture());
                tintColor = chemVisual.tint();
            }
        }

        if (stack.isEmpty() && sprite == null) return null;

        RenderTarget fbo = new TextureTarget(size, size, true, Minecraft.ON_OSX);
        fbo.setClearColor(0.0f, 0.0f, 0.0f, 0.0f);
        fbo.clear(Minecraft.ON_OSX);
        fbo.bindWrite(true);

        Matrix4f oldProj = RenderSystem.getProjectionMatrix();
        Matrix4f ortho = new Matrix4f().setOrtho(0.0f, 16.0f, 16.0f, 0.0f, 1000.0f, 3000.0f);
        RenderSystem.setProjectionMatrix(ortho, VertexSorting.ORTHOGRAPHIC_Z);

        PoseStack modelViewStack = RenderSystem.getModelViewStack();
        modelViewStack.pushPose();
        modelViewStack.setIdentity();
        modelViewStack.translate(0.0f, 0.0f, -2000.0f);
        RenderSystem.applyModelViewMatrix();

        GuiGraphics guiGraphics = new GuiGraphics(mc, mc.renderBuffers().bufferSource());

        if (!stack.isEmpty()) {
            Lighting.setupFor3DItems();
            guiGraphics.renderItem(stack, 0, 0);
        } else if (sprite != null) {
            float a = ((tintColor >> 24) & 0xFF) / 255.0f;
            if (a <= 0.01f) a = 1.0f; // アルファ値が0のMod流体対策
            float r = ((tintColor >> 16) & 0xFF) / 255.0f;
            float g = ((tintColor >> 8) & 0xFF) / 255.0f;
            float b = (tintColor & 0xFF) / 255.0f;

            RenderSystem.enableBlend();
            guiGraphics.blit(0, 0, 0, 16, 16, sprite, r, g, b, a);
        }

        guiGraphics.flush();

        modelViewStack.popPose();
        RenderSystem.applyModelViewMatrix();
        RenderSystem.setProjectionMatrix(oldProj, VertexSorting.ORTHOGRAPHIC_Z);

        try (NativeImage image = new NativeImage(size, size, false)) {
            RenderSystem.bindTexture(fbo.getColorTextureId());
            image.downloadTexture(0, false);
            image.flipY();
            return image.asByteArray();
        } catch (Exception e) {
            e.printStackTrace();
            return null;
        } finally {
            fbo.unbindWrite();
            fbo.destroyBuffers();
            mc.getMainRenderTarget().bindWrite(true);
        }
    }
}