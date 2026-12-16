const storageKey = "tfs.interface-quality";
export const qualityOptions = [
  ["auto", "Автоматӣ"],
  ["standard", "Стандартӣ"],
  ["light", "Сабук"],
];

export function readInterfaceQuality() {
  try {
    const saved = localStorage.getItem(storageKey);
    return qualityOptions.some(([mode]) => mode === saved) ? saved : "auto";
  } catch {
    return "auto";
  }
}

export function applyInterfaceQuality(mode) {
  const limited = (navigator.deviceMemory && navigator.deviceMemory <= 3)
    || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)
    || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const applied = mode === "light" || (mode === "auto" && limited) ? "light" : "standard";
  document.documentElement.dataset.interfaceQuality = applied;
  try {
    localStorage.setItem(storageKey, mode);
  } catch {
    // Если хранилище недоступно, настройка действует до закрытия приложения.
  }
  return applied;
}

export function lightweightPhoto(source, useLightQuality) {
  if (!source || !useLightQuality) return source;
  const url = new URL(source);
  if (url.hostname !== "images.unsplash.com") return source;
  url.searchParams.delete("auto");
  url.searchParams.set("fm", "webp");
  url.searchParams.set("w", "360");
  url.searchParams.set("q", "58");
  return url.href;
}
