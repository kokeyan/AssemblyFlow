import { useCallback, useRef } from "react";
import { Edge, Node } from "@xyflow/react";
import { RecipeNodeData } from "../components/RecipeNode";

interface Snapshot {
  nodes: Node[];
  edges: Edge[];
}

export function useUndoRedo(maxHistory = 40) {
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);

  const cloneSnapshot = (nodes: Node[], edges: Edge[]): Snapshot => ({
    nodes: nodes.map((n) => ({
      ...n,
      position: { ...n.position },
      data:
        n.type === "recipeNode"
          ? {
              ...n.data,
              recipe: structuredClone((n.data as RecipeNodeData).recipe),
            }
          : { ...n.data },
    })),
    edges: edges.map((e) => ({
      ...e,
      data: e.data ? { ...e.data } : undefined,
    })),
  });

  const pushSnapshot = useCallback(
    (nodes: Node[], edges: Edge[]) => {
      undoStack.current.push(cloneSnapshot(nodes, edges));
      if (undoStack.current.length > maxHistory) {
        undoStack.current.shift();
      }
      redoStack.current = [];
    },
    [maxHistory]
  );

  const undo = useCallback(
    (currentNodes: Node[], currentEdges: Edge[]): Snapshot | null => {
      const prev = undoStack.current.pop();
      if (!prev) return null;
      redoStack.current.push(cloneSnapshot(currentNodes, currentEdges));
      return prev;
    },
    []
  );

  const redo = useCallback(
    (currentNodes: Node[], currentEdges: Edge[]): Snapshot | null => {
      const next = redoStack.current.pop();
      if (!next) return null;
      undoStack.current.push(cloneSnapshot(currentNodes, currentEdges));
      return next;
    },
    []
  );

  const clearHistory = useCallback(() => {
    undoStack.current = [];
    redoStack.current = [];
  }, []);

  return { pushSnapshot, undo, redo, clearHistory };
}