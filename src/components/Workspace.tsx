import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  Connection,
  Edge,
  Node,
  BackgroundVariant,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Search,
  Trash2,
  X,
  ArrowLeft,
  Save,
  Copy,
  Unlink,
  FilePlus2,
  Link2,
  RefreshCw,
  Pencil,
  Undo2,
  Redo2,
  LayoutGrid,
  SquareDashed,
  StickyNote,
  Image as ImageIcon,
  Download,
  Keyboard,
} from "lucide-react";
import {
  CustomElementsStore,
  FlowTabInfo,
  KeybindConfig,
  ProjectCache,
  RecipeData,
  RecipeSlot,
  RecipeTypeEntry,
  RegistryEntry,
  ResourceKind,
  SavedCanvasNode,
  SavedFlowDocument,
  TagEntry,
} from "../types";
import { RecipeNode, RecipeNodeData } from "./RecipeNode";
import { GroupFrameNode, GroupFrameNodeData } from "./GroupFrameNode";
import { MemoNoteNode, MemoNoteNodeData } from "./MemoNoteNode";
import { ImageOverlayNode, ImageOverlayNodeData } from "./ImageOverlayNode";
import { DeletableEdge } from "./DeletableEdge";
import { ResourceIcon } from "./ResourceIcon";
import { KeybindModal } from "./KeybindModal";
import { createTranslator, getEntryDisplayName, LanguageCode } from "../i18n";
import { useUndoRedo } from "../hooks/useUndoRedo";
import { computeAutoLayout } from "../utils/autoLayout";
import { loadKeybinds, matchesKeybind, saveKeybinds } from "../utils/keybinds";
import { exportFlowToPng } from "../utils/exportPng";

interface ProjectConfig {
  projectName: string;
  projectId: string;
  mcVersion: string;
  modLoader: string;
}

interface WorkspaceProps {
  project: ProjectConfig;
  language: LanguageCode;
  toastMessage: string | null;
  onDismissToast: () => void;
  onBackToWelcome: () => void;
}

const nodeTypes = {
  recipeNode: RecipeNode,
  groupNode: GroupFrameNode,
  memoNode: MemoNoteNode,
  imageNode: ImageOverlayNode,
};

const edgeTypes = {
  deletable: DeletableEdge,
};

const PRESET_COLORS = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#10b981",
  "#06b6d4",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#dfe1e5",
];

function sortModEntries<T>(
  entries: Array<[string, T[]]>,
  projectModId: string
): Array<[string, T[]]> {
  const customMods: Array<[string, T[]]> = [];
  let mcEntry: [string, T[]] | null = null;
  const otherMods: Array<[string, T[]]> = [];

  for (const entry of entries) {
    const [modId] = entry;
    if (modId === projectModId || modId === "custom") {
      customMods.push(entry);
    } else if (modId === "minecraft") {
      mcEntry = entry;
    } else {
      otherMods.push(entry);
    }
  }

  return [...customMods, ...(mcEntry ? [mcEntry] : []), ...otherMods];
}

