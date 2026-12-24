// Vendor bills and budgets are read from files made by Ledger (fixtures/ledger). They are never
// entered here, and an order Ledger has a bill for must not be cancelled.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  appendFileSync,
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  billed,
  billReader,
  budgeted,
  budgetReader,
  checkBills,
  takenOver,
} from "./bills.mjs";
import { paidFor } from "./model.mjs";

const site = JSON.parse(
  readFileSync(new URL("./docs/alignment/site.example.json", import.meta.url)),
);
const fixture = fileURLToPath(new URL("./fixtures/ledger", import.meta.url));
const shop = () => ({
  suppliers: [{ id: "VEN-0001", name: "Example Rim Co." }],
  orders: [
    { id: "PO-1001", supplier: "Example Rim Co.", status: "Issued" },
    { id: "PO-1003", supplier: "Example Rim Co.", status: "Issued" },
  ],
});
const brief = (rows) =>
  rows.map((b) => [b.number, b.orders[0], b.total, b.paid, b.status]);

test("bills written by Ledger are shown with their status", () => {
  const list = billReader(fixture, site)();
  assert.deepEqual(brief(billed(shop(), list)), [
    ["ER-5512", "PO-1001", 1295, 500, "Partly paid"],
    ["ER-5513", "PO-1001", 750, 0, "Awaiting delivery"],
    ["ER-5514", "PO-1003", 50, 0, "Void"],
  ]);
  assert.equal(billed(shop(), list)[0].supplier, "Example Rim Co.");
});

test("only bills for this workspace's orders are shown", () => {
  const list = billReader(fixture, site)();
  const db = shop();
  db.orders.shift();
  assert.deepEqual(
    billed(db, list).map((b) => b.number),
    ["ER-5514"],
  );
});

test("a bill settled by a credit is not called paid", () => {
  const [first] = billReader(fixture, site)();
  const status = (rest) =>
    billed(shop(), [{ ...first, ...rest }]).map((b) => b.status)[0];
  assert.equal(status({ status: "paid", paid: first.total }), "Paid");
  assert.equal(
    status({ status: "paid", paid: 0, credited: first.total }),
    "Credited",
  );
  assert.equal(status({ status: "approved", paid: 0 }), "To pay");
});

test("budgets shared by Ledger are shown at their newest amount", () => {
  const list = budgetReader(fixture, site)();
  assert.equal(list.length, 3);
  // One raised to 130,000 since, and one Ledger stopped sharing.
  assert.deepEqual(
    budgeted(list).map((b) => [b.account, b.name, b.start, b.end, b.amount]),
    [
      ["1200", "Inventory", "2026-07-01", "2026-12-31", 45000.5],
      ["5000", "Cost of goods sold", "2026-01-01", "2026-12-31", 130000],
    ],
  );
});

test("a budget that breaks the shared rules is refused", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pm-budget-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [good] = budgetReader(fixture, site)();
  const read = (change) => {
    const record = { ...good, ...change };
    const body = JSON.stringify({
      ...{ site: site.site, module: "ledger", type: "budget" },
      ...{ id: record.id, rev: 1, record },
    });
    const name = "ledger.budget.000001.jsonl";
    writeFileSync(join(dir, name), body);
    const file = {
      ...{ name, records: 1, bytes: Buffer.byteLength(body) },
      sha256: createHash("sha256").update(body).digest("hex"),
    };
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({
        ...{ spec: "0.2.3", site: site.site, module: "ledger" },
        files: [file],
      }),
    );
    return budgetReader(dir, site)();
  };
  assert.equal(read({}).length, 1);
  assert.equal(budgeted(read({ name: undefined }))[0].name, "");
  for (const [change, message] of [
    [{ account: 5000 }, /account is not valid/],
    [{ account: "5" }, /account is not valid/],
    [{ amount: 12.5 }, /not in whole cents/],
    [{ amount: -1 }, /not in whole cents/],
    [{ currency: "EUR" }, /currency is not supported/],
    [{ period_end: "2025-12-31" }, /date is not valid/],
    [{ period_start: "2026-02-30" }, /date is not valid/],
    [{ period_end: undefined }, /field is missing/],
  ])
    assert.throws(() => read(change), message);
});

