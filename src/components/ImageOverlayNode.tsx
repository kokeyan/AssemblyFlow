import React from "react";
import { NodeProps, NodeResizer } from "@xyflow/react";

export interface ImageOverlayNodeData extends Record<string, unknown> {
  imageDataUrl: string;
  title?: string;
}

export const ImageOverlayNode = React.memo(function ImageOverlayNode({
  data,
  selected,
}: NodeProps) {
  const nodeData = data as ImageOverlayNodeData;

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        minWidth: 120,
        minHeight: 120,
        border: selected ? "2px solid var(--accent-blue)" : "1px solid var(--border-color)",
        borderRadius: 6,
        overflow: "hidden",
        backgroundColor: "var(--bg-card)",
        boxShadow: "0 4px 14px rgba(0,0,0,0.25)",
      }}
    >
      <NodeResizer
        minWidth={120}
        minHeight={120}
        keepAspectRatio
        isVisible={Boolean(selected)}
      />
      <img
        src={nodeData.imageDataUrl}
        alt={nodeData.title || "pasted"}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
          pointerEvents: "none",
        }}
      />
    </div>
  );
});