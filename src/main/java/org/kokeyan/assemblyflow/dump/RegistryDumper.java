package org.kokeyan.assemblyflow.dump;

import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.crafting.AbstractCookingRecipe;
import net.minecraft.world.item.crafting.Ingredient;
import net.minecraft.world.item.crafting.Recipe;
import net.minecraft.world.item.crafting.RecipeType;
import net.minecraft.world.item.crafting.ShapedRecipe;
import net.minecraft.world.item.crafting.ShapelessRecipe;
import net.minecraft.world.level.material.Fluid;
import net.minecraftforge.registries.ForgeRegistries;
import org.kokeyan.assemblyflow.dump.compat.ModCompatDumper;

import java.lang.reflect.Field;
import java.util.*;

import static org.kokeyan.assemblyflow.dump.compat.ModCompatDumper.resolveLocalizedName;

public class RegistryDumper {

    public static Map<String, Object> dumpRegistries() {
        Map<String, String> enMap = loadLangMap("en_us");
        Map<String, String> jaMap = loadLangMap("ja_jp");

        // 1. アイテムタグの逆引きマップ構築（Forge公式タグマネージャから直接取得）
        Map<String, List<String>> itemTagMembers = new LinkedHashMap<>();
        Map<String, List<String>> itemToTags = new HashMap<>();

        var itemTagManager = ForgeRegistries.ITEMS.tags();
        if (itemTagManager != null) {
            itemTagManager.getTagNames().forEach(tagKey -> {
                String tagStr = "#" + tagKey.location().toString();
                List<String> members = new ArrayList<>();
                itemTagManager.getTag(tagKey).forEach(it -> {
                    ResourceLocation rl = ForgeRegistries.ITEMS.getKey(it);
                    if (rl != null) {
                        String idStr = rl.toString();
                        members.add(idStr);
                        itemToTags.computeIfAbsent(idStr, k -> new ArrayList<>()).add(tagStr);
                    }
                });
                if (!members.isEmpty()) {
                    itemTagMembers.put(tagStr, members);
                }
            });
        }

        // 2. アイテム一覧（JEI準拠のレジストリ順）
        List<Object> items = new ArrayList<>();
        for (Item item : ForgeRegistries.ITEMS.getValues()) {
            ResourceLocation id = ForgeRegistries.ITEMS.getKey(item);
            if (id == null || "minecraft:air".equals(id.toString())) continue;

            ItemStack stack = new ItemStack(item);
            String transKey = item.getDescriptionId();
            String currentClientName = stack.getHoverName().getString();

            Map<String, String> names = new LinkedHashMap<>();
            names.put("en_us", resolveLocalizedName(transKey, stack, enMap, currentClientName));
            names.put("ja_jp", resolveLocalizedName(transKey, stack, jaMap, currentClientName));

            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("id", id.toString());
            entry.put("modId", id.getNamespace());
            entry.put("name", names.get("ja_jp"));
            entry.put("names", names);
            entry.put("kind", "item");
            entry.put("tags", itemToTags.getOrDefault(id.toString(), List.of()));
            items.add(entry);
        }

        // 3. 流体＆流体タグ一覧
        Map<String, List<String>> fluidTagMembers = new LinkedHashMap<>();
        Map<String, List<String>> fluidToTags = new HashMap<>();

        var fluidTagManager = ForgeRegistries.FLUIDS.tags();
        if (fluidTagManager != null) {
            fluidTagManager.getTagNames().forEach(tagKey -> {
                String tagStr = "#" + tagKey.location().toString();
                List<String> members = new ArrayList<>();
                fluidTagManager.getTag(tagKey).forEach(fl -> {
                    ResourceLocation rl = ForgeRegistries.FLUIDS.getKey(fl);
                    if (rl != null && fl.isSource(fl.defaultFluidState())) {
                        String idStr = rl.toString();
                        members.add(idStr);
                        fluidToTags.computeIfAbsent(idStr, k -> new ArrayList<>()).add(tagStr);
                    }
                });
                if (!members.isEmpty()) {
                    fluidTagMembers.put(tagStr, members);
                }
            });
        }

        List<Object> fluids = new ArrayList<>();
        for (Fluid fluid : ForgeRegistries.FLUIDS.getValues()) {
            ResourceLocation id = ForgeRegistries.FLUIDS.getKey(fluid);
            if (id == null || "minecraft:empty".equals(id.toString())) continue;
            if (!fluid.isSource(fluid.defaultFluidState())) continue;

            String transKey = fluid.getFluidType().getDescriptionId();
            String fallbackName = fluid.getFluidType().getDescription().getString();

            Map<String, String> names = new LinkedHashMap<>();
            names.put("en_us", enMap.getOrDefault(transKey, fallbackName));
            names.put("ja_jp", jaMap.getOrDefault(transKey, fallbackName));

            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("id", id.toString());
            entry.put("modId", id.getNamespace());
            entry.put("name", names.get("ja_jp"));
            entry.put("names", names);
            entry.put("kind", "fluid");
            entry.put("tags", fluidToTags.getOrDefault(id.toString(), List.of()));
            fluids.add(entry);
        }

        // 4. Mekanism ガス・注入タイプ・顔料・スラリー一覧
        List<Object> gases = dumpMekanismChemicals(enMap, jaMap);

        // 5. 全タグ定義一覧（フロントエンドの「タグ」タブ用）
        List<Object> tags = new ArrayList<>();
        for (Map.Entry<String, List<String>> e : itemTagMembers.entrySet()) {
            String tagId = e.getKey();
            String rawLoc = tagId.substring(1);
            String modId = rawLoc.contains(":") ? rawLoc.split(":")[0] : "minecraft";
            Map<String, Object> tEntry = new LinkedHashMap<>();
            tEntry.put("id", tagId);
            tEntry.put("modId", modId);
            tEntry.put("kind", "item");
            tEntry.put("memberIds", e.getValue());
            tags.add(tEntry);
        }
        for (Map.Entry<String, List<String>> e : fluidTagMembers.entrySet()) {
            String tagId = e.getKey();
            String rawLoc = tagId.substring(1);
            String modId = rawLoc.contains(":") ? rawLoc.split(":")[0] : "minecraft";
            Map<String, Object> tEntry = new LinkedHashMap<>();
            tEntry.put("id", tagId);
            tEntry.put("modId", modId);
            tEntry.put("kind", "fluid");
            tEntry.put("memberIds", e.getValue());
            tags.add(tEntry);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", items);
        result.put("fluids", fluids);
        result.put("gases", gases);
        result.put("tags", tags);
        return result;
    }

    public static List<Object> dumpRecipes(ClientLevel level) {
        List<Object> recipeList = new ArrayList<>();

        for (Recipe<?> recipe : level.getRecipeManager().getRecipes()) {
            Map<String, Object> recObj = new LinkedHashMap<>();
            ResourceLocation typeId = ForgeRegistries.RECIPE_TYPES.getKey(recipe.getType());

            String typeStr = typeId != null ? typeId.toString() : "unknown";
            if (recipe instanceof ShapedRecipe) {
                typeStr = "minecraft:crafting_shaped";
                recObj.put("shape", "shaped");
                recObj.put("gridWidth", 3);
                recObj.put("gridHeight", 3);
            } else if (recipe instanceof ShapelessRecipe) {
                typeStr = "minecraft:crafting_shapeless";
                recObj.put("shape", "shapeless");
            }
            recObj.put("recipeId", recipe.getId().toString());
            recObj.put("type", typeStr);

            List<Object> inputs = new ArrayList<>();
            List<Object> outputs = new ArrayList<>();
            List<Object> properties = new ArrayList<>();

            // Mod固有レシピ（GTCEu / Create / Mekanism）として解析を試行
            boolean handledByCompat = ModCompatDumper.tryPopulateModRecipe(recipe, inputs, outputs, properties);

            // 汎用バニラ形式でフォールバック解析
            if (!handledByCompat) {
                if (recipe instanceof ShapedRecipe shaped) {
                    int w = shaped.getWidth();
                    int h = shaped.getHeight();
                    List<Ingredient> rawIngs = shaped.getIngredients();

                    // 常に 3x3 (9マス) に展開
                    for (int row = 0; row < 3; row++) {
                        for (int col = 0; col < 3; col++) {
                            if (row < h && col < w) {
                                Ingredient ing = rawIngs.get(row * w + col);
                                if (ing.isEmpty()) {
                                    inputs.add(createEmptyItemSlot());
                                } else {
                                    inputs.add(createItemSlotFromIngredient(ing));
                                }
                            } else {
                                inputs.add(createEmptyItemSlot());
                            }
                        }
                    }
                } else {
                    for (Ingredient ing : recipe.getIngredients()) {
                        if (ing.isEmpty()) continue;
                        Map<String, Object> slot = createItemSlotFromIngredient(ing);
                        if (!"".equals(slot.get("id"))) {
                            inputs.add(slot);
                        }
                    }
                }

                ItemStack resultStack = recipe.getResultItem(level.registryAccess());
                if (!resultStack.isEmpty()) {
                    ResourceLocation resId = ForgeRegistries.ITEMS.getKey(resultStack.getItem());
                    if (resId != null) {
                        Map<String, Object> outSlot = new LinkedHashMap<>();
                        outSlot.put("kind", "item");
                        outSlot.put("id", resId.toString());
                        outSlot.put("amount", resultStack.getCount());
                        outSlot.put("chance", 1.0);
                        outputs.add(outSlot);
                    }
                }

                if (recipe instanceof AbstractCookingRecipe cooking) {
                    Map<String, Object> timeProp = new LinkedHashMap<>();
                    timeProp.put("key", "時間");
                    timeProp.put("value", (cooking.getCookingTime() / 20.0) + "s (" + cooking.getCookingTime() + "t)");
                    timeProp.put("color", "#AAAAAA");
                    properties.add(timeProp);
                }
            }

            recObj.put("inputs", inputs);
            recObj.put("outputs", outputs);
            recObj.put("properties", properties);
            recipeList.add(recObj);
        }

        return recipeList;
    }

    public static List<Object> dumpRecipeTypes(ClientLevel level) {
        Map<String, Integer> maxItemIn = new LinkedHashMap<>();
        Map<String, Integer> maxFluidIn = new LinkedHashMap<>();
        Map<String, Integer> maxGasIn = new LinkedHashMap<>();
        Map<String, Integer> maxItemOut = new LinkedHashMap<>();
        Map<String, Integer> maxFluidOut = new LinkedHashMap<>();
        Map<String, Integer> maxGasOut = new LinkedHashMap<>();
        Map<String, List<String>> propKeysMap = new LinkedHashMap<>();

        List<Object> allRecipes = dumpRecipes(level);
        for (Object obj : allRecipes) {
            if (!(obj instanceof Map<?, ?> rec)) continue;
            String typeId = String.valueOf(rec.get("type"));

            int iIn = 0, fIn = 0, gIn = 0;
            if (rec.get("inputs") instanceof List<?> inList) {
                for (Object sObj : inList) {
                    if (!(sObj instanceof Map<?, ?> s)) continue;
                    String kind = String.valueOf(s.get("kind"));
                    if ("fluid".equals(kind)) fIn++;
                    else if ("gas".equals(kind)) gIn++;
                    else iIn++;
                }
            }

            int iOut = 0, fOut = 0, gOut = 0;
            if (rec.get("outputs") instanceof List<?> outList) {
                for (Object sObj : outList) {
                    if (!(sObj instanceof Map<?, ?> s)) continue;
                    String kind = String.valueOf(s.get("kind"));
                    if ("fluid".equals(kind)) fOut++;
                    else if ("gas".equals(kind)) gOut++;
                    else iOut++;
                }
            }

            maxItemIn.merge(typeId, iIn, Math::max);
            maxFluidIn.merge(typeId, fIn, Math::max);
            maxGasIn.merge(typeId, gIn, Math::max);
            maxItemOut.merge(typeId, iOut, Math::max);
            maxFluidOut.merge(typeId, fOut, Math::max);
            maxGasOut.merge(typeId, gOut, Math::max);

            if (rec.get("properties") instanceof List<?> props) {
                List<String> keys = propKeysMap.computeIfAbsent(typeId, k -> new ArrayList<>());
                for (Object pObj : props) {
                    if (pObj instanceof Map<?, ?> p) {
                        String k = String.valueOf(p.get("key"));
                        if (!keys.contains(k)) keys.add(k);
                    }
                }
            }
        }

        List<Object> types = new ArrayList<>();
        for (RecipeType<?> type : ForgeRegistries.RECIPE_TYPES.getValues()) {
            ResourceLocation id = ForgeRegistries.RECIPE_TYPES.getKey(type);
            if (id == null) continue;
            String idStr = id.toString();

            if ("minecraft:crafting".equals(idStr)) {
                Map<String, Object> shaped = new LinkedHashMap<>();
                shaped.put("id", "minecraft:crafting_shaped");
                shaped.put("modId", "minecraft");
                shaped.put("name", "定型クラフト (3x3)");
                shaped.put("shape", "shaped");
                shaped.put("gridWidth", 3);
                shaped.put("gridHeight", 3);
                shaped.put("itemInputs", 9);
                shaped.put("fluidInputs", 0);
                shaped.put("gasInputs", 0);
                shaped.put("itemOutputs", 1);
                shaped.put("fluidOutputs", 0);
                shaped.put("gasOutputs", 0);
                shaped.put("defaultProperties", List.of());
                types.add(shaped);

                Map<String, Object> shapeless = new LinkedHashMap<>();
                shapeless.put("id", "minecraft:crafting_shapeless");
                shapeless.put("modId", "minecraft");
                shapeless.put("name", "不定形クラフト");
                shapeless.put("shape", "shapeless");
                shapeless.put("itemInputs", 9);
                shapeless.put("fluidInputs", 0);
                shapeless.put("gasInputs", 0);
                shapeless.put("itemOutputs", 1);
                shapeless.put("fluidOutputs", 0);
                shapeless.put("gasOutputs", 0);
                shapeless.put("defaultProperties", List.of());
                types.add(shapeless);
                continue;
            }

            int iIn = maxItemIn.getOrDefault(idStr, 1);
            int fIn = maxFluidIn.getOrDefault(idStr, 0);
            int gIn = maxGasIn.getOrDefault(idStr, 0);
            int iOut = Math.max(1, maxItemOut.getOrDefault(idStr, 1));
            int fOut = maxFluidOut.getOrDefault(idStr, 0);
            int gOut = maxGasOut.getOrDefault(idStr, 0);

            if (type.getClass().getName().contains("GTRecipeType")) {
                try {
                    Field maxInField = type.getClass().getField("maxInputs");
                    Map<?, ?> maxInMap = (Map<?, ?>) maxInField.get(type);
                    for (Map.Entry<?, ?> e : maxInMap.entrySet()) {
                        String capName = getGtCapName(e.getKey());
                        int count = ((Number) e.getValue()).intValue();
                        if ("item".equals(capName)) iIn = count;
                        else if ("fluid".equals(capName)) fIn = count;
                    }

                    Field maxOutField = type.getClass().getField("maxOutputs");
                    Map<?, ?> maxOutMap = (Map<?, ?>) maxOutField.get(type);
                    for (Map.Entry<?, ?> e : maxOutMap.entrySet()) {
                        String capName = getGtCapName(e.getKey());
                        int count = ((Number) e.getValue()).intValue();
                        if ("item".equals(capName)) iOut = count;
                        else if ("fluid".equals(capName)) fOut = count;
                    }
                } catch (Exception ignored) {
                }
            }

            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("id", idStr);
            entry.put("modId", id.getNamespace());
            entry.put("name", id.getPath());
            entry.put("shape", "machine");
            entry.put("itemInputs", iIn);
            entry.put("fluidInputs", fIn);
            entry.put("gasInputs", gIn);
            entry.put("itemOutputs", iOut);
            entry.put("fluidOutputs", fOut);
            entry.put("gasOutputs", gOut);
            entry.put("defaultProperties", propKeysMap.getOrDefault(idStr, List.of()));
            types.add(entry);
        }
        return types;
    }

    private static Map<String, Object> createEmptyItemSlot() {
        Map<String, Object> emptySlot = new LinkedHashMap<>();
        emptySlot.put("kind", "item");
        emptySlot.put("id", "");
        emptySlot.put("amount", 0);
        return emptySlot;
    }

    private static Map<String, Object> createItemSlotFromIngredient(Ingredient ing) {
        ItemStack[] matching = ing.getItems();
        if (matching.length == 0) return createEmptyItemSlot();

        ResourceLocation firstId = ForgeRegistries.ITEMS.getKey(matching[0].getItem());
        if (firstId == null) return createEmptyItemSlot();

        List<String> acceptedIds = new ArrayList<>();
        for (ItemStack s : matching) {
            ResourceLocation itemKey = ForgeRegistries.ITEMS.getKey(s.getItem());
            if (itemKey != null && !acceptedIds.contains(itemKey.toString())) {
                acceptedIds.add(itemKey.toString());
            }
        }

        Map<String, Object> slot = new LinkedHashMap<>();
        slot.put("kind", "item");
        slot.put("id", firstId.toString());
        slot.put("acceptedIds", acceptedIds);
        slot.put("amount", matching[0].getCount());
        return slot;
    }

    private static String getGtCapName(Object cap) {
        if (cap == null) return "";
        try {
            Field f = cap.getClass().getField("name");
            return String.valueOf(f.get(cap)).toLowerCase();
        } catch (Exception e) {
            return cap.toString().toLowerCase();
        }
    }

    private static Map<String, String> loadLangMap(String langCode) {
        Map<String, String> map = new HashMap<>();
        try {
            var resourceManager = Minecraft.getInstance().getResourceManager();
            var resources = resourceManager.listResources("lang", loc -> loc.getPath().endsWith("/" + langCode + ".json"));
            for (var entry : resources.entrySet()) {
                try (var reader = entry.getValue().openAsReader()) {
                    com.google.gson.JsonObject json = com.google.gson.JsonParser.parseReader(reader).getAsJsonObject();
                    for (var kv : json.entrySet()) {
                        if (kv.getValue().isJsonPrimitive()) {
                            map.put(kv.getKey(), kv.getValue().getAsString());
                        }
                    }
                } catch (Exception ignored) {
                }
            }
        } catch (Exception ignored) {
        }
        return map;
    }

    private static List<Object> dumpMekanismChemicals(Map<String, String> enMap, Map<String, String> jaMap) {
        List<Object> list = new ArrayList<>();
        try {
            Class<?> apiClass = Class.forName("mekanism.api.MekanismAPI");
            String[] registryMethods = {
                    "gasRegistry", "infuseTypeRegistry", "pigmentRegistry", "slurryRegistry"
            };
            for (String methodName : registryMethods) {
                Object reg = apiClass.getMethod(methodName).invoke(null);
                Iterable<?> values = (Iterable<?>) reg.getClass().getMethod("getValues").invoke(reg);
                for (Object chem : values) {
                    ResourceLocation id = (ResourceLocation) chem.getClass().getMethod("getRegistryName").invoke(chem);
                    if (id == null || "mekanism:empty".equals(id.toString())) continue;

                    String transKey = (String) chem.getClass().getMethod("getTranslationKey").invoke(chem);
                    String fallbackName = id.getPath();

                    Map<String, String> names = new LinkedHashMap<>();
                    names.put("en_us", enMap.getOrDefault(transKey, fallbackName));
                    names.put("ja_jp", jaMap.getOrDefault(transKey, fallbackName));

                    Map<String, Object> entry = new LinkedHashMap<>();
                    entry.put("id", id.toString());
                    entry.put("modId", id.getNamespace());
                    entry.put("name", names.get("ja_jp"));
                    entry.put("names", names);
                    entry.put("kind", "gas");
                    list.add(entry);
                }
            }
        } catch (Exception ignored) {
        }
        return list;
    }
}