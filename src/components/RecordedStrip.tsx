import { Link } from "react-router-dom";
import { FileDown, Loader2, X } from "lucide-react";
import type { OrderResult } from "../../shared/types";
import { formatTable } from "../../shared/cafe";
import { formatINR, formatQty } from "../lib/format";
import { useInvoiceDownload } from "../lib/hooks";
import { toast } from "../lib/toast";
import styles from "./RecordedStrip.module.css";

interface Props {
  result: OrderResult;
  onDismiss: () => void;
  className?: string;
}

/** The "दर्ज ✓ recorded" stamp shown after an entry is saved, with what stock it used. */
export function RecordedStrip({ result, onDismiss, className }: Props) {
  const shown = result.deductions.slice(0, 6);
  const extra = result.deductions.length - shown.length;
  const lows = result.deductions.filter((d) => d.low);
  const invoice = useInvoiceDownload();
  const isPaid = result.billStatus === "paid";

  return (
    <div className={`${styles.strip} ${className || ""}`} role="status" aria-live="polite">
      <button className={styles.close} onClick={onDismiss} aria-label="Dismiss">
        <X size={16} />
      </button>

      <div className={styles.top}>
        <span className={styles.stamp}>दर्ज ✓</span>
        <div className={styles.topText}>
          <span className={styles.entry}>
            Sr. {result.serialNo}
            {result.tableNumber ? ` · ${formatTable(result.tableNumber)}` : ""} ·{" "}
            {formatINR(result.totalAmount)}
          </span>
          <span className={styles.sub}>
            {result.itemCount} item{result.itemCount === 1 ? "" : "s"} recorded · stock updated
          </span>
        </div>
      </div>

      <div className={styles.billRow}>
        <div className={styles.billText}>
          <span className={styles.billNo}>{result.invoiceNo}</span>
          <span className={styles.billSub}>
            {isPaid
              ? "Paid at the counter"
              : `${formatTable(result.tableNumber)} bill so far: ${formatINR(result.billTotal)}`}
          </span>
        </div>
        <div className={styles.billBtns}>
          {!isPaid && result.tableNumber !== null && (
            <Link to={`/tables?table=${result.tableNumber}`} className={styles.billLink}>
              View bill
            </Link>
          )}
          <button
            className={styles.pdfBtn}
            disabled={invoice.isPending}
            onClick={() =>
              invoice.mutate(result.billId, {
                onError: (e) => toast.error(e instanceof Error ? e.message : "Could not make the PDF"),
              })
            }
          >
            {invoice.isPending ? <Loader2 size={16} className={styles.spin} /> : <FileDown size={16} />}
            {isPaid ? "Invoice PDF" : "Bill PDF"}
          </button>
        </div>
      </div>

      <ul className={styles.list}>
        {shown.map((d) => (
          <li key={d.ingredientId} className={`${styles.li} ${d.low ? styles.liLow : ""}`}>
            <span className={styles.ing}>{d.name}</span>
            <span className={styles.used}>−{formatQty(d.amount, d.unit)}</span>
            <span className={styles.left}>{formatQty(d.remaining, d.unit)} left</span>
          </li>
        ))}
      </ul>

      {extra > 0 && (
        <p className={styles.more}>
          + {extra} more ingredient{extra === 1 ? "" : "s"} updated
        </p>
      )}
      {lows.length > 0 && <p className={styles.warn}>Running low: {lows.map((l) => l.name).join(", ")}</p>}
    </div>
  );
}
