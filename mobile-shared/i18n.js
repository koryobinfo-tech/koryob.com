import ru from "./locales/ru.json";
import tg from "./locales/tg.json";

const preference = "tfs.locale";
// Таджикские строки служат ключами; tg.json содержит исключения для сообщений сервера.
const dictionaries = { ru, tg };
export const languageOptions = [
  ["ru", "Русский"],
  ["tg", "Тоҷикӣ"],
];

// Locale хранится отдельно от сессии. Ключами служат исходные строки интерфейса.
function storedLanguage() {
  try {
    return localStorage.getItem(preference) === "tg" ? "tg" : "ru";
  } catch {
    return "ru";
  }
}
let language = storedLanguage();
if (typeof document !== "undefined") document.documentElement.lang = language;

export const getLanguage = () => language;
export function setAppLanguage(value) {
  language = value === "tg" ? "tg" : "ru";
  document.documentElement.lang = language;
  try {
    localStorage.setItem(preference, language);
  } catch {
    // Если WebView ограничивает хранилище, выбор действует до закрытия.
  }
  return language;
}

export function t(value, parameters = []) {
  if (typeof value !== "string") return value;
  const key = value.trim().replace(/\s+/g, " ");
  let translated = dictionaries[language][key];
  if (typeof translated !== "string") {
    const modified = key.replace(/ \((муштарӣ)\)$/, "");
    const base = dictionaries[language][modified];
    if (modified !== key && typeof base === "string")
      translated = base + " " + dictionaries[language]["(муштарӣ)"];
    else translated = value;
  }
  return translated.replace(
    /\{(\d+)\}/g,
    (token, index) => parameters[index] ?? token,
  );
}

const dateLocales = new Map();
export function formatDate(value, options) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.valueOf())) return "—";
  const id = language + JSON.stringify(options);
  if (!dateLocales.has(id)) {
    const tajik =
      language === "tg" &&
      Intl.DateTimeFormat.supportedLocalesOf(["tg-TJ"]).length;
    const settings = { ...options };
    if (language === "tg" && !tajik && settings.month === "long")
      settings.month = "numeric";
    dateLocales.set(
      id,
      new Intl.DateTimeFormat(tajik ? "tg-TJ" : "ru-RU", settings),
    );
  }
  return dateLocales.get(id).format(date);
}
