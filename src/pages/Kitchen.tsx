import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Undo2, Volume2, VolumeX, WifiOff } from "lucide-react";
import type { KitchenOrder } from "../../shared/types";
import { formatTable } from "../../shared/cafe";
import { useKitchen, useServeOrder } from "../lib/hooks";
import { formatClock, timeAgo } from "../lib/format";
import { keepScreenAwake, playChime, readSoundPref, saveSoundPref, unlockAudio } from "../lib/kitchenAlert";
import { toast } from "../lib/toast";
import { Button } from "../components/Button";
import { Spinner } from "../components/Spinner";
import styles from "./Kitchen.module.css";

type Filter = "pending" | "all";

/** Minutes after which a not-yet-served order is flagged as late. */
const LATE_MIN = 10;

export function KitchenPage() {
  const { data, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } = useKitchen();
  const serve = useServeOrder();
  const [filter, setFilter] = useState<Filter>("all");
  const [sound, setSound] = useState(readSoundPref);
  const [now, setNow] = useState(() => Date.now());
  const [fresh, setFresh] = useState<Set<number>>(new Set());

  const orders = useMemo(() => data?.orders ?? [], [data]);
  const pendingCount = data?.pendingCount ?? 0;
  const shown = filter === "pending" ? orders.filter((o) => o.servedAt === null) : orders;

  // keep the screen on while this page is open
  useEffect(() => keepScreenAwake(), []);

  // refresh "x min ago" labels
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);

  // a tab opened with sound on (saved choice) still needs one tap to unlock audio
  const soundRef = useRef(sound);
  soundRef.current = sound;

  // detect brand-new orders: flash them and chime
  const seen = useRef<Set<number> | null>(null);
  useEffect(() => {
    if (!data) return;
    const ids = new Set(data.orders.map((o) => o.orderId));
    if (seen.current === null) {
      seen.current = ids; // first load: nothing counts as new
      return;
    }
    const added = data.orders.filter((o) => !seen.current!.has(o.orderId) && o.servedAt === null);
    seen.current = ids;
    if (added.length === 0) return;
    if (soundRef.current) playChime();
    setFresh((prev) => new Set([...prev, ...added.map((o) => o.orderId)]));
    // fire-and-forget: a later refresh must not cancel this timer or the NEW tag would stick
    setTimeout(
      () =>
        setFresh((prev) => {
          const next = new Set(prev);
          added.forEach((o) => next.delete(o.orderId));
          return next;
        }),
      6000,
    );
  }, [data]);

  const toggleSound = async () => {
    if (sound) {
      setSound(false);
      saveSoundPref(false);
      return;
    }
    const ok = await unlockAudio();
    if (!ok) {
      toast.error("This device can't play sound here. The screen will still flash for new orders.");
      return;
    }
    playChime();
    setSound(true);
    saveSoundPref(true);
  };

  const setServed = (o: KitchenOrder, served: boolean) =>
    serve.mutate(
      { orderId: o.orderId, served },
      { onError: (e) => toast.error(e instanceof Error ? e.message : "Could not update the order") },
    );

  const offline = isError && !!data; // we still have orders on screen, but the latest check failed

  return (
    <div className={styles.page}>
      <title>{pendingCount > 0 ? `(${pendingCount}) ` : ""}Kitchen | Baithak</title>

      <div className={styles.bar}>
        <div className={styles.barLeft}>
          <h2 className={styles.title}>
            रसोई <span className={styles.titleLatin}>Kitchen</span>
          </h2>
          <span className={`${styles.count} ${pendingCount > 0 ? styles.countOn : ""}`} aria-live="polite">
            {pendingCount} to serve
          </span>
        </div>

        <div className={styles.barRight}>
          <div className={styles.seg} role="tablist" aria-label="Show">
            <button
              role="tab"
              aria-selected={filter === "pending"}
              className={`${styles.segBtn} ${filter === "pending" ? styles.segOn : ""}`}
              onClick={() => setFilter("pending")}
            >
              Not served
            </button>
            <button
              role="tab"
              aria-selected={filter === "all"}
              className={`${styles.segBtn} ${filter === "all" ? styles.segOn : ""}`}
              onClick={() => setFilter("all")}
            >
              All
            </button>
          </div>
          <button
            className={`${styles.soundBtn} ${sound ? styles.soundOn : ""}`}
            onClick={toggleSound}
            aria-pressed={sound}
            aria-label={sound ? "Turn new-order sound off" : "Turn new-order sound on"}
          >
            {sound ? <Volume2 size={20} /> : <VolumeX size={20} />}
            <span>{sound ? "Sound on" : "Sound off"}</span>
          </button>
        </div>
      </div>

      {offline && (
        <div className={styles.offline} role="status">
          <WifiOff size={18} />
          <span>Can't reach the server. Showing the last orders; trying again every few seconds.</span>
        </div>
      )}

      {isLoading ? (
        <div className={styles.center}>
          <Spinner />
        </div>
      ) : isError && !data ? (
        <div className={styles.errorBox}>
          <p>{error instanceof Error ? error.message : "Could not load the kitchen orders."}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : shown.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyHi}>{filter === "pending" ? "सब परोस दिया ✓" : "अभी कोई ऑर्डर नहीं"}</p>
          <p className={styles.emptyLo}>
            {filter === "pending" ? "Nothing waiting. New orders appear here by themselves." : "New orders appear here by themselves."}
          </p>
        </div>
      ) : (
        <ul className={styles.list}>
          {shown.map((o) => {
            const served = o.servedAt !== null;
            const waitMin = Math.floor((now - new Date(o.createdAt).getTime()) / 60000);
            const late = !served && waitMin >= LATE_MIN;
            const saving = serve.isPending && serve.variables?.orderId === o.orderId;
            return (
              <li
                key={o.orderId}
                className={`${styles.card} ${served ? styles.cardServed : styles.cardPending} ${
                  late ? styles.cardLate : ""
                } ${fresh.has(o.orderId) ? styles.cardFresh : ""}`}
              >
                <div className={styles.cardHead}>
                  <span className={styles.tableTag}>{o.tableNumber ? `T-${o.tableNumber}` : "Counter"}</span>
                  <div className={styles.headMeta}>
                    <span className={styles.sr}>
                      {o.serialNo !== null ? `Sr. ${o.serialNo}` : `#${o.orderId}`} · {formatClock(o.createdAt)}
                    </span>
                    <span className={`${styles.ago} ${late ? styles.agoLate : ""}`}>
                      {served ? `served ${timeAgo(o.servedAt!, now)}` : timeAgo(o.createdAt, now)}
                    </span>
                  </div>
                  {fresh.has(o.orderId) && <span className={styles.newBadge}>NEW</span>}
                </div>

                <ul className={styles.items} aria-label={`Items for ${formatTable(o.tableNumber)}`}>
                  {o.items.map((it) => (
                    <li key={it.name} className={styles.item}>
                      <span className={styles.itemQty}>{it.quantity}×</span>
                      <span className={styles.itemName}>{it.name}</span>
                    </li>
                  ))}
                </ul>

                <button
                  className={`${styles.toggle} ${served ? styles.toggleUndo : styles.toggleServe}`}
                  onClick={() => setServed(o, !served)}
                  disabled={saving}
                  aria-label={
                    served
                      ? `Mark ${formatTable(o.tableNumber)} order as not served`
                      : `Mark ${formatTable(o.tableNumber)} order as served`
                  }
                >
                  {saving ? (
                    <Loader2 size={22} className={styles.spin} />
                  ) : served ? (
                    <>
                      <Undo2 size={20} /> Served · tap to undo
                    </>
                  ) : (
                    <>
                      <Check size={24} /> Mark served
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className={styles.foot}>
        {isFetching ? "Checking…" : `Updated ${dataUpdatedAt ? formatClock(new Date(dataUpdatedAt).toISOString()) : "–"}`}
        {" · refreshes every few seconds · the latest order is on top"}
      </p>
    </div>
  );
}
