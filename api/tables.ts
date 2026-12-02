import { getSql } from "../server/db.js";
import { route } from "../server/http.js";
import { formatInvoiceNo } from "../shared/cafe.js";
import type { RecentBill, TableSummary, TablesResponse } from "../shared/types";

type OpenRow = {
  tableNumber: number;
  billId: number;
  total: number;
  itemCount: number;
  orderCount: number;
  openedAt: Date;
};
type RecentRow = { billId: number; tableNumber: number | null; total: number; itemCount: number; paidAt: Date };

export default route({
  // Every table that has a running bill, plus the latest paid bills (to download invoices again).
  GET: async (): Promise<TablesResponse> => {
    const sql = getSql();

    const open = await sql<OpenRow[]>`
      SELECT b.table_number, b.id AS bill_id,
             SUM(o.total_amount)::float8 AS total,
             SUM(o.item_count)::int AS item_count,
             COUNT(o.id)::int AS order_count,
             MIN(o.created_at) AS opened_at
      FROM bills b
      JOIN orders o ON o.bill_id = b.id
      WHERE b.status = 'open' AND b.table_number IS NOT NULL
      GROUP BY b.id, b.table_number
      ORDER BY b.table_number
    `;

    const recent = await sql<RecentRow[]>`
      SELECT b.id AS bill_id, b.table_number, b.paid_at,
             SUM(o.total_amount)::float8 AS total,
             SUM(o.item_count)::int AS item_count
      FROM bills b
      JOIN orders o ON o.bill_id = b.id
      WHERE b.status = 'paid'
      GROUP BY b.id
      ORDER BY b.paid_at DESC, b.id DESC
      LIMIT 20
    `;

    const tables: TableSummary[] = open.map((r) => ({
      tableNumber: r.tableNumber,
      billId: r.billId,
      total: r.total,
      itemCount: r.itemCount,
      orderCount: r.orderCount,
      openedAt: new Date(r.openedAt).toISOString(),
    }));
    const recentBills: RecentBill[] = recent.map((r) => ({
      billId: r.billId,
      invoiceNo: formatInvoiceNo(r.billId),
      tableNumber: r.tableNumber,
      total: r.total,
      itemCount: r.itemCount,
      paidAt: new Date(r.paidAt).toISOString(),
    }));
    return { tables, recent: recentBills };
  },
});
