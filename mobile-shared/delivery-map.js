import { t } from "./i18n.js";
import { icon } from "./icons.js";
const kinds = {
  courier: { icon: "bike", label: "Доставчик" },
  destination: { icon: "pin", label: "Нуқтаи расонидан" },
  restaurant: { icon: "place", label: "Тарабхона" },
};

export function validMapPoint(point) {
  return Boolean(
    point &&
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 90 &&
    Math.abs(point.longitude) <= 180,
  );
}

export function createDeliveryMap(L, host) {
  const map = L.map(host, {
    zoomControl: false,
    maxZoom: 19,
    minZoom: 2,
    fadeAnimation: false,
    zoomAnimation: false,
    markerZoomAnimation: false,
  });
  const markers = new Map();
  const controls = L.control
    .zoom({ zoomInTitle: t("Наздиктар"), zoomOutTitle: t("Дуртар") })
    .addTo(map);
  const center = L.control({ position: "topleft" });
  const empty = document.createElement("div");
  const tilesNotice = document.createElement("span");
  let hasView = false;
  let framing = false;
  let movedByUser = false;
  let tileLoaded = false;
  let tileFailed = false;

  empty.className = "tfs-map-empty";
  empty.textContent = t("Нуқтаи GPS ҳоло дастрас нест");
  empty.setAttribute("role", "status");
  tilesNotice.className = "tfs-map-tile-notice";
  tilesNotice.textContent = t(
    "Қабати харита бор нашуд. Нуқтаҳои GPS метавонанд намоён бошанд.",
  );
  tilesNotice.hidden = true;
  host.append(empty, tilesNotice);
  function fit() {
    const positions = [...markers.values()].map((entry) => entry.target);
    if (!positions.length) return;
    framing = true;
    try {
      map.fitBounds(positions, {
        padding: [48, 48],
        maxZoom: 16,
        animate: false,
      });
      hasView = true;
    } finally {
      framing = false;
    }
  }

  map.on("movestart zoomstart", () => {
    if (!framing) movedByUser = true;
  });

  center.onAdd = () => {
    const bar = L.DomUtil.create("div", "leaflet-bar");
    const button = L.DomUtil.create("button", "tfs-map-center", bar);
    button.type = "button";
    button.innerHTML = icon("center");
    button.title = t("Ба нуқтаҳо баргаштан");
    button.setAttribute("aria-label", button.title);
    L.DomEvent.disableClickPropagation(bar);
    L.DomEvent.on(button, "click", fit);
    return bar;
  };
  center.addTo(map);

  // Только видимые тайлы. WebView использует обычный HTTP-кеш и заголовки OSM.
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    keepBuffer: 1,
    updateWhenIdle: true,
    updateWhenZooming: false,
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  })
    .on("loading", () => {
      tileLoaded = false;
      tileFailed = false;
    })
    .on("tileload", () => {
      tileLoaded = true;
    })
    .on("tileerror", () => {
      tileFailed = true;
    })
    .on("load", () => {
      tilesNotice.hidden = !(tileFailed && !tileLoaded);
    })
    .addTo(map);

  function animate(entry, target) {
    cancelAnimationFrame(entry.frame);
    const start = entry.marker.getLatLng();
    if (
      document.documentElement.dataset.interfaceQuality === "light" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      start.distanceTo(target) > 1500
    ) {
      entry.marker.setLatLng(target);
      return;
    }
    const began = performance.now();
    function step(now) {
      const part = Math.min(1, (now - began) / 600);
      entry.marker.setLatLng([
        start.lat + (target.lat - start.lat) * part,
        start.lng + (target.lng - start.lng) * part,
      ]);
      if (part < 1) entry.frame = requestAnimationFrame(step);
    }
    entry.frame = requestAnimationFrame(step);
  }

  return {
    update(points) {
      const previousCount = markers.size;
      for (const [kind, { icon: glyph, label: source }] of Object.entries(
        kinds,
      )) {
        const label = t(source);
        const point = points[kind];
        const entry = markers.get(kind);
        if (!validMapPoint(point)) {
          if (entry) {
            cancelAnimationFrame(entry.frame);
            entry.marker.remove();
            markers.delete(kind);
          }
          continue;
        }
        const target = L.latLng(point.latitude, point.longitude);
        if (entry) {
          if (entry.target.equals(target)) continue;
          entry.target = target;
          if (kind === "courier") animate(entry, target);
          else entry.marker.setLatLng(target);
          continue;
        }
        const marker = L.marker(target, {
          title: label,
          alt: label,
          keyboard: false,
          icon: L.divIcon({
            className: "tfs-map-marker",
            iconSize: [38, 38],
            iconAnchor: [19, 33],
            html:
              '<span role="img" aria-label="' +
              label +
              '">' +
              icon(glyph) +
              "</span>",
          }),
        })
          .bindTooltip(label, { direction: "top", offset: [0, -25] })
          .addTo(map);
        markers.set(kind, { marker, target, frame: 0 });
      }
      empty.hidden = markers.size > 0;
      controls.getContainer().hidden = !markers.size;
      center.getContainer().hidden = !markers.size;
      // Первая новая точка расширяет обзор, пока пользователь не перемещал карту.
      if (
        markers.size &&
        (!hasView || (!movedByUser && markers.size > previousCount))
      )
        fit();
    },
    resize() {
      map.invalidateSize({ pan: false });
    },
    destroy() {
      for (const entry of markers.values()) cancelAnimationFrame(entry.frame);
      map.remove();
      host.textContent = "";
    },
  };
}
