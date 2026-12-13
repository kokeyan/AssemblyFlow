import React, { useCallback } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  EdgeProps,
  useNodes,
  useReactFlow,
} from "@xyflow/react";

export function DeletableEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  style = {},
  data,
  selected,
}: EdgeProps) {
  const { setEdges, getViewport } = useReactFlow();
  const nodes = useNodes();
  const bendOffset = typeof data?.bendOffset === "number" ? data.bendOffset : 0;

  // 接続元または接続先ノードが選択されているか判定
  const isConnectedNodeSelected = nodes.some(
    (n) => (n.id === source || n.id === target) && Boolean(n.selected)
  );

  const showFlowPulse = Boolean(selected || isConnectedNodeSelected);

  const defaultMidX = (sourceX + targetX) / 2;
  const midX = defaultMidX + bendOffset;
  const midY = (sourceY + targetY) / 2;

  const r = Math.min(
    8,
    Math.abs(targetY - sourceY) / 2,
    Math.abs(midX - sourceX),
    Math.abs(targetX - midX)
  );
  const dirY = targetY >= sourceY ? 1 : -1;
  const dirX1 = midX >= sourceX ? 1 : -1;
  const dirX2 = targetX >= midX ? 1 : -1;

  let edgePath = "";
  if (r > 1 && Math.abs(targetX - sourceX) > 20) {
    edgePath = [
      `M ${sourceX} ${sourceY}`,
      `L ${midX - r * dirX1} ${sourceY}`,
      `Q ${midX} ${sourceY} ${midX} ${sourceY + r * dirY}`,
      `L ${midX} ${targetY - r * dirY}`,
      `Q ${midX} ${targetY} ${midX + r * dirX2} ${targetY}`,
      `L ${targetX} ${targetY}`,
    ].join(" ");
  } else {
    edgePath = `M ${sourceX} ${sourceY} L ${midX} ${sourceY} L ${midX} ${targetY} L ${targetX} ${targetY}`;
  }

  const handleBendMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
      const startClientX = e.clientX;
      const startOffset = bendOffset;
      const zoom = getViewport().zoom || 1;

      const onMouseMove = (moveEvent: MouseEvent) => {
        const dx = (moveEvent.clientX - startClientX) / zoom;
        setEdges((eds) =>
          eds.map((edge) =>
            edge.id === id
              ? {
                  ...edge,
                  data: { ...(edge.data || {}), bendOffset: Math.round(startOffset + dx) },
                }
              : edge
          )
        );
      };

      const onMouseUp = () => {
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);
      };

      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    },
    [id, bendOffset, getViewport, setEdges]
  );

  const strokeColor = (style.stroke as string) || "#3b82f6";
  const markerId = `arrow-${id}`;

  return (
    <>
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 12 12"
          refX="10"
          refY="6"
          markerWidth="8"
          markerHeight="8"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.5 L 11 6 L 0 10.5 z" fill={strokeColor} />
        </marker>
      </defs>

      <BaseEdge
        path={edgePath}
        markerEnd={`url(#${markerId})`}
        style={{
          ...style,
          stroke: strokeColor,
          strokeWidth: selected ? 3.5 : style.strokeWidth || 2.2,
        }}
      />

      {/* 矢印または関連ノード選択時のみ流れる点線を表示 */}
      {showFlowPulse && (
        <path
          d={edgePath}
          fill="none"
          stroke="#ffffff"
          strokeOpacity={0.65}
          strokeWidth={2}
          strokeDasharray="6 18"
          style={{
            pointerEvents: "none",
            animation: "flowDash 1.2s linear infinite",
          }}
        />
      )}

      {/* 折り目位置調整用ハンドル */}
      <EdgeLabelRenderer>
        <div
          onMouseDown={handleBendMouseDown}
          title="ドラッグで矢印の折り目位置を左右に移動"
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${midX}px, ${midY}px)`,
            width: 12,
            height: 12,
            borderRadius: "50%",
            backgroundColor: selected ? "#facc15" : "var(--bg-card)",
            border: `2px solid ${strokeColor}`,
            cursor: "ew-resize",
            pointerEvents: "all",
            opacity: selected ? 1 : 0.35,
            transition: "opacity 0.15s",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.opacity = "1";
          }}
          onMouseLeave={(e) => {
            if (!selected) e.currentTarget.style.opacity = "0.35";
          }}
          className="nodrag nopan"
        />
      </EdgeLabelRenderer>
    </>
  );
}