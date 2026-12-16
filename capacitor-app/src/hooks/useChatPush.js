import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { api } from "../api.js";
import { readPrivate, removePrivate, writePrivate } from "../storage.js";

const available = import.meta.env.VITE_CHAT_PUSH_ENABLED === "1" && Capacitor.getPlatform() === "android";
const route = "/api/mobile/chat/push-device";
const preference = "chatPushCustomer";
const initial = { enabled: false, busy: false, message: "" };

// Разрешение запрашивается только по действию пользователя. Токен отправляется с сессией клиента.
export function useChatPush(session, navigate, language) {
  const token = session?.token;
  const customerId = session?.customer?.id;
  const [state, setState] = useState(initial);
  const actions = useRef(null);

  useEffect(() => {
    setState(initial);
    if (!available || !token || !customerId) return;
    let disposed = false, wantsPush = false, registering = false;
    const handles = [];
    const options = { headers: { Authorization: "Bearer " + token }, timeoutMs: 12000, retryRead: false, noPreflight: true };
    const put = patch => { if (!disposed) setState(value => ({ ...value, ...patch })); };

    async function listen(name, fn) {
      const handle = await PushNotifications.addListener(name, fn);
      if (disposed) await handle.remove();
      else handles.push(handle);
    }

    const listeners = Promise.all([
      listen("registration", async device => {
        if (disposed || !wantsPush || !registering) return;
        try {
          await api(route, { ...options, method: "PUT", data: { token: device.value, language } });
          if (disposed) return;
          await writePrivate(preference, customerId);
          put({ enabled: true, message: "" });
        } catch (error) {
          put({ message: error.message || "Дастгоҳ сабт нашуд." });
        } finally {
          registering = false;
          put({ busy: false });
        }
      }),
      listen("registrationError", () => {
        registering = false;
        put({ busy: false, message: "Сабти дастгоҳ муваффақ нашуд." });
      }),
      listen("pushNotificationActionPerformed", event => {
        if (!disposed && event.notification?.data?.screen === "chat") navigate("chat");
      }),
    ]);
    listeners.catch(() => put({ message: "Хидмати огоҳинома дастрас нест." }));

    async function enable(interactive) {
      if (disposed || registering || !navigator.onLine) return;
      registering = true;
      put({ busy: interactive, message: "" });
      try {
        await listeners;
        const config = await api(route, options);
        if (!config.enabled) throw new Error("Сервер огоҳиномаҳои Android-ро ҳоло фаъол накардааст.");
        let permission = await PushNotifications.checkPermissions();
        if (interactive && permission.receive.startsWith("prompt"))
          permission = await PushNotifications.requestPermissions();
        if (permission.receive !== "granted") throw new Error("Иҷозатро дар танзимоти Android фаъол кунед.");
        if (disposed) return;
        wantsPush = true;
        await PushNotifications.register();
      } catch (error) {
        registering = false;
        put({ busy: false, message: interactive ? error.message : "" });
      }
    }

    async function restore() {
      if (!disposed && await readPrivate(preference).catch(() => null) === customerId) void enable(false);
    }
    function resume() {
      if (!document.hidden) void restore();
    }
    void restore();
    window.addEventListener("online", restore);
    document.addEventListener("visibilitychange", resume);

    actions.current = {
      enable: () => enable(true),
      async disable() {
        if (disposed || registering) return;
        put({ busy: true, message: "" });
        try {
          await api(route, { ...options, method: "DELETE" });
          wantsPush = false;
          await removePrivate(preference);
          await PushNotifications.unregister().catch(() => {});
          put({ enabled: false });
        } catch (error) {
          put({ message: error.message });
        } finally {
          put({ busy: false });
        }
      },
    };
    return () => {
      disposed = true;
      actions.current = null;
      window.removeEventListener("online", restore);
      document.removeEventListener("visibilitychange", resume);
      handles.forEach(handle => { void handle.remove(); });
    };
  }, [token, customerId, navigate, language]);

  return { available, ...state, toggle: () => state.enabled ? actions.current?.disable() : actions.current?.enable() };
}
