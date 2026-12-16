import {
  formatDate,
  getLanguage,
  setAppLanguage,
  t,
} from "../../mobile-shared/i18n.js";
import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { Capacitor } from "@capacitor/core";
import { App as NativeApp } from "@capacitor/app";
import {
  configuredUrl,
  resolveMedia,
  getCatalog,
  getAdvertisements,
  getQuote,
  createOrder,
  registerCustomer,
  loginCustomer,
  meCustomer,
  logoutCustomer,
  getCustomerOrders,
  updateProfile,
  getMobileOrder,
  confirmReceipt,
  cancelCustomerOrder,
  sendReview,
  issueOrderQr,
  stopCourierLocation,
} from "./api.js";
import {
  readPublic,
  writePublic,
  readPrivate,
  writePrivate,
  removePrivate,
  newSecret,
} from "./storage.js";
import {
  AppHeader,
  HeroBanner,
  ProductCard,
  CategoryChip,
  BottomNav,
  OrderStatusTimeline,
  QRCard,
  MenuSkeleton,
  Heading,
  Button,
  Alert,
  Empty,
  Field,
  Icon,
  money,
} from "./components/UI.jsx";
import {
  AuthScreen,
  ProfileScreen,
  AccountScreen,
  CartScreen,
  ReviewPanel,
} from "./components/Screens.jsx";
import { useDeliveryLocation } from "./hooks/useDeliveryLocation.js";
import { TrackingMap } from "./components/TrackingMap.jsx";
import { useChatPush } from "./hooks/useChatPush.js";
import { useChatUnread } from "./hooks/useChatUnread.js";
import { Advertisements, ActivePromotion } from "./components/Advertising.jsx";
import "../../mobile-shared/premium-red.css";
import "./premium.css";
import "../../mobile-shared/delivery-map.css";
import "../../mobile-shared/interface-quality.css";
import {
  applyInterfaceQuality,
  readInterfaceQuality,
} from "../../mobile-shared/interface-quality.js";

const SupportChat = lazy(() =>
  import("./components/SupportChat.jsx").then(({ SupportChat }) => ({
    default: SupportChat,
  })),
);

const categories = {
  burgers: "Бургерҳо",
  burger: "Бургерҳо",
  pizza: "Питтса",
  drinks: "Нӯшокиҳо",
  snacks: "Газакҳо",
  combo: "Комбо",
  other: "Дигар",
};
const validPhone = (phone) =>
  /^\+?[0-9]{9,15}$/.test(phone.trim().replace(/[\s()-]/g, ""));
const terminal = (order) =>
  order?.received || ["Бекор шуд", "Расонида шуд"].includes(order?.status);
const canCancel = (order) =>
  Boolean(
    order &&
    !terminal(order) &&
    ["Нав", "Қабул шуд"].includes(order.status) &&
    order.paymentMethod === "cash" &&
    !["PAID", "SUCCEEDED", "COMPLETED", "REFUNDED"].includes(
      String(order.paymentStatus || "").toUpperCase(),
    ),
  );