test("new invoices and cancelling a billed order are refused", () => {
  const list = billReader(fixture, site)();
  const run = (c) => checkBills(shop(), c, list);
  const cancel = (id) => run({ type: "transition", id, status: "Cancelled" });
  assert.throws(() => run({ type: "invoice" }), /recorded in Ledger/);
  assert.throws(() => cancel("PO-1001"), /ER-5512.*Void it there first/);
  run({ type: "invoice", id: "OLD-1" });
  run({ type: "transition", id: "PO-1001", status: "Issued" });
  cancel("PO-1003");
});

test("an old invoice moves to Ledger once its bill is entered there", () => {
  const list = billReader(fixture, site)();
  const db = shop();
  db.invoices = [
    { id: "er-5513 ", po: "PO-1001", status: "Unpaid" },
    // The same number on another order, a void bill and one Ledger doesn't have.
    { id: "ER-5512", po: "PO-1003", status: "Unpaid" },
    { id: "ER-5514", po: "PO-1003", status: "Unpaid" },
    { id: "OLD-1", po: "PO-1001", status: "Unpaid" },
  ];
  assert.deepEqual(
    [...takenOver(db, list)].map(([id, b]) => [id, b.id]),
    [["er-5513 ", "VI-0002"]],
  );
  for (const type of ["invoice", "pay", "schedulePayment"]) {
    assert.throws(
      () => checkBills(db, { type, id: "er-5513 " }, list),
      /in Ledger now, as VI-0002/,
    );
    checkBills(db, { type, id: "ER-5514" }, list);
  }
  // Scheduling everything leaves it out, whatever the browser sent.
  const all = { type: "scheduleBatch", elsewhere: ["OLD-1"] };
  checkBills(db, all, list);
  assert.deepEqual(all.elsewhere, ["er-5513 "]);
});

test("undoing a delivery finds the bills already paid for it", () => {
  const order = { id: "PO-1", lines: [{ received: 50 }, { received: 5 }] };
  const bill = (n, qty, rest) => ({
    ...{ id: "VI-" + n, number: "B" + n, status: "Paid", paid: 10 },
    lines: [
      { order: "PO-1", line: 1, qty },
      { order: null, line: null, qty: 1 },
    ],
    ...rest,
  });
  const hit = (qty, bills, second = 0) =>
    paidFor(order, { lines: [{ qty }, { qty: second }] }, bills).map(
      (b) => b.number,
    );
  assert.deepEqual(hit(20, [bill("0001", 40)]), ["B0001"]);
  assert.deepEqual(hit(10, [bill("0001", 40)]), []);
  // The goods that stay count toward the oldest bill first.
  const two = [bill("10000", 20), bill("9999", 30)];
  assert.deepEqual(hit(20, two), ["B10000"]);
  assert.deepEqual(hit(50, two), ["B9999", "B10000"]);
  // Unpaid, void and credited bills, other lines and other orders don't warn.
  assert.deepEqual(hit(50, [bill("0001", 40, { paid: 0 })]), []);
  assert.deepEqual(hit(50, [bill("0001", 40, { status: "Void" })]), []);
  assert.deepEqual(hit(50, [bill("0001", 40, { status: "Credited" })]), []);
  assert.deepEqual(hit(0, [bill("0001", 40)], 5), []);
  order.id = "PO-2";
  assert.deepEqual(hit(50, [bill("0001", 40)]), []);
});

