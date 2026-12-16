import { t } from "../../../mobile-shared/i18n.js";
import React, { useEffect, useRef, useState } from "react";
import { resolveMedia } from "../api.js";

function safeLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function scrollToMenu() {
  document.getElementById("menu-products")?.scrollIntoView({
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
}

function AdMedia({ advertisement, onPlaying, lean }) {
  const [failed, setFailed] = useState(false);
  const url = resolveMedia(advertisement.mediaUrl);
  if (!url || failed)
    return (
      <img className="tfs-ad-mark" src="branding/tfs-customer.webp" alt="" />
    );
  if (String(advertisement.mediaType || "").startsWith("video/"))
    return (
      <video
        className="tfs-ad-image"
        controls
        muted
        playsInline
        preload={lean ? "none" : "metadata"}
        aria-label={advertisement.title}
        src={url}
        onPlay={() => onPlaying(true)}
        onPause={() => onPlaying(false)}
        onEnded={() => onPlaying(false)}
        onError={() => {
          setFailed(true);
          onPlaying(false);
        }}
      />
    );
  return (
    <img
      className="tfs-ad-image"
      alt=""
      decoding="async"
      src={url}
      onError={() => setFailed(true)}
    />
  );
}

// Срок кампании проверяется и между запросами к серверу, включая офлайн-режим.
export function Advertisements({ items, clockOffset, fallback, lean }) {
  const [clock, setClock] = useState(() => Date.now());
  const [selected, setSelected] = useState("");
  const [playing, setPlaying] = useState("");
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [visible, setVisible] = useState(() => !document.hidden);
  const [interaction, setInteraction] = useState(0);
  const drag = useRef(null);
  const now = Math.max(clock, Date.now()) + clockOffset;
  const activeItems = items.filter(
    (item) =>
      item.active !== false &&
      Date.parse(item.startsAt) <= now &&
      Date.parse(item.expiresAt) > now,
  );
  const active = Math.max(
    0,
    activeItems.findIndex((item) => item.id === selected),
  );
  const ad = activeItems[active];
  const nextBoundary = Math.min(
    ...items
      .flatMap((item) => [
        Date.parse(item.startsAt),
        Date.parse(item.expiresAt),
      ])
      .filter((time) => time > now),
  );

  useEffect(() => {
    if (!Number.isFinite(nextBoundary)) return;
    const delay = Math.min(
      2147483647,
      Math.max(1, nextBoundary - Date.now() - clockOffset + 1),
    );
    const timer = setTimeout(() => setClock(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [clock, clockOffset, nextBoundary]);

  useEffect(() => {
    function visibility() {
      setVisible(!document.hidden);
      setClock(Date.now());
    }
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);

  // Наведение, фокус, свайп и проигрывание видео приостанавливают таймер.
  const nextId = activeItems[(active + 1) % activeItems.length]?.id;
  const mediaKey = ad?.id + ":" + ad?.mediaUrl;
  const autoplayPaused =
    hovered || focused || dragging || !visible || playing === mediaKey;
  useEffect(() => {
    if (
      !ad ||
      lean ||
      activeItems.length < 2 ||
      autoplayPaused ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = setTimeout(() => setSelected(nextId), 7000);
    return () => clearTimeout(timer);
  }, [ad?.id, nextId, activeItems.length, autoplayPaused, interaction, lean]);

  if (!ad) return fallback;
  const url = safeLink(ad.linkUrl);
  function select(index) {
    setSelected(
      activeItems[(index + activeItems.length) % activeItems.length].id,
    );
    setInteraction((value) => value + 1);
  }
  function startSwipe(event) {
    if (
      activeItems.length < 2 ||
      !event.isPrimary ||
      event.pointerType === "mouse" ||
      event.target.closest("button, a, video")
    )
      return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }
  function endSwipe(event) {
    const start = drag.current;
    if (start?.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    const dx = event.clientX - start.x;
    if (
      event.type === "pointerup" &&
      Math.abs(dx) >= 44 &&
      Math.abs(dx) > Math.abs(event.clientY - start.y)
    )
      select(active + (dx < 0 ? 1 : -1));
  }
  return (
    <section
      className="tfs-ad-hero"
      aria-label={t("Реклама ва пешниҳодҳо")}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setFocused(false);
      }}
      onPointerDown={startSwipe}
      onPointerUp={endSwipe}
      onPointerCancel={endSwipe}
      onLostPointerCapture={endSwipe}
    >
      <div className="tfs-ad-visual" key={mediaKey}>
        <AdMedia
          advertisement={ad}
          lean={lean}
          onPlaying={(value) => setPlaying(value ? mediaKey : "")}
        />
      </div>
      <div className="tfs-ad-content">
        <div
          key={ad.id}
          className="tfs-ad-copy"
          aria-live={autoplayPaused ? "polite" : "off"}
        >
          <h1>{ad.title}</h1>
          {ad.description && <p>{ad.description}</p>}
          {url ? (
            <a
              className="tfs-ad-link"
              href={url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {ad.buttonText || t("Бештар фаҳм")} ↗
            </a>
          ) : (
            <button
              className="tfs-ad-link"
              type="button"
              onClick={scrollToMenu}
            >
              {t("Менюро бинед →")}
            </button>
          )}
        </div>
        {activeItems.length > 1 && (
          <div
            className="tfs-ad-controls"
            aria-label={t("Иваз кардани реклама")}
          >
            <button
              type="button"
              aria-label={t("Рекламаи пешина")}
              onClick={() => select(active - 1)}
            >
              ‹
            </button>
            <span>
              {active + 1} / {activeItems.length}
            </span>
            <button
              type="button"
              aria-label={t("Рекламаи баъдӣ")}
              onClick={() => select(active + 1)}
            >
              ›
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export function ActivePromotion({ sale }) {
  if (!sale?.active) return null;
  return (
    <section className="section tfs-active-promo" id="mobile-sale">
      <div className="tfs-promo-content">
        <span className="tfs-promo-kicker">{t("АКСИЯИ ФАЪОЛ")}</span>
        <h2>{sale.title || t("Аксияи махсус")}</h2>
        {sale.description && <p>{sale.description}</p>}
        <button className="tfs-promo-go" type="button" onClick={scrollToMenu}>
          {t("Маҳсулотро бинед →")}{" "}
        </button>
      </div>
      <span className="tfs-promo-number">
        {Number(sale.percent) > 0
          ? "−" + Number(sale.percent) + "%"
          : sale.badge || t("АКСИЯ")}
      </span>
    </section>
  );
}
