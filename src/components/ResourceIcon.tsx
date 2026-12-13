import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ResourceKind } from "../types";

interface ResourceIconProps {
  kind: ResourceKind;
  id: string;
  size?: number;
  customTextureUrl?: string;
}

const iconDataUrlCache = new Map<string, string>();
const failedIconSet = new Set<string>();

export function ResourceIcon({
  kind,
  id,
  size = 20,
  customTextureUrl,
}: ResourceIconProps) {
  const cacheKey = `${kind}:${id}`;
  const [src, setSrc] = useState<string | null>(() => {
    if (customTextureUrl) return customTextureUrl;
    return iconDataUrlCache.get(cacheKey) || null;
  });

  useEffect(() => {
    if (customTextureUrl) {
      setSrc(customTextureUrl);
      return;
    }
    if (!id || id.startsWith("#")) {
      setSrc(null);
      return;
    }
    if (iconDataUrlCache.has(cacheKey)) {
      setSrc(iconDataUrlCache.get(cacheKey)!);
      return;
    }
    if (failedIconSet.has(cacheKey)) {
      setSrc(null);
      return;
    }

    let cancelled = false;
    invoke<string>("load_icon_data_url", { kind, id })
      .then((dataUrl) => {
        if (cancelled) return;
        iconDataUrlCache.set(cacheKey, dataUrl);
        setSrc(dataUrl);
      })
      .catch(() => {
        if (cancelled) return;
        failedIconSet.add(cacheKey);
        setSrc(null);
      });

    return () => {
      cancelled = true;
    };
  }, [kind, id, cacheKey, customTextureUrl]);

  if (src) {
    return (
      <img
        src={src}
        alt={id}
        onError={() => {
          failedIconSet.add(cacheKey);
          setSrc(null);
        }}
        style={{
          width: size,
          height: size,
          objectFit: "contain",
          imageRendering: "pixelated",
          borderRadius: 3,
          flexShrink: 0,
        }}
      />
    );
  }

  const label = id.split(":")[1] || id;
  let bg = "#374151";
  let symbol = "📦";

  if (kind === "fluid") {
    bg = "#1d4ed8";
    symbol = "💧";
  } else if (kind === "gas") {
    bg = "#047857";
    symbol = "☁️";
  } else if (id.startsWith("#")) {
    bg = "#b45309";
    symbol = "🏷️";
  } else if (label.includes("ingot")) {
    bg = "#6b7280";
    symbol = "🧱";
  } else if (label.includes("ore")) {
    bg = "#4b5563";
    symbol = "🪨";
  } else if (label.includes("dust") || label.includes("powder")) {
    bg = "#9ca3af";
    symbol = "✨";
  }

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: 4,
        backgroundColor: bg,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: Math.max(10, Math.floor(size * 0.62)),
        flexShrink: 0,
        userSelect: "none",
      }}
    >
      {symbol}
    </div>
  );
}