test("the server shows Ledger's bills and keeps them when a file is damaged", async (t) => {
  let server;
  t.after(async () => {
    if (server?.kill("SIGKILL")) await once(server, "exit");
  });
  const root = mkdtempSync(join(tmpdir(), "pm-bills-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "outbox", "ledger");
  writeFileSync(join(root, "site.json"), JSON.stringify(site));
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  probe.close();
  const base = "http://127.0.0.1:" + port;
  server = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL(".", import.meta.url),
    env: {
      ...process.env,
      ...{ PORT: port, PURCHASING_DB: "", PURCHASING_BACKUPS: "" },
      ...{ PUBLIC_ORIGIN: "", PURCHASING_DATA_ROOT: root },
    },
    stdio: "ignore",
  });
  let cookie, state;
  async function call(path, body, status = 200) {
    const r = await fetch(base + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...{ Origin: base, "Content-Type": "application/json" },
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body && JSON.stringify(body),
    });
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    const data = await r.json();
    assert.equal(r.status, status, data.error);
    return data;
  }
  async function change(c, status = 200) {
    const body = { ...c, revision: state.revision, uid: state.user.id };
    const next = await call("change", body, status);
    if (status === 200) state = next;
    return next;
  }
  for (let n = 0; ; n++)
    try {
      await call("session");
      break;
    } catch (e) {
      if (n > 100) throw e;
      await new Promise((r) => setTimeout(r, 50));
    }
  state = await call("setup", {
    ...{ login: "pat", name: "Pat", mode: "blank", solo: true },
    password: "a long test password",
  });
  await change({
    ...{ type: "document", kind: "PO", place: true },
    data: {
      ...{ supplier: "Example Rim Co.", category: "Parts", requester: "Pat" },
      due: "2027-01-10",
      lines: [{ item: "Wheel", unit: "ea", qty: 80, price: 25 }],
    },
  });
  const po = state.db.orders[0].id;
  assert.equal(po, "PO-1001");
  assert.equal(state.bills, null);
  const cancel = { type: "transition", id: po, status: "Cancelled" };
  const invoice = { id: "X", po, amount: 1, due: "2027-01-10" };
  const answer = await change({ type: "invoice", data: invoice }, 400);
  assert.match(answer.error, /recorded in Ledger/);

  // So are the books. An exchange rate is still needed to order in another currency.
  for (const type of [
    ...["accounts", "taxCode", "postInvoice", "closePeriod", "statement"],
    ...["bank", "reserve", "bankImport", "bankMatch", "deliver"],
    ...["createRun", "approveRun", "settleRun"],
  ])
    assert.match(
      (await change({ type, data: {} }, 400)).error,
      /kept in Ledger/,
      type,
    );
  await change({
    type: "rate",
    data: { currency: "EUR", date: "2026-01-02", rate: "1.2", source: "Bank" },
  });

  // A bill entered moments ago already blocks cancelling its order.
  cpSync(fixture, dir, { recursive: true });
  await change(cancel, 409);
  state = await call("state");
  assert.equal(state.db.orders[0].status, "Issued");
  assert.deepEqual(
    state.bills.rows.map((b) => b.number),
    ["ER-5512", "ER-5513"],
  );

  // An invoice from before bills moved to Ledger can't be paid in both places.
  const file = new DatabaseSync(join(root, "purchasing", "purchasing.sqlite"));
  const saved = file.prepare("SELECT data FROM workspace").get();
  const old = JSON.parse(saved.data);
  old.invoices = ["ER-5513", "OLD-1"].map((id) => ({
    ...{ id, po, supplier: "Example Rim Co.", due: "2027-01-10" },
    ...{ amount: 0, extras: 10, status: "Unpaid" },
  }));
  file
    .prepare("UPDATE workspace SET data=?,revision=revision+1")
    .run(JSON.stringify(old));
  file.close();
  state = await call("state");
  assert.deepEqual(state.bills.taken, { "ER-5513": "VI-0002" });
  const twice = await change({ type: "pay", id: "ER-5513" }, 409);
  assert.match(twice.error, /in Ledger now, as VI-0002/);
  await change({ type: "pay", id: "OLD-1" });
  assert.deepEqual(
    state.db.invoices.map((i) => i.status),
    ["Unpaid", "Paid"],
  );

  // Undoing a delivery Ledger has paid for needs the paid bill confirmed.
  await change({ type: "receive", id: po, data: { q0: 60 } });
  const undo = {
    ...{ type: "undoReceipt", id: state.db.receipts[0].id },
    data: { reason: "Wrong count" },
  };
  const warned = await change(undo, 409);
  assert.match(warned.error, /already paid for these goods on bill ER-5512\./);
  await change({ ...undo, paid: ["VI-0002"] }, 409);
  state = await call("state");
  assert.equal(state.db.orders[0].lines[0].received, 60);
  await change({ ...undo, paid: ["VI-0001"] });
  assert.equal(state.db.orders[0].lines[0].received, 0);

  const before = state.feedVersion;
  appendFileSync(join(dir, "ledger.vendor_invoice.000001.jsonl"), "x");
  await change(cancel, 409);
  assert.notEqual((await call("revision")).feedVersion, before);
  state = await call("state");
  assert.match(state.bills.error, /contents changed after it was written/);
  assert.equal(state.bills.rows.length, 2);

  // Budgets come with the next look at the folder, and a damaged bill doesn't hide them.
  for (let n = 0; !state.ledgerBudgets && n < 100; n++) {
    await new Promise((r) => setTimeout(r, 200));
    state = await call("state");
  }
  assert.equal(state.ledgerBudgets.error, null);
  assert.deepEqual(
    state.ledgerBudgets.rows.map((b) => b.name),
    ["Inventory", "Cost of goods sold"],
  );
});
