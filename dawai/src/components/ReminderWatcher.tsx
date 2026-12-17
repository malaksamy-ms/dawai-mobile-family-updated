import { useEffect, useState } from "react";
import { muteAlarmSound, startAlarm, stopAlarm } from "@/lib/alarm";
import { actions, formatTime, speak, todaysDoses, useStore, type Dose } from "@/lib/meds";

export function ReminderWatcher() {
  const store = useStore();
  const [now, setNow] = useState<Date | null>(null);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(id);
  }, []);

  const due: Dose | undefined = now
    ? todaysDoses(store, now).find((d) => d.status === "due" && (store.snoozed[d.key] ?? 0) < now.getTime())
    : undefined;

  const text = due ? `تنبيه! حان موعد دواء ${due.med.name}. الجرعة: ${due.med.dose}` : "";
  const dueKey = due?.key ?? "";

  useEffect(() => {
    if (!dueKey || !text) {
      stopAlarm();
      setMuted(false);
      return;
    }
    setMuted(false);
    startAlarm(text);
    return () => {
      stopAlarm();
    };
  }, [dueKey, text]);

  if (!due) return null;
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="rem-title" className="fixed inset-0 z-50 flex items-center justify-center bg-background p-5">
      <div className="w-full max-w-xl space-y-5 text-center">
        <p className="animate-pulse text-2xl font-extrabold text-destructive">🔔 وقت الدواء الآن!</p>
        <h1 id="rem-title" className="text-[2.2rem] leading-tight font-extrabold">💊 {due.med.name}</h1>
        <p className="text-[2rem] font-bold">💉 {due.med.dose}</p>
        <p className="text-[2rem] font-bold">🕒 {formatTime(due.time)}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            onClick={() => speak(text)}
            className="min-h-14 rounded-2xl border-2 bg-card px-5 text-xl font-bold"
          >
            🔊 اسمع التذكير
          </button>
          <button
            onClick={() => {
              muteAlarmSound();
              setMuted(true);
            }}
            className="min-h-14 rounded-2xl border-2 bg-card px-5 text-xl font-bold"
          >
            {muted ? "🔇 تم كتم النغمة" : "🔇 كتم النغمة"}
          </button>
        </div>
        <div className="grid gap-4">
          <button
            onClick={() => {
              stopAlarm();
              actions.take(due.med, due.time);
            }}
            className="min-h-24 rounded-3xl bg-secondary text-[1.6rem] font-extrabold text-secondary-foreground"
          >
            ✅ أخذت الدواء
          </button>
          <button
            onClick={() => {
              stopAlarm();
              actions.snooze(due.key, 10);
            }}
            className="min-h-24 rounded-3xl border-4 border-primary bg-card text-[1.6rem] font-extrabold text-primary"
          >
            ⏰ ذكرني بعد 10 دقائق
          </button>
        </div>
      </div>
    </div>
  );
}
