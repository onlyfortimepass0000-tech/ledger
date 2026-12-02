// Load test for the counter ledger API: several cashiers booking and settling bills
// while several kitchen screens poll, then database checks that nothing got lost,
// doubled or mixed up.
//
//   npm run dev:api            (in another terminal, with DATABASE_URL set to a TEST database)
//   DATABASE_URL=... node scripts/stress.mjs --cashiers 8 --kitchens 4 --seconds 30
//
// It WRITES orders, so it refuses to run against anything but localhost.
import postgres from "postgres";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const BASE = arg("base", "http://127.0.0.1:3001");
const CASHIERS = Number(arg("cashiers", 8));
const KITCHENS = Number(arg("kitchens", 4));
const SECONDS = Number(arg("seconds", 30));
const KITCHEN_POLL_MS = Number(arg("poll-ms", 250)); // real screens poll every 5000 ms; this is ~20x harsher
const CASHIER_THINK_MS = Number(arg("think-ms", 40));
const DB = process.env.DATABASE_URL;

if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(BASE)) {
  console.error("Refusing to stress test a non-local server: this script writes orders.");
  process.exit(2);
}

const lat = new Map(); // endpoint -> [ms]
const errs = new Map(); // endpoint -> [messages]
const note = (k, ms) => (lat.get(k) ?? lat.set(k, []).get(k)).push(ms);
const fail = (k, m) => (errs.get(k) ?? errs.set(k, []).get(k)).push(m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (n) => Math.floor(Math.random() * n);

async function call(label, path, body) {
  const t0 = performance.now();
  try {
    const res = await fetch(BASE + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
    const text = await res.text();
    note(label, performance.now() - t0);
    if (!res.ok) {
      fail(label, `${res.status} ${text.slice(0, 120)}`);
      return null;
    }
    return JSON.parse(text);
  } catch (e) {
    note(label, performance.now() - t0);
    fail(label, String(e.message ?? e));
    return null;
  }
}

const sql = DB ? postgres(DB, { max: 2, prepare: false, ssl: false }) : null;

const menu = (await call("GET menu", "/api/menu"))?.items ?? [];
if (menu.length === 0) {
  console.error("No menu: is the API running with a migrated, seeded database?");
  process.exit(2);
}

let before = null;
if (sql) {
  const stock = await sql`SELECT id, current_stock::float8 AS s FROM ingredients`;
  const [{ m }] = await sql`SELECT COALESCE(MAX(id),0)::int AS m FROM inventory_transactions`;
  const [{ o }] = await sql`SELECT COALESCE(MAX(id),0)::int AS o FROM orders`;
  before = { stock: new Map(stock.map((r) => [r.id, r.s])), txn: m, order: o };
}

const stats = { ordersOk: 0, ordersFailed: 0, settled: 0, invoicesFetched: 0, served: 0 };
const deadline = Date.now() + SECONDS * 1000;

async function cashier() {
  while (Date.now() < deadline) {
    const table = Math.random() < 0.2 ? null : 1 + rnd(8);
    const items = Array.from({ length: 1 + rnd(4) }, () => ({ menuItemId: menu[rnd(menu.length)].id, quantity: 1 + rnd(3) }));
    const r = await call("POST orders", "/api/orders", { tableNumber: table, items });
    if (r) {
      stats.ordersOk++;
      if (r.billId && r.invoiceNo !== `BTK-${String(r.billId).padStart(5, "0")}`) fail("check", "invoice number mismatch");
    } else stats.ordersFailed++;

    const roll = Math.random();
    if (table && roll < 0.35) await call("GET bill?table", `/api/bill?table=${table}`);
    if (table && roll < 0.2) {
      const s = await call("POST bill (settle)", "/api/bill", { billId: r?.billId });
      if (s?.bill?.status === "paid") {
        stats.settled++;
        const inv = await call("GET bill?billId (invoice)", `/api/bill?billId=${r.billId}`);
        if (inv?.bill) stats.invoicesFetched++;
      }
    }
    if (roll > 0.85) await call("GET tables", "/api/tables");
    await sleep(CASHIER_THINK_MS);
  }
}

async function kitchen() {
  while (Date.now() < deadline) {
    const k = await call("GET kitchen", "/api/kitchen");
    if (k && Math.random() < 0.3) {
      const first = k.orders.find((o) => o.servedAt === null);
      if (first) {
        const r = await call("POST kitchen (serve)", "/api/kitchen", { orderId: first.orderId, served: true });
        if (r) stats.served++;
      }
    }
    await sleep(KITCHEN_POLL_MS);
  }
}

console.log(`Stress: ${CASHIERS} cashiers + ${KITCHENS} kitchen screens for ${SECONDS}s against ${BASE}`);
const t0 = Date.now();
await Promise.all([...Array.from({ length: CASHIERS }, cashier), ...Array.from({ length: KITCHENS }, kitchen)]);
const secs = (Date.now() - t0) / 1000;

const pct = (a, p) => a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];
let total = 0;
console.log("\nendpoint".padEnd(28) + "calls".padStart(7) + "errors".padStart(8) + "p50".padStart(8) + "p95".padStart(8) + "p99".padStart(8) + "max".padStart(8) + "  (ms)");
for (const [k, v] of [...lat].sort()) {
  v.sort((a, b) => a - b);
  total += v.length;
  console.log(k.padEnd(28) + String(v.length).padStart(7) + String(errs.get(k)?.length ?? 0).padStart(8) + pct(v, 50).toFixed(0).padStart(8) + pct(v, 95).toFixed(0).padStart(8) + pct(v, 99).toFixed(0).padStart(8) + v[v.length - 1].toFixed(0).padStart(8));
}
const errTotal = [...errs.values()].reduce((s, a) => s + a.length, 0);
console.log(`\n${total} requests in ${secs.toFixed(1)}s = ${(total / secs).toFixed(0)} req/s, ${errTotal} errors`);
console.log(`orders saved ${stats.ordersOk}, order failures ${stats.ordersFailed}, bills settled ${stats.settled}, invoices fetched ${stats.invoicesFetched}, orders marked served ${stats.served}`);
for (const [k, a] of errs) console.log(`  errors in ${k}: ${a.length}, e.g. ${[...new Set(a)].slice(0, 3).join(" | ")}`);

let bad = errTotal > 0;
if (sql) {
  console.log("\nDatabase checks");
  const check = (name, rows, fmt) => {
    const ok = rows.length === 0;
    if (!ok) bad = true;
    console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + fmt(rows)}`);
  };
  const added = await sql`SELECT COUNT(*)::int AS n FROM orders WHERE id > ${before.order}`;
  check(`every saved order is in the database exactly once (client saw ${stats.ordersOk}, db has ${added[0].n})`, added[0].n === stats.ordersOk ? [] : [1], () => "count mismatch");
  check("no two entries share a Sr. No. on the same day",
    await sql`SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date d, serial_no, COUNT(*)::int c FROM orders GROUP BY 1,2 HAVING COUNT(*) > 1 LIMIT 5`,
    (r) => JSON.stringify(r));
  check("never two open bills on one table",
    await sql`SELECT table_number, COUNT(*)::int c FROM bills WHERE status='open' AND table_number IS NOT NULL GROUP BY 1 HAVING COUNT(*) > 1`, (r) => JSON.stringify(r));
  check("each bill's total equals the sum of its item lines",
    await sql`SELECT b.id FROM bills b
              WHERE (SELECT COALESCE(SUM(total_amount),0) FROM orders WHERE bill_id = b.id)
                  - (SELECT COALESCE(SUM(i.line_total),0) FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.bill_id = b.id)
                    NOT BETWEEN -0.001 AND 0.001 LIMIT 5`,
    (r) => JSON.stringify(r));
  check("no entry was added to a bill after it was settled",
    await sql`SELECT o.id FROM orders o JOIN bills b ON b.id=o.bill_id WHERE b.status='paid' AND b.table_number IS NOT NULL AND o.created_at > b.paid_at LIMIT 5`, (r) => JSON.stringify(r));
  check("every order belongs to a bill", await sql`SELECT id FROM orders WHERE bill_id IS NULL LIMIT 5`, (r) => JSON.stringify(r));
  const moved = await sql`SELECT ingredient_id, SUM(change)::float8 AS c FROM inventory_transactions WHERE id > ${before.txn} GROUP BY 1`;
  const now = await sql`SELECT id, name, current_stock::float8 AS s FROM ingredients`;
  const movedBy = new Map(moved.map((r) => [r.ingredient_id, r.c]));
  const drift = now.filter((r) => Math.abs((before.stock.get(r.id) ?? 0) + (movedBy.get(r.id) ?? 0) - r.s) > 0.05);
  check("stock on hand = stock before + every recorded movement (nothing deducted twice or lost)", drift, (r) => r.map((x) => x.name).join(", "));
  await sql.end();
}

console.log(bad ? "\nRESULT: PROBLEMS FOUND" : "\nRESULT: all good");
process.exit(bad ? 1 : 0);