function WorkspaceInner({
  project,
  language,
  toastMessage,
  onDismissToast,
  onBackToWelcome,
}: WorkspaceProps) {
  const { screenToFlowPosition, setCenter, getNodes } = useReactFlow();
  const t = useMemo(() => createTranslator(language), [language]);
  const { pushSnapshot, undo, redo, clearHistory } = useUndoRedo(40);

  // ショートカットキー設定
  const [keybinds, setKeybinds] = useState<KeybindConfig>(() => loadKeybinds());
  const [keybindModalOpen, setKeybindModalOpen] = useState(false);
  const [gridStep, setGridStep] = useState<number>(16);

  // 読み込み／再同期進捗
  const [loadingProgress, setLoadingProgress] = useState<{
    title: string;
    stepIndex: number;
    totalSteps: number;
    label: string;
    isResync?: boolean;
  } | null>(null);
  const cancelSyncRef = useRef<boolean>(false);

  // キャッシュ ＆ 永続カスタム要素
  const [cache, setCache] = useState<ProjectCache>({
    registries: { items: [], fluids: [], gases: [], tags: [] },
    recipeTypes: [],
    recipes: [],
  });
  const [recentColors, setRecentColors] = useState<string[]>([
    "#ef4444",
    "#f59e0b",
    "#10b981",
    "#3b82f6",
    "#a855f7",
  ]);

  // 工程タブ管理
  const [flowTabs, setFlowTabs] = useState<FlowTabInfo[]>([]);
  const [activeFlowId, setActiveFlowId] = useState<string>("main_line");
  const [activeFlowName, setActiveFlowName] = useState<string>(t("ws.default_flow_name"));
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState<string>("");
  const isInitialLoadRef = useRef<boolean>(true);

  // 左サイドバー（デバウンス検索対応）
  const [leftTab, setLeftTab] = useState<"items" | "tags" | "recipeTypes">("items");
  const [itemSearchInput, setItemSearchInput] = useState("");
  const [tagSearchInput, setTagSearchInput] = useState("");
  const [typeSearchInput, setTypeSearchInput] = useState("");
  const [debouncedItemSearch, setDebouncedItemSearch] = useState("");
  const [debouncedTagSearch, setDebouncedTagSearch] = useState("");
  const [debouncedTypeSearch, setDebouncedTypeSearch] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedItemSearch(itemSearchInput);
      setDebouncedTagSearch(tagSearchInput);
      setDebouncedTypeSearch(typeSearchInput);
    }, 120);
    return () => clearTimeout(timer);
  }, [itemSearchInput, tagSearchInput, typeSearchInput]);

  const [expandedMods, setExpandedMods] = useState<Record<string, boolean>>({
    minecraft: true,
    [project.projectId]: true,
  });

  // キャンバス内検索
  const [canvasSearchOpen, setCanvasSearchOpen] = useState(false);
  const [canvasSearchQuery, setCanvasSearchQuery] = useState("");
  const [canvasSearchIndex, setCanvasSearchIndex] = useState(0);

  // カスタム作成・編集モーダル
  const [customModal, setCustomModal] = useState<{
    type: "item" | "tag" | "recipeType";
    editTargetId: string | null;
  } | null>(null);
  const [customId, setCustomId] = useState(`${project.projectId}:new_entry`);
  const [customName, setCustomName] = useState("New Entry");
  const [customKind, setCustomKind] = useState<ResourceKind>("item");
  const [customTextureUrl, setCustomTextureUrl] = useState<string | undefined>(undefined);
  const [customTagMembers, setCustomTagMembers] = useState("minecraft:iron_ingot");
  const [rtItemIn, setRtItemIn] = useState(1);
  const [rtFluidIn, setRtFluidIn] = useState(0);
  const [rtGasIn, setRtGasIn] = useState(0);
  const [rtItemOut, setRtItemOut] = useState(1);
  const [rtFluidOut, setRtFluidOut] = useState(0);
  const [rtDefaultProps, setRtDefaultProps] = useState("電力, 時間");

  // 右サイドバー幅リサイズ
  const [inspectorWidth, setInspectorWidth] = useState<number>(324);

  // フロー図ノード＆エッジ
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const clipboardRef = useRef<{ nodes: Node[]; edges: Edge[] } | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // 右クリックコンテキストメニュー
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    nodeId: string;
  } | null>(null);

  // ホバー対象は Ref で保持
  const hoveredTargetRef = useRef<{
    kind: ResourceKind;
    id: string;
    nodeId?: string;
    slotIndex?: number;
    side?: "input" | "output";
  } | null>(null);

  const [ruModal, setRuModal] = useState<{
    mode: "R" | "U";
    forceNewPlace: boolean;
    targetId: string;
    targetKind: ResourceKind;
    anchorNodeId?: string;
    anchorSlotIndex?: number;
    matches: RecipeData[];
  } | null>(null);

  const allResources = useMemo(() => {
    return [
      ...(cache.registries.items || []),
      ...(cache.registries.fluids || []),
      ...(cache.registries.gases || []),
    ];
  }, [cache]);

  const registryMap = useMemo(() => {
    const map = new Map<string, RegistryEntry>();
    allResources.forEach((r) => map.set(r.id, r));
    return map;
  }, [allResources]);

  const tagMap = useMemo(() => {
    const map = new Map<string, TagEntry>();
    (cache.registries.tags || []).forEach((tg) => map.set(tg.id, tg));
    return map;
  }, [cache]);

  const persistCustomElements = useCallback(
    async (nextCache: ProjectCache, nextColors: string[]) => {
      const store: CustomElementsStore = {
        items: nextCache.registries.items.filter((x) => x.isCustom),
        fluids: nextCache.registries.fluids.filter((x) => x.isCustom),
        gases: nextCache.registries.gases.filter((x) => x.isCustom),
        tags: (nextCache.registries.tags || []).filter((x) => x.isCustom),
        recipeTypes: nextCache.recipeTypes.filter((x) => x.isCustom),
        recentColors: nextColors,
      };
      try {
        await invoke("save_custom_elements", {
          projectId: project.projectId,
          content: JSON.stringify(store, null, 2),
        });
      } catch (e) {
        console.error("Failed to save custom elements:", e);
      }
    },
    [project.projectId]
  );

  useEffect(() => {
    cancelSyncRef.current = false;
    const init = async () => {
      try {
        setLoadingProgress({
          title: t("progress.opening_title"),
          stepIndex: 1,
          totalSteps: 3,
          label: t("progress.open.cache"),
        });
        await new Promise((r) => setTimeout(r, 25));
        if (cancelSyncRef.current) return;

        const [data, customStore] = await Promise.all([
          invoke<ProjectCache>("load_project_cache", { projectId: project.projectId }),
          invoke<CustomElementsStore>("load_custom_elements", { projectId: project.projectId }),
        ]);
        if (cancelSyncRef.current) return;

        setLoadingProgress({
          title: t("progress.opening_title"),
          stepIndex: 2,
          totalSteps: 3,
          label: t("progress.open.index"),
        });

        const mergedCache: ProjectCache = {
          registries: {
            items: [...(customStore.items || []), ...(data.registries.items || [])],
            fluids: [...(customStore.fluids || []), ...(data.registries.fluids || [])],
            gases: [...(customStore.gases || []), ...(data.registries.gases || [])],
            tags: [...(customStore.tags || []), ...(data.registries.tags || [])],
          },
          recipeTypes: [...(customStore.recipeTypes || []), ...(data.recipeTypes || [])],
          recipes: data.recipes || [],
        };
        setCache(mergedCache);
        if (customStore.recentColors && customStore.recentColors.length > 0) {
          setRecentColors(customStore.recentColors);
        }

        setLoadingProgress({
          title: t("progress.opening_title"),
          stepIndex: 3,
          totalSteps: 3,
          label: t("progress.open.flows"),
        });

        const existingFlows = await invoke<FlowTabInfo[]>("list_flows", {
          projectId: project.projectId,
        });
        if (cancelSyncRef.current) return;

        if (existingFlows.length > 0) {
          setFlowTabs(existingFlows);
          await switchFlowTab(existingFlows[0].id, existingFlows[0].name);
        } else {
          const defaultName = t("ws.default_flow_name");
          const defaultTab: FlowTabInfo = { id: "main_line", name: defaultName };
          setFlowTabs([defaultTab]);
          setActiveFlowId(defaultTab.id);
          setActiveFlowName(defaultTab.name);
          const emptyDoc: SavedFlowDocument = {
            id: defaultTab.id,
            name: defaultTab.name,
            nodes: [],
            edges: [],
          };
          await invoke("save_flow", {
            projectId: project.projectId,
            flowId: defaultTab.id,
            content: JSON.stringify(emptyDoc, null, 2),
          });
          isInitialLoadRef.current = false;
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingProgress(null);
      }
    };
    init();
  }, [project.projectId]);

  const handleResyncFromBridge = async () => {
    cancelSyncRef.current = false;
    const steps = [
      { key: "status", label: t("progress.step.connect") },
      { key: "registries", label: t("progress.step.registries") },
      { key: "recipe_types", label: t("progress.step.recipe_types") },
      { key: "recipes", label: t("progress.step.recipes") },
    ];

    try {
      for (let i = 0; i < steps.length; i++) {
        if (cancelSyncRef.current) {
          setLoadingProgress(null);
          return;
        }
        setLoadingProgress({
          title: t("progress.syncing_title"),
          stepIndex: i + 1,
          totalSteps: steps.length,
          label: steps[i].label,
          isResync: true,
        });
        await invoke("sync_bridge_step", {
          projectId: project.projectId,
          step: steps[i].key,
        });
      }

      const [reloaded, customStore] = await Promise.all([
        invoke<ProjectCache>("load_project_cache", { projectId: project.projectId }),
        invoke<CustomElementsStore>("load_custom_elements", { projectId: project.projectId }),
      ]);

      setCache({
        registries: {
          items: [...(customStore.items || []), ...(reloaded.registries.items || [])],
          fluids: [...(customStore.fluids || []), ...(reloaded.registries.fluids || [])],
          gases: [...(customStore.gases || []), ...(reloaded.registries.gases || [])],
          tags: [...(customStore.tags || []), ...(reloaded.registries.tags || [])],
        },
        recipeTypes: [...(customStore.recipeTypes || []), ...(reloaded.recipeTypes || [])],
        recipes: reloaded.recipes || [],
      });

      setSaveFeedback(t("ws.resync_done"));
      setTimeout(() => setSaveFeedback(null), 2200);
    } catch (err) {
      alert(String(err));
    } finally {
      setLoadingProgress(null);
    }
  };

  const switchFlowTab = async (targetId: string, targetName: string) => {
    isInitialLoadRef.current = true;
    clearHistory();
    try {
      const raw = await invoke<string>("load_flow", {
        projectId: project.projectId,
        flowId: targetId,
      });
      const doc: SavedFlowDocument = JSON.parse(raw);

      const loadedNodes: Node[] = (doc.nodes || []).map((sn) => {
        const nType = sn.nodeType || "recipeNode";
        if (nType === "groupNode") {
          return {
            id: sn.id,
            type: "groupNode",
            position: sn.position,
            style: { width: sn.width || 480, height: sn.height || 320 },
            zIndex: -10,
            data: { title: sn.title || "グループ枠", color: sn.color || "#3b82f6" },
          };
        }
        if (nType === "memoNode") {
          return {
            id: sn.id,
            type: "memoNode",
            position: sn.position,
            style: { width: sn.width || 220, height: sn.height || 140 },
            data: { text: sn.text || "", color: sn.color || "#fef08a" },
          };
        }
        if (nType === "imageNode") {
          return {
            id: sn.id,
            type: "imageNode",
            position: sn.position,
            style: { width: sn.width || 240, height: sn.height || 240 },
            data: { imageDataUrl: sn.imageDataUrl || "", title: sn.title || "" },
          };
        }
        return {
          id: sn.id,
          type: "recipeNode",
          position: sn.position,
          data: {
            recipe: sn.recipe!,
            invalidInputIndices: [],
            registryMap: new Map(),
            tagMap: new Map(),
            language,
            onHoverSlot: () => {},
            onDropToSlot: () => {},
            onChangeSlotAmount: () => {},
          },
        };
      });

      const loadedEdges: Edge[] = (doc.edges || []).map((se) => ({
        id: se.id,
        source: se.source,
        sourceHandle: se.sourceHandle ?? undefined,
        target: se.target,
        targetHandle: se.targetHandle ?? undefined,
        type: "deletable",
        data: { bendOffset: se.bendOffset ?? 0 },
      }));

      setNodes(loadedNodes);
      setEdges(loadedEdges);
      setActiveFlowId(doc.id);
      setActiveFlowName(doc.name || targetName);
      setSelectedNodeId(null);
      setIsDirty(false);
    } catch (e) {
      console.error("Failed to load flow:", e);
      setNodes([]);
      setEdges([]);
      setActiveFlowId(targetId);
      setActiveFlowName(targetName);
      setIsDirty(false);
    } finally {
      setTimeout(() => {
        isInitialLoadRef.current = false;
      }, 50);
    }
  };

  const handleSaveCurrentFlow = useCallback(
    async (overrideName?: string) => {
      const nameToSave = overrideName ?? activeFlowName;
      const serializedNodes: SavedCanvasNode[] = nodes.map((n) => {
        const w = typeof n.style?.width === "number" ? n.style.width : n.measured?.width;
        const h = typeof n.style?.height === "number" ? n.style.height : n.measured?.height;

        if (n.type === "groupNode") {
          const d = n.data as GroupFrameNodeData;
          return {
            id: n.id,
            nodeType: "groupNode",
            position: n.position,
            width: w,
            height: h,
            title: d.title,
            color: d.color,
          };
        }
        if (n.type === "memoNode") {
          const d = n.data as MemoNoteNodeData;
          return {
            id: n.id,
            nodeType: "memoNode",
            position: n.position,
            width: w,
            height: h,
            text: d.text,
            color: d.color,
          };
        }
        if (n.type === "imageNode") {
          const d = n.data as ImageOverlayNodeData;
          return {
            id: n.id,
            nodeType: "imageNode",
            position: n.position,
            width: w,
            height: h,
            imageDataUrl: d.imageDataUrl,
            title: d.title,
          };
        }
        return {
          id: n.id,
          nodeType: "recipeNode",
          position: n.position,
          recipe: (n.data as RecipeNodeData).recipe,
        };
      });

      const doc: SavedFlowDocument = {
        id: activeFlowId,
        name: nameToSave,
        nodes: serializedNodes,
        edges: edges.map((e) => ({
          id: e.id,
          source: e.source,
          sourceHandle: e.sourceHandle,
          target: e.target,
          targetHandle: e.targetHandle,
          bendOffset: typeof e.data?.bendOffset === "number" ? e.data.bendOffset : 0,
        })),
      };

      try {
        await invoke("save_flow", {
          projectId: project.projectId,
          flowId: activeFlowId,
          content: JSON.stringify(doc, null, 2),
        });
        setIsDirty(false);
        setSaveFeedback(t("common.saved"));
        setTimeout(() => setSaveFeedback(null), 1800);
      } catch (e) {
        console.error("Save failed:", e);
      }
    },
    [activeFlowId, activeFlowName, nodes, edges, project.projectId, t]
  );

  const handleCreateNewFlowTab = async () => {
    if (isDirty) await handleSaveCurrentFlow();
    const newId = `line_${Date.now()}`;
    const newName = t("ws.new_flow_name", { num: flowTabs.length + 1 });
    const newTab: FlowTabInfo = { id: newId, name: newName };

    const emptyDoc: SavedFlowDocument = {
      id: newId,
      name: newName,
      nodes: [],
      edges: [],
    };
    await invoke("save_flow", {
      projectId: project.projectId,
      flowId: newId,
      content: JSON.stringify(emptyDoc, null, 2),
    });

    setFlowTabs((prev) => [...prev, newTab]);
    await switchFlowTab(newId, newName);
  };

  const handleDeleteFlowTab = async (e: React.MouseEvent, tabId: string) => {
    e.stopPropagation();
    if (flowTabs.length <= 1) return;
    await invoke("delete_flow", {
      projectId: project.projectId,
      flowId: tabId,
    });
    const remaining = flowTabs.filter((t) => t.id !== tabId);
    setFlowTabs(remaining);
    if (activeFlowId === tabId) {
      await switchFlowTab(remaining[0].id, remaining[0].name);
    }
  };

  const wrappedOnNodesChange = useCallback(
    (changes: any) => {
      onNodesChange(changes);
      if (!isInitialLoadRef.current) setIsDirty(true);
    },
    [onNodesChange]
  );

  const wrappedOnEdgesChange = useCallback(
    (changes: any) => {
      onEdgesChange(changes);
      if (!isInitialLoadRef.current) setIsDirty(true);
    },
    [onEdgesChange]
  );
  
  // 3秒間操作がなかったら自動保存（Auto-Save）
  useEffect(() => {
    if (!isDirty || isInitialLoadRef.current || loadingProgress) return;

    const timer = setTimeout(() => {
      handleSaveCurrentFlow();
    }, 3000);

    return () => clearTimeout(timer);
  }, [isDirty, nodes, edges, activeFlowName, loadingProgress, handleSaveCurrentFlow]);

  const handleAddGroupFrame = useCallback(() => {
    pushSnapshot(nodes, edges);
    const id = `group-${Date.now()}`;
    const newGroup: Node = {
      id,
      type: "groupNode",
      position: { x: 160, y: 128 },
      style: { width: 480, height: 320 },
      zIndex: -10,
      data: { title: "生産ライングループ", color: "#3b82f6" },
    };
    setNodes((nds) => [newGroup, ...nds]);
    setIsDirty(true);
  }, [nodes, edges, pushSnapshot, setNodes]);

  const handleAddMemoNote = useCallback(() => {
    pushSnapshot(nodes, edges);
    const id = `memo-${Date.now()}`;
    const newMemo: Node = {
      id,
      type: "memoNode",
      position: { x: 224, y: 160 },
      style: { width: 220, height: 140 },
      data: { text: "", color: "#fef08a" },
    };
    setNodes((nds) => [...nds, newMemo]);
    setIsDirty(true);
  }, [nodes, edges, pushSnapshot, setNodes]);

  const addImageNodeFromDataUrl = useCallback(
    (dataUrl: string, title = "Image") => {
      pushSnapshot(nodes, edges);
      const id = `img-${Date.now()}`;
      const newImg: Node = {
        id,
        type: "imageNode",
        position: { x: 240, y: 176 },
        style: { width: 260, height: 220 },
        data: { imageDataUrl: dataUrl, title },
      };
      setNodes((nds) => [...nds, newImg]);
      setIsDirty(true);
    },
    [nodes, edges, pushSnapshot, setNodes]
  );

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      alert("画像サイズは8MB以下にしてください。");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        addImageNodeFromDataUrl(reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleAutoLayout = useCallback(() => {
    pushSnapshot(nodes, edges);
    setNodes((nds) => computeAutoLayout(nds, edges));
    setIsDirty(true);
  }, [nodes, edges, pushSnapshot, setNodes]);

  const handleExportPng = async () => {
    const savedPath = await exportFlowToPng(
      project.projectId,
      activeFlowName,
      nodes,
      edges,
      registryMap,
      language
    );
    if (savedPath) {
      setSaveFeedback("PNG画像を書き出しました");
      setTimeout(() => setSaveFeedback(null), 2200);
    }
  };

  const canvasMatchedNodeIds = useMemo(() => {
    const q = canvasSearchQuery.trim().toLowerCase();
    if (!q) return [];
    const matched: string[] = [];
    for (const n of nodes) {
      if (n.type === "recipeNode" || !n.type) {
        const rec = (n.data as RecipeNodeData).recipe;
        const typeHit = rec.type.toLowerCase().includes(q);
        const slotHit = [...rec.inputs, ...rec.outputs].some((s) => {
          if (!s.id) return false;
          const info = registryMap.get(s.id);
          const ja = info?.names?.ja_jp?.toLowerCase() ?? "";
          const en = info?.names?.en_us?.toLowerCase() ?? "";
          return s.id.toLowerCase().includes(q) || ja.includes(q) || en.includes(q);
        });
        if (typeHit || slotHit) matched.push(n.id);
      } else if (n.type === "groupNode") {
        const title = ((n.data as GroupFrameNodeData).title || "").toLowerCase();
        if (title.includes(q)) matched.push(n.id);
      } else if (n.type === "memoNode") {
        const text = ((n.data as MemoNoteNodeData).text || "").toLowerCase();
        if (text.includes(q)) matched.push(n.id);
      }
    }
    return matched;
  }, [nodes, canvasSearchQuery, registryMap]);

  const jumpToCanvasMatch = (idx: number) => {
    if (canvasMatchedNodeIds.length === 0) return;
    const safeIdx =
      ((idx % canvasMatchedNodeIds.length) + canvasMatchedNodeIds.length) %
      canvasMatchedNodeIds.length;
    setCanvasSearchIndex(safeIdx);
    const targetId = canvasMatchedNodeIds[safeIdx];
    const targetNode = getNodes().find((n) => n.id === targetId);
    if (targetNode) {
      setCenter(targetNode.position.x + 160, targetNode.position.y + 80, {
        zoom: 1.0,
        duration: 300,
      });
      setSelectedNodeId(targetId);
    }
  };

  const handleDropToSlot = useCallback(
    (
      nodeId: string,
      side: "input" | "output",
      slotIndex: number,
      payload: { kind: ResourceKind; id: string; acceptedIds?: string[] }
    ) => {
      pushSnapshot(nodes, edges);
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n;
          const oldData = n.data as RecipeNodeData;
          const nextRecipe = structuredClone(oldData.recipe);
          const list = side === "input" ? nextRecipe.inputs : nextRecipe.outputs;
          if (list[slotIndex]) {
            list[slotIndex].kind = payload.kind;
            list[slotIndex].id = payload.id;
            list[slotIndex].acceptedIds =
              payload.acceptedIds && payload.acceptedIds.length > 0
                ? payload.acceptedIds
                : [payload.id];
            list[slotIndex].amount = payload.kind === "item" ? 1 : 1000;
          }
          return { ...n, data: { ...oldData, recipe: nextRecipe } };
        })
      );
      setIsDirty(true);
    },
    [nodes, edges, pushSnapshot, setNodes]
  );

  const handleChangeSlotAmount = useCallback(
    (nodeId: string, side: "input" | "output", slotIndex: number, delta: number) => {
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n;
          const oldData = n.data as RecipeNodeData;
          const nextRecipe = structuredClone(oldData.recipe);
          const list = side === "input" ? nextRecipe.inputs : nextRecipe.outputs;
          if (list[slotIndex]) {
            list[slotIndex].amount = Math.max(1, (list[slotIndex].amount || 1) + delta);
          }
          return { ...n, data: { ...oldData, recipe: nextRecipe } };
        })
      );
      setIsDirty(true);
    },
    [setNodes]
  );

  const onConnect = useCallback(
    (params: Connection) => {
      pushSnapshot(nodes, edges);
      setEdges((eds) => addEdge({ ...params, type: "deletable", data: { bendOffset: 0 } }, eds));

      if (params.source && params.target && params.sourceHandle && params.targetHandle) {
        const srcIdx = Number(params.sourceHandle.replace("out-", ""));
        const tgtIdx = Number(params.targetHandle.replace("in-", ""));
        const srcNode = nodes.find((n) => n.id === params.source);
        const tgtNode = nodes.find((n) => n.id === params.target);

        if (srcNode && tgtNode && srcIdx >= 0 && tgtIdx >= 0) {
          const outSlot = (srcNode.data as RecipeNodeData).recipe.outputs[srcIdx];
          const inSlot = (tgtNode.data as RecipeNodeData).recipe.inputs[tgtIdx];

          if (outSlot && outSlot.id && inSlot && !inSlot.id) {
            setNodes((nds) =>
              nds.map((n) => {
                if (n.id !== tgtNode.id) return n;
                const oldData = n.data as RecipeNodeData;
                const nextRecipe = structuredClone(oldData.recipe);
                nextRecipe.inputs[tgtIdx] = {
                  kind: outSlot.kind,
                  id: outSlot.id,
                  acceptedIds:
                    outSlot.acceptedIds && outSlot.acceptedIds.length > 0
                      ? [...outSlot.acceptedIds]
                      : [outSlot.id],
                  amount: outSlot.kind === "item" ? 1 : 1000,
                };
                return { ...n, data: { ...oldData, recipe: nextRecipe } };
              })
            );
          }
        }
      }

      setIsDirty(true);
    },
    [nodes, edges, pushSnapshot, setEdges, setNodes]
  );

  const handleAutoConnectSelected = useCallback(() => {
    const selectedNodes = nodes
      .filter((n) => n.selected && (n.type === "recipeNode" || !n.type))
      .sort((a, b) => a.position.x - b.position.x);

    if (selectedNodes.length < 2) return;

    const newEdges: Edge[] = [];
    for (let i = 0; i < selectedNodes.length; i++) {
      for (let j = i + 1; j < selectedNodes.length; j++) {
        const srcNode = selectedNodes[i];
        const tgtNode = selectedNodes[j];
        const srcRec = (srcNode.data as RecipeNodeData).recipe;
        const tgtRec = (tgtNode.data as RecipeNodeData).recipe;

        srcRec.outputs.forEach((outSlot, outIdx) => {
          if (!outSlot.id) return;
          tgtRec.inputs.forEach((inSlot, inIdx) => {
            if (!inSlot.id) return;
            const accepted =
              inSlot.acceptedIds && inSlot.acceptedIds.length > 0
                ? inSlot.acceptedIds
                : [inSlot.id];
            const isMatch =
              outSlot.kind === inSlot.kind &&
              (outSlot.id === inSlot.id || accepted.includes(outSlot.id));
            if (isMatch) {
              const edgeId = `auto-${srcNode.id}-out-${outIdx}-${tgtNode.id}-in-${inIdx}`;
              const alreadyExists =
                edges.some((e) => e.id === edgeId) ||
                newEdges.some((e) => e.id === edgeId);
              if (!alreadyExists) {
                newEdges.push({
                  id: edgeId,
                  source: srcNode.id,
                  sourceHandle: `out-${outIdx}`,
                  target: tgtNode.id,
                  targetHandle: `in-${inIdx}`,
                  type: "deletable",
                  data: { bendOffset: 0 },
                });
              }
            }
          });
        });
      }
    }

    if (newEdges.length > 0) {
      pushSnapshot(nodes, edges);
      setEdges((eds) => [...eds, ...newEdges]);
      setIsDirty(true);
    }
  }, [nodes, edges, pushSnapshot, setEdges]);

  const { validatedEdges, invalidMap } = useMemo(() => {
    const invMap = new Map<string, Set<number>>();
    const nodeMap = new Map<string, Node>();
    nodes.forEach((n) => nodeMap.set(n.id, n));

    const vEdges = edges.map((edge) => {
      const srcNode = nodeMap.get(edge.source);
      const tgtNode = nodeMap.get(edge.target);
      if (!srcNode || !tgtNode) return { ...edge, type: "deletable" };
      if (srcNode.type !== "recipeNode" || tgtNode.type !== "recipeNode") {
        return { ...edge, type: "deletable" };
      }

      const srcRecipe = (srcNode.data as RecipeNodeData).recipe;
      const tgtRecipe = (tgtNode.data as RecipeNodeData).recipe;

      const srcIdx = Number(edge.sourceHandle?.replace("out-", "") ?? -1);
      const tgtIdx = Number(edge.targetHandle?.replace("in-", "") ?? -1);

      const outSlot = srcRecipe.outputs[srcIdx];
      const inSlot = tgtRecipe.inputs[tgtIdx];

      if (!outSlot || !inSlot) return { ...edge, type: "deletable" };

      const sameKind = outSlot.kind === inSlot.kind;
      const accepted =
        inSlot.acceptedIds && inSlot.acceptedIds.length > 0
          ? inSlot.acceptedIds
          : [inSlot.id];
      const idMatch =
        Boolean(outSlot.id) && (outSlot.id === inSlot.id || accepted.includes(outSlot.id));
      const isValid = sameKind && idMatch;

      if (!isValid && tgtIdx >= 0) {
        if (!invMap.has(tgtNode.id)) invMap.set(tgtNode.id, new Set());
        invMap.get(tgtNode.id)!.add(tgtIdx);
      }

      return {
        ...edge,
        type: "deletable",
        style: {
          stroke: isValid ? "#3b82f6" : "#ef4444",
          strokeWidth: isValid ? 2.2 : 3.2,
        },
      };
    });

    return { validatedEdges: vEdges, invalidMap: invMap };
  }, [nodes, edges]);

  const handleHoverSlot = useCallback((slot: any) => {
    hoveredTargetRef.current = slot;
  }, []);

  const searchMatchSet = useMemo(() => new Set(canvasMatchedNodeIds), [canvasMatchedNodeIds]);

  const renderedNodes: Node[] = useMemo(() => {
    return nodes.map((n) => {
      if (n.type && n.type !== "recipeNode") return n;
      const invIndices = Array.from(invalidMap.get(n.id) ?? []);
      return {
        ...n,
        data: {
          ...n.data,
          invalidInputIndices: invIndices,
          registryMap,
          tagMap,
          language,
          isSearchMatch: searchMatchSet.has(n.id),
          onHoverSlot: handleHoverSlot,
          onDropToSlot: handleDropToSlot,
          onChangeSlotAmount: handleChangeSlotAmount,
        },
      };
    });
  }, [
    nodes,
    invalidMap,
    registryMap,
    tagMap,
    language,
    searchMatchSet,
    handleHoverSlot,
    handleDropToSlot,
    handleChangeSlotAmount,
  ]);

  // =========================================================================
  // キーボードショートカット（keybinds 設定連動） & クリップボード貼り付け
  // =========================================================================
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === "string") {
                addImageNodeFromDataUrl(reader.result, "Pasted Image");
              }
            };
            reader.readAsDataURL(blob);
            return;
          }
        }
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (keybindModalOpen) return;

      const isInputFocused =
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "SELECT" ||
        document.activeElement?.tagName === "TEXTAREA";

      if (matchesKeybind(e, keybinds.saveFlow)) {
        e.preventDefault();
        handleSaveCurrentFlow();
        return;
      }
      if (matchesKeybind(e, keybinds.canvasSearch)) {
        e.preventDefault();
        setCanvasSearchOpen((prev) => !prev);
        return;
      }
      if (matchesKeybind(e, keybinds.autoConnect)) {
        e.preventDefault();
        handleAutoConnectSelected();
        return;
      }

      if (isInputFocused) return;

      if (matchesKeybind(e, keybinds.autoLayout)) {
        e.preventDefault();
        handleAutoLayout();
        return;
      }
      if (matchesKeybind(e, keybinds.addGroup)) {
        e.preventDefault();
        handleAddGroupFrame();
        return;
      }
      if (matchesKeybind(e, keybinds.addMemo)) {
        e.preventDefault();
        handleAddMemoNote();
        return;
      }

      // Redo (設定キー または Ctrl+Shift+Z)
      if (
        matchesKeybind(e, keybinds.redo) ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "z")
      ) {
        e.preventDefault();
        const next = redo(nodes, edges);
        if (next) {
          setNodes(next.nodes);
          setEdges(next.edges);
          setIsDirty(true);
        }
        return;
      }

      // Undo
      if (matchesKeybind(e, keybinds.undo)) {
        e.preventDefault();
        const prev = undo(nodes, edges);
        if (prev) {
          setNodes(prev.nodes);
          setEdges(prev.edges);
          setIsDirty(true);
        }
        return;
      }

      // Ctrl + C (Copy)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        const selNodes = nodes.filter((n) => n.selected || n.id === selectedNodeId);
        if (selNodes.length > 0) {
          e.preventDefault();
          const selIds = new Set(selNodes.map((n) => n.id));
          const selEdges = edges.filter(
            (ed) => selIds.has(ed.source) && selIds.has(ed.target)
          );
          clipboardRef.current = {
            nodes: selNodes.map((n) => ({
              ...n,
              position: { ...n.position },
              data:
                n.type === "recipeNode"
                  ? { ...n.data, recipe: structuredClone((n.data as RecipeNodeData).recipe) }
                  : { ...n.data },
            })),
            edges: selEdges.map((ed) => ({ ...ed, data: ed.data ? { ...ed.data } : undefined })),
          };
        }
        return;
      }

      // Ctrl + X (Cut)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "x") {
        const selNodes = nodes.filter((n) => n.selected || n.id === selectedNodeId);
        if (selNodes.length > 0) {
          e.preventDefault();
          pushSnapshot(nodes, edges);
          const selIds = new Set(selNodes.map((n) => n.id));
          const selEdges = edges.filter(
            (ed) => selIds.has(ed.source) && selIds.has(ed.target)
          );
          clipboardRef.current = {
            nodes: selNodes.map((n) => ({
              ...n,
              position: { ...n.position },
              data:
                n.type === "recipeNode"
                  ? { ...n.data, recipe: structuredClone((n.data as RecipeNodeData).recipe) }
                  : { ...n.data },
            })),
            edges: selEdges.map((ed) => ({ ...ed, data: ed.data ? { ...ed.data } : undefined })),
          };
          setNodes((nds) => nds.filter((n) => !selIds.has(n.id)));
          setEdges((eds) =>
            eds.filter((ed) => !selIds.has(ed.source) && !selIds.has(ed.target))
          );
          setSelectedNodeId(null);
          setIsDirty(true);
        }
        return;
      }

      // Ctrl + V (Paste Nodes)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        if (clipboardRef.current && clipboardRef.current.nodes.length > 0) {
          e.preventDefault();
          pushSnapshot(nodes, edges);
          const now = Date.now();
          const idMap = new Map<string, string>();
          const pastedNodes: Node[] = clipboardRef.current.nodes.map((n, idx) => {
            const newId = `node-${now}-${idx}`;
            idMap.set(n.id, newId);
            return {
              ...n,
              id: newId,
              selected: true,
              position: { x: n.position.x + 48, y: n.position.y + 48 },
              data:
                n.type === "recipeNode"
                  ? {
                      ...n.data,
                      recipe: structuredClone((n.data as RecipeNodeData).recipe),
                    }
                  : { ...n.data },
            };
          });
          const pastedEdges: Edge[] = clipboardRef.current.edges
            .filter((ed) => idMap.has(ed.source) && idMap.has(ed.target))
            .map((ed, idx) => ({
              ...ed,
              id: `edge-${now}-${idx}`,
              source: idMap.get(ed.source)!,
              target: idMap.get(ed.target)!,
            }));

          clipboardRef.current.nodes = pastedNodes;
          clipboardRef.current.edges = pastedEdges;

          setNodes((nds) => [
            ...nds.map((n) => ({ ...n, selected: false })),
            ...pastedNodes,
          ]);
          setEdges((eds) => [...eds, ...pastedEdges]);
          setIsDirty(true);
        }
        return;
      }

      if (e.key === "Escape") {
        setContextMenu(null);
        setRuModal(null);
        setCanvasSearchOpen(false);
        return;
      }

      // レシピ検索 (R) / 使い道検索 (U)
      const isRecipeKey = matchesKeybind(e, keybinds.recipeLookup);
      const isUsesKey = matchesKeybind(e, keybinds.usesLookup);
      const target = hoveredTargetRef.current;

      if ((isRecipeKey || isUsesKey) && target) {
        e.preventDefault();
        const mode: "R" | "U" = isRecipeKey ? "R" : "U";
        const isTag = target.id.startsWith("#");
        const tagMembers = isTag ? tagMap.get(target.id)?.memberIds || [] : [];

        const matches = cache.recipes.filter((rec) => {
          if (mode === "R") {
            return rec.outputs.some((o) => {
              if (o.kind !== target.kind) return false;
              if (isTag) return o.id === target.id || tagMembers.includes(o.id);
              return o.id === target.id;
            });
          } else {
            return rec.inputs.some((i) => {
              if (i.kind !== target.kind) return false;
              if (isTag) {
                return (
                  i.id === target.id ||
                  i.acceptedIds?.some((id) => tagMembers.includes(id))
                );
              }
              return i.id === target.id || i.acceptedIds?.includes(target.id);
            });
          }
        });

        setRuModal({
          mode,
          forceNewPlace: e.shiftKey,
          targetId: target.id,
          targetKind: target.kind,
          anchorNodeId: target.nodeId,
          anchorSlotIndex: target.slotIndex,
          matches,
        });
      }
    };

    window.addEventListener("paste", handlePaste);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("paste", handlePaste);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    keybinds,
    keybindModalOpen,
    nodes,
    edges,
    selectedNodeId,
    cache.recipes,
    tagMap,
    handleSaveCurrentFlow,
    handleAutoConnectSelected,
    handleAutoLayout,
    handleAddGroupFrame,
    handleAddMemoNote,
    addImageNodeFromDataUrl,
    pushSnapshot,
    undo,
    redo,
    setNodes,
    setEdges,
  ]);

  const handleNodeContextMenu = useCallback((event: React.MouseEvent, node: Node) => {
    event.preventDefault();
    setSelectedNodeId(node.id);
    setContextMenu({ x: event.clientX, y: event.clientY, nodeId: node.id });
  }, []);

  const handleEdgeContextMenu = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      event.preventDefault();
      pushSnapshot(nodes, edges);
      setEdges((eds) => eds.filter((e) => e.id !== edge.id));
      setIsDirty(true);
    },
    [nodes, edges, pushSnapshot, setEdges]
  );

  const handleDeleteNode = (targetNodeId: string) => {
    pushSnapshot(nodes, edges);
    setNodes((nds) => nds.filter((n) => n.id !== targetNodeId));
    setEdges((eds) =>
      eds.filter((e) => e.source !== targetNodeId && e.target !== targetNodeId)
    );
    if (selectedNodeId === targetNodeId) setSelectedNodeId(null);
    setContextMenu(null);
    setIsDirty(true);
  };

  const handleDuplicateNode = (targetNodeId: string) => {
    const orig = nodes.find((n) => n.id === targetNodeId);
    if (!orig) return;
    pushSnapshot(nodes, edges);
    const newId = `node-${Date.now()}`;
    const copy: Node = {
      ...orig,
      id: newId,
      position: { x: orig.position.x + 48, y: orig.position.y + 48 },
      data:
        orig.type === "recipeNode"
          ? {
              ...orig.data,
              recipe: structuredClone((orig.data as RecipeNodeData).recipe),
            }
          : { ...orig.data },
    };
    setNodes((nds) => [...nds, copy]);
    setSelectedNodeId(newId);
    setContextMenu(null);
    setIsDirty(true);
  };

  const handleDisconnectNode = (targetNodeId: string) => {
    pushSnapshot(nodes, edges);
    setEdges((eds) =>
      eds.filter((e) => e.source !== targetNodeId && e.target !== targetNodeId)
    );
    setContextMenu(null);
    setIsDirty(true);
  };

  const handlePlaceFromModal = (recipe: RecipeData) => {
    if (!ruModal) return;
    pushSnapshot(nodes, edges);
    const anchorNode = nodes.find((n) => n.id === ruModal.anchorNodeId);

    if (ruModal.mode === "R" && !ruModal.forceNewPlace && anchorNode) {
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== anchorNode.id) return n;
          const oldData = n.data as RecipeNodeData;
          return { ...n, data: { ...oldData, recipe: structuredClone(recipe) } };
        })
      );
      setIsDirty(true);
      setRuModal(null);
      return;
    }

    const newNodeId = `node-${Date.now()}`;
    let posX = 256;
    let posY = 208;

    if (anchorNode) {
      posX = anchorNode.position.x + (ruModal.mode === "R" ? -384 : 384);
      posY = anchorNode.position.y;
      while (
        nodes.some(
          (n) =>
            Math.abs(n.position.x - posX) < 128 && Math.abs(n.position.y - posY) < 112
        )
      ) {
        posY += 160;
      }
    }

    const newNode: Node = {
      id: newNodeId,
      type: "recipeNode",
      position: { x: posX, y: posY },
      data: {
        recipe: structuredClone(recipe),
        invalidInputIndices: [],
        registryMap,
        tagMap,
        language,
        onHoverSlot: handleHoverSlot,
        onDropToSlot: handleDropToSlot,
        onChangeSlotAmount: handleChangeSlotAmount,
      },
    };

    setNodes((nds) => [...nds, newNode]);

    if (anchorNode && ruModal.anchorSlotIndex !== undefined) {
      if (ruModal.mode === "R") {
        const outIdx = recipe.outputs.findIndex((o) => o.id === ruModal.targetId);
        if (outIdx >= 0) {
          setEdges((eds) =>
            addEdge(
              {
                source: newNodeId,
                sourceHandle: `out-${outIdx}`,
                target: anchorNode.id,
                targetHandle: `in-${ruModal.anchorSlotIndex}`,
                type: "deletable",
                data: { bendOffset: 0 },
              },
              eds
            )
          );
        }
      } else {
        const inIdx = recipe.inputs.findIndex(
          (i) => i.id === ruModal.targetId || i.acceptedIds?.includes(ruModal.targetId)
        );
        if (inIdx >= 0) {
          setEdges((eds) =>
            addEdge(
              {
                source: anchorNode.id,
                sourceHandle: `out-${ruModal.anchorSlotIndex}`,
                target: newNodeId,
                targetHandle: `in-${inIdx}`,
                type: "deletable",
                data: { bendOffset: 0 },
              },
              eds
            )
          );
        }
      }
    }

    setIsDirty(true);
    setRuModal(null);
  };

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const raw = event.dataTransfer.getData("application/assemblyflow");
      if (!raw) return;

      pushSnapshot(nodes, edges);
      const payload = JSON.parse(raw);
      const rawPos = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const position = {
        x: Math.round(rawPos.x / 16) * 16,
        y: Math.round(rawPos.y / 16) * 16,
      };

      let recipe: RecipeData;
      if (payload.dragType === "recipeType") {
        const rtSchema = cache.recipeTypes.find((t) => t.id === payload.id);
        const inputs: RecipeSlot[] = [];
        const outputs: RecipeSlot[] = [];

        const iIn = rtSchema?.itemInputs ?? 1;
        const fIn = rtSchema?.fluidInputs ?? 0;
        const gIn = rtSchema?.gasInputs ?? 0;
        const iOut = rtSchema?.itemOutputs ?? 1;
        const fOut = rtSchema?.fluidOutputs ?? 0;
        const gOut = rtSchema?.gasOutputs ?? 0;

        for (let i = 0; i < iIn; i++) inputs.push({ kind: "item", id: "", amount: 1 });
        for (let i = 0; i < fIn; i++) inputs.push({ kind: "fluid", id: "", amount: 1000 });
        for (let i = 0; i < gIn; i++) inputs.push({ kind: "gas", id: "", amount: 1000 });

        for (let i = 0; i < iOut; i++) outputs.push({ kind: "item", id: "", amount: 1, chance: 1.0 });
        for (let i = 0; i < fOut; i++) outputs.push({ kind: "fluid", id: "", amount: 1000, chance: 1.0 });
        for (let i = 0; i < gOut; i++) outputs.push({ kind: "gas", id: "", amount: 1000, chance: 1.0 });

        const props = (rtSchema?.defaultProperties || []).map((key) => ({
          key,
          value: key === "電力" ? "30 EU/t (LV)" : key === "時間" ? "5.0s (100t)" : "0",
          color: key === "電力" ? "#ef4444" : "var(--text-secondary)",
        }));

        recipe = {
          recipeId: `${project.projectId}:${Date.now()}`,
          type: payload.id,
          shape: rtSchema?.shape,
          gridWidth: rtSchema?.gridWidth,
          gridHeight: rtSchema?.gridHeight,
          inputs,
          outputs,
          properties: props,
        };
      } else if (payload.dragType === "tag") {
        recipe = {
          recipeId: `${project.projectId}:${Date.now()}`,
          type: "Tag",
          inputs: [],
          outputs: [
            {
              kind: payload.kind || "item",
              id: payload.id,
              acceptedIds: payload.acceptedIds || [],
              amount: 1,
              chance: 1.0,
            },
          ],
          properties: [],
        };
      } else {
        const itemMod = payload.id.includes(":") ? payload.id.split(":")[0] : "minecraft";
        const matchingRecipes = cache.recipes.filter((r) =>
          r.outputs.some((o) => o.kind === payload.kind && o.id === payload.id)
        );
        const exactTypeModRecipe = matchingRecipes.find((r) =>
          r.type.startsWith(`${itemMod}:`)
        );
        const exactIdModRecipe = matchingRecipes.find((r) =>
          r.recipeId.startsWith(`${itemMod}:`)
        );
        const found = exactTypeModRecipe || exactIdModRecipe || matchingRecipes[0];

        recipe = found
          ? structuredClone(found)
          : {
              recipeId: `${project.projectId}:${Date.now()}`,
              type: "No Recipes",
              inputs: [],
              outputs: [{ kind: payload.kind, id: payload.id, amount: 1, chance: 1.0 }],
              properties: [],
            };
      }

      const newNode: Node = {
        id: `node-${Date.now()}`,
        type: "recipeNode",
        position,
        data: {
          recipe,
          invalidInputIndices: [],
          registryMap,
          tagMap,
          language,
          onHoverSlot: handleHoverSlot,
          onDropToSlot: handleDropToSlot,
          onChangeSlotAmount: handleChangeSlotAmount,
        },
      };

      setNodes((nds) => [...nds, newNode]);
      setIsDirty(true);
    },
    [
      nodes,
      edges,
      pushSnapshot,
      screenToFlowPosition,
      cache.recipeTypes,
      cache.recipes,
      project.projectId,
      registryMap,
      tagMap,
      language,
      handleHoverSlot,
      handleDropToSlot,
      handleChangeSlotAmount,
      setNodes,
    ]
  );

  const groupedItemsByMod = useMemo(() => {
    const q = debouncedItemSearch.toLowerCase();
    const groups = new Map<string, RegistryEntry[]>();
    for (const item of allResources) {
      const ja = item.names?.ja_jp?.toLowerCase() ?? "";
      const en = item.names?.en_us?.toLowerCase() ?? "";
      const tagHit = item.tags?.some((tg) => tg.toLowerCase().includes(q)) ?? false;
      if (
        q &&
        !item.id.toLowerCase().includes(q) &&
        !item.name.toLowerCase().includes(q) &&
        !ja.includes(q) &&
        !en.includes(q) &&
        !tagHit
      ) {
        continue;
      }
      if (!groups.has(item.modId)) groups.set(item.modId, []);
      groups.get(item.modId)!.push(item);
    }
    return sortModEntries(Array.from(groups.entries()), project.projectId);
  }, [allResources, debouncedItemSearch, project.projectId]);

  const groupedTagsByMod = useMemo(() => {
    const q = debouncedTagSearch.toLowerCase();
    const groups = new Map<string, TagEntry[]>();
    for (const tg of cache.registries.tags || []) {
      const memberHit = tg.memberIds.some((m) => m.toLowerCase().includes(q));
      if (q && !tg.id.toLowerCase().includes(q) && !memberHit) continue;
      if (!groups.has(tg.modId)) groups.set(tg.modId, []);
      groups.get(tg.modId)!.push(tg);
    }
    return sortModEntries(Array.from(groups.entries()), project.projectId);
  }, [cache.registries.tags, debouncedTagSearch, project.projectId]);

  const groupedTypesByMod = useMemo(() => {
    const q = debouncedTypeSearch.toLowerCase();
    const groups = new Map<string, RecipeTypeEntry[]>();
    for (const rt of cache.recipeTypes) {
      if (q && !rt.id.toLowerCase().includes(q) && !rt.name.toLowerCase().includes(q)) {
        continue;
      }
      if (!groups.has(rt.modId)) groups.set(rt.modId, []);
      groups.get(rt.modId)!.push(rt);
    }
    return sortModEntries(Array.from(groups.entries()), project.projectId);
  }, [cache.recipeTypes, debouncedTypeSearch, project.projectId]);

  useEffect(() => {
    if (debouncedItemSearch.length > 0) {
      setExpandedMods((prev) => {
        const next = { ...prev };
        groupedItemsByMod.forEach(([modId]) => {
          if (next[modId] === undefined) next[modId] = true;
        });
        return next;
      });
    }
  }, [debouncedItemSearch]);

  const openCreateModal = (type: "item" | "tag" | "recipeType") => {
    setCustomModal({ type, editTargetId: null });
    setCustomTextureUrl(undefined);
    if (type === "item") {
      setCustomId(`${project.projectId}:new_item`);
      setCustomName("New Item");
      setCustomKind("item");
    } else if (type === "tag") {
      setCustomId(`#${project.projectId}:new_tag`);
      setCustomKind("item");
      setCustomTagMembers("minecraft:iron_ingot");
    } else {
      setCustomId(`${project.projectId}:new_machine`);
      setCustomName("New Machine");
      setRtItemIn(2);
      setRtFluidIn(0);
      setRtGasIn(0);
      setRtItemOut(1);
      setRtFluidOut(0);
      setRtDefaultProps("電力, 時間");
    }
  };

  const openEditItemModal = (e: React.MouseEvent, item: RegistryEntry) => {
    e.stopPropagation();
    setCustomModal({ type: "item", editTargetId: item.id });
    setCustomId(item.id);
    setCustomName(item.name);
    setCustomKind(item.kind);
    setCustomTextureUrl(item.customTextureDataUrl);
  };

  const openEditTagModal = (e: React.MouseEvent, tg: TagEntry) => {
    e.stopPropagation();
    setCustomModal({ type: "tag", editTargetId: tg.id });
    setCustomId(tg.id);
    setCustomKind(tg.kind);
    setCustomTagMembers(tg.memberIds.join("\n"));
    setCustomTextureUrl(undefined);
  };

  const openEditRecipeTypeModal = (e: React.MouseEvent, rt: RecipeTypeEntry) => {
    e.stopPropagation();
    setCustomModal({ type: "recipeType", editTargetId: rt.id });
    setCustomId(rt.id);
    setCustomName(rt.name);
    setRtItemIn(rt.itemInputs ?? 1);
    setRtFluidIn(rt.fluidInputs ?? 0);
    setRtGasIn(rt.gasInputs ?? 0);
    setRtItemOut(rt.itemOutputs ?? 1);
    setRtFluidOut(rt.fluidOutputs ?? 0);
    setRtDefaultProps((rt.defaultProperties || []).join(", "));
    setCustomTextureUrl(rt.customTextureDataUrl);
  };

  const handleTextureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      alert("テクスチャ画像は1MB以下にしてください。");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCustomTextureUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveCustomEntry = async () => {
    if (!customModal || !customId.trim()) return;
    const rawId = customId.trim();
    let nextCache: ProjectCache = cache;

    if (customModal.type === "item") {
      const modId = rawId.includes(":") ? rawId.split(":")[0] : project.projectId;
      const entry: RegistryEntry = {
        id: rawId,
        modId,
        name: customName.trim() || rawId,
        names: { ja_jp: customName.trim() || rawId, en_us: customName.trim() || rawId },
        kind: customKind,
        isCustom: true,
        customTextureDataUrl: customTextureUrl,
      };
      const filterOut = (arr: RegistryEntry[]) =>
        arr.filter((x) => x.id !== (customModal.editTargetId ?? rawId));
      nextCache = {
        ...cache,
        registries: {
          ...cache.registries,
          items:
            customKind === "item"
              ? [entry, ...filterOut(cache.registries.items)]
              : filterOut(cache.registries.items),
          fluids:
            customKind === "fluid"
              ? [entry, ...filterOut(cache.registries.fluids)]
              : filterOut(cache.registries.fluids),
          gases:
            customKind === "gas"
              ? [entry, ...filterOut(cache.registries.gases)]
              : filterOut(cache.registries.gases),
        },
      };
      setExpandedMods((prev) => ({ ...prev, [modId]: true }));
    } else if (customModal.type === "tag") {
      const normalizedTagId = rawId.startsWith("#") ? rawId : `#${rawId}`;
      const withoutHash = normalizedTagId.slice(1);
      const modId = withoutHash.includes(":") ? withoutHash.split(":")[0] : project.projectId;
      const members = customTagMembers
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const entry: TagEntry = {
        id: normalizedTagId,
        modId,
        kind: customKind === "fluid" ? "fluid" : "item",
        memberIds: members,
        isCustom: true,
      };
      const existing = (cache.registries.tags || []).filter(
        (x) => x.id !== (customModal.editTargetId ?? normalizedTagId)
      );
      nextCache = {
        ...cache,
        registries: { ...cache.registries, tags: [entry, ...existing] },
      };
      setExpandedMods((prev) => ({ ...prev, [modId]: true }));
    } else if (customModal.type === "recipeType") {
      const modId = rawId.includes(":") ? rawId.split(":")[0] : project.projectId;
      const propsList = rtDefaultProps
        .split(/[,、]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const entry: RecipeTypeEntry = {
        id: rawId,
        modId,
        name: customName.trim() || rawId,
        shape: "machine",
        itemInputs: Math.max(0, rtItemIn),
        fluidInputs: Math.max(0, rtFluidIn),
        gasInputs: Math.max(0, rtGasIn),
        itemOutputs: Math.max(1, rtItemOut),
        fluidOutputs: Math.max(0, rtFluidOut),
        gasOutputs: 0,
        defaultProperties: propsList,
        isCustom: true,
        customTextureDataUrl: customTextureUrl,
      };
      const existing = cache.recipeTypes.filter(
        (x) => x.id !== (customModal.editTargetId ?? rawId)
      );
      nextCache = {
        ...cache,
        recipeTypes: [entry, ...existing],
      };
      setExpandedMods((prev) => ({ ...prev, [modId]: true }));
    }

    setCache(nextCache);
    await persistCustomElements(nextCache, recentColors);
    setCustomModal(null);
  };

  const handleDeleteCustomEntry = async (
    e: React.MouseEvent,
    type: "item" | "tag" | "recipeType",
    targetId: string
  ) => {
    e.stopPropagation();
    let nextCache: ProjectCache = cache;
    if (type === "item") {
      nextCache = {
        ...cache,
        registries: {
          ...cache.registries,
          items: cache.registries.items.filter((x) => x.id !== targetId),
          fluids: cache.registries.fluids.filter((x) => x.id !== targetId),
          gases: cache.registries.gases.filter((x) => x.id !== targetId),
        },
      };
    } else if (type === "tag") {
      nextCache = {
        ...cache,
        registries: {
          ...cache.registries,
          tags: (cache.registries.tags || []).filter((x) => x.id !== targetId),
        },
      };
    } else {
      nextCache = {
        ...cache,
        recipeTypes: cache.recipeTypes.filter((x) => x.id !== targetId),
      };
    }
    setCache(nextCache);
    await persistCustomElements(nextCache, recentColors);
  };

  const applyPropColor = (propIdx: number, color: string) => {
    updateSelectedRecipe((r) => {
      r.properties[propIdx].color = color;
      return r;
    });
    const normalized = color.toLowerCase();
    if (!recentColors.includes(normalized)) {
      const updated = [normalized, ...recentColors].slice(0, 8);
      setRecentColors(updated);
      persistCustomElements(cache, updated);
    }
  };

  const startResizeInspector = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = inspectorWidth;

    const onMove = (moveEvent: MouseEvent) => {
      const delta = startX - moveEvent.clientX;
      setInspectorWidth(Math.min(620, Math.max(260, startW + delta)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);
  const selectedRecipe =
    selectedNode && (selectedNode.type === "recipeNode" || !selectedNode.type)
      ? (selectedNode.data as RecipeNodeData).recipe
      : null;

  const updateSelectedRecipe = (updater: (rec: RecipeData) => RecipeData) => {
    if (!selectedNodeId) return;
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id !== selectedNodeId) return n;
        const oldData = n.data as RecipeNodeData;
        return {
          ...n,
          data: { ...oldData, recipe: updater(structuredClone(oldData.recipe)) },
        };
      })
    );
    setIsDirty(true);
  };

  const selectedCount = nodes.filter(
    (n) => n.selected && (n.type === "recipeNode" || !n.type)
  ).length;
  const activeSearchValue =
    leftTab === "items" ? itemSearchInput : leftTab === "tags" ? tagSearchInput : typeSearchInput;

  return (
    <div
      style={{
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        background: "var(--bg-main)",
        color: "var(--text-primary)",
      }}
      onClick={() => setContextMenu(null)}
    >
      {toastMessage && (
        <div className="toast-container">
          <div className="toast-card">
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <div className="toast-title">Info</div>
              <X size={14} style={{ cursor: "pointer" }} onClick={onDismissToast} />
            </div>
            <div>{toastMessage}</div>
          </div>
        </div>
      )}

      {/* 上部ツールバー */}
      <div
        style={{
          height: 36,
          background: "var(--bg-sidebar)",
          borderBottom: "1px solid var(--border-color)",
          display: "flex",
          alignItems: "center",
          padding: "0 10px",
          fontSize: 12,
          gap: 6,
          overflowX: "auto",
        }}
      >
        <button
          className="btn"
          style={{ padding: "3px 8px", fontSize: 11 }}
          onClick={async () => {
            if (isDirty) await handleSaveCurrentFlow();
            onBackToWelcome();
          }}
        >
          <ArrowLeft size={13} /> {t("ws.back_home")}
        </button>

        <button
          className="btn btn-primary"
          style={{ padding: "3px 8px", fontSize: 11 }}
          onClick={() => handleSaveCurrentFlow()}
        >
          <Save size={13} /> {t("common.save")}
        </button>

        <button
          className="btn"
          style={{ padding: "3px 7px", fontSize: 11 }}
          title="元に戻す"
          onClick={() => {
            const prev = undo(nodes, edges);
            if (prev) {
              setNodes(prev.nodes);
              setEdges(prev.edges);
              setIsDirty(true);
            }
          }}
        >
          <Undo2 size={13} />
        </button>

        <button
          className="btn"
          style={{ padding: "3px 7px", fontSize: 11 }}
          title="やり直し"
          onClick={() => {
            const next = redo(nodes, edges);
            if (next) {
              setNodes(next.nodes);
              setEdges(next.edges);
              setIsDirty(true);
            }
          }}
        >
          <Redo2 size={13} />
        </button>

        <button
          className="btn"
          style={{
            padding: "3px 8px",
            fontSize: 11,
            opacity: selectedCount >= 2 ? 1 : 0.5,
          }}
          disabled={selectedCount < 2}
          onClick={handleAutoConnectSelected}
          title={t("ws.auto_connect_hint")}
        >
          <Link2 size={13} /> {t("ws.auto_connect", { count: selectedCount })}
        </button>

        <button
          className="btn"
          style={{ padding: "3px 8px", fontSize: 11 }}
          onClick={handleAutoLayout}
          title="ノードの階層を自動整列"
        >
          <LayoutGrid size={13} /> 自動整列
        </button>

        <button
          className="btn"
          style={{ padding: "3px 8px", fontSize: 11 }}
          onClick={handleAddGroupFrame}
          title="グループ枠を追加"
        >
          <SquareDashed size={13} /> 枠
        </button>

        <button
          className="btn"
          style={{ padding: "3px 8px", fontSize: 11 }}
          onClick={handleAddMemoNote}
          title="付箋メモを追加"
        >
          <StickyNote size={13} /> メモ
        </button>

        <button
          className="btn"
          style={{ padding: "3px 8px", fontSize: 11 }}
          onClick={() => imageInputRef.current?.click()}
          title="画像ファイルを貼り付け（Ctrl+Vでの画像貼り付けも対応）"
        >
          <ImageIcon size={13} /> 画像
        </button>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          style={{ display: "none" }}
          onChange={handleImageFileSelect}
        />

        <button
          className="btn"
          style={{ padding: "3px 8px", fontSize: 11 }}
          onClick={() => setCanvasSearchOpen((p) => !p)}
          title="キャンバス内ノード検索"
        >
          <Search size={13} />
        </button>

        <button
          className="btn"
          style={{ padding: "3px 8px", fontSize: 11 }}
          onClick={handleExportPng}
          title="工程チャートをPNG画像として書き出し"
        >
          <Download size={13} /> PNG
        </button>

        <select
          className="form-input"
          style={{ padding: "2px 6px", fontSize: 11, height: 24 }}
          value={gridStep}
          onChange={(e) => setGridStep(Number(e.target.value))}
          title="グリッド線の粗さ・スナップ間隔を変更"
        >
          <option value={8}>グリッド: 8px</option>
          <option value={16}>グリッド: 16px</option>
          <option value={32}>グリッド: 32px</option>
          <option value={64}>グリッド: 64px</option>
          <option value={0}>グリッド: OFF</option>
        </select>

        <button
          className="btn"
          style={{ padding: "3px 8px", fontSize: 11 }}
          onClick={handleResyncFromBridge}
          title={t("ws.resync_hint")}
        >
          <RefreshCw size={13} /> {t("ws.resync")}
        </button>

        <button
          className="btn"
          style={{ padding: "3px 8px", fontSize: 11 }}
          onClick={() => setKeybindModalOpen(true)}
          title="ショートカットキー設定を変更"
        >
          <Keyboard size={13} /> キー設定
        </button>

        {saveFeedback && (
          <span style={{ color: "#10b981", fontSize: 11, fontWeight: 600 }}>
            ✓ {saveFeedback}
          </span>
        )}

        <span style={{ marginLeft: "auto", color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
          {project.projectName} ({project.mcVersion})
        </span>
      </div>

      {/* メイン3ペイン */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        {/* ================= 左サイドバー ================= */}
        <div
          style={{
            width: 280,
            background: "var(--bg-sidebar)",
            borderRight: "1px solid var(--border-color)",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            style={{
              padding: 8,
              display: "flex",
              gap: 4,
              borderBottom: "1px solid var(--border-color)",
            }}
          >
            <button
              className="btn"
              style={{ flex: 1, fontSize: 11, padding: "4px 6px", justifyContent: "center" }}
              onClick={() => openCreateModal("item")}
            >
              <Plus size={12} /> {t("ws.create_item")}
            </button>
            <button
              className="btn"
              style={{ flex: 1, fontSize: 11, padding: "4px 6px", justifyContent: "center" }}
              onClick={() => openCreateModal("tag")}
            >
              <Plus size={12} /> {t("ws.create_tag")}
            </button>
            <button
              className="btn"
              style={{ flex: 1, fontSize: 11, padding: "4px 6px", justifyContent: "center" }}
              onClick={() => openCreateModal("recipeType")}
            >
              <Plus size={12} /> {t("ws.create_recipe_type")}
            </button>
          </div>

          <div style={{ display: "flex", borderBottom: "1px solid var(--border-color)" }}>
            {(
              [
                { key: "items", label: t("ws.tab.items", { count: allResources.length }) },
                {
                  key: "tags",
                  label: t("ws.tab.tags", { count: (cache.registries.tags || []).length }),
                },
                {
                  key: "recipeTypes",
                  label: t("ws.tab.recipe_types", { count: cache.recipeTypes.length }),
                },
              ] as const
            ).map((tab) => (
              <div
                key={tab.key}
                onClick={() => setLeftTab(tab.key)}
                style={{
                  flex: 1,
                  textAlign: "center",
                  padding: "7px 2px",
                  fontSize: 11,
                  cursor: "pointer",
                  borderBottom:
                    leftTab === tab.key
                      ? "2px solid var(--accent-blue)"
                      : "2px solid transparent",
                  color: leftTab === tab.key ? "var(--text-primary)" : "var(--text-secondary)",
                  fontWeight: leftTab === tab.key ? 600 : 400,
                }}
              >
                {tab.label}
              </div>
            ))}
          </div>

          <div style={{ padding: 8, borderBottom: "1px solid var(--border-color)" }}>
            <div className="search-box" style={{ padding: "4px 8px" }}>
              <Search size={13} color="var(--text-secondary)" />
              <input
                placeholder={
                  leftTab === "items"
                    ? t("ws.search_items")
                    : leftTab === "tags"
                    ? t("ws.search_tags")
                    : t("ws.search_recipe_types")
                }
                value={activeSearchValue}
                onChange={(e) => {
                  if (leftTab === "items") setItemSearchInput(e.target.value);
                  else if (leftTab === "tags") setTagSearchInput(e.target.value);
                  else setTypeSearchInput(e.target.value);
                }}
                style={{ fontSize: 12 }}
              />
              {activeSearchValue.length > 0 && (
                <X
                  size={13}
                  style={{ cursor: "pointer", color: "var(--text-secondary)", flexShrink: 0 }}
                  onClick={() => {
                    if (leftTab === "items") setItemSearchInput("");
                    else if (leftTab === "tags") setTagSearchInput("");
                    else setTypeSearchInput("");
                  }}
                />
              )}
            </div>
          </div>

          <div style={{ flex: 1, overflowY: "auto", padding: "4px 0" }}>
            {leftTab === "items" &&
              groupedItemsByMod.map(([modId, list]) => {
                const isOpen = Boolean(expandedMods[modId]);
                return (
                  <div key={modId}>
                    <div
                      onClick={() => setExpandedMods((p) => ({ ...p, [modId]: !p[modId] }))}
                      style={{
                        padding: "5px 10px",
                        fontSize: 12,
                        fontWeight: 600,
                        color: "var(--text-primary)",
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                        cursor: "pointer",
                        background: "var(--bg-main)",
                      }}
                    >
                      {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      <span>{modId}</span>
                      <span
                        style={{
                          marginLeft: "auto",
                          fontSize: 11,
                          color: "var(--text-secondary)",
                        }}
                      >
                        {list.length}
                      </span>
                    </div>
                    {isOpen &&
                      list.slice(0, 180).map((item) => (
                        <div
                          key={`${item.kind}-${item.id}`}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData(
                              "application/assemblyflow",
                              JSON.stringify({
                                dragType: "item",
                                kind: item.kind,
                                id: item.id,
                              })
                            );
                          }}
                          onMouseEnter={() => {
                            hoveredTargetRef.current = { kind: item.kind, id: item.id };
                          }}
                          onMouseLeave={() => {
                            hoveredTargetRef.current = null;
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            padding: "4px 10px 4px 18px",
                            fontSize: 12,
                            cursor: "grab",
                          }}
                          className="project-row"
                        >
                          <ResourceIcon
                            kind={item.kind}
                            id={item.id}
                            size={20}
                            customTextureUrl={item.customTextureDataUrl}
                          />
                          <div style={{ overflow: "hidden", flex: 1 }}>
                            <div
                              style={{
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {getEntryDisplayName(item, item.id, language)}
                            </div>
                            <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>
                              {item.id}
                            </div>
                          </div>
                          {item.isCustom && (
                            <div style={{ display: "flex", gap: 4 }}>
                              <Pencil
                                size={12}
                                style={{ cursor: "pointer", opacity: 0.75 }}
                                onClick={(e) => openEditItemModal(e, item)}
                              />
                              <Trash2
                                size={12}
                                style={{ cursor: "pointer", color: "var(--danger-text)" }}
                                onClick={(e) => handleDeleteCustomEntry(e, "item", item.id)}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                );
              })}

            {leftTab === "tags" &&
              groupedTagsByMod.map(([modId, list]) => {
                const isOpen = Boolean(expandedMods[modId]);
                return (
                  <div key={modId}>
                    <div
                      onClick={() => setExpandedMods((p) => ({ ...p, [modId]: !p[modId] }))}
                      style={{
                        padding: "5px 10px",
                        fontSize: 12,
                        fontWeight: 600,
                        color: "var(--text-primary)",
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                        cursor: "pointer",
                        background: "var(--bg-main)",
                      }}
                    >
                      {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      <span>{modId}</span>
                      <span
                        style={{
                          marginLeft: "auto",
                          fontSize: 11,
                          color: "var(--text-secondary)",
                        }}
                      >
                        {list.length}
                      </span>
                    </div>
                    {isOpen &&
                      list.slice(0, 180).map((tg) => (
                        <div
                          key={`${tg.kind}-${tg.id}`}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData(
                              "application/assemblyflow",
                              JSON.stringify({
                                dragType: "tag",
                                kind: tg.kind,
                                id: tg.id,
                                acceptedIds: tg.memberIds,
                              })
                            );
                          }}
                          onMouseEnter={() => {
                            hoveredTargetRef.current = { kind: tg.kind, id: tg.id };
                          }}
                          onMouseLeave={() => {
                            hoveredTargetRef.current = null;
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            padding: "4px 10px 4px 18px",
                            fontSize: 12,
                            cursor: "grab",
                          }}
                          className="project-row"
                        >
                          <ResourceIcon
                            kind={tg.kind}
                            id={tg.memberIds[0] || tg.id}
                            size={20}
                            customTextureUrl={
                              registryMap.get(tg.memberIds[0])?.customTextureDataUrl
                            }
                          />
                          <div style={{ overflow: "hidden", flex: 1 }}>
                            <div
                              style={{
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                color: "#eab308",
                                fontWeight: 500,
                              }}
                            >
                              {tg.id}
                            </div>
                            <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>
                              {tg.memberIds.length} entries
                            </div>
                          </div>
                          {tg.isCustom && (
                            <div style={{ display: "flex", gap: 4 }}>
                              <Pencil
                                size={12}
                                style={{ cursor: "pointer", opacity: 0.75 }}
                                onClick={(e) => openEditTagModal(e, tg)}
                              />
                              <Trash2
                                size={12}
                                style={{ cursor: "pointer", color: "var(--danger-text)" }}
                                onClick={(e) => handleDeleteCustomEntry(e, "tag", tg.id)}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                );
              })}

            {leftTab === "recipeTypes" &&
              groupedTypesByMod.map(([modId, list]) => {
                const isOpen = Boolean(expandedMods[modId]);
                return (
                  <div key={modId}>
                    <div
                      onClick={() => setExpandedMods((p) => ({ ...p, [modId]: !p[modId] }))}
                      style={{
                        padding: "5px 10px",
                        fontSize: 12,
                        fontWeight: 600,
                        color: "var(--text-primary)",
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                        cursor: "pointer",
                        background: "var(--bg-main)",
                      }}
                    >
                      {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      <span>{modId}</span>
                      <span
                        style={{
                          marginLeft: "auto",
                          fontSize: 11,
                          color: "var(--text-secondary)",
                        }}
                      >
                        {list.length}
                      </span>
                    </div>
                    {isOpen &&
                      list.map((rt) => (
                        <div
                          key={rt.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData(
                              "application/assemblyflow",
                              JSON.stringify({
                                dragType: "recipeType",
                                id: rt.id,
                              })
                            );
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 6,
                            padding: "5px 10px 5px 20px",
                            fontSize: 12,
                            cursor: "grab",
                          }}
                          className="project-row"
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 6, overflow: "hidden" }}>
                            {rt.customTextureDataUrl && (
                              <ResourceIcon
                                kind="item"
                                id={rt.id}
                                size={16}
                                customTextureUrl={rt.customTextureDataUrl}
                              />
                            )}
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                              {rt.name || rt.id}
                            </span>
                          </div>
                          {rt.isCustom && (
                            <div style={{ display: "flex", gap: 4 }}>
                              <Pencil
                                size={12}
                                style={{ cursor: "pointer", opacity: 0.75 }}
                                onClick={(e) => openEditRecipeTypeModal(e, rt)}
                              />
                              <Trash2
                                size={12}
                                style={{ cursor: "pointer", color: "var(--danger-text)" }}
                                onClick={(e) => handleDeleteCustomEntry(e, "recipeType", rt.id)}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                );
              })}
          </div>
        </div>

        {/* ================= 中央エリア ================= */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div
            style={{
              height: 32,
              background: "var(--bg-tab-bar)",
              borderBottom: "1px solid var(--border-color)",
              display: "flex",
              alignItems: "center",
              overflowX: "auto",
            }}
          >
            {flowTabs.map((tab) => {
              const isActive = tab.id === activeFlowId;
              return (
                <div
                  key={tab.id}
                  onClick={async () => {
                    if (tab.id === activeFlowId) return;
                    if (isDirty) await handleSaveCurrentFlow();
                    await switchFlowTab(tab.id, tab.name);
                  }}
                  onDoubleClick={() => {
                    setRenamingTabId(tab.id);
                    setRenameText(tab.name);
                  }}
                  style={{
                    height: "100%",
                    padding: "0 12px",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12,
                    cursor: "pointer",
                    backgroundColor: isActive ? "var(--bg-main)" : "var(--bg-sidebar)",
                    borderRight: "1px solid var(--border-color)",
                    borderTop: isActive
                      ? "2px solid var(--accent-blue)"
                      : "2px solid transparent",
                    color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
                    fontWeight: isActive ? 600 : 400,
                  }}
                >
                  {renamingTabId === tab.id ? (
                    <input
                      autoFocus
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      onBlur={async () => {
                        const nextName = renameText.trim() || tab.name;
                        setFlowTabs((prev) =>
                          prev.map((t) => (t.id === tab.id ? { ...t, name: nextName } : t))
                        );
                        if (isActive) {
                          setActiveFlowName(nextName);
                          await handleSaveCurrentFlow(nextName);
                        }
                        setRenamingTabId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      style={{
                        background: "var(--bg-input)",
                        border: "1px solid var(--accent-blue)",
                        color: "var(--text-primary)",
                        fontSize: 12,
                        width: 110,
                        padding: "1px 4px",
                      }}
                    />
                  ) : (
                    <span title={t("ws.rename_tab_hint")}>
                      {tab.name}
                      {isActive && isDirty ? " ●" : ""}
                    </span>
                  )}
                  {flowTabs.length > 1 && (
                    <X
                      size={12}
                      style={{ opacity: 0.7 }}
                      onClick={(e) => handleDeleteFlowTab(e, tab.id)}
                    />
                  )}
                </div>
              );
            })}

            <button
              onClick={handleCreateNewFlowTab}
              title={t("ws.add_flow_title")}
              style={{
                background: "transparent",
                border: "none",
                color: "var(--text-secondary)",
                cursor: "pointer",
                padding: "0 10px",
                display: "flex",
                alignItems: "center",
                gap: 4,
                fontSize: 12,
              }}
            >
              <FilePlus2 size={14} />
              <span>{t("ws.add_flow")}</span>
            </button>
          </div>

          <div style={{ flex: 1, height: "100%", position: "relative" }}>
            {/* キャンバス内検索バー */}
            {canvasSearchOpen && (
              <div
                style={{
                  position: "absolute",
                  top: 12,
                  right: 16,
                  zIndex: 300,
                  backgroundColor: "var(--bg-sidebar)",
                  border: "1px solid var(--border-color)",
                  borderRadius: 6,
                  padding: "6px 10px",
                  boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                }}
              >
                <Search size={13} color="var(--text-secondary)" />
                <input
                  autoFocus
                  placeholder="ノード内のアイテム・機械を検索..."
                  value={canvasSearchQuery}
                  onChange={(e) => {
                    setCanvasSearchQuery(e.target.value);
                    setCanvasSearchIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      jumpToCanvasMatch(e.shiftKey ? canvasSearchIndex - 1 : canvasSearchIndex + 1);
                    }
                  }}
                  style={{
                    background: "var(--bg-input)",
                    border: "1px solid var(--border-color)",
                    color: "var(--text-primary)",
                    padding: "3px 6px",
                    borderRadius: 4,
                    width: 200,
                    outline: "none",
                  }}
                />
                <span style={{ color: "var(--text-secondary)", fontSize: 11 }}>
                  {canvasMatchedNodeIds.length > 0
                    ? `${(canvasSearchIndex % canvasMatchedNodeIds.length) + 1}/${canvasMatchedNodeIds.length}`
                    : "0/0"}
                </span>
                <button
                  className="btn"
                  style={{ padding: "2px 6px", fontSize: 11 }}
                  onClick={() => jumpToCanvasMatch(canvasSearchIndex + 1)}
                >
                  次へ
                </button>
                <X
                  size={14}
                  style={{ cursor: "pointer" }}
                  onClick={() => {
                    setCanvasSearchOpen(false);
                    setCanvasSearchQuery("");
                  }}
                />
              </div>
            )}

            <ReactFlow
              nodes={renderedNodes}
              edges={validatedEdges}
              onNodesChange={wrappedOnNodesChange}
              onEdgesChange={wrappedOnEdgesChange}
              onConnect={onConnect}
              onDrop={onDrop}
              onDragOver={onDragOver}
              onNodeClick={(_, node) => {
                setSelectedNodeId(node.id);
                setContextMenu(null);
              }}
              onNodeContextMenu={handleNodeContextMenu}
              onEdgeContextMenu={handleEdgeContextMenu}
              onPaneClick={() => {
                setSelectedNodeId(null);
                setContextMenu(null);
              }}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              multiSelectionKeyCode="Shift"
              selectionOnDrag
              deleteKeyCode={["Backspace", "Delete"]}
              snapToGrid={gridStep > 0}
              snapGrid={[gridStep || 16, gridStep || 16]}
              fitView
            >
              {gridStep > 0 && (
                <Background
                  variant={BackgroundVariant.Lines}
                  gap={gridStep}
                  lineWidth={1}
                  color="rgba(148, 163, 184, 0.18)"
                />
              )}
              <Controls />
              <MiniMap
                style={{
                  background: "var(--bg-sidebar)",
                  border: "1px solid var(--border-color)",
                }}
              />
            </ReactFlow>
          </div>
        </div>

        {/* ================= 右サイドバー（幅可変・カラー履歴＆プリセット付き） ================= */}
        {selectedRecipe && (
          <>
            <div
              onMouseDown={startResizeInspector}
              style={{
                width: 5,
                cursor: "ew-resize",
                backgroundColor: "var(--border-color)",
                transition: "background-color 0.15s",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--accent-blue)")}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "var(--border-color)")}
            />
            <div
              style={{
                width: inspectorWidth,
                background: "var(--bg-sidebar)",
                padding: 14,
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: 14,
                fontSize: 12,
              }}
            >
              <div
                style={{
                  fontWeight: 600,
                  fontSize: 13,
                  borderBottom: "1px solid var(--border-color)",
                  paddingBottom: 8,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span>{t("ws.inspector.title")}</span>
                <button
                  className="btn"
                  style={{ padding: "2px 8px", fontSize: 11, color: "var(--danger-text)" }}
                  onClick={() => selectedNodeId && handleDeleteNode(selectedNodeId)}
                >
                  <Trash2 size={12} /> {t("common.delete")}
                </button>
              </div>

              <div>
                <div style={{ color: "var(--text-secondary)", marginBottom: 4 }}>
                  {t("ws.inspector.recipe_type")}
                </div>
                <input
                  className="form-input"
                  style={{ width: "100%" }}
                  value={selectedRecipe.type}
                  onChange={(e) => updateSelectedRecipe((r) => ({ ...r, type: e.target.value }))}
                />
              </div>

              {/* 入力スロット */}
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span style={{ color: "var(--text-secondary)" }}>
                    {t("ws.inspector.inputs")}
                  </span>
                  <button
                    className="btn"
                    style={{ padding: "2px 6px", fontSize: 11 }}
                    onClick={() =>
                      updateSelectedRecipe((r) => ({
                        ...r,
                        inputs: [...r.inputs, { kind: "item", id: "", amount: 1 }],
                      }))
                    }
                  >
                    + {t("common.add")}
                  </button>
                </div>
                {selectedRecipe.inputs.map((slot, idx) => (
                  <div key={idx} style={{ display: "flex", gap: 4, marginBottom: 6 }}>
                    <select
                      className="form-input"
                      style={{ width: 65, padding: 4 }}
                      value={slot.kind}
                      onChange={(e) =>
                        updateSelectedRecipe((r) => {
                          r.inputs[idx].kind = e.target.value as ResourceKind;
                          return r;
                        })
                      }
                    >
                      <option value="item">Item</option>
                      <option value="fluid">Fluid</option>
                      <option value="gas">Gas</option>
                    </select>
                    <input
                      className="form-input"
                      style={{ flex: 1, padding: 4 }}
                      placeholder={t("ws.inspector.empty_slot")}
                      value={slot.id}
                      onChange={(e) =>
                        updateSelectedRecipe((r) => {
                          const val = e.target.value;
                          r.inputs[idx].id = val;
                          r.inputs[idx].acceptedIds = val.startsWith("#")
                            ? tagMap.get(val)?.memberIds || [val]
                            : [val];
                          return r;
                        })
                      }
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      className="form-input"
                      style={{ width: 54, padding: 4 }}
                      value={slot.amount === 0 ? "" : String(slot.amount)}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/[^0-9]/g, "");
                        const num = digits === "" ? 0 : parseInt(digits, 10);
                        updateSelectedRecipe((r) => {
                          r.inputs[idx].amount = num;
                          return r;
                        });
                      }}
                      onBlur={() => {
                        if (!slot.amount || slot.amount < 1) {
                          updateSelectedRecipe((r) => {
                            r.inputs[idx].amount = 1;
                            return r;
                          });
                        }
                      }}
                    />
                    <button
                      className="btn"
                      style={{ padding: "2px 6px" }}
                      onClick={() =>
                        updateSelectedRecipe((r) => {
                          r.inputs.splice(idx, 1);
                          return r;
                        })
                      }
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>

              {/* 出力スロット */}
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span style={{ color: "var(--text-secondary)" }}>
                    {t("ws.inspector.outputs")}
                  </span>
                  <button
                    className="btn"
                    style={{ padding: "2px 6px", fontSize: 11 }}
                    onClick={() =>
                      updateSelectedRecipe((r) => ({
                        ...r,
                        outputs: [
                          ...r.outputs,
                          { kind: "item", id: "", amount: 1, chance: 1.0 },
                        ],
                      }))
                    }
                  >
                    + {t("common.add")}
                  </button>
                </div>
                {selectedRecipe.outputs.map((slot, idx) => (
                  <div key={idx} style={{ display: "flex", gap: 4, marginBottom: 6 }}>
                    <input
                      className="form-input"
                      style={{ flex: 1, padding: 4 }}
                      placeholder={t("ws.inspector.empty_slot")}
                      value={slot.id}
                      onChange={(e) =>
                        updateSelectedRecipe((r) => {
                          r.outputs[idx].id = e.target.value;
                          return r;
                        })
                      }
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      className="form-input"
                      style={{ width: 50, padding: 4 }}
                      value={slot.amount === 0 ? "" : String(slot.amount)}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/[^0-9]/g, "");
                        const num = digits === "" ? 0 : parseInt(digits, 10);
                        updateSelectedRecipe((r) => {
                          r.outputs[idx].amount = num;
                          return r;
                        });
                      }}
                      onBlur={() => {
                        if (!slot.amount || slot.amount < 1) {
                          updateSelectedRecipe((r) => {
                            r.outputs[idx].amount = 1;
                            return r;
                          });
                        }
                      }}
                    />
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      className="form-input"
                      style={{ width: 52, padding: 4 }}
                      value={slot.chance ?? 1.0}
                      onChange={(e) =>
                        updateSelectedRecipe((r) => {
                          r.outputs[idx].chance = Number(e.target.value);
                          return r;
                        })
                      }
                    />
                    <button
                      className="btn"
                      style={{ padding: "2px 6px" }}
                      onClick={() =>
                        updateSelectedRecipe((r) => {
                          r.outputs.splice(idx, 1);
                          return r;
                        })
                      }
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>

              {/* 汎用プロパティ（カラーピッカー ＋ テンプレ＆使用履歴付き） */}
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span style={{ color: "var(--text-secondary)" }}>
                    {t("ws.inspector.properties")}
                  </span>
                  <button
                    className="btn"
                    style={{ padding: "2px 6px", fontSize: 11 }}
                    onClick={() =>
                      updateSelectedRecipe((r) => ({
                        ...r,
                        properties: [
                          ...r.properties,
                          { key: "EU/t", value: "30 EU/t (LV)", color: "#ef4444" },
                        ],
                      }))
                    }
                  >
                    + {t("common.add")}
                  </button>
                </div>

                {selectedRecipe.properties.map((prop, idx) => (
                  <div
                    key={idx}
                    style={{
                      background: "var(--bg-main)",
                      border: "1px solid var(--border-color)",
                      borderRadius: 6,
                      padding: 6,
                      marginBottom: 8,
                    }}
                  >
                    <div style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 5 }}>
                      <input
                        type="color"
                        title="カスタム文字色"
                        value={prop.color && prop.color.startsWith("#") ? prop.color : "#dfe1e5"}
                        onChange={(e) => applyPropColor(idx, e.target.value)}
                        style={{
                          width: 24,
                          height: 24,
                          padding: 0,
                          border: "1px solid var(--border-color)",
                          borderRadius: 4,
                          background: "transparent",
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                      />
                      <input
                        className="form-input"
                        style={{ width: 68, padding: 4 }}
                        value={prop.key}
                        onChange={(e) =>
                          updateSelectedRecipe((r) => {
                            r.properties[idx].key = e.target.value;
                            return r;
                          })
                        }
                      />
                      <input
                        className="form-input"
                        style={{ flex: 1, padding: 4 }}
                        value={prop.value}
                        onChange={(e) =>
                          updateSelectedRecipe((r) => {
                            r.properties[idx].value = e.target.value;
                            return r;
                          })
                        }
                      />
                      <button
                        className="btn"
                        style={{ padding: "2px 6px" }}
                        onClick={() =>
                          updateSelectedRecipe((r) => {
                            r.properties.splice(idx, 1);
                            return r;
                          })
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                      {PRESET_COLORS.map((c) => (
                        <div
                          key={c}
                          title={`プリセット: ${c}`}
                          onClick={() => applyPropColor(idx, c)}
                          style={{
                            width: 13,
                            height: 13,
                            borderRadius: 3,
                            backgroundColor: c,
                            border:
                              prop.color?.toLowerCase() === c
                                ? "2px solid #ffffff"
                                : "1px solid rgba(0,0,0,0.4)",
                            cursor: "pointer",
                          }}
                        />
                      ))}
                      <span style={{ fontSize: 10, color: "var(--text-secondary)", marginLeft: 4 }}>
                        履歴:
                      </span>
                      {recentColors.slice(0, 5).map((rc) => (
                        <div
                          key={`hist-${rc}`}
                          title={`履歴: ${rc}`}
                          onClick={() => applyPropColor(idx, rc)}
                          style={{
                            width: 13,
                            height: 13,
                            borderRadius: "50%",
                            backgroundColor: rc,
                            border: "1px solid rgba(255,255,255,0.4)",
                            cursor: "pointer",
                          }}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      {/* ================= ノード右クリックメニュー ================= */}
      {contextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            top: contextMenu.y,
            left: contextMenu.x,
            width: 200,
            backgroundColor: "var(--bg-main)",
            border: "1px solid var(--border-color)",
            borderRadius: 6,
            boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
            padding: "4px 0",
            zIndex: 500,
            fontSize: 12,
          }}
        >
          <div
            className="project-row"
            style={{ padding: "6px 12px", borderRadius: 0 }}
            onClick={() => handleDuplicateNode(contextMenu.nodeId)}
          >
            <Copy size={14} />
            <span>{t("ws.ctx.duplicate")}</span>
          </div>
          <div
            className="project-row"
            style={{ padding: "6px 12px", borderRadius: 0 }}
            onClick={() => handleDisconnectNode(contextMenu.nodeId)}
          >
            <Unlink size={14} />
            <span>{t("ws.ctx.disconnect")}</span>
          </div>
          <div style={{ height: 1, background: "var(--border-color)", margin: "4px 0" }} />
          <div
            className="project-row"
            style={{ padding: "6px 12px", borderRadius: 0, color: "var(--danger-text)" }}
            onClick={() => handleDeleteNode(contextMenu.nodeId)}
          >
            <Trash2 size={14} />
            <span>{t("ws.ctx.delete")}</span>
          </div>
        </div>
      )}

      {/* ================= 読み込み・再同期進捗モーダル ================= */}
      {loadingProgress && (
        <div className="modal-overlay">
          <div className="modal-window" style={{ width: 440 }}>
            <div className="modal-header">
              <span>{loadingProgress.title}</span>
            </div>
            <div className="modal-body" style={{ gap: 14 }}>
              <div style={{ fontSize: 13 }}>{loadingProgress.label}</div>
              <div
                style={{
                  width: "100%",
                  height: 8,
                  backgroundColor: "var(--bg-input)",
                  borderRadius: 4,
                  overflow: "hidden",
                  border: "1px solid var(--border-color)",
                }}
              >
                <div
                  style={{
                    width: `${(loadingProgress.stepIndex / loadingProgress.totalSteps) * 100}%`,
                    height: "100%",
                    backgroundColor: "var(--accent-blue)",
                    transition: "width 0.2s ease",
                  }}
                />
              </div>
              <div style={{ fontSize: 11, color: "var(--text-secondary)", textAlign: "right" }}>
                Step {loadingProgress.stepIndex} / {loadingProgress.totalSteps}
              </div>
            </div>
            <div className="modal-footer">
              <button
                className="btn"
                onClick={() => {
                  cancelSyncRef.current = true;
                  const wasResync = loadingProgress.isResync;
                  setLoadingProgress(null);
                  if (!wasResync) onBackToWelcome();
                }}
              >
                {t("common.cancel")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= R / Shift+R / U キー レシピ検索モーダル ================= */}
      {ruModal && (
        <div className="modal-overlay">
          <div
            className="modal-window"
            style={{ width: 660, maxHeight: "80vh", display: "flex", flexDirection: "column" }}
          >
            <div className="modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ResourceIcon kind={ruModal.targetKind} id={ruModal.targetId} size={20} />
                <span>
                  {t(
                    ruModal.mode === "U"
                      ? "ws.ru.uses"
                      : !ruModal.forceNewPlace && ruModal.anchorNodeId
                      ? "ws.ru.recipes_replace"
                      : "ws.ru.recipes_new",
                    { id: ruModal.targetId, count: ruModal.matches.length }
                  )}
                </span>
              </div>
              <X size={16} style={{ cursor: "pointer" }} onClick={() => setRuModal(null)} />
            </div>
            <div
              style={{
                padding: 16,
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              {ruModal.matches.length === 0 ? (
                <div style={{ color: "var(--text-secondary)", fontSize: 13 }}>
                  {t("ws.ru.not_found")}
                </div>
              ) : (
                ruModal.matches.slice(0, 50).map((rec, i) => (
                  <div
                    key={i}
                    style={{
                      background: "var(--bg-sidebar)",
                      border: "1px solid var(--border-color)",
                      borderRadius: 6,
                      padding: 10,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div
                        style={{
                          fontSize: 11,
                          color: "var(--accent-blue)",
                          fontWeight: 600,
                          marginBottom: 6,
                        }}
                      >
                        {rec.type} ({rec.recipeId})
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        {rec.inputs.map((s, idx) => (
                          <div
                            key={idx}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 4,
                              background: "var(--bg-main)",
                              border: "1px solid var(--border-color)",
                              padding: "2px 6px",
                              borderRadius: 4,
                              fontSize: 11,
                            }}
                          >
                            <ResourceIcon kind={s.kind} id={s.id} size={16} />
                            <span>
                              {s.id ? s.id.split(":")[1] || s.id : "Empty"} x{s.amount}
                            </span>
                          </div>
                        ))}
                        <span style={{ color: "var(--text-secondary)" }}>→</span>
                        {rec.outputs.map((s, idx) => (
                          <div
                            key={idx}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 4,
                              background: "var(--bg-main)",
                              border: "1px solid var(--border-color)",
                              padding: "2px 6px",
                              borderRadius: 4,
                              fontSize: 11,
                            }}
                          >
                            <ResourceIcon kind={s.kind} id={s.id} size={16} />
                            <span>
                              {s.id ? s.id.split(":")[1] || s.id : "Empty"} x{s.amount}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <button
                      className="btn btn-primary"
                      onClick={() => handlePlaceFromModal(rec)}
                    >
                      {t(
                        ruModal.mode === "R" && !ruModal.forceNewPlace && ruModal.anchorNodeId
                          ? "ws.ru.replace"
                          : "ws.ru.place"
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= カスタムアイテム / タグ / レシピタイプ 作成・編集モーダル ================= */}
      {customModal && (
        <div className="modal-overlay">
          <div className="modal-window" style={{ width: 470 }}>
            <div className="modal-header">
              <span>
                {t(
                  customModal.type === "item"
                    ? customModal.editTargetId
                      ? "ws.custom.item_edit"
                      : "ws.custom.item_create"
                    : customModal.type === "tag"
                    ? customModal.editTargetId
                      ? "ws.custom.tag_edit"
                      : "ws.custom.tag_create"
                    : customModal.editTargetId
                    ? "ws.custom.rt_edit"
                    : "ws.custom.rt_create"
                )}
              </span>
              <X size={16} style={{ cursor: "pointer" }} onClick={() => setCustomModal(null)} />
            </div>
            <div className="modal-body">
              {(customModal.type === "item" || customModal.type === "tag") && (
                <div className="form-row">
                  <div className="form-label">{t("ws.custom.kind")}</div>
                  <select
                    className="form-input"
                    value={customKind}
                    onChange={(e) => setCustomKind(e.target.value as ResourceKind)}
                  >
                    <option value="item">Item</option>
                    <option value="fluid">Fluid</option>
                    {customModal.type === "item" && <option value="gas">Gas</option>}
                  </select>
                </div>
              )}

              <div className="form-row">
                <div className="form-label">{t("ws.custom.id")}</div>
                <input
                  className="form-input"
                  value={customId}
                  onChange={(e) => setCustomId(e.target.value)}
                />
              </div>

              {customModal.type !== "tag" && (
                <div className="form-row">
                  <div className="form-label">{t("ws.custom.name")}</div>
                  <input
                    className="form-input"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                  />
                </div>
              )}

              {customModal.type !== "tag" && (
                <div className="form-row">
                  <div className="form-label">テクスチャ:</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <ResourceIcon
                      kind={customKind}
                      id={customId}
                      size={28}
                      customTextureUrl={customTextureUrl}
                    />
                    <label className="btn" style={{ fontSize: 11, padding: "4px 10px" }}>
                      画像を選択
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        style={{ display: "none" }}
                        onChange={handleTextureUpload}
                      />
                    </label>
                    {customTextureUrl && (
                      <button
                        className="btn"
                        style={{ fontSize: 11, padding: "4px 8px" }}
                        onClick={() => setCustomTextureUrl(undefined)}
                      >
                        解除
                      </button>
                    )}
                  </div>
                </div>
              )}

              {customModal.type === "tag" && (
                <div>
                  <div style={{ fontSize: 12, marginBottom: 6 }}>
                    {t("ws.custom.tag_members")}
                  </div>
                  <textarea
                    className="form-input"
                    rows={4}
                    style={{ width: "100%", resize: "vertical", fontFamily: "monospace" }}
                    value={customTagMembers}
                    onChange={(e) => setCustomTagMembers(e.target.value)}
                  />
                </div>
              )}

              {customModal.type === "recipeType" && (
                <div
                  style={{
                    borderTop: "1px solid var(--border-color)",
                    paddingTop: 12,
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600 }}>
                    {t("ws.custom.rt_template")}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <label style={{ fontSize: 11, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span>Item Input:</span>
                      <input
                        type="number"
                        min={0}
                        max={27}
                        className="form-input"
                        style={{ width: 60, padding: 4 }}
                        value={rtItemIn}
                        onChange={(e) => setRtItemIn(Number(e.target.value))}
                      />
                    </label>
                    <label style={{ fontSize: 11, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span>Item Output:</span>
                      <input
                        type="number"
                        min={1}
                        max={16}
                        className="form-input"
                        style={{ width: 60, padding: 4 }}
                        value={rtItemOut}
                        onChange={(e) => setRtItemOut(Number(e.target.value))}
                      />
                    </label>
                    <label style={{ fontSize: 11, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span>Fluid Input:</span>
                      <input
                        type="number"
                        min={0}
                        max={16}
                        className="form-input"
                        style={{ width: 60, padding: 4 }}
                        value={rtFluidIn}
                        onChange={(e) => setRtFluidIn(Number(e.target.value))}
                      />
                    </label>
                    <label style={{ fontSize: 11, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span>Fluid Output:</span>
                      <input
                        type="number"
                        min={0}
                        max={16}
                        className="form-input"
                        style={{ width: 60, padding: 4 }}
                        value={rtFluidOut}
                        onChange={(e) => setRtFluidOut(Number(e.target.value))}
                      />
                    </label>
                    <label style={{ fontSize: 11, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span>Gas Input:</span>
                      <input
                        type="number"
                        min={0}
                        max={16}
                        className="form-input"
                        style={{ width: 60, padding: 4 }}
                        value={rtGasIn}
                        onChange={(e) => setRtGasIn(Number(e.target.value))}
                      />
                    </label>
                  </div>
                  <div className="form-row">
                    <div className="form-label" style={{ fontSize: 11 }}>
                      Default Props:
                    </div>
                    <input
                      className="form-input"
                      style={{ fontSize: 12 }}
                      value={rtDefaultProps}
                      onChange={(e) => setRtDefaultProps(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={() => setCustomModal(null)}>
                {t("common.cancel")}
              </button>
              <button className="btn btn-primary" onClick={handleSaveCustomEntry}>
                {t(customModal.editTargetId ? "common.update" : "common.add")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= ショートカットキー設定モーダル ================= */}
      {keybindModalOpen && (
        <KeybindModal
          keybinds={keybinds}
          onChange={(next) => {
            setKeybinds(next);
            saveKeybinds(next);
          }}
          onClose={() => setKeybindModalOpen(false)}
        />
      )}
    </div>
  );
}

export function Workspace(props: WorkspaceProps) {
  return (
    <ReactFlowProvider>
      <WorkspaceInner {...props} />
    </ReactFlowProvider>
  );
}