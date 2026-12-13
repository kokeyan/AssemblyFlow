import React from "react";
import { NodeProps, NodeResizer, useReactFlow } from "@xyflow/react";

export interface GroupFrameNodeData extends Record<string, unknown> {
  title: string;
  color: string;
}

export const GroupFrameNode = React.memo(function GroupFrameNode({
  id,
  data,
  selected,
}: NodeProps) {
  const { setNodes } = useReactFlow();
  const nodeData = data as GroupFrameNodeData;
  const borderColor = nodeData.color || "#3b82f6";

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        minWidth: 240,
        minHeight: 160,
        backgroundColor: `${borderColor}18`,
        border: `2px dashed ${borderColor}`,
        borderRadius: 10,
        position: "relative",
        boxSizing: "border-box",
      }}
    >
      <NodeResizer
        minWidth={240}
        minHeight={160}
        isVisible={Boolean(selected)}
        lineStyle={{ borderColor }}
        handleStyle={{ width: 8, height: 8, backgroundColor: borderColor }}
      />
      <div
        style={{
          padding: "4px 10px",
          backgroundColor: `${borderColor}33`,
          borderBottom: `1px solid ${borderColor}66`,
          borderTopLeftRadius: 8,
          borderTopRightRadius: 8,
          display: "flex",
          alignItems: "center",
          gap: 6,
        }}
      >
        <input
          className="nodrag"
          value={nodeData.title || "グループ枠"}
          onChange={(e) => {
            const val = e.target.value;
            setNodes((nds) =>
              nds.map((n) =>
                n.id === id ? { ...n, data: { ...n.data, title: val } } : n
              )
            );
          }}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--text-primary)",
            fontWeight: 700,
            fontSize: 13,
            width: "100%",
            outline: "none",
          }}
        />
        <input
          type="color"
          className="nodrag"
          value={borderColor}
          onChange={(e) => {
            const val = e.target.value;
            setNodes((nds) =>
              nds.map((n) =>
                n.id === id ? { ...n, data: { ...n.data, color: val } } : n
              )
            );
          }}
          style={{
            width: 18,
            height: 18,
            border: "none",
            background: "transparent",
            cursor: "pointer",
            padding: 0,
          }}
        />
      </div>
    </div>
  );
});