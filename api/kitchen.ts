import { z } from "zod";
import { getSql } from "../server/db.js";
import { HttpError, route } from "../server/http.js";
import type { KitchenItem, KitchenOrder, KitchenResponse, ServeResponse } from "../shared/types";

const serveSchema = z.object({ orderId: z.number().int().positive(), served: z.boolean() });

type OrderRow = {
  id: number;
  serialNo: number | null;
  tableNumber: number | null;
  createdAt: Date;
  servedAt: Date | null;
};

export default route({
  // Orders for the kitchen screen, newest first: everything from the last 24 hours,
  // plus anything older that is still not served. Capped so the answer stays small.
  GET: async (): Promise<KitchenResponse> => {
    const sql = getSql();

    const rows = await sql<OrderRow[]>`
      SELECT id, serial_no, table_number, created_at, served_at
      FROM orders
      WHERE served_at IS NULL OR created_at > now() - interval '24 hours'
      ORDER BY created_at DESC, id DESC
      LIMIT 100
    `;

    const byOrder = new Map<number, KitchenItem[]>();
    if (rows.length > 0) {
      const items = await sql<{ orderId: number; name: string; quantity: number }[]>`
        SELECT order_id, name_snapshot AS name, quantity
        FROM order_items
        WHERE order_id IN ${sql(rows.map((r) => r.id))}
        ORDER BY id
      `;
      for (const it of items) {
        const list = byOrder.get(it.orderId) ?? [];
        list.push({ name: it.name, quantity: it.quantity });
        byOrder.set(it.orderId, list);
      }
    }

    const orders: KitchenOrder[] = rows.map((r) => ({
      orderId: r.id,
      serialNo: r.serialNo,
      tableNumber: r.tableNumber,
      createdAt: new Date(r.createdAt).toISOString(),
      servedAt: r.servedAt ? new Date(r.servedAt).toISOString() : null,
      items: byOrder.get(r.id) ?? [],
    }));
    return { orders, pendingCount: orders.filter((o) => o.servedAt === null).length };
  },

  // Mark an order served / not served. Safe to repeat.
  POST: async (req): Promise<ServeResponse> => {
    const input = serveSchema.parse(req.body);
    const sql = getSql();
    const rows = await sql<{ id: number; servedAt: Date | null }[]>`
      UPDATE orders
      SET served_at = CASE WHEN ${input.served} THEN COALESCE(served_at, now()) ELSE NULL END
      WHERE id = ${input.orderId}
      RETURNING id, served_at
    `;
    if (!rows[0]) throw new HttpError(404, "Order not found");
    return {
      orderId: rows[0].id,
      servedAt: rows[0].servedAt ? new Date(rows[0].servedAt).toISOString() : null,
    };
  },
});
