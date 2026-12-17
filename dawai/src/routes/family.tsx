import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { formatTime } from "@/lib/meds";
import {
  apiConfigured,
  checkServerHealth,
  createLinkCode,
  fetchFeed,
  fetchPatientStatus,
  getApiUrl,
  joinWithCode,
  setApiUrl,
  setupRelativePush,
  unfollow,
  unlinkRelative,
  useFamily,
  type FeedPatient,
} from "@/lib/family";

export const Route = createFileRoute("/family")({
  head: () => ({
    meta: [
      { title: "دوائي — العيلة" },
      { name: "description", content: "اربط موبايلك بموبايل قريبك عشان يعرف لو فاتتك جرعة." },
      { property: "og:title", content: "دوائي — العيلة" },
      {
        property: "og:description",
        content: "اربط موبايلك بموبايل قريبك عشان يعرف لو فاتتك جرعة.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Family,
});

const field =
  "mt-2 block min-h-16 w-full rounded-2xl border-2 border-input bg-card px-4 text-[1.3rem] font-bold";
const bigBtn =
  "min-h-20 w-full rounded-3xl bg-primary px-4 text-[1.5rem] font-extrabold text-primary-foreground disabled:opacity-60";
const smallBtn = "min-h-14 rounded-2xl border-2 bg-card px-4 text-lg font-bold";

const when = (ms: number) =>
  new Date(ms).toLocaleString("ar-EG", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  });

function ServerConfigBox({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(!apiConfigured());
  const [url, setUrl] = useState(() => getApiUrl());
  const [status, setStatus] = useState<"idle" | "checking" | "ok" | "fail">("idle");

  return (
    <section className="space-y-3 rounded-3xl border-2 bg-card p-5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between text-right text-[1.3rem] font-extrabold"
      >
        <span>⚙️ إعدادات سيرفر الربط بين الأجهزة</span>
        <span>{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="space-y-3 pt-2">
          <p className="text-lg text-muted-foreground">
            اكتب رابط السيرفر (مثال: رابط الاستضافة بـ HTTPS أو عنوان السيرفر المحلي على نفس الواي فاي مثل{" "}
            <span dir="ltr" className="font-mono font-bold">http://192.168.1.10:8787</span>).
          </p>
          <input
            dir="ltr"
            type="url"
            className={field}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setStatus("idle");
            }}
            placeholder="https://your-dawai-server.onrender.com"
          />
          <button
            type="button"
            disabled={status === "checking" || !url.trim()}
            onClick={async () => {
              setStatus("checking");
              setApiUrl(url);
              const ok = await checkServerHealth(url);
              setStatus(ok ? "ok" : "fail");
              onSaved();
            }}
            className="min-h-16 w-full rounded-2xl border-2 border-primary bg-accent px-4 text-xl font-extrabold text-primary disabled:opacity-60"
          >
            {status === "checking" ? "⏳ جاري فحص الاتصال..." : "💾 حفظ وفحص الاتصال بالسيرفر"}
          </button>
          {status === "ok" && (
            <p className="text-lg font-bold text-secondary">✅ تم الاتصال بالسيرفر بنجاح!</p>
          )}
          {status === "fail" && (
            <p role="alert" className="text-lg font-bold text-destructive">
              ⚠️ تم حفظ العنوان، لكن تعذر الوصول للسيرفر الآن. تأكد إن السيرفر شغّال والرابط صحيح.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function Family() {
  const [, setVersion] = useState(0);
  const configured = apiConfigured();

  return (
    <div className="space-y-8">
      <h1 className="text-[1.7rem] font-extrabold">👨‍👩‍👧 العيلة — ربط الأجهزة</h1>
      <ServerConfigBox onSaved={() => setVersion((v) => v + 1)} />
      {configured ? (
        <>
          <PatientSection />
          <RelativeSection />
        </>
      ) : (
        <p className="rounded-3xl border-2 border-destructive bg-alert-soft p-4 text-xl">
          ⚠️ اكتب عنوان السيرفر في الخانة فوق واضغط "حفظ وفحص الاتصال" علشان تقدر تربط جهازين ببعض.
        </p>
      )}
    </div>
  );
}

function PatientSection() {
  const fam = useFamily();
  const [name, setName] = useState("");
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [relatives, setRelatives] = useState<{ id: string; name: string }[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (fam.patient?.name) setName((n) => n || fam.patient!.name);
  }, [fam.patient?.name]);

  const refresh = useCallback(() => {
    fetchPatientStatus()
      .then((s) => setRelatives(s.relatives))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (fam.patient) refresh();
  }, [fam.patient?.id, refresh]);

  return (
    <section className="space-y-4 rounded-3xl border-2 bg-card p-5">
      <h2 className="text-[1.5rem] font-extrabold">👵 عايز حد يتابع دوايا</h2>
      <p className="text-xl">لو فاتتك جرعة، قريبك هيوصله إشعار على موبايله ويعرف ليه.</p>
      <label className="block text-xl font-bold">
        اسمك (اللي هيظهر لقريبك)
        <input
          className={field}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="مثلًا: ماما"
        />
      </label>
      <button
        className={bigBtn}
        disabled={busy || !name.trim()}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            setCode(await createLinkCode(name));
            refresh();
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        🔑 اعمل كود ربط
      </button>
      {code && (
        <div className="rounded-3xl border-4 border-primary bg-accent p-5 text-center">
          <p className="text-xl">اديه لقريبك يكتبه في موبايله (صالح ٣٠ دقيقة)</p>
          <p dir="ltr" className="my-2 text-[3rem] font-extrabold tracking-[0.3em] text-primary">
            {code.code}
          </p>
        </div>
      )}
      {err && (
        <p role="alert" className="text-xl font-bold text-destructive">
          {err}
        </p>
      )}
      {relatives.length > 0 && (
        <div className="space-y-3">
          <p className="text-xl font-extrabold">✅ بيتابعوك دلوقتي:</p>
          {relatives.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-3 rounded-2xl border-2 p-3"
            >
              <span className="text-xl font-bold">{r.name || "قريب"}</span>
              <button
                className={smallBtn}
                onClick={async () => {
                  await unlinkRelative(r.id).catch(() => {});
                  refresh();
                }}
              >
                فك الربط
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function RelativeSection() {
  const fam = useFamily();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [feed, setFeed] = useState<FeedPatient[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [pushState, setPushState] = useState<string>("");

  const refresh = useCallback(() => {
    fetchFeed()
      .then(setFeed)
      .catch((e: Error) => setErr(e.message));
  }, []);

  useEffect(() => {
    if (!fam.relative) return;
    refresh();
    const id = setInterval(refresh, 60_000);
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    setupRelativePush(() => refresh())
      .then((r) => setPushState(r))
      .catch(() => {});
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [fam.relative?.id, refresh]);

  return (
    <section className="space-y-4 rounded-3xl border-2 bg-card p-5">
      <h2 className="text-[1.5rem] font-extrabold">👨‍👩‍👧 أنا بتابع حد من أهلي</h2>
      <label className="block text-xl font-bold">
        الكود اللي واخده منه
        <input
          className={field}
          dir="ltr"
          inputMode="numeric"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          placeholder="123456"
        />
      </label>
      <label className="block text-xl font-bold">
        اسمك
        <input
          className={field}
          value={name || fam.relative?.name || ""}
          onChange={(e) => setName(e.target.value)}
          placeholder="مثلًا: أحمد"
        />
      </label>
      <button
        className={bigBtn}
        disabled={busy || code.length !== 6}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            await joinWithCode(code, name || fam.relative?.name || "");
            setCode("");
            refresh();
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        🔗 اربط
      </button>
      {err && (
        <p role="alert" className="text-xl font-bold text-destructive">
          {err}
        </p>
      )}
      {pushState === "denied" && (
        <p
          role="alert"
          className="rounded-2xl border-2 border-destructive bg-alert-soft p-3 text-xl"
        >
          ⚠️ الإشعارات مقفولة، فمش هيوصلك تنبيه والتطبيق مقفول. شغّلها من إعدادات الموبايل ←
          التطبيقات ← دوائي ← الإشعارات.
        </p>
      )}

      {feed.map((p) => (
        <div key={p.id} className="space-y-3 rounded-3xl border-2 p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[1.4rem] font-extrabold">{p.name || "قريبك"}</h3>
            <button
              className={smallBtn}
              onClick={async () => {
                await unfollow(p.id).catch(() => {});
                refresh();
              }}
            >
              فك المتابعة
            </button>
          </div>
          {p.lastSyncAt && Date.now() - p.lastSyncAt > 12 * 3600 * 1000 && (
            <p className="text-lg text-muted-foreground">
              ℹ️ موبايله ما كلّمش السيرفر من {when(p.lastSyncAt)}. لو جدوله اتغيّر مش هيوصلنا.
            </p>
          )}
          {p.alerts.length === 0 ? (
            <p className="text-xl">✅ مفيش جرعات فايتة.</p>
          ) : (
            <ul className="space-y-3">
              {p.alerts.map((a) => (
                <li
                  key={a.id}
                  className={`rounded-2xl border-2 p-3 ${a.takenLateAt ? "bg-success-soft" : "bg-alert-soft"}`}
                >
                  <p className="text-xl font-extrabold">
                    {a.takenLateAt ? "✅" : "⚠️"} {a.medName} — {a.dose}
                  </p>
                  <p className="text-lg">
                    كان ميعادها {formatTime(a.time)} ({a.date})
                  </p>
                  {a.takenLateAt ? (
                    <p className="text-lg">أخدها متأخر — {when(a.takenLateAt)}</p>
                  ) : (
                    <p className="text-lg font-bold">لسه ما اتسجّلتش</p>
                  )}
                  <p className="text-lg">
                    {a.reasonLabel ? `السبب: ${a.reasonLabel}` : "السبب: لسه ما قالش"}
                    {a.reasonNote ? ` — ${a.reasonNote}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}
