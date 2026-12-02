import { z } from "zod";
import { getSql } from "../server/db.js";
import { HttpError, route } from "../server/http.js";
import { loadBill } from "../server/bills.js";
import type { BillResponse, SettleInput } from "../shared/types";

const settleSchema = z.object({ billId: z.number().int().positive() });
const idSchema = z.coerce.number().int().positive();

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default route({
  // GET /api/bill?billId=12  or  /api/bill?table=4 (that table's open bill, if any)
  GET: async (req): Promise<BillResponse> => {
    const sql = getSql();
    const billIdRaw = one(req.query.billId);
    const tableRaw = one(req.query.table);

    if (billIdRaw !== undefined) {
      const billId = idSchema.parse(billIdRaw);
      const bill = await loadBill(sql, billId);
      if (!bill) throw new HttpError(404, "Bill not found");
      return { bill };
    }
    if (tableRaw !== undefined) {
      const table = idSchema.parse(tableRaw);
      const rows = await sql<{ id: number }[]>`
        SELECT id FROM bills WHERE table_number = ${table} AND status = 'open'
      `;
      return { bill: rows[0] ? await loadBill(sql, rows[0].id) : null };
    }
    throw new HttpError(400, "Pass billId or table");
  },

  // POST /api/bill {billId}: settle (mark paid). Safe to repeat: settling a paid bill changes nothing.
  POST: async (req): Promise<BillResponse> => {
    const input: SettleInput = settleSchema.parse(req.body);
    const sql = getSql();

    // The UPDATE takes the bill's row lock, so it waits for any entry being
    // saved to this bill right now, and any entry saved after it opens a new bill.
    await sql`
      UPDATE bills SET status = 'paid', paid_at = now()
      WHERE id = ${input.billId} AND status = 'open'
    `;
    const bill = await loadBill(sql, input.billId);
    if (!bill) throw new HttpError(404, "Bill not found");
    return { bill };
  },
});