const initial = {
  screen: "menu",
  booting: true,
  loading: false,
  busy: false,
  error: "",
  session: null,
  remembered: null,
  authMode: "login",
  products: [],
  settings: {},
  advertisements: [],
  advertisementClockOffset: 0,
  cart: {},
  category: "all",
  query: "",
  quote: null,
  pending: null,
  receipt: null,
  history: [],
  historyOffset: null,
  historyLoading: false,
  historyError: "",
  statusNotice: "",
  cancelConfirm: false,
  cancelReason: "Дигар намехоҳам",
  address: "",
  comment: "",
  promoCode: "",
  qr: null,
  locationPoint: null,
  lastUpdated: null,
};
function App() {
  const [state, setState] = useState(initial),
    [gpsOrders, setGpsOrders] = useState([]),
    [online, setOnline] = useState(navigator.onLine),
    [now, setNow] = useState(Date.now());
  // Настройки интерфейса живут отдельно от авторизации и содержимого корзины.
  const [language, setLanguage] = useState(getLanguage);
  const onLanguage = (value) => setLanguage(setAppLanguage(value));
  const [quality, setQuality] = useState(readInterfaceQuality);
  const [leanMedia, setLeanMedia] = useState(false);
  useEffect(() => {
    setLeanMedia(applyInterfaceQuality(quality) === "light");
  }, [quality]);
  const current = useRef(state),
    busy = useRef(false),
    refreshing = useRef(false),
    refreshingAds = useRef(false),
    catalogInFlight = useRef(false),
    historyInFlight = useRef(null),
    epoch = useRef(0);
  current.current = state;
  const patch = useCallback(
    (value) =>
      setState((previous) => {
        const changes = typeof value === "function" ? value(previous) : value;
        return Object.keys(changes).some(
          (key) => previous[key] !== changes[key],
        )
          ? { ...previous, ...changes }
          : previous;
      }),
    [],
  );
  const chat = useChatUnread(state.session?.token, state.screen === "chat");
  const gps = useDeliveryLocation(state.session, gpsOrders, setGpsOrders);
  const count = Object.values(state.cart).reduce((sum, n) => sum + n, 0);
  const lines = Object.entries(state.cart)
    .filter(([, n]) => Number.isInteger(n) && n > 0)
    .map(([id, quantity]) => ({
      id,
      quantity,
      product: state.products.find((p) => String(p.id) === id),
    }));
  // Навигация и возврат между экраном заказа и основными разделами.
  const navigate = useCallback(
    (screen) => {
      if (current.current.busy) return;
      if (screen === "profile" && current.current.pending)
        return patch({ error: t("Аввал фармоиши ҳозираро санҷед.") });
      patch({
        screen,
        error: "",
        statusNotice: "",
        cancelConfirm: false,
        qr: screen === "qr" ? current.current.qr : null,
      });
      history.pushState({ screen }, "");
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    [patch],
  );
  const chatPush = useChatPush(state.session, navigate, language);
  const expireSession = async () => {
    await removePrivate("mobileSession");
    setGpsOrders([]);
    patch({ session: null, remembered: null, qr: null, screen: "menu" });
  };
  const run = async (task) => {
    if (busy.current) return;
    const actorToken = current.current.session?.token;
    busy.current = true;
    epoch.current++;
    patch({ busy: true, error: "" });
    try {
      await task();
    } catch (e) {
      if (
        e.status === 401 &&
        actorToken &&
        current.current.session?.token === actorToken
      )
        await expireSession();
      patch({ error: e.message || t("Хатои номаълум. Дубора кӯшиш кунед.") });
    } finally {
      busy.current = false;
      patch({ busy: false });
    }
  };
  // Загрузка медиа и каталога независима, включая таймауты и повторные запросы.
  const loadAdvertisements = useCallback(async () => {
    if (refreshingAds.current || document.hidden || !navigator.onLine) return;
    refreshingAds.current = true;
    try {
      const result = await getAdvertisements();
      const serverTime = Date.parse(result.serverTime);
      patch({
        advertisements: Array.isArray(result.advertisements)
          ? result.advertisements
          : [],
        advertisementClockOffset: Number.isFinite(serverTime)
          ? serverTime - Date.now()
          : 0,
      });
    } catch {
      // Сохраняем последнюю подборку. Её кампании всё равно истекают на экране.
    } finally {
      refreshingAds.current = false;
    }
  }, [patch]);

  const loadCatalog = async () => {
    if (catalogInFlight.current) return;
    catalogInFlight.current = true;
    patch({ loading: !current.current.products.length });
    try {
      const data = await getCatalog();
      patch((previous) => ({
        products:
          JSON.stringify(data.products) === JSON.stringify(previous.products)
            ? previous.products
            : data.products,
        settings:
          !data.settings ||
          JSON.stringify(data.settings) === JSON.stringify(previous.settings)
            ? previous.settings
            : data.settings,
        error: "",
      }));
    } catch (error) {
      patch({ error: error.message || t("Меню бор нашуд.") });
    } finally {
      catalogInFlight.current = false;
      patch({ loading: false });
    }
  };
  const refreshHistory = async (
    token = current.current.session?.token,
    offset = 0,
  ) => {
    if (!token || historyInFlight.current?.token === token) return;
    const pending = { token };
    historyInFlight.current = pending;
    patch({ historyLoading: true });
    try {
      const data = await getCustomerOrders(token, offset);
      if (current.current.session?.token === token)
        patch((state) => {
          const rows = data.orders || [];
          const history = offset
            ? [
                ...new Map(
                  [...state.history, ...rows].map((order) => [order.id, order]),
                ).values(),
              ]
            : rows;
          return {
            history,
            historyOffset: data.nextOffset ?? null,
            historyError: "",
          };
        });
    } catch (e) {
      if (current.current.session?.token === token) {
        if (e.status === 401) await expireSession();
        patch({ historyError: e.message });
      }
    } finally {
      if (historyInFlight.current === pending) {
        historyInFlight.current = null;
        patch({ historyLoading: false });
      }
    }
  };
  // Авторизация и восстановление локального состояния после входа.
  const establish = async (session) => {
    await writePrivate("mobileSession", session);
    const savedGPS = await readPrivate("gpsOrders");
    setGpsOrders(
      savedGPS?.customerId === session.customer.id &&
        Array.isArray(savedGPS.orderIds)
        ? savedGPS.orderIds
        : [],
    );
    patch((s) => ({
      session,
      remembered: null,
      address: session.customer.address || "",
      receipt: s.receipt?.ownerId === session.customer.id ? s.receipt : null,
      screen: s.pending ? "checkout" : "menu",
      qr: null,
    }));
    await loadCatalog();
  };
  useEffect(() => {
    let disposed = false;
    (async () => {
      try {
        const [cart, pending, receipt, saved] = await Promise.all([
          readPublic("cart", {}),
          readPrivate("pending"),
          readPrivate("receipt"),
          readPrivate("mobileSession"),
        ]);
        if (disposed) return;
        const cleanCart = Object.fromEntries(
          Object.entries(cart || {}).filter(
            ([, n]) => Number.isInteger(n) && n > 0 && n <= 99,
          ),
        );
        patch({
          cart: cleanCart,
          pending: pending || null,
          receipt: receipt || null,
        });
        if (saved?.server === configuredUrl() && saved.token) {
          try {
            const data = await meCustomer(saved.token);
            if (!disposed)
              await establish({ ...saved, customer: data.customer });
          } catch (e) {
            if (e.status === 401) await removePrivate("mobileSession");
            else if (!disposed) patch({ remembered: saved, error: e.message });
          }
        }
      } catch (e) {
        if (!disposed)
          patch({
            error: t("Хотираи муҳофизатшуда кушода нашуд:") + " " + e.message,
          });
      } finally {
        if (!disposed) {
          patch({ booting: false });
        }
      }
    })();
    const connection = () => setOnline(navigator.onLine),
      back = (event) =>
        patch({ screen: event.state?.screen || "menu", error: "", qr: null });
    history.replaceState({ screen: "menu" }, "");
    window.addEventListener("popstate", back);
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
    return () => {
      disposed = true;
      window.removeEventListener("popstate", back);
      window.removeEventListener("online", connection);
      window.removeEventListener("offline", connection);
    };
  }, []);
  useEffect(() => {
    if (state.session) refreshHistory(state.session.token);
  }, [state.session?.token]);
  useEffect(() => {
    if (!["menu", "cart", "checkout"].includes(state.screen)) return;
    const timer = setInterval(() => {
      if (
        !document.hidden &&
        navigator.onLine &&
        !busy.current &&
        !current.current.pending
      )
        loadCatalog();
    }, 30000);
    return () => clearInterval(timer);
  }, [state.screen, state.session?.token]);
  useEffect(() => {
    if (state.screen !== "menu") return;
    void loadAdvertisements();
    window.addEventListener("online", loadAdvertisements);
    document.addEventListener("visibilitychange", loadAdvertisements);
    const timer = setInterval(loadAdvertisements, 45000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", loadAdvertisements);
      document.removeEventListener("visibilitychange", loadAdvertisements);
    };
  }, [state.screen, loadAdvertisements]);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [state.screen, state.session?.customer?.id]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false,
      handle;
    NativeApp.addListener("backButton", () => {
      const screen = current.current.screen;
      if (busy.current) return;
      if (["tracking", "qr"].includes(screen))
        navigate(screen === "qr" ? "tracking" : "orders");
      else if (screen === "checkout") navigate("cart");
      else if (screen === "profile") navigate("account");
      else if (screen !== "menu") navigate("menu");
      else NativeApp.minimizeApp();
    }).then((listener) => {
      if (disposed) listener.remove();
      else handle = listener;
    });
    return () => {
      disposed = true;
      handle?.remove();
    };
  }, [navigate]);

  const refreshOrder = async () => {
    const { receipt, session } = current.current;
    if (!receipt?.order?.id || !session || refreshing.current || busy.current)
      return;
    refreshing.current = true;
    const revision = epoch.current;
    try {
      const data = await getMobileOrder(session.token, receipt.order.id, {
        background: true,
      });
      if (
        epoch.current !== revision ||
        busy.current ||
        current.current.session?.token !== session.token ||
        current.current.receipt?.order.id !== receipt.order.id
      )
        return;
      const updated = {
        ...receipt,
        order: { ...receipt.order, ...data.order },
        ...(terminal(data.order)
          ? { deliveryPoint: null, locationOptIn: false }
          : "deliveryPoint" in data
            ? {
                deliveryPoint: data.deliveryPoint,
                locationOptIn: Boolean(data.deliveryPoint),
              }
            : {}),
      };
      const statusChanged = Boolean(
        receipt.order.status &&
        updated.order.status &&
        receipt.order.status !== updated.order.status,
      );
      if (JSON.stringify(receipt) === JSON.stringify(updated)) return;
      await writePrivate("receipt", updated);
      patch((s) => ({
        receipt: updated,
        lastUpdated: Date.now(),
        error: "",
        statusNotice: statusChanged
          ? t("Ҳолати фармоиши №") +
            (updated.order.orderNumber || "") +
            (" " + t("тағйир ёфт:") + " ") +
            t(updated.order.status)
          : s.statusNotice,
        qr: terminal(updated.order) ? null : s.qr,
      }));
      if (terminal(updated.order)) await gps.stop(receipt.order.id, false);
    } catch (e) {
      if (e.status === 401 && current.current.session?.token === session.token)
        await expireSession();
      patch({ error: e.message });
    } finally {
      refreshing.current = false;
    }
  };
  useEffect(() => {
    if (!state.session || !["tracking", "orders", "qr"].includes(state.screen))
      return;
    refreshOrder();
    const timer = setInterval(() => {
      if (!document.hidden) refreshOrder();
    }, 30000);
    const visibility = () => {
      if (!document.hidden) refreshOrder();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [state.screen, state.session?.token, state.receipt?.order?.id]);
  useEffect(() => {
    if (state.screen !== "qr") return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state.screen]);
  // Persist sessions/profiles through the same opaque-token API as the native client.
  // Вход и регистрация используют сессию мобильного API.
  const authenticate = (form, registering) =>
    run(async () => {
      if (!validPhone(form.phone))
        throw Error(t("Рақами телефонро дуруст ворид кунед."));
      if (
        registering &&
        (form.name.trim().length < 2 || form.address.trim().length < 5)
      )
        throw Error(t("Ном ва суроғаи пурраро ворид кунед."));
      if (
        registering &&
        (form.password.length < 12 || form.password.length > 128)
      )
        throw Error(t("Парол бояд аз 12 то 128 аломат бошад."));
      if (registering && form.password !== form.confirm)
        throw Error(t("Паролҳо якхела нестанд."));
      const result = registering
        ? await registerCustomer({
            name: form.name.trim(),
            phone: form.phone.trim(),
            address: form.address.trim(),
            password: form.password,
          })
        : await loginCustomer({
            phone: form.phone.trim(),
            password: form.password,
          });
      if (!result.token || !result.customer)
        throw Error(t("Ҷавоби сервер нодуруст аст."));
      await establish({ ...result, server: configuredUrl() });
    });
  // Профиль: контактные данные и адрес для следующего заказа.
  const saveProfile = (form) =>
    run(async () => {
      if (
        form.name.trim().length < 2 ||
        form.address.trim().length < 5 ||
        !validPhone(form.phone)
      )
        throw Error(t("Ном, телефон ва суроғаро дуруст пур кунед."));
      const { customer } = await updateProfile(state.session.token, form);
      const session = { ...state.session, customer };
      await writePrivate("mobileSession", session);
      patch({
        session,
        address: customer.address,
        quote: null,
        screen: "account",
      });
    });
  const logout = () =>
    run(async () => {
      if (state.pending)
        throw Error(t("Аввал фармоиши ҳанӯз тасдиқнашударо санҷед."));
      // Do not claim server logout succeeded if the network request failed.
      for (const id of gpsOrders)
        await stopCourierLocation(state.session.token, id);
      await logoutCustomer(state.session.token);
      await Promise.all(
        ["mobileSession", "receipt", "gpsOrders"].map(removePrivate),
      );
      await writePublic("cart", {});
      setGpsOrders([]);
      patch({ ...initial, booting: false });
    });
  // Корзина: количество, проверка наличия и пересчёт стоимости.
  const changeQuantity = async (id, delta) => {
    if (state.pending || busy.current)
      return patch({ error: t("Аввал фармоиши дар интизор бударо санҷед.") });
    const product = state.products.find((p) => String(p.id) === id);
    if ((!product || product.available === false) && delta > 0)
      return patch({ error: t("Маҳсулот ҳоло дастрас нест.") });
    const cart = { ...state.cart },
      next = Math.max(0, Math.min(99, (cart[id] || 0) + delta));
    if (next) cart[id] = next;
    else delete cart[id];
    patch({ cart, quote: null, error: "" });
    try {
      await writePublic("cart", cart);
    } catch {
      patch({
        error: t("Сабад дар хотира сабт нашуд. Барномаро ҳоло набандед."),
      });
    }
  };
  const quote = () =>
    run(async () => {
      if (
        !lines.length ||
        lines.some((line) => !line.product || line.product.available === false)
      )
        throw Error(t("Маҳсулоти дастнорасро аз сабад хориҷ кунед."));
      if (state.address.trim().length < 5)
        throw Error(t("Суроғаи пурраи расониданро нависед."));
      const data = await getQuote(
        lines.map(({ id, quantity }) => ({ id, quantity })),
        state.promoCode.trim(),
      );
      patch({ quote: data.quote });
    });
  const finish = async (pending) => {
    if (pending.server !== configuredUrl())
      throw Error(
        t(
          "Дархост ба сервери дигар тааллуқ дорад. Ба суроғаи аввал баргардед.",
        ),
      );
    if (pending.customerId !== state.session.customer.id)
      throw Error(
        t(
          "Ин дархост ба ҳисоби дигар тааллуқ дорад. Ба ҳамон ҳисоб ворид шавед.",
        ),
      );
    try {
      const data = await createOrder(
        pending.payload,
        pending.key,
        pending.token,
        state.session.token,
      );
      if (!data.order?.id)
        throw Error(t("Сервер рақами фармоишро нафиристод."));
      const receipt = {
        order: data.order,
        token: pending.token,
        ownerId: pending.customerId,
        locationOptIn: false,
        deliveryPoint: null,
      };
      await writePrivate("receipt", receipt);
      await removePrivate("pending");
      patch({
        receipt,
        pending: null,
        cart: {},
        quote: null,
        screen: "tracking",
        comment: "",
        qr: null,
      });
      await writePublic("cart", {});
      if (
        pending.locationPoint &&
        (await gps.share(data.order.id, pending.locationPoint))
      ) {
        const updated = {
          ...receipt,
          deliveryPoint: pending.locationPoint,
          locationOptIn: true,
        };
        await writePrivate("receipt", updated);
        patch({ receipt: updated });
      }
      patch({ locationPoint: null });
      refreshHistory();
    } catch (e) {
      // Only the server's explicit stale-quote message is a known rejected order.
      // Other conflicts/network failures retain the immutable request for recovery.
      if (
        e.status === 409 &&
        /цен|нарх|quote|доставк|расонидан|баста|дастрас нест|промокод|маблағи фармоиш/i.test(
          e.message,
        )
      ) {
        await removePrivate("pending");
        patch({ pending: null, quote: null });
      }
      throw e;
    }
  };
  const submit = () =>
    run(async () => {
      if (state.pending) return finish(state.pending);
      if (!state.quote?.quoteId)
        throw Error(t("Аввал маблағи ниҳоиро аз сервер гиред."));
      const customer = state.session.customer;
      const pending = {
        payload: {
          items: lines.map(({ id, quantity }) => ({ id, quantity })),
          promoCode: state.promoCode.trim(),
          quoteId: state.quote.quoteId,
          customer: {
            name: customer.name,
            phone: customer.phone,
            address: state.address.trim(),
          },
          comment: state.comment.trim(),
          paymentMethod: "cash",
        },
        key: newSecret(),
        token: newSecret(),
        server: configuredUrl(),
        customerId: customer.id,
        locationPoint: state.locationPoint,
      };
      await writePrivate("pending", pending);
      patch({ pending });
      await finish(pending);
    });
  const openOrder = (id) =>
    run(async () => {
      if (state.pending)
        throw Error(t("Аввал фармоиши дар интизор бударо санҷед."));
      const { order } = await getMobileOrder(state.session.token, id);
      const receipt = { order, ownerId: state.session.customer.id };
      await writePrivate("receipt", receipt);
      patch({
        receipt,
        screen: "tracking",
        qr: null,
        cancelConfirm: false,
        statusNotice: "",
        lastUpdated: Date.now(),
      });
    });
  const openQr = () =>
    run(async () => {
      const order = state.receipt?.order;
      if (!order || terminal(order))
        throw Error(t("Барои фармоиши анҷомёфта QR лозим нест."));
      patch({ screen: "qr", qr: null });
      const [{ default: QRCode }, data] = await Promise.all([
        import("qrcode"),
        issueOrderQr(state.session.token, order.id),
      ]);
      const image = await QRCode.toDataURL(data.payload, {
        width: 640,
        margin: 3,
        color: { dark: "#17120f", light: "#ffffff" },
        errorCorrectionLevel: "M",
      });
      patch({ qr: { ...data, image, orderId: order.id } });
      setNow(Date.now());
    });
  const cancelOrder = () =>
    run(async () => {
      const selected = current.current.receipt;
      if (!selected?.order || !canCancel(selected.order))
        throw Error(t("Ин фармоишро дигар мустақим бекор кардан мумкин нест."));
      let result;
      try {
        result = await cancelCustomerOrder(
          state.session.token,
          selected.order.id,
          state.cancelReason,
        );
      } catch (error) {
        if (error.status === 409) {
          try {
            const latest = await getMobileOrder(
              state.session.token,
              selected.order.id,
            );
            const updated = {
              ...selected,
              order: { ...selected.order, ...latest.order },
            };
            await writePrivate("receipt", updated);
            patch({ receipt: updated, cancelConfirm: false });
          } catch {
            // Keep the original cancellation error if status refresh fails.
          }
        }
        throw error;
      }
      const receipt = {
        ...selected,
        order: { ...selected.order, ...result.order },
        deliveryPoint: null,
        locationOptIn: false,
      };
      await writePrivate("receipt", receipt);
      patch({
        receipt,
        qr: null,
        cancelConfirm: false,
        lastUpdated: Date.now(),
      });
      try {
        await gps.stop(result.order.id, false);
      } catch {
        /* server cancellation succeeded */
      }
      await refreshHistory();
    });
  const confirm = () =>
    run(async () => {
      const { order } = await confirmReceipt(
        state.session.token,
        state.receipt.order.id,
      );
      const receipt = {
        ...state.receipt,
        order: { ...state.receipt.order, ...order },
        deliveryPoint: null,
        locationOptIn: false,
      };
      await writePrivate("receipt", receipt);
      patch({ receipt, qr: null });
      await gps.stop(order.id, false);
      refreshHistory();
    });
  const review = (data) =>
    run(async () => {
      if (
        data.rating < 1 ||
        data.rating > 5 ||
        typeof data.recommended !== "boolean"
      )
        throw Error(t("Аз 1 то 5 ситора ва тавсияро интихоб кунед."));
      const result = await sendReview(
        state.session.token,
        state.receipt.order.id,
        { ...data, comment: data.comment.trim() },
      );
      const receipt = {
        ...state.receipt,
        order: { ...state.receipt.order, review: result.review },
      };
      await writePrivate("receipt", receipt);
      patch({ receipt });
      refreshHistory();
    });
  // Главная: баннеры, поиск, категории и карточки каталога.
  const renderMenu = () => {
    if (state.loading) return <MenuSkeleton />;
    const found = [
      ...new Set(state.products.map((p) => String(p.category || "other"))),
    ];
    const visible = state.products.filter(
      (p) =>
        (state.category === "all" ||
          String(p.category || "other") === state.category) &&
        `${p.name} ${p.description || ""}`
          .toLocaleLowerCase()
          .includes(state.query.trim().toLocaleLowerCase()),
    );
    const hero =
      state.products.find(
        (p) => /burger/.test(p.category) && resolveMedia(p.image),
      ) || state.products.find((p) => resolveMedia(p.image));
    return (
      <>
        <Advertisements
          items={state.advertisements}
          clockOffset={state.advertisementClockOffset}
          lean={leanMedia}
          fallback={<HeroBanner product={hero} sale={state.settings.sale} />}
        />
        <ActivePromotion sale={state.settings.sale} />
        {state.settings.business?.isOpen === false && (
          <div className="closed-shop" role="status">
            <Icon name="clock" />
            <div>
              <strong>{t("Тарабхона ҳоло баста аст")}</strong>
              <p>
                {t(
                  "Менюро тамошо кунед. Фармоишҳо танҳо дар соатҳои корӣ қабул мешаванд",
                )}{" "}
                {state.settings.business.hours?.enabled
                  ? " (" +
                    state.settings.business.hours.open +
                    "–" +
                    state.settings.business.hours.close +
                    t(", вақти Душанбе).")
                  : "."}
              </p>
            </div>
          </div>
        )}
        <section className="section menu-section">
          <label className="search">
            <Icon name="search" />
            <input
              type="search"
              placeholder={t("Чӣ мехоҳед бичашед?")}
              aria-label={t("Ҷустуҷӯи хӯрок")}
              value={state.query}
              onChange={(e) => patch({ query: e.target.value })}
            />
            {state.query && (
              <button
                aria-label={t("Тоза кардани ҷустуҷӯ")}
                onClick={() => patch({ query: "" })}
              >
                ×
              </button>
            )}
          </label>
          <div id="menu-products" className="menu-heading">
            <Heading title={t("Менюи мо")} eyebrow={t("Барои иштиҳои шумо")} />
            <button
              type="button"
              className="catalog-refresh"
              disabled={state.loading}
              onClick={() => {
                void loadCatalog();
                void loadAdvertisements();
              }}
              aria-label={t("Навсозии маҳсулот ва аксияҳо")}
            >
              <Icon name="refresh" /> {t("Навсозӣ")}
            </button>
          </div>
          <div className="chips">
            <CategoryChip
              label={t("Ҳама")}
              selected={state.category === "all"}
              onClick={() => patch({ category: "all" })}
            />
            {found.map((id) => (
              <CategoryChip
                key={id}
                label={t(categories[id] || id)}
                selected={state.category === id}
                onClick={() => patch({ category: id })}
              />
            ))}
          </div>
          {visible.length ? (
            <div className="products">
              {visible.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  quantity={state.cart[p.id] || 0}
                  disabled={state.busy || !!state.pending}
                  onChange={(delta) => changeQuantity(String(p.id), delta)}
                />
              ))}
            </div>
          ) : (
            <Empty
              title={
                state.products.length
                  ? t("Ҳеҷ чиз ёфт нашуд")
                  : t("Меню ҳоло дастрас нест")
              }
            >
              <p>
                {state.products.length
                  ? t("Ҷустуҷӯ ё категорияро иваз кунед.")
                  : t("Пайвастро санҷед ва дубора кӯшиш кунед.")}
              </p>
              <Button
                secondary
                onClick={() =>
                  state.products.length
                    ? patch({ query: "", category: "all" })
                    : loadCatalog()
                }
              >
                {state.products.length
                  ? t("Ҳамаи маҳсулот")
                  : t("Аз нав бор кардан")}
              </Button>
            </Empty>
          )}
        </section>
        {count > 0 && (
          <div className="floating-cart">
            <span>
              <Icon name="cart" />
              {count} {t("маҳсулот")}{" "}
            </span>
            <Button onClick={() => navigate("cart")}>
              {t("Ба сабад")} <Icon name="arrow" />
            </Button>
          </div>
        )}
      </>
    );
  };
  // Оформление: адрес, геолокация с согласия и проверка суммы.
  const renderCheckout = () => {
    if (state.pending)
      return (
        <section className="section">
          <Heading
            title={t("Фармоишро месанҷем")}
            eyebrow={t("Дархости ҳифзшуда")}
          />
          <div className="notice">
            {t(
              "Ҷавоби охирин номаълум аст. Ҳамин дархост бо ҳамон калид такрор мешавад, то фармоиши дуюм сохта нашавад.",
            )}{" "}
          </div>
          <Button
            wide
            disabled={state.busy || !online}
            onClick={() => run(() => finish(state.pending))}
          >
            {t("Такрори бехатар")}{" "}
          </Button>
        </section>
      );
    if (!lines.length) return <CartScreen lines={lines} navigate={navigate} />;
    return (
      <section className="section">
        <Heading title={t("Расонидан")} eyebrow={t("Қадами охирин")} />
        <Alert>{state.error}</Alert>
        {state.settings.business?.isOpen === false && (
          <div className="closed-shop" role="status">
            <Icon name="clock" />
            <strong>
              {t(
                "Қабули фармоишҳо ҳоло баста аст. Дар соатҳои корӣ дубора кӯшиш кунед.",
              )}
            </strong>
          </div>
        )}
        <div className="checkout-steps">
          <span>{t("01 Сабад")}</span>
          <strong>{t("02 Расонидан")}</strong>
          <span>{t("03 Тайёр")}</span>
        </div>
        <article className="account-card checkout-profile">
          <h3>{t("Маълумоти шумо")}</h3>
          <div className="account-detail">
            <span>{t("Ном")}</span>
            <b>{state.session.customer.name}</b>
          </div>
          <div className="account-detail">
            <span>{t("Телефон")}</span>
            <b>{state.session.customer.phone}</b>
          </div>
          <Button secondary onClick={() => navigate("profile")}>
            {t("Таҳрири профил")}{" "}
          </Button>
        </article>
        <Field
          label={t("Суроғаи ин фармоиш")}
          required
          maxLength={300}
          value={state.address}
          disabled={state.busy}
          onChange={(e) => patch({ address: e.target.value, quote: null })}
        />
        <p className="hint">
          {t("Ин тағйирот суроғаи доимии профилро иваз намекунад.")}{" "}
        </p>
        <Field
          label={t("Эзоҳ ба фармоиш (ихтиёрӣ)")}
          multiline
          rows={2}
          maxLength={500}
          disabled={state.busy}
          value={state.comment}
          onChange={(e) => patch({ comment: e.target.value })}
        />
        <Field
          label={t("Промокод (ихтиёрӣ)")}
          maxLength={24}
          value={state.promoCode}
          disabled={state.busy}
          onChange={(e) =>
            patch({
              promoCode: e.target.value
                .toUpperCase()
                .replace(/[^A-Z0-9_-]/g, ""),
              quote: null,
            })
          }
        />
        <p className="hint">
          {t(
            "Промокодро ворид карда, маблағро аз нав ҳисоб кунед. Тахфифи промокод бо аксия ҷамъ намешавад.",
          )}
        </p>

        <details className="gps-consent">
          <summary>{t("Ҷойгиршавии ман барои расонидан")}</summary>
          <p>
            {t(
              "Ихтиёрӣ. Нуқтаи расонидан як маротиба барои ин фармоиш гирифта мешавад.",
            )}{" "}
          </p>
          <Button
            secondary
            wide
            disabled={state.busy}
            onClick={() =>
              run(async () =>
                patch({
                  locationPoint: state.locationPoint
                    ? null
                    : await gps.request(),
                }),
              )
            }
          >
            {state.locationPoint
              ? t("Қатъ кардани иҷозат")
              : t("Иҷозат додан ба GPS")}
          </Button>
          {state.locationPoint && (
            <p role="status">
              <Icon name="pin" /> {t("Мавқеъ ёфт шуд. Дақиқии тахминӣ:")}{" "}
              {Math.round(state.locationPoint.accuracy)} {t("метр.")}{" "}
            </p>
          )}
          {gps.message && <p>{t(gps.message)}</p>}
        </details>
        {state.quote ? (
          <div className="receipt-summary">
            <div>
              <span>{t("Маҳсулот")}</span>
              <b>{money(state.quote.subtotal)}</b>
            </div>
            <div>
              <span>
                {state.quote.promoCode
                  ? t("Промокод") + " " + state.quote.promoCode
                  : t("Тахфиф")}
              </span>
              <b>−{money(state.quote.discountAmount)}</b>
            </div>
            <div>
              <span>{t("Расонидан")}</span>
              <b>{money(state.quote.deliveryFee)}</b>
            </div>
            <div className="grand">
              <span>{t("Ҳамагӣ")}</span>
              <b>{money(state.quote.totalPrice)}</b>
            </div>
          </div>
        ) : (
          <p className="hint">
            {t("Маблағи ниҳоӣ аз сервер гирифта мешавад.")}
          </p>
        )}
        <Button
          wide
          disabled={
            state.busy ||
            !online ||
            state.settings.business?.isOpen === false ||
            lines.some((l) => !l.product || l.product.available === false)
          }
          onClick={state.quote ? submit : quote}
        >
          {state.busy
            ? t("Санҷида мешавад…")
            : state.quote
              ? t("Тасдиқ — фармоиш додан")
              : t("Ҳисоб кардани маблағ")}
        </Button>
      </section>
    );
  };
  const order =
    state.session && state.receipt?.ownerId === state.session.customer.id
      ? state.receipt.order
      : null;
  const shareOrderLocation = () =>
    run(async () => {
      const selected = current.current.receipt;
      if (!selected?.order?.id || terminal(selected.order))
        throw Error(t("Ин фармоиш анҷом ёфтааст."));
      const point = await gps.request();
      if (!(await gps.share(selected.order.id, point))) return;
      const updated = {
        ...selected,
        deliveryPoint: point,
        locationOptIn: true,
      };
      await writePrivate("receipt", updated);
      patch({ receipt: updated });
    });
  const disableOrderLocation = () =>
    run(async () => {
      const selected = current.current.receipt;
      if (!selected?.order?.id) return;
      await gps.stop(selected.order.id);
      const updated = {
        ...selected,
        deliveryPoint: null,
        locationOptIn: false,
      };
      await writePrivate("receipt", updated);
      patch({ receipt: updated });
    });
  // Текущий заказ: статусы, доступная геолокация курьера и получение.
  const renderTracking = () =>
    !order ? (
      <section className="section">
        <Heading title={t("Пайгирии фармоиш")} />
        <Empty icon="orders" title={t("Фармоиш интихоб нашудааст")}>
          <Button onClick={() => navigate("orders")}>
            {t("Ба фармоишҳо")}
          </Button>
        </Empty>
      </section>
    ) : (
      <section className="section tracking-page">
        <Heading
          title={t("Пайгирии фармоиш")}
          eyebrow={t("Бо муҳаббат, то дари шумо")}
        />
        <Alert>{state.error}</Alert>
        {state.statusNotice && (
          <div
            className="status-update-notice"
            role="status"
            aria-live="polite"
          >
            <Icon name="check" />
            <span>{state.statusNotice}</span>
            <button
              type="button"
              aria-label={t("Пӯшидани огоҳинома")}
              onClick={() => patch({ statusNotice: "" })}
            >
              ×
            </button>
          </div>
        )}
        <article className="tracking-card">
          <div className="tracking-head">
            <div>
              <small>{t("Фармоиши шумо")}</small>
              <strong className="order-id">№ {order.orderNumber || "—"}</strong>
            </div>
            <span
              className={`status-pill ${order.status === "Бекор шуд" ? "cancelled" : ""}`}
            >
              {t(order.status || "Нав")}
            </span>
          </div>
          <div className="delivery-details">
            <Icon name="pin" />
            <div>
              <small>{t("Суроғаи расонидан")}</small>
              <strong>
                {order.customer?.address || t("Маълумот ҳоло дастрас нест")}
              </strong>
            </div>
          </div>
          <div className="tracking-meta">
            <div>
              <small>{t("Ҳамагӣ")}</small>
              <b>{money(order.totalPrice)}</b>
            </div>
          </div>
        </article>
        <OrderStatusTimeline status={order.status} />
        {order.status !== "Бекор шуд" && (
          <>
            <TrackingMap
              key={order.id}
              token={state.session.token}
              orderId={order.id}
              ended={terminal(order)}
              destination={state.receipt?.deliveryPoint}
            />
          </>
        )}
        <div className="tracking-sync">
          <span className={state.error ? "sync-warning" : ""}>
            ● {state.error ? t("Навсозӣ ноком шуд") : t("Ҳолат аз сервер")}
          </span>
          <small>
            {state.lastUpdated
              ? formatDate(state.lastUpdated, {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : t("Санҷида мешавад…")}
          </small>
        </div>
        <div className="tracking-actions">
          <Button disabled={state.busy} onClick={() => refreshOrder(true)}>
            {t("Навсозӣ")}{" "}
          </Button>
          {!terminal(order) && (
            <Button secondary disabled={state.busy || !online} onClick={openQr}>
              <Icon name="qr" /> {t("QR-код")}{" "}
            </Button>
          )}
        </div>
        {order.status === "Бекор шуд" && (
          <div className="cancelled-notice" role="status">
            <strong>{t("Фармоиш бекор карда шуд")}</strong>
            <p>
              {t(order.cancellationReason || "Фармоиш дигар иҷро намешавад.")}
            </p>
          </div>
        )}
        {canCancel(order) && (
          <div className="cancel-area">
            {!state.cancelConfirm ? (
              <button
                type="button"
                className="cancel-trigger"
                disabled={state.busy || !online}
                onClick={() => patch({ cancelConfirm: true, error: "" })}
              >
                {t("Бекор кардани фармоиш")}{" "}
              </button>
            ) : (
              <div className="cancel-panel">
                <strong>{t("Оё фармоишро бекор мекунед?")}</strong>
                <p>
                  {t(
                    "Ин амалро баргардондан мумкин нест. Танҳо фармоиши нав додан мумкин аст.",
                  )}
                </p>
                <label htmlFor="order-cancel-reason">
                  {t("Сабаби бекоркунӣ")}
                </label>
                <select
                  id="order-cancel-reason"
                  className="cancel-select"
                  value={state.cancelReason}
                  disabled={state.busy}
                  onChange={(event) =>
                    patch({ cancelReason: event.target.value })
                  }
                >
                  <option value="Дигар намехоҳам">
                    {t("Дигар намехоҳам")}
                  </option>
                  <option value="Хато фармоиш додам">
                    {t("Хато фармоиш додам")}
                  </option>
                  <option value="Суроға нодуруст аст">
                    {t("Суроға нодуруст аст")}
                  </option>
                  <option value="Сабаби дигар">{t("Сабаби дигар")}</option>
                </select>
                <div className="cancel-actions">
                  <Button
                    secondary
                    disabled={state.busy}
                    onClick={() => patch({ cancelConfirm: false })}
                  >
                    {t("Не, нигоҳ доред")}{" "}
                  </Button>
                  <button
                    type="button"
                    className="cancel-submit"
                    disabled={state.busy || !online}
                    onClick={cancelOrder}
                  >
                    {t("Ҳа, бекор кунед")}{" "}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {!terminal(order) && !canCancel(order) && (
          <p className="cancel-guidance">
            {t(
              "Барои бекор кардани фармоиши дар тайёркунӣ, дар роҳ ё ғайринақдӣ ба админ муроҷиат кунед.",
            )}{" "}
          </p>
        )}
        <section className="order-items-card">
          <h3>{t("Таркиби фармоиш")}</h3>
          {order.items?.length ? (
            order.items.map((item, i) => (
              <div className="order-item" key={i}>
                <span>
                  {item.name} × {item.quantity}
                </span>
                <strong>{money(item.price * item.quantity)}</strong>
              </div>
            ))
          ) : (
            <p className="hint">{t("Маълумоти маҳсулот бор мешавад.")}</p>
          )}
        </section>
        {!terminal(order) && (
          <div className="gps-consent">
            <p>
              {t(gps.message || "Фиристодани нуқтаи расонидан ихтиёрӣ аст.")}
            </p>
            {state.receipt?.locationOptIn ? (
              <Button
                secondary
                wide
                disabled={state.busy}
                onClick={disableOrderLocation}
              >
                {t("Хориҷ кардани нуқтаи ман")}{" "}
              </Button>
            ) : (
              <Button
                secondary
                wide
                disabled={state.busy}
                onClick={shareOrderLocation}
              >
                <Icon name="pin" />{" "}
                {t("Ҷойгиршавии маро ба доставчик фирист")}{" "}
              </Button>
            )}
          </div>
        )}
        <ReviewPanel
          key={order.id}
          order={order}
          busy={state.busy}
          confirm={confirm}
          submit={review}
        />
        <Button secondary wide onClick={() => navigate("orders")}>
          {t("Ҳамаи фармоишҳо")}{" "}
        </Button>
      </section>
    );
  // История заказов и переход к актуальному статусу.
  const renderOrders = () => (
    <section className="section">
      <Heading
        title={t("Фармоишҳои ман")}
        eyebrow={t("Ҳар фармоиш — як хотира")}
      />
      <Alert>{state.historyError}</Alert>
      {!state.history.length ? (
        <Empty icon="orders" title={t("Ҳоло фармоиш нест")}>
          <p>{t("Аввалин фармоиши болаззататонро диҳед.")}</p>
          <Button onClick={() => navigate("menu")}>{t("Ба меню")}</Button>
        </Empty>
      ) : (
        state.history.map((o) => (
          <button
            className="history-row"
            key={o.id}
            disabled={state.busy}
            onClick={() => openOrder(o.id)}
          >
            <span className="history-icon">
              <Icon name="orders" />
            </span>
            <span className="history-copy">
              <b>
                {t("Фармоиши №")}
                {o.orderNumber}
              </b>
              <small>
                {o.createdAt
                  ? formatDate(o.createdAt, {
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                    })
                  : ""}
              </small>
              <span
                className={`status-pill ${o.status === "Бекор шуд" ? "cancelled" : ""}`}
              >
                {t(o.status)}
              </span>
            </span>
            <strong>
              {money(o.totalPrice)}
              <Icon name="arrow" />
            </strong>
          </button>
        ))
      )}
      {state.historyOffset !== null && (
        <Button
          secondary
          wide
          disabled={state.busy || state.historyLoading}
          onClick={() =>
            refreshHistory(state.session.token, state.historyOffset)
          }
        >
          {t("Фармоишҳои бештар")}
        </Button>
      )}
      <Button
        secondary
        wide
        disabled={state.busy}
        onClick={() => refreshHistory()}
      >
        {t("Нав кардани рӯйхат")}{" "}
      </Button>
      {order && (
        <Button wide onClick={() => navigate("tracking")}>
          {t("Ба фармоиши интихобшуда")}{" "}
        </Button>
      )}
    </section>
  );
  let body;
  if (state.booting) body = <MenuSkeleton />;
  else if (!state.session)
    body = (
      <AuthScreen
        busy={state.busy}
        error={state.error}
        mode={state.authMode}
        setMode={(authMode) => patch({ authMode, error: "" })}
        submit={authenticate}
        remembered={state.remembered}
        retry={() =>
          run(async () => {
            const data = await meCustomer(state.remembered.token);
            await establish({ ...state.remembered, customer: data.customer });
          })
        }
      />
    );
  else if (state.screen === "account")
    body = (
      <AccountScreen
        customer={state.session.customer}
        navigate={navigate}
        logout={logout}
        push={chatPush}
        quality={quality}
        setQuality={setQuality}
        language={language}
        onLanguage={onLanguage}
        busy={state.busy}
      />
    );
  else if (state.screen === "profile")
    body = (
      <ProfileScreen
        key={state.session.customer.id}
        token={state.session.token}
        customer={state.session.customer}
        busy={state.busy}
        save={saveProfile}
        cancel={() => navigate("account")}
      />
    );
  else if (state.screen === "cart")
    body = (
      <CartScreen
        lines={lines}
        change={changeQuantity}
        navigate={navigate}
        disabled={state.busy || !!state.pending}
      />
    );
  else if (state.screen === "chat")
    body = (
      <Suspense
        fallback={
          <p className="hint" role="status">
            {t("Чат бор мешавад…")}
          </p>
        }
      >
        <SupportChat
          key={state.session.token}
          token={state.session.token}
          onBack={() => navigate("menu")}
        />
      </Suspense>
    );
  else if (state.screen === "checkout") body = renderCheckout();
  else if (state.screen === "orders") body = renderOrders();
  else if (state.screen === "tracking") body = renderTracking();
  else if (state.screen === "qr" && order)
    body = (
      <section className="section qr-page">
        <Heading
          title={t("QR-коди фармоиш")}
          eyebrow={t("Нишон диҳед. Гиред. Лаззат баред.")}
        />
        <QRCard
          key={state.qr?.payload || order.id}
          order={order}
          qr={state.qr}
          customer={state.session.customer}
          now={now}
          busy={state.busy}
        />
        <p className="hint">
          {t(
            "Коди нав коди қаблиро бекор мекунад. Рамзро ҳангоми гирифтани фармоиш нишон диҳед.",
          )}{" "}
        </p>
        {!terminal(order) && (
          <Button wide disabled={state.busy || !online} onClick={openQr}>
            {t("QR-коди нав")}{" "}
          </Button>
        )}
        <Button secondary wide onClick={() => navigate("tracking")}>
          {t("Пайгирии фармоиш")}{" "}
        </Button>
        <Button secondary wide onClick={() => navigate("orders")}>
          {t("Баргашт")}{" "}
        </Button>
      </section>
    );
  else body = renderMenu();
  return (
    <>
      {state.screen !== "chat" && (
        <AppHeader
          customer={state.session?.customer}
          navigate={navigate}
          language={language}
          onLanguage={onLanguage}
        />
      )}
      {state.session && chat.notice && state.screen !== "chat" && (
        <div className="chat-notice" role="status">
          <button type="button" onClick={() => navigate("chat")}>
            {t("Паёми нав аз мудир")}
          </button>
        </div>
      )}
      {!online && state.screen !== "chat" && (
        <div role="status" className="network-banner">
          {t("Интернет нест. Маълумоти намоишшуда метавонад кӯҳна бошад.")}{" "}
        </div>
      )}
      <main
        className={state.screen === "chat" ? "content chat-content" : "content"}
        aria-busy={state.busy || state.booting}
      >
        {state.session &&
          state.pending &&
          !["checkout", "chat"].includes(state.screen) && (
            <div className="pending-banner">
              <p>{t("Фармоиш дар интизори санҷиш аст.")}</p>
              <Button secondary onClick={() => navigate("checkout")}>
                {t("Санҷидан")}{" "}
              </Button>
            </div>
          )}
        {body}
        {state.session && state.error && state.screen !== "chat" && (
          <div className="section">
            <Alert>{state.error}</Alert>
            {/401|воридшав|ҳисоб/i.test(state.error) && (
              <p className="hint">{t("Ба ҳисоби худ аз нав ворид шавед.")}</p>
            )}
          </div>
        )}
      </main>
      {state.session && (
        <BottomNav
          screen={state.screen}
          count={count}
          unread={chat.unread}
          navigate={navigate}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("app")).render(<App />);
