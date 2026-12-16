import { formatDate, languageOptions, t } from "../../../mobile-shared/i18n.js";
import { iconPaths } from "../../../mobile-shared/icons.js";
import { lightweightPhoto } from "../../../mobile-shared/interface-quality.js";
import React, { useState, useId } from "react";
import { resolveMedia } from "../api.js";
export const money = (value) =>
  Number(value || 0)
    .toFixed(2)
    .replace(/\.00$/, "") +
  (" " + t("сомонӣ"));
// Значки используют те же контуры, что и интерфейс курьера.
export function Icon({ name, className = "", ...props }) {
  return (
    <svg
      className={"tfs-icon " + className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
      dangerouslySetInnerHTML={{ __html: iconPaths(name) }}
    />
  );
}
export function Button({
  children,
  secondary,
  wide,
  className = "",
  ...props
}) {
  return (
    <button
      type="button"
      className={`btn ${secondary ? "secondary" : "primary"} ${wide ? "wide" : ""} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
export function Heading({ title, eyebrow = "TFS" }) {
  return (
    <div className="page-heading">
      {eyebrow !== "TFS" && <div className="section-label">{eyebrow}</div>}
      <h1>{title}</h1>
    </div>
  );
}
export function Alert({ children }) {
  return children ? (
    <div role="alert" className="alert">
      {t(children)}
    </div>
  ) : null;
}
export function Empty({ icon = "menu", title, children }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} />
      </span>
      <h3>{title}</h3>
      {children}
    </div>
  );
}
export function Field({ label, multiline, ...props }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea id={id} {...props} />
      ) : (
        <input id={id} {...props} />
      )}
    </div>
  );
}
export function LanguageSelect({ language, onChange, compact = false }) {
  return (
    <label className={compact ? "language-select compact" : "language-select"}>
      {!compact && t("Забони барнома")}
      <select
        aria-label={t("Забони барнома")}
        value={language}
        onChange={(event) => onChange(event.target.value)}
      >
        {languageOptions.map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function AppHeader({ customer, navigate, language, onLanguage }) {
  return (
    <header className="topbar">
      <button
        className="brand-lockup"
        onClick={() => navigate("menu")}
        aria-label={t("TFS — Меню")}
      >
        <img
          className="tfs-brand-image"
          src="/branding/tfs-customer.webp"
          alt=""
        />
        <span className="brand-text">
          <b>TFS</b>
          <small>CUSTOMER</small>
        </span>
      </button>
      {customer ? (
        <button
          className="top-icon"
          aria-label={t("Ҳисоб")}
          onClick={() => navigate("account")}
        >
          <Icon name="account" />
        </button>
      ) : (
        <LanguageSelect compact language={language} onChange={onLanguage} />
      )}
    </header>
  );
}
export function FoodImage({ src, alt = "", className = "", eager }) {
  const [failed, setFailed] = useState([]);
  const original = resolveMedia(src);
  const lean = document.documentElement.dataset.interfaceQuality === "light";
  const variant = lightweightPhoto(original, lean);
  const url = failed.includes(variant) ? original : variant;
  return url && !failed.includes(url) ? (
    <img
      className={className}
      src={url}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding={eager ? "auto" : "async"}
      onError={() => setFailed((previous) => [...previous, url])}
    />
  ) : (
    <span
      className={`image-fallback ${className}`}
      role={alt ? "img" : undefined}
      aria-label={alt ? alt + (" " + t("— акс дастрас нест")) : undefined}
      aria-hidden={!alt}
    >
      {t("Акс дастрас нест")}{" "}
    </span>
  );
}
export function HeroBanner({ product, sale }) {
  return (
    <section className="hero">
      <div className="hero-copy">
        <div className="eyebrow">
          <span />
          {t("Тоза. Гарм. Болаззат.")}{" "}
        </div>
        <h1>
          {t("Лаззати ҳақиқӣ.")} <br />
          <em>{t("Интихоби ту.")}</em>
        </h1>
        <p>
          {t("Бургери дӯстдоштаат —")}
          <br />
          {t("ҳамин ҷо, дар TFS.")}{" "}
        </p>
        <Button
          className="hero-cta"
          onClick={() =>
            document.getElementById("menu-products")?.scrollIntoView({
              behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "instant"
                : "smooth",
            })
          }
        >
          {t("Менюро бинед")} <Icon name="arrow" />
        </Button>
        {sale?.active && (
          <button
            type="button"
            className="hero-pill"
            aria-label={t("Дидани аксияҳои фаъол")}
            onClick={() =>
              document.getElementById("mobile-sale")?.scrollIntoView({
                behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "instant"
                  : "smooth",
              })
            }
          >
            <Icon name="star" /> {sale.title || t("Аксияи махсус")} ·{" "}
            {Number(sale.percent) || 0}%
          </button>
        )}
      </div>
      <FoodImage
        key={product?.image}
        className="hero-food"
        src={product?.image}
        eager
      />
    </section>
  );
}
export function CategoryChip({ label, selected, onClick }) {
  return (
    <button
      className={`chip ${selected ? "active" : ""}`}
      aria-pressed={selected}
      onClick={onClick}
    >
      {label}
    </button>
  );
}
export function Stepper({ name, quantity, onChange, disabled }) {
  return (
    <div className="stepper">
      <button
        disabled={disabled}
        aria-label={t("Кам кардани {0}", [name])}
        onClick={() => onChange(-1)}
      >
        −
      </button>
      <b aria-label={t("Миқдор")}>{quantity}</b>
      <button
        disabled={disabled}
        aria-label={t("Илова кардани {0}", [name])}
        onClick={() => onChange(1)}
      >
        +
      </button>
    </div>
  );
}
export function ProductCard({ product: p, quantity, onChange, disabled }) {
  const unavailable = p.available === false;
  return (
    <article
      className={unavailable ? "product product-unavailable" : "product"}
    >
      <div className="product-image">
        <FoodImage key={p.image} src={p.image} alt={p.name} />
        {unavailable ? (
          <span className="tag">{t("Ҳоло дастрас нест")}</span>
        ) : (
          p.tag && <span className="tag">{p.tag}</span>
        )}
      </div>
      <div className="product-body">
        <h3>{p.name}</h3>
        <p>{p.description || t("Тоза омода мешавад")}</p>
        <div className="product-bottom">
          <strong>{money(p.price)}</strong>
          {unavailable ? (
            <span className="unavailable-label">{t("Дастрас нест")}</span>
          ) : quantity ? (
            <Stepper
              name={p.name}
              quantity={quantity}
              onChange={onChange}
              disabled={disabled || unavailable}
            />
          ) : (
            <button
              disabled={disabled}
              className="add"
              aria-label={t("Илова кардани {0}", [p.name])}
              onClick={() => onChange(1)}
            >
              +
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
export function BottomNav({ screen, count, unread, navigate }) {
  const active = ["tracking", "qr"].includes(screen)
    ? "orders"
    : screen === "profile"
      ? "account"
      : screen === "checkout"
        ? "cart"
        : screen;
  return (
    <nav className="bottom-nav" aria-label={t("Роҳнамоии асосӣ")}>
      {[
        ["menu", t("Асосӣ")],
        ["cart", t("Сабад")],
        ["orders", t("Фармоишҳо")],
        ["chat", t("Чат")],
        ["account", t("Профил")],
      ].map(([key, label]) => (
        <button
          key={key}
          aria-label={
            key === "chat" && unread
              ? label + " · " + unread + (" " + t("паёми нохонда"))
              : label
          }
          aria-current={active === key ? "page" : undefined}
          className={active === key ? "current" : ""}
          onClick={() => navigate(key)}
        >
          <span className="nav-icon">
            <Icon name={key} />
            {key === "cart" && count > 0 && (
              <b className="nav-count">{count}</b>
            )}
            {key === "chat" && unread > 0 && (
              <b className="nav-count" aria-hidden="true">
                {unread > 99 ? "99+" : unread}
              </b>
            )}
          </span>
          <small>{label}</small>
        </button>
      ))}
    </nav>
  );
}
// These are backend statuses, not a simulated progression. New is not Accepted.
export function orderStage(status) {
  return (
    {
      Нав: -1,
      "Қабул шуд": 0,
      "Дар тайёркунӣ": 1,
      "Ба доставчик дода шуд": 2,
      "Омода барои гирифтан": 2,
      "Дар роҳ": 3,
      "Расонида шуд": 4,
    }[status] ?? -1
  );
}
export function OrderStatusTimeline({ status }) {
  const index = orderStage(status),
    cancelled = status === "Бекор шуд";
  return (
    <>
      <div className="timeline-caption">
        {cancelled
          ? t("Фармоиш бекор шудааст")
          : index < 0
            ? t("Интизори қабули тарабхона")
            : t("Аз ошхона то дари шумо")}
      </div>
      <ol className="timeline" aria-label={t("Марҳилаҳои расонидан")}>
        {[
          "Қабул шуд",
          "Дар тайёркунӣ",
          "Омода барои гирифтан",
          "Дар роҳ",
          "Расонида шуд",
        ].map((label, i) => (
          <li
            key={label}
            className={`timeline-step ${!cancelled && i < index ? "passed" : !cancelled && i === index ? "current" : ""}`}
            aria-current={!cancelled && i === index ? "step" : undefined}
          >
            <span className="step-dot">
              {i < index && !cancelled ? (
                <Icon name="check" />
              ) : (
                String(i + 1).padStart(2, "0")
              )}
            </span>
            <span>{t(label)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}
export function QRCard({ order, qr, customer, now, busy }) {
  const terminal =
    order.received || ["Расонида шуд", "Бекор шуд"].includes(order.status);
  const valid =
    !terminal &&
    qr?.orderId === order.id &&
    qr.image &&
    Date.parse(qr.expiresAt) > now;
  const [copied, setCopied] = useState(false);
  return (
    <article className="qr-main-card">
      <div className="qr-label">
        <Icon name="qr" /> TFS
      </div>
      <h2>
        {t("Фармоиш №")}
        {order.orderNumber || "—"}
      </h2>
      <span className="status-pill">{t(order.status || "Нав")}</span>
      <div className="qr-box">
        {valid ? (
          <img src={qr.image} alt={t("QR-коди фармоиш")} />
        ) : (
          <span>
            {busy
              ? t("QR бор мешавад…")
              : terminal
                ? t("Фармоиш анҷом ёфтааст")
                : t("QR дастрас нест ё муҳлаташ гузашт")}
          </span>
        )}
      </div>
      <strong className="qr-customer">
        {order.customer?.name || customer?.name}
      </strong>
      {valid && (
        <>
          <p className="qr-expiry">
            {t("То")}{" "}
            {formatDate(qr.expiresAt, { hour: "2-digit", minute: "2-digit" })}{" "}
            {t("эътибор дорад")}{" "}
          </p>
          <div className="qr-code-backup">
            <div>
              <small>{t("Рамзи эҳтиётӣ")}</small>
              <strong>{qr.backupCode}</strong>
            </div>
            <Button
              secondary
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(qr.backupCode);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? t("Нусха шуд") : t("Нусхабардорӣ")}
            </Button>
          </div>
        </>
      )}
      <p className="qr-instruction">
        {t(
          "Код шахсӣ аст. Онро танҳо ба курьери фармоиши худ нишон диҳед.",
        )}{" "}
      </p>
    </article>
  );
}
export function MenuSkeleton() {
  return (
    <div
      className="menu-skeleton"
      role="status"
      aria-label={t("Меню бор мешавад")}
    >
      <div className="skeleton skeleton-hero" />
      <div className="skeleton skeleton-search" />
      <div className="products">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton skeleton-product" />
        ))}
      </div>
    </div>
  );
}
