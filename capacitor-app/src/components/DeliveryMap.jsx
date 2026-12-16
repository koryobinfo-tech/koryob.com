import { t } from "../../../mobile-shared/i18n.js";
import React, { memo, useEffect, useRef, useState } from "react";

export const DeliveryMap = memo(function DeliveryMap({ courier, destination }) {
  const host = useRef(null);
  const [status, setStatus] = useState("idle");
  const map = useRef(null);
  const points = useRef(null);
  points.current = { courier, destination };
  const hasPoint = Boolean(courier || destination);

  useEffect(() => {
    if (!hasPoint || map.current || !host.current) return;
    let disposed = false;
    import("./leaflet-map.js")
      .then(({ mountDeliveryMap }) => {
        if (disposed || map.current) return;
        map.current = mountDeliveryMap(host.current);
        map.current.update(points.current);
        setStatus("ready");
      })
      .catch(() => {
        if (!disposed) setStatus("error");
      });
    return () => {
      disposed = true;
    };
  }, [hasPoint]);

  useEffect(
    () => () => {
      map.current?.destroy();
      map.current = null;
    },
    [],
  );

  useEffect(() => {
    map.current?.update({ courier, destination });
  }, [courier, destination]);

  return (
    <div className="tfs-map-wrapper">
      <div
        ref={host}
        className="tfs-delivery-map"
        role="region"
        aria-label={t("Харитаи расонидан")}
      />
      {status !== "ready" && (
        <div className="tfs-map-empty" role="status">
          {status === "error"
            ? t("Харита бор нашуд")
            : hasPoint
              ? t("Харита бор мешавад…")
              : t("Нуқтаи GPS ҳоло дастрас нест")}
        </div>
      )}
    </div>
  );
});
