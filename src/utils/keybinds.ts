import { DEFAULT_KEYBINDS, KeybindConfig } from "../types";

export function eventToKeyCombo(e: KeyboardEvent | React.KeyboardEvent): string | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
    return null;
  }
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(e.code);
  return parts.join("+");
}

export function matchesKeybind(e: KeyboardEvent, targetCombo: string): boolean {
  const actual = eventToKeyCombo(e);
  if (!actual) return false;
  // R / U 単体キーは Shift+R（新規配置）でも反応させるため Shift 無視オプションを許容
  if (!targetCombo.includes("+") && actual.startsWith("Shift+")) {
    return actual.replace("Shift+", "") === targetCombo;
  }
  return actual === targetCombo;
}

export function formatKeyCombo(combo: string): string {
  return combo
    .replace(/Key([A-Z])/g, "$1")
    .replace(/Digit([0-9])/g, "$1")
    .replace("Space", "Space");
}

export function loadKeybinds(): KeybindConfig {
  try {
    const raw = localStorage.getItem("assemblyflow_keybinds");
    if (raw) {
      return { ...DEFAULT_KEYBINDS, ...JSON.parse(raw) };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_KEYBINDS };
}

export function saveKeybinds(cfg: KeybindConfig) {
  localStorage.setItem("assemblyflow_keybinds", JSON.stringify(cfg));
}