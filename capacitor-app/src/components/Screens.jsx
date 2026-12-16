import { t } from "../../../mobile-shared/i18n.js";
import { qualityOptions } from "../../../mobile-shared/interface-quality.js";
import React, { useState } from "react";
import {TelegramOtpPanel,useTelegramConfig} from "./TelegramOtpPanel.jsx";
import {
  Alert,
  Button,
  Field,
  Heading,
  Empty,
  FoodImage,
  Icon,
  money,
  Stepper,
  LanguageSelect,
} from "./UI.jsx";

export function AuthScreen({
  busy,
  error,
  mode,
  setMode,
  submit,
  remembered,
  retry,
}) {
  const [form, setForm] = useState({
    name: "",
    phone: "+992",
    address: "",
    password: "",
    confirm: "",
  });
  const config=useTelegramConfig();
  const [recovering,setRecovering]=useState(false);
  const registering = mode === "register";
  const field = (key, label, type = "text", maxLength = 128, autoComplete) => (
    <Field
      key={key}
      label={label}
      type={type}
      value={form[key]}
      maxLength={maxLength}
      autoComplete={autoComplete}
      disabled={busy}
      required
      onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
    />
  );
  if(recovering&&config?.passwordRecovery) return <TelegramOtpPanel cancel={()=>setRecovering(false)}/>;
  return (
    <>
      <section className="auth-hero">
        <div className="auth-symbol">
          <img
            className="tfs-auth-image"
            src="/branding/tfs-customer.webp"
            alt="TFS"
          />
        </div>
        <div className="section-label">{t("Хуш омадед ба TFS")}</div>
        <h1>
          {registering
            ? t("Лаззат аз ҳамин ҷо оғоз мешавад.")
            : t("Боз ҳам таъми дӯстдошта.")}
        </h1>
        <p>
          {registering
            ? t(
                "Ҳисоб созед — маълумоти расонидани шумо барои фармоишҳои оянда нигоҳ дошта мешавад.",
              )
            : t("Ба ҳисоби худ ворид шавед ва фармоиши нав диҳед.")}
        </p>
      </section>
      <section className="section auth-panel">
        <div className="auth-switch">
          {[
            ["login", t("Воридшавӣ")],
            ["register", t("Бақайдгирӣ")],
          ].map(([key, label]) => (
            <button
              key={key}
              disabled={busy}
              className={mode === key ? "active" : ""}
              onClick={() => {
                setMode(key);
                setForm((f) => ({ ...f, password: "", confirm: "" }));
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(form, registering);
          }}
        >
          {registering && field("name", t("Ном ва насаб"), "text", 80, "name")}
          {field("phone", t("Рақами телефон"), "tel", 25, "tel")}
          {registering &&
            field(
              "address",
              t("Суроғаи расонидан"),
              "text",
              300,
              "street-address",
            )}
          {field(
            "password",
            t("Парол"),
            "password",
            128,
            registering ? "new-password" : "current-password",
          )}
          {registering && (
            <>
              <p className="hint">
                {t("Камаш 12 аломат. Парол дар телефон сабт намешавад.")}{" "}
              </p>
              {field(
                "confirm",
                t("Паролро такрор кунед"),
                "password",
                128,
                "new-password",
              )}
            </>
          )}
          <Alert>{error}</Alert>
          <Button type="submit" wide disabled={busy}>
            {busy
              ? t("Пайваст мешавад…")
              : registering
                ? t("Ҳисоб сохтан")
                : t("Ворид шудан")}
          </Button>
        </form>
        {!registering&&config?.passwordRecovery&&<Button secondary wide disabled={busy} onClick={()=>setRecovering(true)}>{t("Паролро фаромӯш кардед?")}</Button>}
        {remembered && (
          <Button secondary wide disabled={busy} onClick={retry}>
            {t("Барқарор кардани воридшавӣ")}{" "}
          </Button>
        )}
      </section>
    </>
  );
}
export function ProfileScreen({ customer, busy, save, cancel, token }) {
  const config=useTelegramConfig();
  const [linking,setLinking]=useState(false);
  const [form, setForm] = useState({
    name: customer.name,
    phone: customer.phone,
    address: customer.address || "",
  });
  if(linking&&token&&config?.enabled)return <TelegramOtpPanel token={token} cancel={()=>setLinking(false)}/>;
  return (
    <section className="section">
      <Heading title={t("Таҳрири профил")} eyebrow={t("Маълумоти шахсӣ")} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(form);
        }}
      >
        {[
          ["name", t("Ном ва насаб"), "text", 80, "name"],
          ["phone", t("Рақами телефон"), "tel", 25, "tel"],
          ["address", t("Суроғаи доимӣ"), "text", 300, "street-address"],
        ].map(([key, label, type, maxLength, autoComplete]) => (
          <Field
            key={key}
            label={label}
            type={type}
            maxLength={maxLength}
            autoComplete={autoComplete}
            required
            disabled={busy}
            value={form[key]}
            onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          />
        ))}
        <p className="hint">
          {t(
            "Тағйирот дар фармоишҳои минбаъда истифода мешавад. Фармоишҳои қаблӣ тағйир намеёбанд.",
          )}{" "}
        </p>
        <Button type="submit" wide disabled={busy}>
          {busy ? t("Сабт мешавад…") : t("Сабт кардани тағйирот")}
        </Button>
        <Button secondary wide onClick={cancel}>
          {t("Баргашт")}{" "}
        </Button>
      </form>
      {config?.enabled&&token?<Button secondary wide disabled={busy} onClick={()=>setLinking(true)}>{t("Пайваст кардани Telegram")}</Button>:<p className="hint">{t("Иваз кардани парол дар API-и ҳозира дастгирӣ намешавад.")}</p>}
    </section>
  );
}
export function AccountScreen({
  customer,
  navigate,
  logout,
  busy,
  push,
  quality,
  setQuality,
  language,
  onLanguage,
}) {
  return (
    <section className="section">
      <Heading title={t("Ҳисоби ман")} eyebrow={t("Ҳама чиз барои шумо")} />
      <article className="account-card">
        <div className="account-avatar">
          {customer.name?.slice(0, 1).toUpperCase()}
        </div>
        <h2>{customer.name}</h2>
        <div className="account-detail">
          <span>{t("Телефон")}</span>
          <b>{customer.phone}</b>
        </div>
        <div className="account-detail">
          <span>{t("Суроға")}</span>
          <b>{customer.address || t("Сабт нашудааст")}</b>
        </div>
      </article>
      <Button wide onClick={() => navigate("profile")}>
        {t("Таҳрири маълумот")}{" "}
      </Button>
      <Button secondary wide onClick={() => navigate("orders")}>
        {t("Фармоишҳои ман")} <Icon name="arrow" />
      </Button>
      <p className="hint">
        {t(
          "Ном, телефон ва суроғаи шумо дар фармоиши нав худкор пур мешаванд.",
        )}{" "}
      </p>
      {push?.available && (
        <>
          <Button
            secondary
            wide
            onClick={push.toggle}
            disabled={push.busy || busy}
          >
            {push.enabled
              ? t("Хомӯш кардани огоҳиномаҳои чат")
              : t("Фаъол кардани огоҳиномаҳои чат")}
          </Button>
          {push.message && (
            <p role="status" className="hint">
              {t(push.message)}
            </p>
          )}
        </>
      )}
      <section className="settings-card">
        <h2>
          <Icon name="settings" /> {t("Танзимот")}
        </h2>
        <LanguageSelect language={language} onChange={onLanguage} />
        <label className="interface-quality">
          {t("Сифати интерфейс")}{" "}
          <select
            value={quality}
            onChange={(event) => setQuality(event.target.value)}
          >
            {qualityOptions.map(([mode, label]) => (
              <option key={mode} value={mode}>
                {t(label)}
              </option>
            ))}
          </select>
        </label>
      </section>
      <Button secondary wide onClick={logout} disabled={busy}>
        {t("Аз ҳисоб баромадан")}{" "}
      </Button>
    </section>
  );
}
export function CartScreen({ lines, change, navigate, disabled }) {
  const subtotal = lines.reduce(
    (sum, l) => sum + Number(l.product?.price || 0) * l.quantity,
    0,
  );
  return (
    <section className="section">
      <Heading title={t("Сабади ман")} eyebrow={t("Интихоби болаззати шумо")} />
      {!lines.length ? (
        <Empty icon="cart" title={t("Сабад ҳоло холӣ аст")}>
          <p>{t("Чизи болаззат интихоб кунед.")}</p>
          <Button onClick={() => navigate("menu")}>{t("Ба меню")}</Button>
        </Empty>
      ) : (
        <>
          {lines.map((line) => (
            <article className="cart-row" key={line.id}>
              <FoodImage src={line.product?.image} className="cart-photo" />
              <div className="cart-copy">
                <b>{line.product?.name || t("Маҳсулоти дастнорас")}</b>
                <small>
                  {!line.product
                    ? t("Маҳсулотро аз сабад хориҷ кунед")
                    : line.product.available === false
                      ? t("Муваққатан дастрас нест — аз сабад хориҷ кунед")
                      : money(Number(line.product.price) * line.quantity)}
                </small>
                <Stepper
                  name={line.product?.name || line.id}
                  quantity={line.quantity}
                  onChange={(delta) => change(line.id, delta)}
                  disabled={disabled}
                />
              </div>
            </article>
          ))}
          <div className="total">
            <span>{t("Нархи маҳсулот")}</span>
            <strong>{money(subtotal)}</strong>
          </div>
          <p className="hint">
            {t(
              "Тахфиф ва расонидан дар қадами навбатӣ аз сервер ҳисоб мешаванд.",
            )}{" "}
          </p>
          <Button
            wide
            disabled={
              disabled ||
              lines.some((l) => !l.product || l.product.available === false)
            }
            onClick={() => navigate("checkout")}
          >
            {t("Ба расонидан")} <Icon name="arrow" />
          </Button>
        </>
      )}
    </section>
  );
}
export function ReviewPanel({ order, busy, confirm, submit }) {
  const [rating, setRating] = useState(0),
    [recommended, setRecommended] = useState(null),
    [comment, setComment] = useState("");
  if (order.status !== "Расонида шуд") return null;
  if (!order.received)
    return (
      <section className="receipt-confirm">
        <Icon name="check" />
        <h3>{t("Хӯрокро гирифтед?")}</h3>
        <p>
          {t("Пас аз гирифтани фармоиш тасдиқ кунед, то ба мо баҳо диҳед.")}
        </p>
        <Button wide disabled={busy} onClick={confirm}>
          {t("Қабул кардам")}{" "}
        </Button>
      </section>
    );
  if (order.review)
    return (
      <section className="review-panel">
        <h3>{t("Ташаккур барои баҳо!")}</h3>
        <div
          className="review-stars"
          aria-label={t("{0} ситора", [order.review.rating])}
        >
          {Array.from({ length: order.review.rating }, (_, index) => (
            <Icon key={index} name="star" />
          ))}
        </div>
        <p>{order.review.comment}</p>
      </section>
    );
  return (
    <section className="review-panel">
      <h3>{t("Чӣ хел буд?")}</h3>
      <p>{t("Фикри шумо BURGER-ро беҳтар мекунад.")}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit({ rating, recommended, comment });
        }}
      >
        <div
          className="rating-buttons"
          role="group"
          aria-label={t("Баҳои фармоиш")}
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-label={t("{0} ситора", [n])}
              aria-pressed={rating === n}
              className={`star-button ${n <= rating ? "active" : ""}`}
              onClick={() => setRating(n)}
            >
              <Icon name="star" />
            </button>
          ))}
        </div>
        <p className="hint">{t("Моро ба дӯстон тавсия медиҳед?")}</p>
        <div className="recommend-row">
          {[
            [true, t("Бале")],
            [false, t("Не")],
          ].map(([value, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={recommended === value}
              className={recommended === value ? "selected" : ""}
              onClick={() => setRecommended(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <Field
          label={t("Фикру мулоҳиза")}
          multiline
          rows={4}
          minLength={3}
          maxLength={1000}
          required
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
        <Button type="submit" wide disabled={busy}>
          {t("Ирсоли баҳо")}{" "}
        </Button>
      </form>
    </section>
  );
}
