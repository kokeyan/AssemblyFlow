import { Edge, Node } from "@xyflow/react";

export function computeAutoLayout(nodes: Node[], edges: Edge[]): Node[] {
  const recipeNodes = nodes.filter((n) => n.type === "recipeNode" || !n.type);
  const otherNodes = nodes.filter((n) => n.type && n.type !== "recipeNode");

  if (recipeNodes.length === 0) return nodes;

  const nodeIds = new Set(recipeNodes.map((n) => n.id));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  const rank = new Map<string, number>();

  recipeNodes.forEach((n) => {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
    rank.set(n.id, 0);
  });

  edges.forEach((e) => {
    if (nodeIds.has(e.source) && nodeIds.has(e.target) && e.source !== e.target) {
      adj.get(e.source)!.push(e.target);
      inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
    }
  });

  // Kahn法ベースの階層ランク算出
  const queue: string[] = [];
  inDegree.forEach((deg, id) => {
    if (deg === 0) queue.push(id);
  });

  const visited = new Set<string>();
  while (queue.length > 0) {
    const curr = queue.shift()!;
    visited.add(curr);
    const currRank = rank.get(curr) || 0;
    for (const nxt of adj.get(curr) || []) {
      rank.set(nxt, Math.max(rank.get(nxt) || 0, currRank + 1));
      const nextDeg = (inDegree.get(nxt) || 1) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }

  // 循環ループが含まれるノードにもランクを付与
  recipeNodes.forEach((n) => {
    if (!visited.has(n.id)) {
      rank.set(n.id, 0);
    }
  });

  // ランク（列）ごとにグループ化し、元のY座標順を維持して配置
  const columns = new Map<number, Node[]>();
  recipeNodes.forEach((n) => {
    const r = rank.get(n.id) || 0;
    if (!columns.has(r)) columns.set(r, []);
    columns.get(r)!.push(n);
  });

  const COL_SPACING = 464; // 16pxの倍数
  const ROW_SPACING = 224; // 16pxの倍数
  const START_X = 64;
  const START_Y = 64;

  const positionedMap = new Map<string, { x: number; y: number }>();
  Array.from(columns.keys())
    .sort((a, b) => a - b)
    .forEach((colIdx) => {
      const colNodes = columns.get(colIdx)!;
      colNodes.sort((a, b) => a.position.y - b.position.y);
      colNodes.forEach((n, rowIdx) => {
        positionedMap.set(n.id, {
          x: START_X + colIdx * COL_SPACING,
          y: START_Y + rowIdx * ROW_SPACING,
        });
      });
    });

  const updatedRecipeNodes = recipeNodes.map((n) => ({
    ...n,
    position: positionedMap.get(n.id) || n.position,
  }));

  return [...otherNodes, ...updatedRecipeNodes];
}