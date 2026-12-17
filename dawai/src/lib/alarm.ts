import { speak } from "./meds";

/**
 * وحدة التنبيه الصوتي والاهتزاز القوي لتطبيق دوائي.
 * - صوت تنبيه واضح وعالي متكرر (dawai_alarm.wav) مع بديل Web Audio API لو الملف اتمنع.
 * - اهتزاز قوي ومتكرر لحد ما المستخدم يضغط "أخذت الدواء" أو "ذكرني بعد قليل".
 * - قراءة صوتية واضحة بالعربي بتتكرر مع التنبيه.
 */

export const STRONG_VIBRATION_PATTERN = [1000, 250, 1000, 250, 800, 200, 1200];

let audioEl: HTMLAudioElement | null = null;
let audioCtx: AudioContext | null = null;
let fallbackInterval: ReturnType<typeof setInterval> | null = null;
let vibrationInterval: ReturnType<typeof setInterval> | null = null;
let speechInterval: ReturnType<typeof setInterval> | null = null;
let activeText = "";
let isAlarmRunning = false;
let unlocked = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

function getAudioElement(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!audioEl) {
    audioEl = new Audio("/dawai_alarm.wav");
    audioEl.loop = true;
    audioEl.preload = "auto";
    audioEl.volume = 1.0;
  }
  return audioEl;
}

/**
 * فتح قفل الصوت في متصفح الموبايل و WebView مع أول لمسة من المستخدم.
 */
export function unlockAudio() {
  if (unlocked || typeof window === "undefined") return;
  unlocked = true;
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
    const el = getAudioElement();
    if (el) {
      el.volume = 1.0;
      el.load();
    }
  } catch {
    /* ignore */
  }
}

/** نغمة تنبيه واضحة وعالية عبر Web Audio API (احتياطي لو ملف الصوت فشل). */
function playFallbackBeepBurst() {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = [880, 1174.66, 880, 1174.66, 880, 1174.66];
  notes.forEach((freq, i) => {
    const t = now + i * 0.24;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.95, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  });
}

export function triggerStrongVibration() {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(STRONG_VIBRATION_PATTERN);
    } catch {
      /* ignore */
    }
  }
}

export function stopVibration() {
  if (vibrationInterval) {
    clearInterval(vibrationInterval);
    vibrationInterval = null;
  }
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(0);
    } catch {
      /* ignore */
    }
  }
}

/** يشغّل صوت التنبيه + الاهتزاز القوي + النطق العربي بشكل متكرر حتى يتم الإيقاف. */
export function startAlarm(text: string) {
  if (typeof window === "undefined") return;
  activeText = text;
  if (isAlarmRunning) return;
  isAlarmRunning = true;

  // 1) اهتزاز قوي متكرر
  triggerStrongVibration();
  vibrationInterval = setInterval(triggerStrongVibration, 5000);

  // 2) تشغيل ملف الصوت الواضح والعالي (مع بديل Web Audio)
  const el = getAudioElement();
  if (el) {
    el.currentTime = 0;
    el.volume = 1.0;
    el.loop = true;
    el.play().catch(() => {
      // لو المتصفح منع ملف الصوت لأي سبب، نستخدم Web Audio API كبديل
      playFallbackBeepBurst();
      if (!fallbackInterval) {
        fallbackInterval = setInterval(playFallbackBeepBurst, 2600);
      }
    });
  } else {
    playFallbackBeepBurst();
    fallbackInterval = setInterval(playFallbackBeepBurst, 2600);
  }

  // 3) نطق التذكير بالعربي بشكل واضح ومتكرر كل 9 ثوانٍ
  setTimeout(() => {
    if (isAlarmRunning && activeText) speak(activeText);
  }, 900);
  speechInterval = setInterval(() => {
    if (isAlarmRunning && activeText) speak(activeText);
  }, 9000);
}

/** يوقف صوت التنبيه والاهتزاز والنطق فورًا. */
export function stopAlarm() {
  isAlarmRunning = false;
  activeText = "";
  stopVibration();
  if (fallbackInterval) {
    clearInterval(fallbackInterval);
    fallbackInterval = null;
  }
  if (speechInterval) {
    clearInterval(speechInterval);
    speechInterval = null;
  }
  if (audioEl) {
    try {
      audioEl.pause();
      audioEl.currentTime = 0;
    } catch {
      /* ignore */
    }
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
}

/** كتم صوت النغمة فقط مع إبقاء التنبيه ظاهرًا. */
export function muteAlarmSound() {
  stopVibration();
  if (fallbackInterval) {
    clearInterval(fallbackInterval);
    fallbackInterval = null;
  }
  if (audioEl) {
    try {
      audioEl.pause();
      audioEl.currentTime = 0;
    } catch {
      /* ignore */
    }
  }
}

let testTimeout: ReturnType<typeof setTimeout> | null = null;
/** تجربة سريعة لصوت التنبيه والاهتزاز القوي والنطق العربي (لمدة 4.5 ثانية). */
export function testAlert(onDone?: () => void) {
  unlockAudio();
  stopAlarm();
  if (testTimeout) clearTimeout(testTimeout);

  triggerStrongVibration();
  const el = getAudioElement();
  if (el) {
    el.currentTime = 0;
    el.volume = 1.0;
    el.loop = false;
    el.play().catch(() => {
      playFallbackBeepBurst();
    });
  } else {
    playFallbackBeepBurst();
  }

  setTimeout(() => {
    speak("تجربة صوت التنبيه في تطبيق دوائي. حان موعد الدواء.");
  }, 1100);

  testTimeout = setTimeout(() => {
    stopAlarm();
    onDone?.();
  }, 5000);
}
