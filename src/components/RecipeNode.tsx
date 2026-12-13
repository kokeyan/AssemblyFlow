import React from "react";
import { Handle, Position, NodeProps } from "@xyflow/react";
import { RecipeData, RecipeSlot, RegistryEntry, ResourceKind, TagEntry } from "../types";
import { ResourceIcon } from "./ResourceIcon";
import { createTranslator, getEntryDisplayName, LanguageCode } from "../i18n";

export interface RecipeNodeData extends Record<string, unknown> {
  recipe: RecipeData;
  invalidInputIndices: number[];
  registryMap: Map<string, RegistryEntry>;
  tagMap: Map<string, TagEntry>;
  language: LanguageCode;
  isSearchMatch?: boolean;
  onHoverSlot: (
    slot: {
      kind: ResourceKind;
      id: string;
      nodeId: string;
      slotIndex: number;
      side: "input" | "output";
    } | null
  ) => void;
  onDropToSlot: (
    nodeId: string,
    side: "input" | "output",
    slotIndex: number,
    payload: { kind: ResourceKind; id: string; acceptedIds?: string[] }
  ) => void;
  onChangeSlotAmount: (
    nodeId: string,
    side: "input" | "output",
    slotIndex: number,
    delta: number
  ) => void;
}

export const RecipeNode = React.memo(function RecipeNode({ id, data, selected }: NodeProps) {
  const nodeData = data as RecipeNodeData;
  const {
    recipe,
    invalidInputIndices,
    registryMap,
    tagMap,
    language,
    isSearchMatch,
    onHoverSlot,
    onDropToSlot,
    onChangeSlotAmount,
  } = nodeData;
  const t = createTranslator(language || "ja_jp");

  const isShaped = recipe.shape === "shaped";
  const isMultiCol = !isShaped && recipe.inputs.length >= 6;
  const gridCols = 3;
  const nodeWidth = isShaped ? 368 : isMultiCol ? 432 : 304;

  const SLOT_HEIGHT = 38;
  const ROW_GAP = 6;
  const HEADER_HEIGHT = 30;
  const BODY_PADDING_TOP = 10;

  const getHandleTopPx = (idx: number, isInput: boolean) => {
    if (isInput && isShaped) {
      const row = Math.floor(idx / 3);
      return HEADER_HEIGHT + BODY_PADDING_TOP + row * (SLOT_HEIGHT + 4) + SLOT_HEIGHT / 2;
    }
    if (isInput && isMultiCol) {
      const row = Math.floor(idx / 2);
      return HEADER_HEIGHT + BODY_PADDING_TOP + row * (SLOT_HEIGHT + ROW_GAP) + SLOT_HEIGHT / 2;
    }
    return HEADER_HEIGHT + BODY_PADDING_TOP + idx * (SLOT_HEIGHT + ROW_GAP) + SLOT_HEIGHT / 2;
  };

  const formatAmount = (kind: string, amount: number) => {
    if (kind === "fluid" || kind === "gas") return `${amount} mB`;
    return amount > 1 ? `x${amount}` : "";
  };

  const handleSlotDrop = (
    e: React.DragEvent,
    side: "input" | "output",
    idx: number
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const raw = e.dataTransfer.getData("application/assemblyflow");
    if (!raw) return;
    const payload = JSON.parse(raw);
    if ((payload.dragType === "item" || payload.dragType === "tag") && payload.id) {
      onDropToSlot(id, side, idx, {
        kind: payload.kind || "item",
        id: payload.id,
        acceptedIds: payload.acceptedIds,
      });
    }
  };

  const handleSlotWheel = (
    e: React.WheelEvent,
    side: "input" | "output",
    slot: RecipeSlot,
    idx: number
  ) => {
    if (!e.shiftKey || !slot.id) return;
    e.preventDefault();
    e.stopPropagation();
    const dir = e.deltaY < 0 ? 1 : -1;
    const step =
      slot.kind === "item"
        ? e.ctrlKey
          ? 16
          : 1
        : e.ctrlKey
        ? 1000
        : 100;
    onChangeSlotAmount(id, side, idx, dir * step);
  };

  const renderSlotBox = (slot: RecipeSlot, idx: number, side: "input" | "output") => {
    const isInput = side === "input";
    const isInvalid = isInput && invalidInputIndices.includes(idx);
    const isEmpty = !slot.id;
    const isTag = slot.id.startsWith("#");
    const tagInfo = isTag ? tagMap?.get(slot.id) : undefined;
    const iconTargetId = isTag
      ? tagInfo?.memberIds?.[0] || slot.acceptedIds?.[0] || slot.id
      : slot.id;
    const info = iconTargetId ? registryMap.get(iconTargetId) : undefined;
    const hasChance = !isInput && slot.chance !== undefined && slot.chance < 1.0;

    const kindBorder =
      slot.kind === "fluid"
        ? "#2563eb"
        : slot.kind === "gas"
        ? "#059669"
        : isTag
        ? "#d97706"
        : "var(--border-color)";

    const displayLabel = isTag
      ? slot.id
      : getEntryDisplayName(info, slot.id, language || "ja_jp");

    const amountStr = formatAmount(slot.kind, slot.amount);

    return (
      <div
        key={`${side}-${idx}`}
        className="nowheel"
        title={!isEmpty ? t("node.wheel_hint") : undefined}
        onWheelCapture={(e) => handleSlotWheel(e, side, slot, idx)}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => handleSlotDrop(e, side, idx)}
        onMouseEnter={() =>
          !isEmpty &&
          onHoverSlot({ kind: slot.kind, id: slot.id, nodeId: id, slotIndex: idx, side })
        }
        onMouseLeave={() => onHoverSlot(null)}
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          gap: 6,
          height: SLOT_HEIGHT,
          backgroundColor: isInvalid
            ? "rgba(239, 68, 68, 0.22)"
            : isEmpty
            ? "var(--bg-slot-empty)"
            : "var(--bg-slot)",
          border: isInvalid
            ? "1px solid #ef4444"
            : isEmpty
            ? `1px dashed ${kindBorder}`
            : `1px solid ${kindBorder}`,
          boxShadow: isInvalid ? "0 0 10px rgba(239, 68, 68, 0.7)" : "none",
          borderRadius: 5,
          padding: "0 6px",
          overflow: "hidden",
        }}
      >
        {isEmpty ? (
          <div style={{ fontSize: 10, color: "var(--text-secondary)", paddingLeft: 4 }}>
            {t("node.empty_slot", { kind: slot.kind.toUpperCase() })}
          </div>
        ) : (
          <>
            <ResourceIcon
              kind={slot.kind}
              id={iconTargetId}
              size={22}
              customTextureUrl={info?.customTextureDataUrl}
            />
            <div style={{ overflow: "hidden", flex: 1, lineHeight: 1.2 }}>
              <div
                style={{
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  color: isTag ? "#fbbf24" : undefined,
                  fontWeight: isTag ? 600 : 400,
                }}
              >
                {displayLabel}
              </div>
              {(amountStr || hasChance) && (
                <div style={{ fontSize: 10, color: "var(--text-secondary)", display: "flex", gap: 4 }}>
                  {amountStr && <span>{amountStr}</span>}
                  {hasChance && (
                    <span style={{ color: "#eab308", fontWeight: 600 }}>
                      {Math.round(slot.chance! * 100)}%
                    </span>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div
      className={`recipe-node ${selected ? "selected" : ""}`}
      style={{
        position: "relative",
        width: nodeWidth,
        backgroundColor: "var(--bg-card)",
        border: isSearchMatch
          ? "2px solid #facc15"
          : selected
          ? "2px solid var(--accent-blue)"
          : "1px solid var(--border-color)",
        borderRadius: 8,
        boxShadow: isSearchMatch
          ? "0 0 18px rgba(250, 204, 21, 0.65)"
          : "0 6px 18px rgba(0,0,0,0.22)",
        fontSize: 12,
        color: "var(--text-primary)",
      }}
    >
      {recipe.inputs.map((slot, idx) => {
        const isInvalid = invalidInputIndices.includes(idx);
        return (
          <Handle
            key={`handle-in-${idx}`}
            type="target"
            position={Position.Left}
            id={`in-${idx}`}
            style={{
              width: 10,
              height: 10,
              top: getHandleTopPx(idx, true),
              left: -6,
              background: isInvalid
                ? "#ef4444"
                : slot.kind === "fluid"
                ? "#3b82f6"
                : slot.kind === "gas"
                ? "#10b981"
                : "#60a5fa",
              border: "2px solid var(--bg-card)",
              zIndex: 10,
            }}
          />
        );
      })}

      {recipe.outputs.map((slot, idx) => (
        <Handle
          key={`handle-out-${idx}`}
          type="source"
          position={Position.Right}
          id={`out-${idx}`}
          style={{
            width: 10,
            height: 10,
            top: getHandleTopPx(idx, false),
            right: -6,
            background:
              slot.kind === "fluid"
                ? "#3b82f6"
                : slot.kind === "gas"
                ? "#10b981"
                : "#34d399",
            border: "2px solid var(--bg-card)",
            zIndex: 10,
          }}
        />
      ))}

      <div
        style={{
          height: HEADER_HEIGHT,
          backgroundColor: "var(--bg-sidebar)",
          padding: "0 10px",
          borderBottom: "1px solid var(--border-color)",
          borderTopLeftRadius: 7,
          borderTopRightRadius: 7,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          fontWeight: 600,
          color: recipe.type === "No Recipes" ? "#f87171" : "var(--text-secondary)",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {recipe.type}
        </span>
        {recipe.shape === "shaped" && (
          <span
            style={{
              fontSize: 10,
              background: "var(--bg-selected)",
              color: "var(--text-primary)",
              padding: "1px 6px",
              borderRadius: 4,
              flexShrink: 0,
            }}
          >
            {t("node.shaped_badge")}
          </span>
        )}
        {recipe.shape === "shapeless" && (
          <span
            style={{
              fontSize: 10,
              background: "var(--bg-btn)",
              color: "var(--text-primary)",
              padding: "1px 6px",
              borderRadius: 4,
              flexShrink: 0,
            }}
          >
            {t("node.shapeless_badge")}
          </span>
        )}
      </div>

      <div
        style={{
          display: "flex",
          padding: `${BODY_PADDING_TOP}px 10px`,
          gap: 12,
          justifyContent: "space-between",
        }}
      >
        <div
          style={
            isShaped
              ? {
                  display: "grid",
                  gridTemplateColumns: `repeat(${gridCols}, minmax(68px, 1fr))`,
                  gap: 4,
                  flex: 1,
                }
              : isMultiCol
              ? {
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(120px, 1fr))",
                  gap: ROW_GAP,
                  flex: 1,
                }
              : {
                  display: "flex",
                  flexDirection: "column",
                  gap: ROW_GAP,
                  flex: 1,
                }
          }
        >
          {recipe.inputs.map((slot, idx) => renderSlotBox(slot, idx, "input"))}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: ROW_GAP, width: 112, flexShrink: 0 }}>
          {recipe.outputs.map((slot, idx) => renderSlotBox(slot, idx, "output"))}
        </div>
      </div>

      {recipe.properties && recipe.properties.length > 0 && (
        <div
          style={{
            borderTop: "1px solid var(--border-color)",
            padding: "5px 10px",
            display: "flex",
            flexWrap: "wrap",
            gap: 4,
          }}
        >
          {recipe.properties.map((prop, i) => (
            <span
              key={i}
              style={{
                backgroundColor: "var(--bg-slot)",
                border: "1px solid var(--border-color)",
                borderRadius: 4,
                padding: "2px 6px",
                fontSize: 10,
                color: prop.color || "var(--text-primary)",
              }}
            >
              {prop.key}: {prop.value}
            </span>
          ))}
        </div>
      )}
    </div>
  );
});