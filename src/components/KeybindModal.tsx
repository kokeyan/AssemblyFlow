import React, { useState } from "react";
import { X, RotateCcw } from "lucide-react";
import { DEFAULT_KEYBINDS, KeybindConfig } from "../types";
import { eventToKeyCombo, formatKeyCombo } from "../utils/keybinds";

interface KeybindModalProps {
  keybinds: KeybindConfig;
  onChange: (next: KeybindConfig) => void;
  onClose: () => void;
}

const KEYBIND_LABELS: Array<{ key: keyof KeybindConfig; label: string }> = [
  { key: "recipeLookup", label: "レシピ検索 (ホバー中 / Shift併用で新規配置)" },
  { key: "usesLookup", label: "使い道検索 (ホバー中)" },
  { key: "saveFlow", label: "工程ラインを保存" },
  { key: "undo", label: "元に戻す (Undo)" },
  { key: "redo", label: "やり直し (Redo)" },
  { key: "autoConnect", label: "選択ノードを一括自動接続" },
  { key: "canvasSearch", label: "キャンバス内ノード検索" },
  { key: "autoLayout", label: "ノード階層を自動整列" },
  { key: "addGroup", label: "グループ枠を追加" },
  { key: "addMemo", label: "付箋メモを追加" },
];

export function KeybindModal({ keybinds, onChange, onClose }: KeybindModalProps) {
  const [listeningKey, setListeningKey] = useState<keyof KeybindConfig | null>(null);

  const handleKeyCapture = (e: React.KeyboardEvent) => {
    if (!listeningKey) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.key === "Escape") {
      setListeningKey(null);
      return;
    }

    const combo = eventToKeyCombo(e);
    if (combo) {
      onChange({ ...keybinds, [listeningKey]: combo });
      setListeningKey(null);
    }
  };

  return (
    <div className="modal-overlay" onKeyDown={handleKeyCapture} tabIndex={0}>
      <div className="modal-window" style={{ width: 480 }}>
        <div className="modal-header">
          <span>ショートカットキー設定</span>
          <X size={16} style={{ cursor: "pointer" }} onClick={onClose} />
        </div>
        <div className="modal-body" style={{ gap: 8, maxHeight: "65vh", overflowY: "auto" }}>
          {KEYBIND_LABELS.map(({ key, label }) => {
            const isListening = listeningKey === key;
            return (
              <div
                key={key}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "6px 8px",
                  backgroundColor: "var(--bg-sidebar)",
                  border: "1px solid var(--border-color)",
                  borderRadius: 6,
                  fontSize: 12,
                }}
              >
                <span>{label}</span>
                <button
                  className={isListening ? "btn btn-primary" : "btn"}
                  style={{ minWidth: 120, justifyContent: "center", fontFamily: "monospace" }}
                  onClick={() => setListeningKey(key)}
                >
                  {isListening ? "キーを入力..." : formatKeyCombo(keybinds[key])}
                </button>
              </div>
            );
          })}
        </div>
        <div className="modal-footer" style={{ justifyContent: "space-between" }}>
          <button
            className="btn"
            onClick={() => onChange({ ...DEFAULT_KEYBINDS })}
          >
            <RotateCcw size={13} /> 初期設定に戻す
          </button>
          <button className="btn btn-primary" onClick={onClose}>
            完了
          </button>
        </div>
      </div>
    </div>
  );
}