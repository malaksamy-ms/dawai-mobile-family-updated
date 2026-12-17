import { useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import type { LogEntry, Med } from "./meds";

/**
 * ميزة "العيلة": ربط موبايلين عن طريق السيرفر (server/).
 * - المريض: بيرفع جدول أدويته والجرعات اللي أخدها. السيرفر هو اللي بيكتشف الجرعة الفايتة
 *   (حتى لو موبايل المريض مقفول أو فاصل) ويبعت إشعار لموبايل القريب.
 * - القريب: بيدخل كود الربط، ويستلم الإشعارات ويشوف السجل والسبب.
 * - يدعم إدخال رابط السيرفر مباشرة من داخل التطبيق (أو عبر VITE_API_URL).
 */

const ENV_API_URL = (import.meta.env["VITE_API_URL"] as string | undefined)?.replace(/\/+$/, "") ?? "";
const SERVER_URL_KEY = "dawai-server-url-v1";

export function getApiUrl(): string {
  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem(SERVER_URL_KEY)?.trim().replace(/\/+$/, "");
      if (saved) return saved;
    } catch {
      /* ignore */
    }
  }
  return ENV_API_URL;
}

export function setApiUrl(url: string) {
  if (typeof window === "undefined") return;
  const clean = url.trim().replace(/\/+$/, "");
  try {
    if (clean) localStorage.setItem(SERVER_URL_KEY, clean);
    else localStorage.removeItem(SERVER_URL_KEY);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

export const apiConfigured = () => getApiUrl().length > 0;

export async function checkServerHealth(url?: string): Promise<boolean> {
  const base = (url ?? getApiUrl()).trim().replace(/\/+$/, "");
  if (!base) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${base}/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
    return Boolean(data.ok);
  } catch {
    return false;
  }
}

type Creds = { id: string; secret: string };
type FamilyState = {
  patient: (Creds & { name: string }) | null;
  relative: (Creds & { name: string }) | null;
};

const KEY = "dawai-family-v1";
const empty: FamilyState = { patient: null, relative: null };
let state: FamilyState = empty;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) state = { ...empty, ...(JSON.parse(raw) as Partial<FamilyState>) };
  } catch {
    /* ignore */
  }
}
function save(next: FamilyState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  load();
  listeners.add(l);
  queueMicrotask(l);
  return () => listeners.delete(l);
}
export function useFamily(): FamilyState {
  return useSyncExternalStore(
    subscribe,
    () => (load(), state),
    () => empty,
  );
}

