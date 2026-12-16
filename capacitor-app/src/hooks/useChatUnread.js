import { useEffect, useState } from "react";
import { getChatUnread } from "../api.js";

// Счётчик обновляется на любом экране, пока приложение на переднем плане.
export function useChatUnread(token, open) {
  const [snapshot, setSnapshot] = useState(null);
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    setSnapshot(null);
    setNotice(false);
    if (!token) return;
    let stopped = false, pending = false, previous = null;
    async function refresh() {
      if (document.hidden || pending || !navigator.onLine) return;
      pending = true;
      try {
        const result = await getChatUnread(token);
        if (stopped) return;
        if (!open && result.latest > (previous?.latest ?? 0)) setNotice(true);
        if (open || !result.unread) setNotice(false);
        previous = result;
        setSnapshot({ token, count: result.unread });
      } catch {
        // При кратком отключении сохраняем последний подтверждённый счётчик.
      } finally {
        pending = false;
      }
    }
    refresh();
    const timer = setInterval(refresh, open ? 5000 : 10000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [token, open]);
  if (!snapshot || snapshot.token !== token) return { unread: 0, notice: false };
  return { unread: snapshot.count, notice: !open && notice };
}
