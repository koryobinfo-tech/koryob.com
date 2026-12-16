import { useEffect, useState } from "react";
import { requestDeliveryPoint } from "../location.js";
import { updateCourierLocation, stopCourierLocation } from "../api.js";
import { writePrivate } from "../storage.js";

export function useDeliveryLocation(session, orderIds, setOrderIds) {
  const [message, setMessage] = useState("");
  const customerId = session?.customer?.id;

  useEffect(() => {
    if (!customerId) return;
    writePrivate("gpsOrders", { customerId, orderIds })
      .catch(() => setMessage("Нигоҳдории иҷозати GPS ноком шуд."));
  }, [customerId, orderIds]);

  return {
    message,
    request: requestDeliveryPoint,
    async share(id, point) {
      if (!session) return false;
      try {
        await updateCourierLocation(session.token, id, { ...point, kind: "delivery" });
        setOrderIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
        setMessage("Нуқтаи расонидан барои ин фармоиш фиристода шуд.");
        return true;
      } catch {
        setMessage("Нуқта фиристода нашуд. Дубора кӯшиш кунед ё аз рӯйи суроға идома диҳед.");
        return false;
      }
    },
    async stop(id, notify = true) {
      if (notify && session) await stopCourierLocation(session.token, id);
      setOrderIds((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : ids);
      if (notify) setMessage("Нуқтаи расонидан хориҷ шуд.");
    },
  };
}
