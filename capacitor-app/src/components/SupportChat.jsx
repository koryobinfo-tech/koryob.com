import { formatDate, t } from "../../../mobile-shared/i18n.js";
import React, {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  api,
  getChatMessages,
  getChatUpdates,
  markChatRead,
  sendChatMessage,
} from "../api.js";
import { Alert, Button, Icon } from "./UI.jsx";
import "./support-chat.css";

const types = ["image/jpeg", "image/png", "image/webp"];
const day = { day: "numeric", month: "long", year: "numeric" };
const time = { hour: "2-digit", minute: "2-digit" };
const limit = 3 * 1024 * 1024;
const photoError = "Акс бояд JPG, PNG ё WebP ва то 3 МБ бошад.";

function merge(previous, incoming, readIds = []) {
  if (!incoming.length && !readIds.length) return previous;
  const byId = new Map(previous.map((message) => [message.id, message]));
  for (const message of incoming) {
    const existing = byId.get(message.id);
    if (!existing || (!existing.read && message.read))
      byId.set(message.id, message);
  }
  for (const id of readIds) {
    const message = byId.get(id);
    if (message && !message.read) byId.set(id, { ...message, read: true });
  }
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

function draftId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({ type: file.type, data: reader.result.split(",")[1] });
    reader.onerror = () => reject(new Error(t("Акс хонда нашуд.")));
    reader.readAsDataURL(file);
  });
}

// Фотография загружается отдельным авторизованным запросом по действию пользователя.
function ChatPhoto({ token, id, open }) {
  const [src, setSrc] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  async function show() {
    setLoading(true);
    setError("");
    try {
      const photo = await api("/api/mobile/chat/photos/" + id, {
        headers: { Authorization: "Bearer " + token },
        timeoutMs: 15000,
        retryRead: false,
      });
      if (!types.includes(photo.type))
        throw new Error(t("Формати акс дастрас нест."));
      setSrc("data:" + photo.type + ";base64," + photo.data);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setLoading(false);
    }
  }
  return src ? (
    <button
      className="chat-image-button"
      type="button"
      onClick={() => open(src)}
    >
      <img
        className="chat-photo"
        alt={t("Акси паём")}
        loading="lazy"
        decoding="async"
        src={src}
      />
    </button>
  ) : (
    <>
      <button
        className="chat-photo-action"
        type="button"
        onClick={show}
        disabled={loading}
      >
        <Icon name="attach" /> {loading ? t("Бор мешавад…") : t("Кушодани акс")}
      </button>
      {error && <small role="alert">{t(error)}</small>}
    </>
  );
}

const ChatMessage = memo(function ChatMessage({ message, token, open }) {
  const own = message.sender === "customer";
  return (
    <article className={own ? "chat-message own" : "chat-message"}>
      {message.text && <p>{message.text}</p>}
      {message.hasPhoto && (
        <ChatPhoto token={token} id={message.id} open={open} />
      )}
      <div className="chat-meta">
        <time dateTime={message.createdAt}>
          {formatDate(message.createdAt, time)}
        </time>
        {own && (
          <span
            className="chat-receipt"
            title={t(message.read ? "Хонда шуд" : "Сабт шуд")}
          >
            <Icon name={message.read ? "read" : "check"} />
            <span className="chat-readable-status">
              {t(message.read ? "Хонда шуд" : "Сабт шуд")}
            </span>
          </span>
        )}
      </div>
    </article>
  );
});

