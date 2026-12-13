export type ResourceKind = "item" | "fluid" | "gas";

export interface RegistryEntry {
  id: string;
  modId: string;
  name: string;
  names?: {
    ja_jp?: string;
    en_us?: string;
  };
  kind: ResourceKind;
  tags?: string[];
  isCustom?: boolean;
  customTextureDataUrl?: string;
}

export interface TagEntry {
  id: string;
  modId: string;
  kind: "item" | "fluid";
  memberIds: string[];
  isCustom?: boolean;
}

export interface RecipeTypeEntry {
  id: string;
  modId: string;
  name: string;
  shape?: "shaped" | "shapeless" | "machine";
  gridWidth?: number;
  gridHeight?: number;
  itemInputs?: number;
  fluidInputs?: number;
  gasInputs?: number;
  itemOutputs?: number;
  fluidOutputs?: number;
  gasOutputs?: number;
  defaultProperties?: string[];
  isCustom?: boolean;
  customTextureDataUrl?: string;
}

export interface RecipeSlot {
  kind: ResourceKind;
  id: string;
  acceptedIds?: string[];
  amount: number;
  chance?: number;
}

export interface RecipeProperty {
  key: string;
  value: string;
  color?: string;
}

export interface RecipeData {
  recipeId: string;
  type: string;
  shape?: "shaped" | "shapeless" | "machine";
  gridWidth?: number;
  gridHeight?: number;
  inputs: RecipeSlot[];
  outputs: RecipeSlot[];
  properties: RecipeProperty[];
}

export interface CustomElementsStore {
  items: RegistryEntry[];
  fluids: RegistryEntry[];
  gases: RegistryEntry[];
  tags: TagEntry[];
  recipeTypes: RecipeTypeEntry[];
  recentColors?: string[];
}

export interface ProjectCache {
  registries: {
    items: RegistryEntry[];
    fluids: RegistryEntry[];
    gases: RegistryEntry[];
    tags?: TagEntry[];
  };
  recipeTypes: RecipeTypeEntry[];
  recipes: RecipeData[];
}

export interface FlowTabInfo {
  id: string;
  name: string;
}

export interface SavedCanvasNode {
  id: string;
  nodeType?: "recipeNode" | "groupNode" | "memoNode" | "imageNode";
  position: { x: number; y: number };
  width?: number;
  height?: number;
  recipe?: RecipeData;
  title?: string;
  text?: string;
  color?: string;
  imageDataUrl?: string;
}

export interface SavedFlowDocument {
  id: string;
  name: string;
  nodes: SavedCanvasNode[];
  edges: Array<{
    id: string;
    source: string;
    sourceHandle?: string | null;
    target: string;
    targetHandle?: string | null;
    bendOffset?: number;
  }>;
}

export interface KeybindConfig {
  recipeLookup: string;   // デフォルト: "KeyR" (R)
  usesLookup: string;     // デフォルト: "KeyU" (U)
  saveFlow: string;       // デフォルト: "Ctrl+KeyS"
  undo: string;           // デフォルト: "Ctrl+KeyZ"
  redo: string;           // デフォルト: "Ctrl+KeyY"
  autoConnect: string;    // デフォルト: "Ctrl+KeyL"
  canvasSearch: string;   // デフォルト: "Ctrl+KeyF"
  autoLayout: string;     // デフォルト: "Alt+KeyL"
  addGroup: string;       // デフォルト: "Alt+KeyG"
  addMemo: string;        // デフォルト: "Alt+KeyM"
}

export const DEFAULT_KEYBINDS: KeybindConfig = {
  recipeLookup: "KeyR",
  usesLookup: "KeyU",
  saveFlow: "Ctrl+KeyS",
  undo: "Ctrl+KeyZ",
  redo: "Ctrl+KeyY",
  autoConnect: "Ctrl+KeyL",
  canvasSearch: "Ctrl+KeyF",
  autoLayout: "Alt+KeyL",
  addGroup: "Alt+KeyG",
  addMemo: "Alt+KeyM",
};