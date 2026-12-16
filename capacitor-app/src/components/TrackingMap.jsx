import { formatDate, t } from "../../../mobile-shared/i18n.js";
import React, { memo, useEffect, useState } from "react";
import { getCourierTracking } from "../api.js";
import { DeliveryMap } from "./DeliveryMap.jsx";
import { Icon } from "./UI.jsx";

const waiting = { tracking: "waiting", courier: null, location: null };
const gpsLabels = {
  live: "Доставчик дар харита",
  waiting: "Доставчик ҳанӯз дар роҳ нест",
  offline: "GPS-и доставчик ҳоло нав намешавад",
  ended: "Расонидан анҷом ёфт",
};

export const TrackingMap = memo(function TrackingMap({
  token,
  orderId,
  ended,
  destination,
}) {
  const [value, setValue] = useState(waiting);

  useEffect(() => {
    if (ended) return;
    let disposed = false;
    let loading = false;
    let timer;
    let failures = 0;
    let previous = waiting;
    let offline = false;

    const schedule = (delay) => {
      clearTimeout(timer);
      if (!disposed && !document.hidden && navigator.onLine)
        timer = setTimeout(poll, delay);
    };

    async function poll() {
      if (disposed || document.hidden || loading || !navigator.onLine) return;
      loading = true;
      let delay = 15000;
      try {
        const next = await getCourierTracking(token, orderId);
        if (disposed || document.hidden || !navigator.onLine) return;
        const moved =
          next.location &&
          previous.location &&
          Math.hypot(
            next.location.latitude - previous.location.latitude,
            next.location.longitude - previous.location.longitude,
          ) > 0.0001;
        delay =
          next.tracking === "live"
            ? moved || previous.tracking !== "live"
              ? 7500
              : 12000
            : 20000;
        if (next.tracking === "ended") delay = 0;
        if (offline || JSON.stringify(previous) !== JSON.stringify(next))
          setValue(next);
        previous = next;
        failures = 0;
        offline = false;
      } catch {
        if (disposed) return;
        if (!offline)
          setValue({
            ...previous,
            tracking: "offline",
            location: null,
            connectionLost: true,
          });
        offline = true;
        delay = Math.min(45000, 7500 * 2 ** Math.min(3, failures++));
      } finally {
        loading = false;
        if (delay) schedule(delay);
      }
    }

    const gone = () => {
      clearTimeout(timer);
      offline = true;
      setValue({
        ...previous,
        tracking: "offline",
        location: null,
        connectionLost: true,
      });
    };
    const resume = () => {
      clearTimeout(timer);
      if (!document.hidden) {
        const updated = Date.parse(previous.location?.updatedAt);
        if (updated && Date.now() - updated > 90000) gone();
        if (navigator.onLine) void poll();
      }
    };
    if (navigator.onLine) void poll();
    else gone();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("offline", gone);
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", gone);
    };
  }, [token, orderId, ended]);

  const current = ended ? { ...waiting, tracking: "ended" } : value;
  const live = current.tracking === "live";
  return (
    <>
      <article className="courier-card">
        <span className="courier-avatar">
          <Icon name="truck" />
        </span>
        <div>
          <h3>{t(current.courier?.name || "Курьери шумо")}</h3>
        </div>
        <span className="subtle-badge">
          {live ? t("GPS фаъол") : t(gpsLabels[current.tracking])}
        </span>
      </article>
      <section className="tracking-panel">
        <div
          className={"courier-tracking-status " + (live ? "" : "offline")}
          role="status"
        >
          <span>
            {live && <span className="live-dot" />}
            {current.connectionLost
              ? t("Пайвастшавӣ нест. Мавқеъ нав нест.")
              : t(gpsLabels[current.tracking])}
          </span>
          {live && current.location?.updatedAt && (
            <small>
              {formatDate(current.location.updatedAt, {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </small>
          )}
        </div>
        {!ended && (
          <DeliveryMap
            courier={live ? current.location : null}
            destination={destination}
          />
        )}
      </section>
    </>
  );
});
