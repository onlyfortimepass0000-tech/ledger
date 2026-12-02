// New-order alert for the kitchen screen: a short two-note chime plus a wake lock that
// keeps the screen on. Browsers only allow sound after a tap, so sound is switched on
// by a button the cook presses once. Every storage / audio call is guarded so the
// screen still works where they are blocked.

const KEY = "baithak.kitchen.sound";

export function readSoundPref(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function saveSoundPref(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // ignore: private mode / blocked storage
  }
}

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx ??= new Ctor();
    return ctx;
  } catch {
    return null;
  }
}

/** Call from a tap handler. Returns false when this browser can't play sound. */
export async function unlockAudio(): Promise<boolean> {
  const c = getCtx();
  if (!c) return false;
  try {
    if (c.state === "suspended") await c.resume();
    return c.state === "running";
  } catch {
    return false;
  }
}

export function playChime() {
  const c = getCtx();
  if (!c || c.state !== "running") return;
  const now = c.currentTime;
  [
    [880, 0],
    [1174.66, 0.18],
  ].forEach(([freq, at]) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + at);
    gain.gain.exponentialRampToValueAtTime(0.35, now + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.4);
    osc.connect(gain).connect(c.destination);
    osc.start(now + at);
    osc.stop(now + at + 0.45);
  });
}

type WakeLockSentinelLike = { release: () => Promise<void> };

/** Keeps the screen awake while the kitchen page is open and visible. Returns a cleanup function. */
export function keepScreenAwake(): () => void {
  let sentinel: WakeLockSentinelLike | null = null;
  let stopped = false;

  const request = async () => {
    const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinelLike> } })
      .wakeLock;
    if (!wl || stopped || document.visibilityState !== "visible") return;
    try {
      sentinel = await wl.request("screen");
    } catch {
      // not allowed right now (low battery, not visible): try again on next visibility change
    }
  };

  const onVisible = () => {
    if (document.visibilityState === "visible") void request();
  };

  void request();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", onVisible);
    void sentinel?.release().catch(() => undefined);
  };
}
