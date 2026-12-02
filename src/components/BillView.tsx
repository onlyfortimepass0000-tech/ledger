import { useState } from "react";
import { FileDown, Loader2, Plus, ReceiptText } from "lucide-react";
import type { Bill } from "../../shared/types";
import { formatTable } from "../../shared/cafe";
import { downloadBillPdf, useBillForTable, useBillPdf, useSettleBill } from "../lib/hooks";
import { formatClock, formatINR } from "../lib/format";
import { toast } from "../lib/toast";
import { Button } from "./Button";
import { Spinner } from "./Spinner";
import styles from "./BillView.module.css";

interface Props {
  table: number;
  /** Go to the Orders screen with this table already selected. */
  onAddItems: () => void;
  onClose: () => void;
}

/** One table's running bill: every item ordered so far, price of each, and the table total. */
export function BillView({ table, onAddItems, onClose }: Props) {
  const { data, isLoading, isError, error, refetch } = useBillForTable(table);
  const settle = useSettleBill();
  const pdf = useBillPdf();
  const [confirming, setConfirming] = useState(false);

  const bill = data?.bill ?? null;

  const settleAndInvoice = (b: Bill) => {
    settle.mutate(b.billId, {
      onSuccess: async ({ bill: paid }) => {
        setConfirming(false);
        if (!paid) return;
        toast.success(`${formatTable(table)} settled · ${formatINR(paid.total)}`, {
          description: `Invoice ${paid.invoiceNo} is downloading`,
        });
        try {
          await downloadBillPdf(paid);
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Could not make the PDF. Open it again from Recent bills.");
        }
        onClose();
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : "Could not settle the bill"),
    });
  };

  if (isLoading) {
    return (
      <div className={styles.center}>
        <Spinner />
      </div>
    );
  }
  if (isError) {
    return (
      <div className={styles.center}>
        <p>{error instanceof Error ? error.message : "Could not load this table."}</p>
        <Button variant="outline" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  if (!bill) {
    return (
      <div className={styles.free}>
        <p className={styles.freeHi}>खाली</p>
        <p className={styles.freeLo}>{formatTable(table)} has no running bill.</p>
        <Button variant="primary" onClick={onAddItems}>
          <Plus size={18} /> Take an order
        </Button>
      </div>
    );
  }

  const busy = settle.isPending || pdf.isPending;

  return (
    <div className={styles.bill}>
      <div className={styles.cols} aria-hidden="true">
        <span>Item</span>
        <span className={styles.colMid}>Q</span>
        <span className={styles.colEnd}>Price</span>
        <span className={styles.colEnd}>Total</span>
      </div>

      <div className={styles.rows}>
        {bill.lines.map((l) => (
          <div key={`${l.name}-${l.unitPrice}`} className={styles.row}>
            <span className={styles.name}>{l.name}</span>
            <span className={styles.qty}>{l.quantity}</span>
            <span className={styles.price}>{formatINR(l.unitPrice)}</span>
            <span className={styles.lineTotal}>{formatINR(l.lineTotal)}</span>
          </div>
        ))}
      </div>

      <div className={styles.totalRow}>
        <span className={styles.totalLabel}>
          TOTAL
          <span className={styles.totalCount}>
            {bill.itemCount} item{bill.itemCount === 1 ? "" : "s"}
          </span>
        </span>
        <span className={styles.totalCircle}>{formatINR(bill.total)}</span>
      </div>

      <p className={styles.rounds}>
        {bill.orders.length} round{bill.orders.length === 1 ? "" : "s"} ·{" "}
        {bill.orders.map((o) => `Sr. ${o.serialNo ?? "–"} at ${formatClock(o.createdAt)}`).join(" · ")}
      </p>

      {confirming ? (
        <div className={styles.confirm} role="alertdialog" aria-label="Confirm settle">
          <p>
            Settle {formatTable(table)} for <strong>{formatINR(bill.total)}</strong>? The table becomes free and
            the invoice downloads.
          </p>
          <div className={styles.confirmBtns}>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
              Not yet
            </Button>
            <Button variant="primary" onClick={() => settleAndInvoice(bill)} disabled={busy}>
              {settle.isPending ? (
                <>
                  <Loader2 size={18} className={styles.spin} /> Settling…
                </>
              ) : (
                <>
                  <ReceiptText size={18} /> Yes, settle &amp; invoice
                </>
              )}
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.actions}>
          <Button variant="outline" onClick={onAddItems} disabled={busy}>
            <Plus size={18} /> Add items
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              pdf.mutate(bill, {
                onError: (e) => toast.error(e instanceof Error ? e.message : "Could not make the PDF"),
              })
            }
            disabled={busy}
          >
            {pdf.isPending ? <Loader2 size={18} className={styles.spin} /> : <FileDown size={18} />} Bill PDF
          </Button>
          <Button variant="primary" className={styles.settle} onClick={() => setConfirming(true)} disabled={busy}>
            <ReceiptText size={18} /> Settle &amp; invoice
          </Button>
        </div>
      )}
    </div>
  );
}
