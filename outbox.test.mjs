// The files this app shares must follow docs/alignment, and must stay complete
// through crashes, restarts, a blocked folder and a restored backup.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  createOutbox,
  numberSuppliers,
  records,
  termsDays,
} from "./outbox.mjs";
import { apply, initial, reconcile } from "./workflow.mjs";

const spec = (name) =>
  JSON.parse(
    readFileSync(new URL("./docs/alignment/" + name, import.meta.url), "utf8"),
  );
const site = spec("site.example.json");
const { common, records: required } = spec("records.json");
const statuses = spec("statuses.json").records;
const sha = (b) => createHash("sha256").update(b).digest("hex");
const boss = { id: 1, name: "Pat", role: "Admin" };
const place = (t) => {
  const root = mkdtempSync(join(tmpdir(), "pm-outbox-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
};

// Reads a folder the way another module would: refuses anything outside the
// manifest, out of sequence, altered or missing a required field. Returns the
// newest revision of each record.
function read(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json")));
  assert.equal(manifest.spec, spec("CHECKSUMS.json").version);
  assert.equal(manifest.site, site.site);
  assert.equal(manifest.module, "purchasing");
  assert.deepEqual(
    readdirSync(dir)
      .filter((f) => f !== "manifest.json")
      .sort(),
    manifest.files.map((f) => f.name).sort(),
  );
  const next = {},
    latest = {};
  for (const f of manifest.files) {
    const [, type, seq] = /^purchasing\.([a-z_]+)\.(\d{6})\.jsonl$/.exec(
      f.name,
    );
    next[type] = (next[type] || 0) + 1;
    assert.equal(+seq, next[type], f.name);
    const body = readFileSync(join(dir, f.name));
    assert.equal(body.length, f.bytes);
    assert.equal(sha(body), f.sha256);
    const text = body.toString();
    assert.ok(text.endsWith("\n") && !text.includes("\r"));
    const lines = text.trimEnd().split("\n").map(JSON.parse);
    assert.equal(lines.length, f.records);
    for (const line of lines) {
      assert.deepEqual(Object.keys(line), [
        ...["spec", "site", "module", "type", "id"],
        ...["rev", "at", "by", "record"],
      ]);
      assert.equal(line.type, type);
      assert.match(line.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
      const key = type + " " + line.id;
      assert.equal(line.rev, (latest[key]?.rev || 0) + 1, key);
      const has = (o, names) => {
        for (const n of names) assert.ok(o[n] !== undefined, key + " " + n);
      };
      has(line.record, [...common, ...required[type]]);
      if (statuses[type])
        assert.ok(statuses[type].includes(line.record.status));
      for (const l of line.record.lines || []) {
        has(l, required[type + "_line"]);
        assert.ok(Number.isSafeInteger(l.qty));
        if ("price" in l) assert.ok(Number.isSafeInteger(l.price));
      }
      latest[key] = line;
    }
  }
  return latest;
}
function workspace() {
  const db = initial("blank");
  reconcile(db);
  numberSuppliers(db);
  return db;
}
function harness(t) {
  let sql;
  t.after(() => sql?.isOpen && sql.close());
  const root = place(t),
    dir = join(root, "outbox", "purchasing"),
    path = join(root, "p.sqlite");
  sql = new DatabaseSync(path);
  const db = workspace();
  const box = createOutbox(sql, dir, site);
  const act = (c, user = boss) => {
    apply(db, user, c);
    reconcile(db);
    numberSuppliers(db);
    return c.result;
  };
  const publish = (user = boss) => {
    const held = box.stage(db, user);
    box.flush();
    return held;
  };
  return { root, dir, sql, db, box, act, publish };
}
const item = (id, more = {}) => ({
  type: "inventory",
  data: {
    ...{ id, name: "Wheel " + id, supplier: "Example Rim Co.", unit: "ea" },
    ...{ safety: 1, point: 2, target: 10, multiple: 1, lead: 1 },
    ...{ price: 25, auto: false, onHand: 40, ...more },
  },
});
const order = (lines, more = {}) => ({
  type: "document",
  kind: "PO",
  data: {
    ...{ supplier: "Example Rim Co.", category: "Parts", due: "2027-01-25" },
    ...{ requester: "Riley", lines, ...more },
  },
});
const wheel = {
  sku: "WHEEL-26",
  item: "Wheel WHEEL-26",
  unit: "ea",
  qty: 80,
  price: 25,
};
const step = (id, status) => ({ type: "transition", kind: "PO", id, status });

test("reviews still needed and counts to approve are shared while they wait", () => {
  const order = (status, reviews, requiredReviews) => ({
    ...{ id: "PO-1002", supplier: "Alpine", status, reviews, requiredReviews },
    ...{ author: 1, due: "2027-01-20" },
    lines: [{ item: "Wheel", qty: 1, price: 1, received: 0, unit: "ea" }],
  });
  const db = initial(true);
  db.suppliers = [{ id: "VEN-0001", name: "Alpine", terms: "Net 30" }];
  const find = (id) => records(db).out.find((r) => r.id === id).record;
  const yes = (id) => ({ id, decision: "Approved" });
  const shared = (o) => {
    db.orders = [o];
    const r = find("PO-1002");
    return [r.approvers.length, r.approvals_required, r.approved];
  };
  assert.deepEqual(shared(order("Pending approval", [], 2)), [0, 2, false]);
  assert.deepEqual(shared(order("Pending approval", [yes(1)], 2)), [
    ...[1, 2, false],
  ]);
  assert.deepEqual(shared(order("Approved", [yes(1), yes(2)], 2)), [
    ...[2, 2, true],
  ]);
  // Someone who may review alone needs one approval even above the limit.
  assert.deepEqual(shared(order("Approved", [yes(1)], 2)), [1, 2, true]);

  const { due, ...request } = order("Requested", [yes(2)], 2);
  db.requests = [{ ...request, id: "PR-1001", requester: "Pat" }];
  assert.deepEqual(
    [find("PR-1001").approvers, find("PR-1001").approvals_required],
    [["u-2"], 2],
  );
  db.requests[0].requiredReviews = 1;
  assert.ok(!("approvals_required" in find("PR-1001")));

  const [x, y] = (db.inventory = ["WHEEL-26", "TUBE-26"].map((id) => ({
    ...{ id, name: id, unit: "ea", price: 1, supplier: "Alpine" },
  })));
  const count = (status) => {
    db.counts = [
      {
        ...{ id: "CNT-7", status },
        lines: [
          { sku: x.id, delta: -2 },
          { sku: y.id, delta: 0 },
        ],
      },
    ];
    return find(x.id).counts_to_approve;
  };
  assert.deepEqual(count("Pending approval"), ["CNT-7"]);
  assert.ok(!("counts_to_approve" in find(y.id)), "only items that differ");
  for (const s of ["Counting", "Approved", "Rejected"])
    assert.equal(count(s), undefined);
});

test("suppliers get permanent numbers", () => {
  const db = initial("blank");
  db.suppliers.push(
    { name: "One", terms: "Net 30" },
    { name: "Two", id: "VEN-0007" },
    { name: "Three", id: "VEN-0007" },
    { name: "Four", id: "42" },
  );
  db.orders.push({ supplier: "Only on an order" }, { supplier: " two " });
  assert.equal(numberSuppliers(db), true);
  assert.deepEqual(
    db.suppliers.map((s) => [s.name, s.id]),
    [
      ["One", "VEN-0008"],
      ["Two", "VEN-0007"],
      ["Three", "VEN-0009"],
      ["Four", "VEN-0010"],
      ["Only on an order", "VEN-0011"],
    ],
  );
  assert.equal(numberSuppliers(db), false);
  db.suppliers.pop();
  db.orders = [];
  db.suppliers.push({ name: "New" });
  numberSuppliers(db);
  assert.equal(db.suppliers.at(-1).id, "VEN-0012");
});

test("payment terms become days", () => {
  for (const [terms, days] of [
    ["Net 30", 30],
    ["net45", 45],
    ["2/10 net 30", 30],
    ["60 days", 60],
    ["Due on receipt", 0],
    ["COD", 0],
    ["End of month", null],
    ["50% deposit", null],
    ["2/10", null],
    ["45", 45],
    ["", null],
  ])
    assert.equal(termsDays(terms), days, terms);
});

test("a line that production does not use is shared with that mark", (t) => {
  const { dir, db, act, publish } = harness(t);
  const paper = { item: "Paper", unit: "box", qty: 3, price: 20 };
  const marks = (po) => {
    publish();
    return read(dir)["purchase_order " + po].record.lines.map(
      (l) => l.not_for_production,
    );
  };
  act(item("WHEEL-26"));
  act(item("SOAP", { name: "Soap", nonProduction: true }));
  const soap = { sku: "SOAP", item: "Soap", unit: "ea", qty: 5, price: 25 };
  act({ type: "policy", data: { second: null, maximum: null, solo: true } });
  // An item can carry the mark. A production requirement always wins.
  const first = act(
    order([wheel, soap, { ...wheel, mr: "MR-0001", nonProduction: true }]),
  );
  assert.deepEqual(marks(first), [undefined, true, undefined]);
  // A request keeps its mark on the order made from it.
  const lines = [{ ...paper, nonProduction: true }, soap];
  const request = act({ ...order(lines), kind: "PR" });
  act({ ...step(request, "Approved"), kind: "PR" });
  const po = act({ ...order([paper, soap]), request, place: true });
  assert.deepEqual(marks(po), [true, true]);
  // It can be corrected after issue, by a buyer only, and changes nothing else.
  const use = (lines) => ({ type: "productionUse", id: po, lines });
  const before = structuredClone(db.orders[0]);
  assert.throws(
    () => act(use([false, true]), { id: 5, name: "Rex", role: "Receiver" }),
    /role/,
  );
  assert.throws(() => act(use([true])), /Choose the lines/);
  assert.throws(
    () => act({ ...use([false, false, true]), id: first }),
    /requirement/,
  );
  act(use([false, true]));
  delete before.lines[0].nonProduction;
  assert.deepEqual(db.orders[0], before);
  assert.deepEqual(marks(po), [undefined, true]);
});

test("an order is shared at each step", (t) => {
  const { dir, db, act, publish } = harness(t);
  act(item("WHEEL-26"));
  act({ type: "policy", data: { second: null, maximum: null, solo: true } });
  const po = act(
    order([
      wheel,
      { ...wheel, sku: "", item: "Freight", qty: 1, price: 19.99 },
    ]),
  );
  assert.deepEqual(publish(), []);
  const get = (key) => read(dir)[key];
  const now = () => get("purchase_order " + po);
  let v = now();
  assert.equal(v.by, "u-1");
  assert.equal(v.record.status, "draft");
  assert.equal(v.record.vendor, "VEN-0001");
  assert.equal(v.record.author, "u-1");
  assert.deepEqual(v.record.lines[0], {
    ...{ line: 1, item: "WHEEL-26", qty: 80, price: 2500, currency: "USD" },
    ...{ mr: null, description: "Wheel WHEEL-26", unit: "ea", received_qty: 0 },
  });
  assert.equal(v.record.lines[1].item, null);
  assert.equal(v.record.lines[1].price, 1999);
  v = get("item WHEEL-26").record;
  assert.equal(v.default_vendor, "VEN-0001");
  assert.equal(v.standard_cost, 2500);
  assert.equal(v.tracking, "quantity");
  assert.equal(get("vendor VEN-0001").record.terms_days, 30);

  const files = readdirSync(dir).length;
  publish();
  assert.equal(readdirSync(dir).length, files, "no change, no file");

  assert.ok(!("approved" in now().record));
  act(step(po, "Pending approval"));
  act(step(po, "Approved"));
  publish();
  v = now();
  assert.equal(v.rev, 2);
  assert.equal(v.record.status, "pending_approval");
  assert.deepEqual(v.record.approvers, ["u-1"]);
  assert.deepEqual([v.record.approvals_required, v.record.approved], [1, true]);
  act(step(po, "Issued"));
  assert.ok(
    !records(db).out.some((r) => r.id === po && "approved" in r.record),
  );
  act(
    { type: "receive", kind: "PO", id: po, data: { q0: 50, q1: 1 } },
    { id: 5, name: "Rex", role: "Receiver" },
  );
  publish();
  v = now();
  assert.equal(v.record.status, "partially_received");
  assert.equal(v.record.lines[0].received_qty, 50);
  const receipt = db.receipts[0].id;
  v = get("receipt " + receipt).record;
  assert.equal(v.status, "posted");
  assert.equal(v.purchase_order, po);
  assert.equal(v.received_by, "u-5");
  assert.deepEqual(v.lines, [
    { po_line: 1, item: "WHEEL-26", qty: 50, bin: "MAIN/GENERAL" },
    { po_line: 2, item: null, qty: 1, bin: null },
  ]);
  v = get("stock_balance WHEEL-26@MAIN/GENERAL").record;
  assert.deepEqual(
    [v.warehouse, v.bin, v.qty, v.available],
    ["MAIN", "GENERAL", 90, 90],
  );

  act({ type: "undoReceipt", id: receipt, data: { reason: "Wrong count" } });
  publish();
  assert.equal(get("receipt " + receipt).record.status, "reversed");
  assert.equal(now().record.status, "issued");
  act({ type: "receive", kind: "PO", id: po, data: { q0: 30, q1: 1 } });
  act({ type: "closeShort", kind: "PO", id: po, data: { reason: "Enough" } });
  publish();
  v = now().record;
  assert.equal(v.status, "closed_short");
  assert.deepEqual([v.lines[0].qty, v.lines[0].received_qty], [80, 30]);
});

test("stock on hold is not available, and removed items end inactive", (t) => {
  const { dir, act, publish } = harness(t);
  act(item("GLUE", { tracking: "Lot", onHand: 0 }));
  act(item("SPARE"));
  act({ type: "bin", data: { site: "MAIN", code: "HOLD", available: false } });
  act({
    type: "transfer",
    id: "SPARE",
    data: { from: "MAIN/GENERAL", to: "MAIN/HOLD", qty: 15, reason: "Check" },
  });
  act(item("OOPS"));
  publish();
  let all = read(dir);
  const pair = (key) => {
    const { qty, available } = all["stock_balance " + key].record;
    return [qty, available];
  };
  assert.deepEqual(pair("SPARE@MAIN/GENERAL"), [25, 25]);
  assert.deepEqual(pair("SPARE@MAIN/HOLD"), [15, 0]);
  assert.equal(all["item GLUE"].record.tracking, "lot");
  act({ type: "removeItem", id: "OOPS" });
  publish();
  publish();
  all = read(dir);
  assert.equal(all["item OOPS"].record.status, "inactive");
  assert.equal(all["item OOPS"].rev, 2);
  assert.deepEqual(pair("OOPS@MAIN/GENERAL"), [0, 0]);
  act(item("OOPS"));
  publish();
  all = read(dir);
  assert.equal(all["item OOPS"].record.status, "active");
  assert.equal(all["item OOPS"].rev, 3);
});

test("records the shared rules cannot express are listed, not altered", (t) => {
  const { dir, db, act, publish } = harness(t);
  const cloth = { item: "Cloth", unit: "m", price: 4 };
  const bad = act(order([{ ...cloth, qty: 2.5 }])),
    good = act(order([{ ...cloth, qty: 3 }]));
  db.receipts.push({ id: "GR-0001", po: good, date: "2026-01-02" });
  assert.deepEqual(publish(), [
    { type: "purchase_order", id: bad, reason: "quantity 2.5 is not whole" },
    {
      ...{ type: "receipt", id: "GR-0001" },
      reason: "it was recorded without line details",
    },
  ]);
  const all = read(dir);
  assert.ok(all["purchase_order " + good]);
  assert.ok(!all["purchase_order " + bad]);
  db.requests.push({ id: "PR-9", status: "Requested", lines: [] });
  assert.match(records(db).held[0].reason, /number/);
});

test("the wrong currency or site shares nothing", (t) => {
  const { sql, dir, db, box, act, publish } = harness(t);
  act(item("WHEEL-26"));
  db.currency = "EUR";
  assert.throws(publish, /uses EUR but site\.json says USD/);
  assert.ok(!existsSync(dir));
  db.currency = "USD";
  publish();
  assert.throws(
    () =>
      createOutbox(sql, dir, { ...site, site: "elsewhere" }).stage(db, boss),
    /already shared as site prairie-test/,
  );
  box.flush(true);
  read(dir);
});

test("a crash, a lost file or a lost manifest is repaired", (t) => {
  const { sql, dir, db, box, act, publish } = harness(t);
  act(item("WHEEL-26"));
  publish();
  // Saved, but stopped before anything was written.
  act(order([wheel]));
  box.stage(db, boss);
  createOutbox(sql, dir, site).flush(true);
  const before = read(dir);
  assert.ok(Object.keys(before).some((k) => k.startsWith("purchase_order")));
  // Stopped after a file was written, before that was noted or listed.
  sql.exec("UPDATE outbox_file SET written=0 WHERE type='purchase_order'");
  writeFileSync(join(dir, "manifest.json"), "{");
  box.flush();
  assert.deepEqual(read(dir), before);
  // Stopped half way through a file.
  const name = "purchasing.item.000001.jsonl";
  const text = readFileSync(join(dir, name), "utf8");
  rmSync(join(dir, name));
  writeFileSync(join(dir, name + ".partial"), text.slice(0, 20));
  box.flush(true);
  assert.deepEqual(read(dir), before);
  // The folder was lost, or the database moved to another computer.
  rmSync(dir, { recursive: true });
  box.flush(true);
  assert.deepEqual(read(dir), before);
});

test("a restored older database never overwrites newer files", (t) => {
  let back;
  t.after(() => back?.close());
  const { root, sql, dir, db, act, publish } = harness(t);
  act(item("WHEEL-26"));
  publish();
  const old = structuredClone(db);
  sql.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  copyFileSync(join(root, "p.sqlite"), join(root, "old.sqlite"));
  act(item("RIM-26"));
  publish();
  const newer = read(dir);
  back = new DatabaseSync(join(root, "old.sqlite"));
  const box = createOutbox(back, dir, site);
  assert.throws(() => box.flush(true), /was not written from this database/);
  apply(old, boss, item("OTHER"));
  reconcile(old);
  box.stage(old, boss);
  assert.throws(() => box.flush(), /was not written from this database/);
  assert.deepEqual(read(dir), newer);
  // Moving the newer files away lets it start again with its own.
  renameSync(dir, dir + "-newer");
  box.flush(true);
  assert.ok(read(dir)["item OTHER"]);
});

test("the server shares each save and survives being killed", async (t) => {
  if (existsSync(new URL("./purchasing.sqlite", import.meta.url)))
    return t.skip("a database sits beside the server");
  let server;
  t.after(async () => {
    if (server?.kill("SIGKILL")) await once(server, "exit");
  });
  const root = place(t),
    dir = join(root, "outbox", "purchasing");
  writeFileSync(join(root, "site.json"), JSON.stringify(site));
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  probe.close();
  const base = "http://127.0.0.1:" + port;
  let cookie, state;
  async function call(path, body) {
    const r = await fetch(base + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: base,
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body && JSON.stringify(body),
    });
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    const data = await r.json();
    assert.equal(r.status, 200, data.error);
    return data;
  }
  async function start() {
    server = spawn(process.execPath, ["server.mjs"], {
      cwd: new URL(".", import.meta.url),
      env: {
        ...process.env,
        ...{ PORT: port, PURCHASING_DB: "", PURCHASING_BACKUPS: "" },
        ...{ PUBLIC_ORIGIN: "", PURCHASING_DATA_ROOT: root },
      },
      stdio: "ignore",
    });
    for (let n = 0; ; n++)
      try {
        return await call("session");
      } catch (e) {
        if (n > 100) throw e;
        await new Promise((r) => setTimeout(r, 50));
      }
  }
  const change = async (c) =>
    (state = await call("change", {
      ...c,
      revision: state.revision,
      uid: state.user.id,
    }));
  await start();
  state = await call("setup", {
    ...{ login: "pat", name: "Pat", mode: "blank", solo: true },
    password: "a long test password",
  });
  assert.equal(state.shared.error, undefined);
  await change(item("WHEEL-26"));
  assert.equal(state.db.suppliers[0].id, "VEN-0001");
  assert.equal(state.shared.folder, dir);
  assert.equal(read(dir)["item WHEEL-26"].by, "u-1");
  // Something in the way of the folder: work goes on and Settings says so.
  renameSync(dir, dir + "-aside");
  writeFileSync(dir, "in the way");
  await change(item("RIM-26"));
  assert.equal(state.db.inventory.length, 2);
  assert.ok(state.shared.error);
  assert.equal((await call("revision")).shared.error, state.shared.error);
  server.kill("SIGKILL");
  await once(server, "exit");
  rmSync(dir);
  renameSync(dir + "-aside", dir);
  await start();
  const all = read(dir);
  assert.equal(all["item WHEEL-26"].rev, 1);
  assert.equal(all["item RIM-26"].rev, 1);
  state = await call("state");
  assert.equal(state.shared.error, undefined);
  await change(order([wheel]));
  assert.equal(Object.keys(read(dir)).length, 6);
});
