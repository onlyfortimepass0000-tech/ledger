import type { Sql } from "./db.js";
import { formatInvoiceNo } from "../shared/cafe.js";
import type { Bill, BillLine, BillOrder } from "../shared/types";

type BillRow = { id: number; tableNumber: number | null; status: "open" | "paid"; createdAt: Date; paidAt: Date | null };
type LineRow = { name: string; unitPrice: number; quantity: number; lineTotal: number };
type OrderRow = { id: number; serialNo: number | null; createdAt: Date; totalAmount: number };

/**
 * Everything the app needs to show or print one bill: the same item sold in
 * several rounds is added into one line, and the total is the sum of the lines.
 * Order lines keep the name and price they were sold at, so a bill never
 * changes when the menu does.
 */
export async function loadBill(sql: Sql, billId: number): Promise<Bill | null> {
  const bills = await sql<BillRow[]>`
    SELECT id, table_number, status, created_at, paid_at FROM bills WHERE id = ${billId}
  `;
  const b = bills[0];
  if (!b) return null;

  const lineRows = await sql<LineRow[]>`
    SELECT oi.name_snapshot AS name, oi.unit_price,
           SUM(oi.quantity)::int AS quantity, SUM(oi.line_total)::float8 AS line_total
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE o.bill_id = ${billId}
    GROUP BY oi.name_snapshot, oi.unit_price
    ORDER BY MIN(oi.id)
  `;
  const orderRows = await sql<OrderRow[]>`
    SELECT id, serial_no, created_at, total_amount
    FROM orders WHERE bill_id = ${billId} ORDER BY created_at, id
  `;

  const lines: BillLine[] = lineRows.map((l) => ({
    name: l.name,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    lineTotal: l.lineTotal,
  }));
  const orders: BillOrder[] = orderRows.map((o) => ({
    orderId: o.id,
    serialNo: o.serialNo,
    createdAt: new Date(o.createdAt).toISOString(),
    totalAmount: o.totalAmount,
  }));
  const total = Math.round(lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100;

  return {
    billId: b.id,
    invoiceNo: formatInvoiceNo(b.id),
    tableNumber: b.tableNumber,
    status: b.status,
    createdAt: new Date(orders[0]?.createdAt ?? b.createdAt).toISOString(),
    paidAt: b.paidAt ? new Date(b.paidAt).toISOString() : null,
    lines,
    orders,
    itemCount: lines.reduce((s, l) => s + l.quantity, 0),
    total,
  };
}