export function SupportChat({ token, onBack }) {
  const [messages, setMessages] = useState([]);
  const [before, setBefore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [older, setOlder] = useState(false);
  const [text, setText] = useState("");
  const [photoFile, setPhotoFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [openedPhoto, setOpenedPhoto] = useState("");
  const [sending, setSending] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [connected, setConnected] = useState(navigator.onLine);
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [viewportHeight, setViewportHeight] = useState(0);
  const pending = useRef(null);
  const inSend = useRef(false);
  const fileInput = useRef(null);
  const list = useRef(null);
  const current = useRef(messages);
  const needsRead = useRef(new Set());
  const scroll = useRef({ bottom: true });
  const showing = useRef(false);
  current.current = messages;

  // История прокручивается внутри чата. Компоновка следует за видимой областью WebView.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => {
      const height = Math.round(viewport.height);
      setViewportHeight(height);
      document.documentElement.toggleAttribute(
        "data-chat-keyboard",
        window.innerHeight - height > 100,
      );
    };
    fit();
    viewport.addEventListener("resize", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      document.documentElement.removeAttribute("data-chat-keyboard");
    };
  }, []);

  useEffect(() => {
    if (!photoFile) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  useEffect(() => {
    if (!openedPhoto) return;
    const close = (event) => {
      if (event.key === "Escape") setOpenedPhoto("");
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [openedPhoto]);

  useLayoutEffect(() => {
    if (!list.current) return;
    if (scroll.current.previousHeight != null) {
      list.current.scrollTop +=
        list.current.scrollHeight - scroll.current.previousHeight;
      delete scroll.current.previousHeight;
    } else if (scroll.current.bottom) {
      list.current.scrollTop = list.current.scrollHeight;
    }
  }, [messages, viewportHeight, older, sending]);

  async function acknowledge(items) {
    for (const item of items)
      if (item.sender === "manager" && !item.read)
        needsRead.current.add(item.id);
    if (document.hidden) return;
    const ids = [...needsRead.current].slice(0, 100);
    if (!ids.length) return;
    await markChatRead(token, ids);
    for (const id of ids) needsRead.current.delete(id);
  }

  // Первое чтение берёт последнюю страницу, последующие запросы используют курсор.
  useEffect(() => {
    let disposed = false,
      inFlight = false,
      cursor = null,
      timer;
    async function refresh() {
      if (disposed || document.hidden || inFlight || !navigator.onLine) return;
      inFlight = true;
      let more = false;
      try {
        const receipts = current.current
          .filter((item) => item.sender === "customer" && !item.read)
          .slice(-30)
          .map((item) => item.id);
        const page =
          cursor === null
            ? await getChatMessages(token)
            : await getChatUpdates(token, cursor, receipts);
        if (disposed) return;
        if (cursor === null) setBefore(page.before);
        if (page.messages.length)
          cursor = Math.max(
            cursor ?? 0,
            page.messages[page.messages.length - 1].id,
          );
        else cursor ??= 0;
        setMessages((previous) => merge(previous, page.messages, page.readIds));
        setHistoryError("");
        more = page.hasMore;
        await acknowledge(page.messages);
      } catch (failure) {
        if (!disposed) setHistoryError(failure.message);
      } finally {
        inFlight = false;
        if (!disposed) {
          setLoading(false);
          timer = setTimeout(refresh, more ? 40 : 4000);
        }
      }
    }
    function connection() {
      clearTimeout(timer);
      setConnected(navigator.onLine);
      if (!document.hidden && navigator.onLine) void refresh();
      else if (!navigator.onLine) setLoading(false);
    }
    connection();
    document.addEventListener("visibilitychange", connection);
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", connection);
      window.removeEventListener("online", connection);
      window.removeEventListener("offline", connection);
    };
  }, [token]);

  async function loadOlder() {
    if (!before || showing.current) return;
    showing.current = true;
    setOlder(true);
    setHistoryError("");
    try {
      const page = await getChatMessages(token, before);
      scroll.current.previousHeight = list.current?.scrollHeight;
      scroll.current.bottom = false;
      setMessages((previous) => merge(previous, page.messages));
      setBefore(page.before);
      await acknowledge(page.messages);
    } catch (failure) {
      setHistoryError(failure.message);
    } finally {
      showing.current = false;
      setOlder(false);
    }
  }

  function editDraft() {
    pending.current = null;
    setRetrying(false);
    setError("");
  }
  function selectPhoto(event) {
    editDraft();
    const selected = event.target.files[0];
    if (
      selected &&
      (!types.includes(selected.type) ||
        !selected.size ||
        selected.size > limit)
    ) {
      event.target.value = "";
      setPhotoFile(null);
      setError(photoError);
    } else setPhotoFile(selected ?? null);
  }
  function removePhoto() {
    editDraft();
    setPhotoFile(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  // Повтор после сетевой ошибки использует тот же ключ черновика.
  async function submit(event) {
    event.preventDefault();
    if (inSend.current || !navigator.onLine || (!text.trim() && !photoFile))
      return;
    inSend.current = true;
    scroll.current.bottom = true;
    setSending(true);
    setError("");
    try {
      if (!pending.current) {
        const photo = photoFile ? await readPhoto(photoFile) : undefined;
        pending.current = { clientId: draftId(), text: text.trim(), photo };
      }
      const result = await sendChatMessage(token, pending.current);
      setMessages((previous) => merge(previous, [result.message]));
      pending.current = null;
      setRetrying(false);
      setText("");
      setPhotoFile(null);
      if (fileInput.current) fileInput.current.value = "";
    } catch (failure) {
      setError(failure.message);
      setRetrying(Boolean(pending.current));
    } finally {
      inSend.current = false;
      setSending(false);
    }
  }

  const keyboard = viewportHeight && window.innerHeight - viewportHeight > 100;
  let previousDay;
  return (
    <section
      className={"support-chat" + (keyboard ? " keyboard-open" : "")}
      style={
        viewportHeight
          ? { "--chat-viewport": viewportHeight + "px" }
          : undefined
      }
    >
      <header className="chat-header">
        <button
          type="button"
          onClick={onBack}
          className="chat-icon-button"
          aria-label={t("Баргашт")}
        >
          <Icon name="back" />
        </button>
        <span className="chat-avatar">
          <Icon name="support" />
        </span>
        <div>
          <h1>{t("Дастгирии TFS")}</h1>
          <small>
            {connected ? t("Ба интернет пайваст аст") : t("Интернет нест.")}
          </small>
        </div>
      </header>
      {historyError && <Alert>{historyError}</Alert>}
      <div
        className="chat-history"
        ref={list}
        role="log"
        aria-label={t("Паёмҳои суҳбат")}
        onScroll={(event) => {
          const el = event.currentTarget;
          scroll.current.bottom =
            el.scrollHeight - el.scrollTop - el.clientHeight < 64;
        }}
      >
        {before && (
          <Button
            secondary
            className="chat-older"
            onClick={loadOlder}
            disabled={older}
          >
            {older ? t("Бор мешавад…") : t("Паёмҳои пешина")}
          </Button>
        )}
        {loading && (
          <p className="chat-hint" role="status">
            {t("Паёмҳо бор мешаванд…")}
          </p>
        )}
        {!loading && !messages.length && !historyError && (
          <p className="chat-hint">{t("Ба мудир паём фиристед.")}</p>
        )}
        {messages.map((message) => {
          const date = formatDate(message.createdAt, day);
          const separator = date !== previousDay;
          previousDay = date;
          return (
            <React.Fragment key={message.id}>
              {separator && <div className="chat-date">{date}</div>}
              <ChatMessage
                message={message}
                token={token}
                open={setOpenedPhoto}
              />
            </React.Fragment>
          );
        })}
        {sending && (
          <p className="chat-hint" role="status">
            {t("Фиристода мешавад…")}
          </p>
        )}
      </div>
      <form className="chat-compose" onSubmit={submit}>
        {preview && (
          <div className="chat-preview">
            <img
              className="chat-photo chat-draft-photo"
              src={preview}
              alt={t("Пешнамоиши акс")}
            />
            <button
              type="button"
              className="chat-icon-button"
              disabled={sending}
              onClick={removePhoto}
              aria-label={t("Ҳазфи акс")}
            >
              <Icon name="close" />
            </button>
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        <div className="chat-compose-row">
          <label
            className="chat-icon-button chat-file"
            title={t("Акс (то 3 МБ)")}
          >
            <Icon name="attach" />
            <input
              aria-label={t("Акс (то 3 МБ)")}
              ref={fileInput}
              type="file"
              accept={types.join(",")}
              disabled={sending}
              onChange={selectPhoto}
            />
          </label>
          <textarea
            aria-label={t("Паём")}
            placeholder={t("Паём…")}
            value={text}
            maxLength={2000}
            rows="1"
            disabled={sending}
            onChange={(event) => {
              editDraft();
              setText(event.target.value);
            }}
          />
          <button
            className="chat-icon-button chat-send"
            type="submit"
            aria-label={retrying ? t("Дубора фиристодан") : t("Фиристодан")}
            disabled={sending || !connected || (!text.trim() && !photoFile)}
          >
            <Icon name={retrying ? "refresh" : "route"} />
          </button>
        </div>
      </form>
      {openedPhoto && (
        <div
          className="chat-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={t("Акси паём")}
        >
          <button
            type="button"
            className="chat-icon-button"
            onClick={() => setOpenedPhoto("")}
            aria-label={t("Пӯшидан")}
            autoFocus
          >
            <Icon name="close" />
          </button>
          <img src={openedPhoto} alt={t("Акси паём")} />
        </div>
      )}
    </section>
  );
}
