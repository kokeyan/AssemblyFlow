import { Edge, Node } from "@xyflow/react";
import { invoke } from "@tauri-apps/api/core";
import { RecipeNodeData } from "../components/RecipeNode";
import { GroupFrameNodeData } from "../components/GroupFrameNode";
import { MemoNoteNodeData } from "../components/MemoNoteNode";
import { getEntryDisplayName, LanguageCode } from "../i18n";
import { RegistryEntry } from "../types";

export async function exportFlowToPng(
  projectId: string,
  flowName: string,
  nodes: Node[],
  edges: Edge[],
  registryMap: Map<string, RegistryEntry>,
  language: LanguageCode
): Promise<string | null> {
  if (nodes.length === 0) return null;

  // バウンディングボックス計算
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  nodes.forEach((n) => {
    const w =
      typeof n.style?.width === "number"
        ? n.style.width
        : n.measured?.width || 320;
    const h =
      typeof n.style?.height === "number"
        ? n.style.height
        : n.measured?.height || 140;
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + w);
    maxY = Math.max(maxY, n.position.y + h);
  });

  const PAD = 48;
  const SCALE = 2; // 高精細2x出力
  const logicalW = Math.max(640, maxX - minX + PAD * 2);
  const logicalH = Math.max(480, maxY - minY + PAD * 2);

  const canvas = document.createElement("canvas");
  canvas.width = logicalW * SCALE;
  canvas.height = logicalH * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.scale(SCALE, SCALE);
  ctx.translate(-minX + PAD, -minY + PAD);

  // 背景塗りつぶし
  ctx.fillStyle = "#1e1f22";
  ctx.fillRect(minX - PAD, minY - PAD, logicalW, logicalH);

  // 方眼グリッド描画
  ctx.strokeStyle = "rgba(255, 255, 255, 0.04)";
  ctx.lineWidth = 1;
  for (let gx = Math.floor((minX - PAD) / 32) * 32; gx < maxX + PAD; gx += 32) {
    ctx.beginPath();
    ctx.moveTo(gx, minY - PAD);
    ctx.lineTo(gx, maxY + PAD);
    ctx.stroke();
  }
  for (let gy = Math.floor((minY - PAD) / 32) * 32; gy < maxY + PAD; gy += 32) {
    ctx.beginPath();
    ctx.moveTo(minX - PAD, gy);
    ctx.lineTo(maxX + PAD, gy);
    ctx.stroke();
  }

  // 1. グループ枠を最背面に描画
  nodes
    .filter((n) => n.type === "groupNode")
    .forEach((n) => {
      const d = n.data as GroupFrameNodeData;
      const w = (n.style?.width as number) || 480;
      const h = (n.style?.height as number) || 320;
      const color = d.color || "#3b82f6";

      ctx.fillStyle = `${color}22`;
      ctx.fillRect(n.position.x, n.position.y, w, h);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(n.position.x, n.position.y, w, h);
      ctx.setLineDash([]);

      ctx.fillStyle = "#f3f4f6";
      ctx.font = "bold 13px sans-serif";
      ctx.fillText(d.title || "Group", n.position.x + 10, n.position.y + 18);
    });

  // 2. エッジ（矢印）描画
  const nodeMap = new Map<string, Node>();
  nodes.forEach((n) => nodeMap.set(n.id, n));

  edges.forEach((e) => {
    const src = nodeMap.get(e.source);
    const tgt = nodeMap.get(e.target);
    if (!src || !tgt) return;

    const srcW = src.measured?.width || 304;
    const srcIdx = Number(e.sourceHandle?.replace("out-", "") || 0);
    const tgtIdx = Number(e.targetHandle?.replace("in-", "") || 0);

    const sx = src.position.x + srcW;
    const sy = src.position.y + 40 + srcIdx * 44 + 19;
    const tx = tgt.position.x;
    const ty = tgt.position.y + 40 + tgtIdx * 44 + 19;
    const bendOffset = typeof e.data?.bendOffset === "number" ? e.data.bendOffset : 0;
    const midX = (sx + tx) / 2 + bendOffset;

    const strokeColor = (e.style?.stroke as string) || "#3b82f6";
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(midX, sy);
    ctx.lineTo(midX, ty);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    // 終端矢印
    ctx.fillStyle = strokeColor;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - 9, ty - 5);
    ctx.lineTo(tx - 9, ty + 5);
    ctx.closePath();
    ctx.fill();
  });

  // 3. レシピノード描画
  nodes
    .filter((n) => n.type === "recipeNode" || !n.type)
    .forEach((n) => {
      const d = n.data as RecipeNodeData;
      const rec = d.recipe;
      const isShaped = rec.shape === "shaped";
      const isMultiCol = !isShaped && rec.inputs.length >= 6;
      const w = isShaped ? 368 : isMultiCol ? 432 : 304;
      const h = n.measured?.height || 110;
      const x = n.position.x;
      const y = n.position.y;

      // カード本体
      ctx.fillStyle = "#2b2d30";
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "#43454a";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, h);

      // ヘッダー
      ctx.fillStyle = "#232428";
      ctx.fillRect(x, y, w, 30);
      ctx.fillStyle = rec.type === "No Recipes" ? "#f87171" : "#bcbec4";
      ctx.font = "bold 12px sans-serif";
      ctx.fillText(rec.type, x + 10, y + 19, w - 20);

      // 入力スロット
      rec.inputs.forEach((slot, idx) => {
        const sy = y + 40 + idx * 44;
        ctx.fillStyle = "#1e1f22";
        ctx.fillRect(x + 10, sy, 155, 38);
        ctx.strokeStyle = "#393b40";
        ctx.strokeRect(x + 10, sy, 155, 38);

        if (slot.id) {
          const info = registryMap.get(slot.id);
          const label = getEntryDisplayName(info, slot.id, language);
          ctx.fillStyle = "#dfe1e5";
          ctx.font = "11px sans-serif";
          ctx.fillText(label, x + 18, sy + 16, 138);
          ctx.fillStyle = "#9ca3af";
          ctx.font = "10px sans-serif";
          const amt = slot.kind === "item" ? `x${slot.amount}` : `${slot.amount} mB`;
          ctx.fillText(amt, x + 18, sy + 30);
        }
      });

      // 出力スロット
      rec.outputs.forEach((slot, idx) => {
        const sy = y + 40 + idx * 44;
        const ox = x + w - 122;
        ctx.fillStyle = "#1e1f22";
        ctx.fillRect(ox, sy, 112, 38);
        ctx.strokeStyle = "#393b40";
        ctx.strokeRect(ox, sy, 112, 38);

        if (slot.id) {
          const info = registryMap.get(slot.id);
          const label = getEntryDisplayName(info, slot.id, language);
          ctx.fillStyle = "#dfe1e5";
          ctx.font = "11px sans-serif";
          ctx.fillText(label, ox + 8, sy + 16, 96);
          ctx.fillStyle = "#9ca3af";
          ctx.font = "10px sans-serif";
          const amt = slot.kind === "item" ? `x${slot.amount}` : `${slot.amount} mB`;
          ctx.fillText(amt, ox + 8, sy + 30);
        }
      });
    });

  // 4. 付箋メモ描画
  nodes
    .filter((n) => n.type === "memoNode")
    .forEach((n) => {
      const d = n.data as MemoNoteNodeData;
      const w = (n.style?.width as number) || 220;
      const h = (n.style?.height as number) || 140;
      ctx.fillStyle = d.color || "#fef08a";
      ctx.fillRect(n.position.x, n.position.y, w, h);
      ctx.fillStyle = "#111827";
      ctx.font = "12px sans-serif";
      const lines = (d.text || "").split("\n");
      lines.forEach((line, i) => {
        ctx.fillText(line, n.position.x + 10, n.position.y + 24 + i * 16, w - 20);
      });
    });

  const dataUrl = canvas.toDataURL("image/png");
  const fileName = `${projectId}_${flowName}.png`;
  return await invoke<string>("save_exported_png", {
    projectId,
    fileName,
    base64Data: dataUrl,
  });
}