// ---------- الاتصال بالسيرفر ----------
async function api<T>(
  method: string,
  path: string,
  opts: { body?: unknown; auth?: Creds | null } = {},
): Promise<T> {
  const baseUrl = getApiUrl();
  if (!baseUrl) throw new Error("اكتب عنوان السيرفر الأول في إعدادات الربط فوق.");
  let res: Response;
  try {
    res = await fetch(baseUrl + path, {
      method,
      headers: {
        ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(opts.auth ? { authorization: `Bearer ${opts.auth.id}.${opts.auth.secret}` } : {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
  } catch {
    throw new Error("مش قادر أوصل للسيرفر. تأكد من عنوان السيرفر والإنترنت.");
  }
  const json = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(json.error ?? "حصل خطأ. جرّب تاني.");
  return json;
}

export type ServerAlert = {
  id: number;
  medName: string;
  dose: string;
  date: string;
  time: string;
  createdAt: number;
  reason: string | null;
  reasonLabel: string | null;
  reasonNote: string | null;
  reasonAt: number | null;
  takenLateAt: number | null;
};
export type FeedPatient = {
  id: string;
  name: string;
  lastSyncAt: number | null;
  alerts: ServerAlert[];
};

export const REASON_CHOICES: { code: string; label: string }[] = [
  { code: "forgot", label: "😅 نسيت" },
  { code: "no_medicine", label: "💊 الدوا خلص أو مش معايا" },
  { code: "unwell", label: "🤒 كنت تعبان/ة" },
  { code: "away", label: "🚪 كنت برّه البيت" },
  { code: "other", label: "💬 سبب تاني" },
];

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Cairo";

// ---------- المريض ----------
async function ensurePatient(name: string): Promise<Creds & { name: string }> {
  load();
  if (state.patient) {
    if (name && name !== state.patient.name)
      save({ ...state, patient: { ...state.patient, name } });
    return state.patient;
  }
  const c = await api<Creds>("POST", "/api/patient/register", { body: { name, tz: timeZone() } });
  const patient = { ...c, name };
  save({ ...state, patient });
  return patient;
}

export async function createLinkCode(name: string): Promise<{ code: string; expiresAt: number }> {
  const p = await ensurePatient(name.trim());
  return api("POST", "/api/patient/code", { auth: p });
}

/** بيرفع جدول الأدوية + الجرعات المأخوذة (آخر ٣ أيام). آمن إنه يتكرر. */
export async function syncPatient(meds: Med[], log: LogEntry[]) {
  load();
  const p = state.patient;
  if (!p) return;
  const since = Date.now() - 3 * 24 * 3600 * 1000;
  await api("PUT", "/api/patient/sync", {
    auth: p,
    body: {
      name: p.name,
      tz: timeZone(),
      meds: meds.map((m) => ({ id: m.id, name: m.name, dose: m.dose, times: m.times })),
      taken: log.filter((l) => l.takenAt >= since).map((l) => ({ key: l.key, takenAt: l.takenAt })),
    },
  });
}

export async function fetchPatientStatus() {
  load();
  if (!state.patient)
    return { pending: [] as ServerAlert[], relatives: [] as { id: string; name: string }[] };
  return api<{ pending: ServerAlert[]; relatives: { id: string; name: string }[] }>(
    "GET",
    "/api/patient/status",
    {
      auth: state.patient,
    },
  );
}

export async function sendReason(alertId: number, reason: string) {
  load();
  if (!state.patient) return;
  await api("POST", `/api/patient/alerts/${alertId}/reason`, {
    auth: state.patient,
    body: { reason },
  });
}

export async function unlinkRelative(relativeId: string) {
  load();
  if (!state.patient) return;
  await api("DELETE", `/api/patient/links/${encodeURIComponent(relativeId)}`, {
    auth: state.patient,
  });
}

// ---------- القريب ----------
export async function joinWithCode(code: string, name: string) {
  load();
  const res = await api<{ credentials: Creds | null; patient: { id: string; name: string } }>(
    "POST",
    "/api/relative/join",
    {
      body: { code: code.trim(), name: name.trim() },
      auth: state.relative,
    },
  );
  if (res.credentials) save({ ...state, relative: { ...res.credentials, name: name.trim() } });
  return res.patient;
}

export async function fetchFeed(): Promise<FeedPatient[]> {
  load();
  if (!state.relative) return [];
  return (
    await api<{ patients: FeedPatient[] }>("GET", "/api/relative/feed", { auth: state.relative })
  ).patients;
}

export async function unfollow(patientId: string) {
  load();
  if (!state.relative) return;
  await api("DELETE", `/api/relative/links/${encodeURIComponent(patientId)}`, {
    auth: state.relative,
  });
}

// ---------- إشعارات القريب (FCM) ----------
const pushSupported = () =>
  Capacitor.isNativePlatform() &&
  (Capacitor.getPlatform() === "android" || import.meta.env["VITE_ENABLE_IOS_PUSH"] === "1");

export type PushResult = "granted" | "denied" | "unsupported";
let pushListening = false;

/** بيطلب إذن الإشعارات ويسجّل توكن الموبايل في السيرفر. onEvent بيتنادى لما إشعار يوصل/يتضغط. */
export async function setupRelativePush(onEvent: (opened: boolean) => void): Promise<PushResult> {
  load();
  if (!state.relative || !pushSupported()) return "unsupported";
  const { PushNotifications } = await import("@capacitor/push-notifications");
  let perm = (await PushNotifications.checkPermissions()).receive;
  if (perm !== "granted") perm = (await PushNotifications.requestPermissions()).receive;
  if (perm !== "granted") return "denied";

  if (!pushListening) {
    pushListening = true;
    await PushNotifications.addListener("registration", (t) => {
      const r = state.relative;
      if (r)
        api("PUT", "/api/relative/token", { auth: r, body: { token: t.value } }).catch(() => {});
    });
    await PushNotifications.addListener("registrationError", (e) =>
      console.error("push registration failed", e),
    );
    await PushNotifications.addListener("pushNotificationReceived", () => onEvent(false));
    await PushNotifications.addListener("pushNotificationActionPerformed", () => onEvent(true));
  }
  if (Capacitor.getPlatform() === "android") {
    await PushNotifications.createChannel({
      id: "dawai-family-v2",
      name: "تنبيهات الجرعات الفايتة (صوت عالي)",
      description: "لما قريبك يفوّت جرعة — بصوت واضح واهتزاز قوي",
      importance: 5,
      visibility: 1,
      sound: "dawai_alarm.wav",
      vibration: true,
      lights: true,
    });
  }
  await PushNotifications.register();
  return "granted";
}
