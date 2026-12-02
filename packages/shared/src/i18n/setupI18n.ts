import i18n, { type i18n as I18nInstance, type InitOptions } from "i18next";
import { LOCALE_REGISTRY } from "./registry";
import { SUPPORTED_LANGUAGE_CODES } from "./languages";
import { BUILT_APP_NAME, brandText, normalizeAppName } from "../config/app-identity";

// Build i18next resources from the locale registry.
const resources = Object.fromEntries(
  Object.entries(LOCALE_REGISTRY).map(([code, entry]) => [
    code,
    { translation: entry.messages },
  ]),
);

// Safe as a boolean guard because init is synchronous (initImmediate: false).
// If async init is ever needed, replace with a promise-based singleton.
let initialized = false;

// The name shown in place of "Smith" (Settings → Appearance → App name).
let displayAppName: string = BUILT_APP_NAME;

/**
 * Runs on every translated string, so the chosen app name reaches all UI text
 * without touching the locale files (they keep saying "Smith", which keeps
 * upstream merges and translations simple).
 */
const brandPostProcessor = {
  type: "postProcessor" as const,
  name: "appName",
  process(value: unknown): unknown {
    return typeof value === "string" ? brandText(value, displayAppName) : value;
  },
};

/** The name UI text currently uses. */
export function getDisplayAppName(): string {
  return displayAppName;
}

/**
 * Change the name UI text uses. Returns true when it changed; callers then
 * re-render (React: `i18n.changeLanguage(i18n.language)` fires `languageChanged`,
 * which react-i18next listens to).
 */
export function setDisplayAppName(name: string): boolean {
  const next = normalizeAppName(name);
  if (next === displayAppName) return false;
  displayAppName = next;
  return true;
}

/**
 * Initialize i18next with bundled translations.
 * Call once at app startup. Pass `plugins` to add framework integrations
 * (e.g. initReactI18next for React apps, LanguageDetector for browser apps).
 */
export function setupI18n(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  plugins: any[] = [],
): I18nInstance {
  if (initialized) return i18n;

  let instance = i18n.use(brandPostProcessor);
  for (const plugin of plugins) {
    instance = instance.use(plugin);
  }

  instance.init({
    resources,
    fallbackLng: "en",
    supportedLngs: [...SUPPORTED_LANGUAGE_CODES],
    interpolation: { escapeValue: false },
    postProcess: ["appName"],
    initImmediate: false, // synchronous init — resources are bundled inline
    detection: {
      order: ["localStorage", "navigator"],
      caches: ["localStorage"],
      lookupLocalStorage: "i18nextLng",
    },
  } as InitOptions);

  initialized = true;
  return i18n;
}

export { i18n };
