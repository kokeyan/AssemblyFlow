import jaJp from "./locales/ja_jp.json";
import enUs from "./locales/en_us.json";
import { RegistryEntry } from "./types";

export type LanguageCode = "ja_jp" | "en_us";

const dictionaries: Record<LanguageCode, Record<string, string>> = {
  ja_jp: jaJp,
  en_us: enUs,
};

export function createTranslator(lang: LanguageCode) {
  const dict = dictionaries[lang] || jaJp;
  return (key: string, params?: Record<string, string | number>): string => {
    let text = dict[key] ?? jaJp[key as keyof typeof jaJp] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(`{${k}}`, String(v));
      }
    }
    return text;
  };
}

export function getEntryDisplayName(
  entry: RegistryEntry | undefined,
  fallbackId: string,
  lang: LanguageCode
): string {
  if (!entry) {
    return fallbackId.split(":")[1] || fallbackId;
  }
  if (entry.names) {
    const localized = entry.names[lang];
    if (localized) return localized;
  }
  return entry.name || fallbackId.split(":")[1] || fallbackId;
}