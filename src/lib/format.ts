export function toNumber(value: number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const n = typeof value === "string" ? parseFloat(value) : value;
  return Number.isFinite(n) ? n : 0;
}

export function formatINR(value: number | string | null | undefined): string {
  const n = toNumber(value);
  return "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

export function formatQty(value: number | string | null | undefined, unit: string): string {
  const n = Math.round(toNumber(value) * 100) / 100;
  return `${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })} ${unit}`;
}

/** "5:41 pm" in the cafe's time zone. */
export function formatClock(iso: string): string {
  return new Date(iso)
    .toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true })
    .replace(/[\u202f\u00a0]/g, " ");
}

/** "2 min ago", "1 h 5 min ago". */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const secs = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (secs < 45) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} min ago`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} h ago` : `${h} h ${m} min ago`;
}
