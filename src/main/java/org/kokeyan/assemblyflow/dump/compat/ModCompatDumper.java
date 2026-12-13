package org.kokeyan.assemblyflow.dump.compat;

import net.minecraft.core.Registry;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.crafting.Ingredient;
import net.minecraft.world.item.crafting.Recipe;
import net.minecraftforge.fluids.FluidStack;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.registries.ForgeRegistries;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class ModCompatDumper {

    public record ChemicalVisual(ResourceLocation texture, int tint) {}

    // =========================================================================
    // 1. Mekanism ガス・注入タイプ・顔料・スラリーのレジストリ取得
    // =========================================================================
    public static List<Object> dumpMekanismChemicals() {
        List<Object> list = new ArrayList<>();
        if (!ModList.get().isLoaded("mekanism")) {
            return list;
        }

        String[] getters = {"gasRegistry", "infuseTypeRegistry", "pigmentRegistry", "slurryRegistry"};
        try {
            Class<?> apiClass = Class.forName("mekanism.api.MekanismAPI");
            for (String getter : getters) {
                Method m = apiClass.getMethod(getter);
                Object reg = m.invoke(null);
                if (reg == null) continue;

                // IForgeRegistry#getValues() または Iterable として全要素を取得
                Iterable<?> entries;
                try {
                    entries = (Iterable<?>) reg.getClass().getMethod("getValues").invoke(reg);
                } catch (NoSuchMethodException e) {
                    entries = (Iterable<?>) reg;
                }

                for (Object chem : entries) {
                    ResourceLocation id = (ResourceLocation) chem.getClass().getMethod("getRegistryName").invoke(chem);
                    if (id == null || "mekanism:empty".equals(id.toString())) continue;

                    Object textComp = chem.getClass().getMethod("getTextComponent").invoke(chem);
                    String name = (String) textComp.getClass().getMethod("getString").invoke(textComp);

                    Map<String, Object> entry = new LinkedHashMap<>();
                    entry.put("id", id.toString());
                    entry.put("modId", id.getNamespace());
                    entry.put("name", name);
                    entry.put("kind", "gas");
                    list.add(entry);
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
        return list;
    }

    public static ChemicalVisual resolveMekanismChemicalVisual(ResourceLocation targetId) {
        if (!ModList.get().isLoaded("mekanism")) return null;
        try {
            Class<?> apiClass = Class.forName("mekanism.api.MekanismAPI");
            String[] getters = {"gasRegistry", "infuseTypeRegistry", "pigmentRegistry", "slurryRegistry"};
            for (String getter : getters) {
                Method m = apiClass.getMethod(getter);
                Object reg = m.invoke(null);
                if (reg == null) continue;

                Object chem = null;
                try {
                    // IForgeRegistry#getValue(ResourceLocation)
                    chem = reg.getClass().getMethod("getValue", ResourceLocation.class).invoke(reg, targetId);
                } catch (NoSuchMethodException e) {
                    // Vanilla Registry#get(ResourceLocation) フォールバック
                    chem = reg.getClass().getMethod("get", ResourceLocation.class).invoke(reg, targetId);
                }

                if (chem != null) {
                    ResourceLocation regName = (ResourceLocation) chem.getClass().getMethod("getRegistryName").invoke(chem);
                    if (regName != null && !"mekanism:empty".equals(regName.toString())) {
                        ResourceLocation icon = (ResourceLocation) chem.getClass().getMethod("getIcon").invoke(chem);
                        int tint = ((Number) chem.getClass().getMethod("getTint").invoke(chem)).intValue();
                        return new ChemicalVisual(icon, tint);
                    }
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
        return null;
    }

    // =========================================================================
    // 2. Mod固有レシピ（GTCEu / Create / Mekanism）の抽出ディスパッチャ
    // =========================================================================
    public static boolean tryPopulateModRecipe(
            Recipe<?> recipe,
            List<Object> inputs,
            List<Object> outputs,
            List<Object> properties
    ) {
        String className = recipe.getClass().getName();

        if (className.startsWith("com.gregtechceu.gtceu")) {
            return parseGtceuRecipe(recipe, inputs, outputs, properties);
        }
        if (className.startsWith("com.simibubi.create")) {
            return parseCreateRecipe(recipe, inputs, outputs, properties);
        }
        if (className.startsWith("mekanism.")) {
            return parseMekanismRecipe(recipe, inputs, outputs, properties);
        }
        return false;
    }

    // --- GTCEu Modern アダプタ（修正版） ---
    private static boolean parseGtceuRecipe(
            Recipe<?> recipe,
            List<Object> inputs,
            List<Object> outputs,
            List<Object> properties
    ) {
        try {
            Class<?> gtRecipeClass = recipe.getClass();
            Map<?, ?> inMap = (Map<?, ?>) gtRecipeClass.getField("inputs").get(recipe);
            Map<?, ?> outMap = (Map<?, ?>) gtRecipeClass.getField("outputs").get(recipe);
            int duration = gtRecipeClass.getField("duration").getInt(recipe);

            extractGtContents(inMap, inputs, false);
            extractGtContents(outMap, outputs, true);

            // 処理時間
            Map<String, Object> timeProp = new LinkedHashMap<>();
            timeProp.put("key", "時間");
            timeProp.put("value", String.format("%.2fs (%dt)", duration / 20.0, duration));
            timeProp.put("color", "#AAAAAA");
            properties.add(timeProp);

            // EUt（Number または EnergyStack の両方に対応）
            try {
                Method getInputEUt = gtRecipeClass.getMethod("getInputEUt");
                Object euObj = getInputEUt.invoke(recipe);
                long eut = 0;
                if (euObj instanceof Number num) {
                    eut = num.longValue();
                } else if (euObj != null) {
                    // EnergyStack#voltage() または getTotalEU()
                    try {
                        eut = ((Number) euObj.getClass().getMethod("voltage").invoke(euObj)).longValue();
                    } catch (NoSuchMethodException e) {
                        eut = ((Number) euObj.getClass().getMethod("getTotalEU").invoke(euObj)).longValue();
                    }
                }
                if (eut > 0) {
                    Map<String, Object> euProp = new LinkedHashMap<>();
                    euProp.put("key", "電力");
                    euProp.put("value", eut + " EU/t (" + getGtTierName(eut) + ")");
                    euProp.put("color", "#FF5555");
                    properties.add(euProp);
                }
            } catch (Exception ignored) {
            }

            // クリーンルーム等の条件
            try {
                List<?> conditions = (List<?>) gtRecipeClass.getField("conditions").get(recipe);
                for (Object cond : conditions) {
                    String condName = cond.getClass().getSimpleName().replace("Condition", "");
                    Map<String, Object> condProp = new LinkedHashMap<>();
                    condProp.put("key", "条件");
                    condProp.put("value", condName);
                    condProp.put("color", "#55FFFF");
                    properties.add(condProp);
                }
            } catch (Exception ignored) {
            }

            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static void extractGtContents(Map<?, ?> contentMap, List<Object> targetList, boolean isOutput) {
        if (contentMap == null) return;
        for (Map.Entry<?, ?> entry : contentMap.entrySet()) {
            Object cap = entry.getKey();
            String capName = cap.toString().toLowerCase();
            try {
                Field nameField = cap.getClass().getField("name");
                capName = String.valueOf(nameField.get(cap)).toLowerCase();
            } catch (Exception ignored) {
            }

            List<?> contentList = (List<?>) entry.getValue();
            for (Object content : contentList) {
                try {
                    Object inner = content.getClass().getField("content").get(content);
                    if (inner == null) continue;
                    int chance = content.getClass().getField("chance").getInt(content);
                    int maxChance = content.getClass().getField("maxChance").getInt(content);
                    double chanceRatio = maxChance > 0 ? (double) chance / maxChance : 1.0;

                    if (capName.contains("item")) {
                        Ingredient resolvedIng = resolveToVanillaIngredient(inner);
                        if (resolvedIng != null) {
                            ItemStack[] stacks = resolvedIng.getItems();
                            if (stacks.length > 0) {
                                ResourceLocation id = ForgeRegistries.ITEMS.getKey(stacks[0].getItem());
                                if (id != null) {
                                    int count = extractCountFromWrapper(inner, stacks[0].getCount());
                                    List<String> acceptedIds = new ArrayList<>();
                                    for (ItemStack s : stacks) {
                                        ResourceLocation itemKey = ForgeRegistries.ITEMS.getKey(s.getItem());
                                        if (itemKey != null && !acceptedIds.contains(itemKey.toString())) {
                                            acceptedIds.add(itemKey.toString());
                                        }
                                    }

                                    Map<String, Object> slot = new LinkedHashMap<>();
                                    slot.put("kind", "item");
                                    slot.put("id", id.toString());
                                    slot.put("acceptedIds", acceptedIds);
                                    slot.put("amount", Math.max(1, count));
                                    if (isOutput) slot.put("chance", chanceRatio);
                                    targetList.add(slot);
                                }
                            }
                        }
                    } else if (capName.contains("fluid")) {
                        FluidStack[] fluids = null;
                        try {
                            fluids = (FluidStack[]) inner.getClass().getMethod("getStacks").invoke(inner);
                        } catch (Exception ignored) {
                        }
                        if (fluids != null && fluids.length > 0) {
                            ResourceLocation id = ForgeRegistries.FLUIDS.getKey(fluids[0].getFluid());
                            if (id != null) {
                                Map<String, Object> slot = new LinkedHashMap<>();
                                slot.put("kind", "fluid");
                                slot.put("id", id.toString());
                                slot.put("amount", fluids[0].getAmount());
                                if (isOutput) slot.put("chance", chanceRatio);
                                targetList.add(slot);
                            }
                        }
                    }
                } catch (Exception ignored) {
                }
            }
        }
    }

    private static String getGtTierName(long eut) {
        if (eut <= 8) return "ULV";
        if (eut <= 32) return "LV";
        if (eut <= 128) return "MV";
        if (eut <= 512) return "HV";
        if (eut <= 2048) return "EV";
        if (eut <= 8192) return "IV";
        if (eut <= 32768) return "LuV";
        if (eut <= 131072) return "ZPM";
        if (eut <= 524288) return "UV";
        return "UHV+";
    }

    private static Ingredient resolveToVanillaIngredient(Object obj) {
        if (obj instanceof Ingredient ing) return ing;
        Class<?> c = obj.getClass();
        while (c != null && c != Object.class) {
            for (Field f : c.getDeclaredFields()) {
                if (Ingredient.class.isAssignableFrom(f.getType())) {
                    try {
                        f.setAccessible(true);
                        Object val = f.get(obj);
                        if (val instanceof Ingredient ing) return ing;
                    } catch (Exception ignored) {
                    }
                }
            }
            c = c.getSuperclass();
        }
        return null;
    }

    private static int extractCountFromWrapper(Object obj, int fallback) {
        Class<?> c = obj.getClass();
        while (c != null && c != Object.class) {
            for (Field f : c.getDeclaredFields()) {
                if (f.getType() == int.class && (f.getName().equals("count") || f.getName().equals("amount"))) {
                    try {
                        f.setAccessible(true);
                        return f.getInt(obj);
                    } catch (Exception ignored) {
                    }
                }
            }
            c = c.getSuperclass();
        }
        return fallback;
    }

    // --- Create アダプタ ---
    private static boolean parseCreateRecipe(
            Recipe<?> recipe,
            List<Object> inputs,
            List<Object> outputs,
            List<Object> properties
    ) {
        try {
            Class<?> clazz = recipe.getClass();
            // ProcessingRecipe 系の判定
            Method getRollableResults = clazz.getMethod("getRollableResults");
            List<?> results = (List<?>) getRollableResults.invoke(recipe);

            // アイテム入力（バニラIngredient）
            for (var ing : recipe.getIngredients()) {
                if (ing.isEmpty()) continue;
                ItemStack[] matching = ing.getItems();
                if (matching.length > 0) {
                    ResourceLocation id = ForgeRegistries.ITEMS.getKey(matching[0].getItem());
                    if (id != null) {
                        Map<String, Object> slot = new LinkedHashMap<>();
                        slot.put("kind", "item");
                        slot.put("id", id.toString());
                        slot.put("amount", matching[0].getCount());
                        inputs.add(slot);
                    }
                }
            }

            // 流体入力
            try {
                List<?> fluidInputs = (List<?>) clazz.getMethod("getFluidIngredients").invoke(recipe);
                for (Object fIng : fluidInputs) {
                    List<?> matchingFluids = (List<?>) fIng.getClass().getMethod("getMatchingFluidStacks").invoke(fIng);
                    if (!matchingFluids.isEmpty()) {
                        FluidStack fs = (FluidStack) matchingFluids.get(0);
                        ResourceLocation id = ForgeRegistries.FLUIDS.getKey(fs.getFluid());
                        if (id != null) {
                            Map<String, Object> slot = new LinkedHashMap<>();
                            slot.put("kind", "fluid");
                            slot.put("id", id.toString());
                            slot.put("amount", fs.getAmount());
                            inputs.add(slot);
                        }
                    }
                }
            } catch (Exception ignored) {
            }

            // アイテム出力（確率付き ProcessingOutput）
            for (Object res : results) {
                ItemStack stack = (ItemStack) res.getClass().getMethod("getStack").invoke(res);
                float chance = (float) res.getClass().getMethod("getChance").invoke(res);
                ResourceLocation id = ForgeRegistries.ITEMS.getKey(stack.getItem());
                if (id != null && !stack.isEmpty()) {
                    Map<String, Object> slot = new LinkedHashMap<>();
                    slot.put("kind", "item");
                    slot.put("id", id.toString());
                    slot.put("amount", stack.getCount());
                    slot.put("chance", (double) chance);
                    outputs.add(slot);
                }
            }

            // 流体出力
            try {
                List<?> fluidOutputs = (List<?>) clazz.getMethod("getFluidResults").invoke(recipe);
                for (Object obj : fluidOutputs) {
                    FluidStack fs = (FluidStack) obj;
                    ResourceLocation id = ForgeRegistries.FLUIDS.getKey(fs.getFluid());
                    if (id != null && !fs.isEmpty()) {
                        Map<String, Object> slot = new LinkedHashMap<>();
                        slot.put("kind", "fluid");
                        slot.put("id", id.toString());
                        slot.put("amount", fs.getAmount());
                        slot.put("chance", 1.0);
                        outputs.add(slot);
                    }
                }
            } catch (Exception ignored) {
            }

            // 加熱条件（HeatCondition）
            try {
                Object heat = clazz.getMethod("getRequiredHeat").invoke(recipe);
                if (heat != null && !"NONE".equals(heat.toString())) {
                    Map<String, Object> heatProp = new LinkedHashMap<>();
                    heatProp.put("key", "加熱");
                    heatProp.put("value", heat.toString());
                    heatProp.put("color", "#FFAA00");
                    properties.add(heatProp);
                }
            } catch (Exception ignored) {
            }

            return true;
        } catch (Exception e) {
            return false;
        }
    }

    // --- Mekanism アダプタ ---
// --- Mekanism アダプタ（修正版：getOutputDefinition & 全Inputゲッター対応） ---
    private static boolean parseMekanismRecipe(
            Recipe<?> recipe,
            List<Object> inputs,
            List<Object> outputs,
            List<Object> properties
    ) {
        try {
            Class<?> clazz = recipe.getClass();
            for (Method m : clazz.getMethods()) {
                if (m.getParameterCount() != 0) continue;
                String name = m.getName();
                if (!name.startsWith("get")) continue;
                if (name.equals("getClass") || name.equals("getId") || name.equals("getType")
                        || name.equals("getSerializer") || name.equals("getGroup")
                        || name.equals("getIngredients") || name.equals("getToastSymbol")) {
                    continue;
                }

                Object val;
                try {
                    val = m.invoke(recipe);
                } catch (Exception e) {
                    continue;
                }
                if (val == null) continue;

                // 出力側（getOutputDefinition / getFirstOutput / getSecondOutput 等）
                if (name.contains("Output")) {
                    parseMekanismAnyValue(val, outputs, true);
                }
                // 入力側（getInput / getItemInput / getChemicalInput / getMainInput / getExtraInput / getFluidInput 等）
                else if (name.contains("Input")) {
                    parseMekanismAnyValue(val, inputs, false);
                }
            }

            return !inputs.isEmpty() || !outputs.isEmpty();
        } catch (Exception e) {
            return false;
        }
    }

    private static void extractMekanismChemicalObj(Object obj, List<Object> target) {
        try {
            // ChemicalStack の場合
            if (obj.getClass().getName().contains("Stack") && !obj.getClass().getName().contains("Ingredient")) {
                Object type = obj.getClass().getMethod("getType").invoke(obj);
                long amount = ((Number) obj.getClass().getMethod("getAmount").invoke(obj)).longValue();
                ResourceLocation id = (ResourceLocation) type.getClass().getMethod("getRegistryName").invoke(type);
                if (id != null && !"mekanism:empty".equals(id.toString())) {
                    Map<String, Object> slot = new LinkedHashMap<>();
                    slot.put("kind", "gas");
                    slot.put("id", id.toString());
                    slot.put("amount", amount);
                    target.add(slot);
                }
                return;
            }
            // ChemicalStackIngredient の場合（getRepresentations）
            List<?> reps = (List<?>) obj.getClass().getMethod("getRepresentations").invoke(obj);
            if (!reps.isEmpty()) {
                extractMekanismChemicalObj(reps.get(0), target);
            }
        } catch (Exception ignored) {
        }
    }

    private static void extractMekanismItemIngredient(Object obj, List<Object> target) {
        try {
            List<?> reps = (List<?>) obj.getClass().getMethod("getRepresentations").invoke(obj);
            if (!reps.isEmpty() && reps.get(0) instanceof ItemStack stack) {
                ResourceLocation id = ForgeRegistries.ITEMS.getKey(stack.getItem());
                if (id != null) {
                    Map<String, Object> slot = new LinkedHashMap<>();
                    slot.put("kind", "item");
                    slot.put("id", id.toString());
                    slot.put("amount", stack.getCount());
                    target.add(slot);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static void extractMekanismItemOutput(Object obj, List<Object> target) {
        try {
            if (obj instanceof ItemStack stack && !stack.isEmpty()) {
                ResourceLocation id = ForgeRegistries.ITEMS.getKey(stack.getItem());
                if (id != null) {
                    Map<String, Object> slot = new LinkedHashMap<>();
                    slot.put("kind", "item");
                    slot.put("id", id.toString());
                    slot.put("amount", stack.getCount());
                    slot.put("chance", 1.0);
                    target.add(slot);
                }
            } else if (obj instanceof List<?> list) {
                for (Object item : list) extractMekanismItemOutput(item, target);
            }
        } catch (Exception ignored) {
        }
    }

    private static void extractMekanismFluidObj(Object obj, List<Object> target) {
        try {
            if (obj instanceof FluidStack fs && !fs.isEmpty()) {
                ResourceLocation id = ForgeRegistries.FLUIDS.getKey(fs.getFluid());
                if (id != null) {
                    Map<String, Object> slot = new LinkedHashMap<>();
                    slot.put("kind", "fluid");
                    slot.put("id", id.toString());
                    slot.put("amount", fs.getAmount());
                    target.add(slot);
                }
            } else {
                List<?> reps = (List<?>) obj.getClass().getMethod("getRepresentations").invoke(obj);
                if (!reps.isEmpty()) extractMekanismFluidObj(reps.get(0), target);
            }
        } catch (Exception ignored) {
        }
    }

    private static void parseMekanismAnyValue(Object val, List<Object> target, boolean isOutput) {
        if (val == null) return;
        String clsName = val.getClass().getName();

        // リスト（getOutputDefinition() が返す List<ItemStack> や List<GasStack> 等）
        if (val instanceof List<?> list) {
            if (!list.isEmpty()) {
                // getOutputDefinition は候補リストを返すため先頭要素を採用（複数出力レコードは別扱い）
                Object first = list.get(0);
                if (first != null && first.getClass().getSimpleName().contains("ChanceOutput")) {
                    for (Object entry : list) parseMekanismAnyValue(entry, target, isOutput);
                } else {
                    parseMekanismAnyValue(first, target, isOutput);
                }
            }
            return;
        }

        // ItemStack
        if (val instanceof ItemStack stack && !stack.isEmpty()) {
            ResourceLocation id = ForgeRegistries.ITEMS.getKey(stack.getItem());
            if (id != null) {
                Map<String, Object> slot = new LinkedHashMap<>();
                slot.put("kind", "item");
                slot.put("id", id.toString());
                slot.put("amount", stack.getCount());
                if (isOutput) slot.put("chance", 1.0);
                target.add(slot);
            }
            return;
        }

        // FluidStack
        if (val instanceof FluidStack fs && !fs.isEmpty()) {
            ResourceLocation id = ForgeRegistries.FLUIDS.getKey(fs.getFluid());
            if (id != null) {
                Map<String, Object> slot = new LinkedHashMap<>();
                slot.put("kind", "fluid");
                slot.put("id", id.toString());
                slot.put("amount", fs.getAmount());
                if (isOutput) slot.put("chance", 1.0);
                target.add(slot);
            }
            return;
        }

        // Mekanism ChemicalStack (GasStack, InfusionStack, PigmentStack, SlurryStack)
        if (clsName.startsWith("mekanism.api.chemical.") && clsName.endsWith("Stack")) {
            try {
                Object type = val.getClass().getMethod("getType").invoke(val);
                long amount = ((Number) val.getClass().getMethod("getAmount").invoke(val)).longValue();
                ResourceLocation id = (ResourceLocation) type.getClass().getMethod("getRegistryName").invoke(type);
                if (id != null && !"mekanism:empty".equals(id.toString()) && amount > 0) {
                    Map<String, Object> slot = new LinkedHashMap<>();
                    slot.put("kind", "gas");
                    slot.put("id", id.toString());
                    slot.put("amount", amount);
                    if (isOutput) slot.put("chance", 1.0);
                    target.add(slot);
                }
            } catch (Exception ignored) {
            }
            return;
        }

        // Mekanism InputIngredient (ItemStackIngredient, FluidStackIngredient, ChemicalStackIngredient)
        try {
            Method getReps = val.getClass().getMethod("getRepresentations");
            List<?> reps = (List<?>) getReps.invoke(val);
            if (!reps.isEmpty()) {
                parseMekanismAnyValue(reps.get(0), target, isOutput);
            }
        } catch (Exception ignored) {
        }
    }

    public static String resolveLocalizedName(String transKey, ItemStack stack, Map<String, String> langMap, String fallback) {
        String raw = langMap.get(transKey);
        if (raw != null && !raw.contains("%s")) {
            return raw;
        }
        // GTCEu などの複合翻訳（"%s鉱石" 等）は、NBTやIDから素材名を補完して展開
        if (raw != null && raw.contains("%s") && stack.hasTag() && stack.getTag().contains("Material")) {
            String mat = stack.getTag().getString("Material");
            String matKey = "material.gtceu." + mat;
            String matName = langMap.getOrDefault(matKey, mat);
            return raw.replace("%s", matName);
        }
        // IDから素材名を推測して "%s" を置換（例: gtceu:copper_ore -> material.gtceu.copper）
        if (raw != null && raw.contains("%s")) {
            ResourceLocation itemId = ForgeRegistries.ITEMS.getKey(stack.getItem());
            if (itemId != null) {
                String path = itemId.getPath();
                String matGuess = path.replaceAll("^(raw_|crushed_|purified_|refined_|impure_|pure_)", "")
                        .replaceAll("(_ore|_ingot|_dust|_plate|_nugget|_block|_gem|_rod|_wire|_gear)$", "");
                String matKey = "material." + itemId.getNamespace() + "." + matGuess;
                String matName = langMap.get(matKey);
                if (matName != null) {
                    return raw.replace("%s", matName);
                }
            }
        }
        return fallback;
    }
}