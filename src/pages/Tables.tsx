import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FileDown, Loader2 } from "lucide-react";
import { CAFE_TIMEZONE, TABLE_COUNT, formatTable } from "../../shared/cafe";
import { useInvoiceDownload, useTables } from "../lib/hooks";
import { formatClock, formatINR, timeAgo } from "../lib/format";
import { toast } from "../lib/toast";
import { BillView } from "../components/BillView";
import { Button } from "../components/Button";
import { Spinner } from "../components/Spinner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../components/Modal";
import styles from "./Tables.module.css";

const TABLES = Array.from({ length: TABLE_COUNT }, (_, i) => i + 1);

function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    timeZone: CAFE_TIMEZONE,
    day: "2-digit",
    month: "short",
  });
}

export function TablesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data, isLoading, isError, error, refetch } = useTables();
  const invoice = useInvoiceDownload();
  const [now, setNow] = useState(() => Date.now());

  // keep "12 min ago" fresh
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const selected = useMemo(() => {
    const n = Number(params.get("table"));
    return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
  }, [params]);

  const openTable = (n: number | null) => {
    const next = new URLSearchParams(params);
    if (n === null) next.delete("table");
    else next.set("table", String(n));
    setParams(next, { replace: n === null });
  };

  const byTable = useMemo(() => new Map((data?.tables ?? []).map((t) => [t.tableNumber, t])), [data]);
  const runningTotal = (data?.tables ?? []).reduce((s, t) => s + t.total, 0);
  const busyCount = data?.tables.length ?? 0;

  // a bill might be open on a table number above the configured count; still show it
  const extraTables = (data?.tables ?? []).map((t) => t.tableNumber).filter((n) => n > TABLE_COUNT);
  const allTables = [...TABLES, ...extraTables];

  return (
    <div className={styles.page}>
      <title>Tables | Baithak Counter Ledger</title>

      <section aria-labelledby="tables-h">
        <div className={styles.secHead}>
          <h2 id="tables-h" className={styles.secTitle}>
            मेज़ <span className={styles.secLatin}>Tables</span>
          </h2>
          {data && (
            <span className={styles.secHint}>
              {busyCount} running · {formatINR(runningTotal)} to collect
            </span>
          )}
        </div>

        {isLoading ? (
          <div className={styles.center}>
            <Spinner />
          </div>
        ) : isError ? (
          <div className={styles.errorBox}>
            <p>{error instanceof Error ? error.message : "Could not load the tables."}</p>
            <Button variant="outline" onClick={() => refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <div className={styles.grid}>
            {allTables.map((n) => {
              const t = byTable.get(n);
              return (
                <button
                  key={n}
                  className={`${styles.table} ${t ? styles.tableBusy : ""}`}
                  onClick={() => openTable(n)}
                  aria-label={
                    t
                      ? `${formatTable(n)}, running bill ${formatINR(t.total)}, ${t.itemCount} items`
                      : `${formatTable(n)}, free`
                  }
                >
                  <span className={styles.tableNo}>{n}</span>
                  {t ? (
                    <>
                      <span className={styles.tableTotal}>{formatINR(t.total)}</span>
                      <span className={styles.tableMeta}>
                        {t.itemCount} item{t.itemCount === 1 ? "" : "s"} · {timeAgo(t.openedAt, now)}
                      </span>
                    </>
                  ) : (
                    <span className={styles.tableFree}>free</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section aria-labelledby="recent-h">
        <div className={styles.secHead}>
          <h2 id="recent-h" className={styles.secTitle}>
            पिछले बिल <span className={styles.secLatin}>Recent bills</span>
          </h2>
          <span className={styles.secHint}>tap to download the invoice</span>
        </div>

        {data && data.recent.length === 0 ? (
          <p className={styles.none}>No settled bills yet.</p>
        ) : (
          <ul className={styles.recent}>
            {(data?.recent ?? []).map((b) => {
              const loading = invoice.isPending && invoice.variables === b.billId;
              return (
                <li key={b.billId}>
                  <button
                    className={styles.recentRow}
                    disabled={invoice.isPending}
                    onClick={() =>
                      invoice.mutate(b.billId, {
                        onError: (e) => toast.error(e instanceof Error ? e.message : "Could not make the PDF"),
                      })
                    }
                    aria-label={`Download invoice ${b.invoiceNo}`}
                  >
                    <span className={styles.recentNo}>{b.invoiceNo}</span>
                    <span className={styles.recentWhere}>{formatTable(b.tableNumber)}</span>
                    <span className={styles.recentTime}>
                      {dayLabel(b.paidAt)} · {formatClock(b.paidAt)}
                    </span>
                    <span className={styles.recentTotal}>{formatINR(b.total)}</span>
                    <span className={styles.recentIcon} aria-hidden="true">
                      {loading ? <Loader2 size={18} className={styles.spin} /> : <FileDown size={18} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog open={selected !== null} onOpenChange={(open) => !open && openTable(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selected !== null ? `${formatTable(selected)} · मेज़ का बिल` : "Bill"}</DialogTitle>
            <DialogDescription>
              {selected !== null && byTable.get(selected)
                ? `Opened ${formatClock(byTable.get(selected)!.openedAt)} · running bill`
                : "Everything ordered at this table so far"}
            </DialogDescription>
          </DialogHeader>
          {selected !== null && (
            <BillView
              table={selected}
              onClose={() => openTable(null)}
              onAddItems={() => navigate(`/?table=${selected}`)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
