import React from "react";
import { NodeProps, NodeResizer, useReactFlow } from "@xyflow/react";

export interface MemoNoteNodeData extends Record<string, unknown> {
  text: string;
  color: string;
}

export const MemoNoteNode = React.memo(function MemoNoteNode({
  id,
  data,
  selected,
}: NodeProps) {
  const { setNodes } = useReactFlow();
  const nodeData = data as MemoNoteNodeData;
  const bg = nodeData.color || "#fef08a";

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        minWidth: 180,
        minHeight: 110,
        backgroundColor: bg,
        color: "#1f2937",
        borderRadius: 6,
        boxShadow: "0 6px 16px rgba(0,0,0,0.28)",
        border: selected ? "2px solid #2563eb" : "1px solid rgba(0,0,0,0.18)",
        display: "flex",
        flexDirection: "column",
        padding: 8,
        boxSizing: "border-box",
      }}
    >
      <NodeResizer
        minWidth={180}
        minHeight={110}
        isVisible={Boolean(selected)}
      />
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 4,
          fontSize: 10,
          fontWeight: 700,
          opacity: 0.65,
        }}
      >
        <span>MEMO</span>
        <div style={{ display: "flex", gap: 4 }}>
          {["#fef08a", "#bbf7d0", "#bfdbfe", "#fbcfe8"].map((preset) => (
            <div
              key={preset}
              className="nodrag"
              onClick={() =>
                setNodes((nds) =>
                  nds.map((n) =>
                    n.id === id ? { ...n, data: { ...n.data, color: preset } } : n
                  )
                )
              }
              style={{
                width: 12,
                height: 12,
                borderRadius: "50%",
                backgroundColor: preset,
                border: "1px solid rgba(0,0,0,0.35)",
                cursor: "pointer",
              }}
            />
          ))}
        </div>
      </div>
      <textarea
        className="nodrag nowheel"
        value={nodeData.text || ""}
        placeholder="メモを入力..."
        onChange={(e) => {
          const val = e.target.value;
          setNodes((nds) =>
            nds.map((n) =>
              n.id === id ? { ...n, data: { ...n.data, text: val } } : n
            )
          );
        }}
        style={{
          flex: 1,
          width: "100%",
          background: "transparent",
          border: "none",
          resize: "none",
          outline: "none",
          color: "#111827",
          fontSize: 12,
          lineHeight: 1.4,
          fontFamily: "inherit",
        }}
      />
    </div>
  );
});