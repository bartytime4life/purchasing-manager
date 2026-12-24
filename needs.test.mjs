// What production needs is read from files made by the Production Demand Desk
// (fixtures/desk) and must never be requested twice.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  outstanding,
  reader,
  reasons,
  requestNeeds,
  watchNeeds,
} from "./needs.mjs";
import { apply, initial, reconcile } from "./workflow.mjs";

const site = JSON.parse(
  readFileSync(new URL("./docs/alignment/site.example.json", import.meta.url)),
);
const fixture = fileURLToPath(new URL("./fixtures/desk", import.meta.url));
const boss = { id: 1, name: "Pat", role: "Admin" };
const folder = (t) => {
  const root = mkdtempSync(join(tmpdir(), "pm-needs-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
};
const mr = (id, qty, need_date, extra) => ({
  ...{ id, item: "WHEEL-26", qty, need_date, release_date: need_date },
  ...{ sources: [], status: "open", stock_from: "purchasing" },
  ...{ updated_at: "2026-01-01T00:00:00.000Z", updated_by: "desk", ...extra },
});
// Writes requirement files the way the desk does. Each call adds a file.
function publisher(dir) {
  mkdirSync(dir, { recursive: true });
  const files = [],
    revs = {};
  return (list, { manifest, line } = {}) => {
    const body = list
      .map((record) => {
        const rev = (revs[record.id] = (revs[record.id] || 0) + 1);
        return (
          JSON.stringify({
            ...{ spec: "0.2.0", site: site.site, module: "desk" },
            ...{ type: "material_requirement", id: record.id, rev },
            ...{ at: record.updated_at, by: "desk", record, ...line },
          }) + "\n"
        );
      })
      .join("");
    const seq = String(files.length + 1).padStart(6, "0");
    const name = "desk.material_requirement." + seq + ".jsonl";
    writeFileSync(join(dir, name), body);
    files.push({
      ...{ name, bytes: Buffer.byteLength(body), records: list.length },
      sha256: createHash("sha256").update(body).digest("hex"),
    });
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({
        ...{ spec: "0.2.0", site: site.site, module: "desk", files },
        ...manifest,
      }),
    );
    return join(dir, name);
  };
}
function shop() {
  const db = initial("blank");
  const act = (c) => {
    apply(db, boss, c);
    reconcile(db);
    return c.result;
  };
  act({ type: "policy", data: { second: null, maximum: null, solo: true } });
  for (const name of ["Example Rim Co.", "Tire Town"])
    act({
      type: "vendor",
      data: {
        ...{ name, category: "Parts", terms: "Net 30" },
        ...{ email: "", contact: "", notes: "" },
      },
    });
  const stock = (id, supplier, multiple = 1) =>
    act({
      type: "inventory",
      data: {
        ...{ id, name: "Item " + id, supplier, unit: "ea", multiple },
        ...{ safety: 0, point: 0, target: 50, lead: 7, price: 25 },
        ...{ auto: false, onHand: 0 },
      },
    });
  stock("WHEEL-26", "Example Rim Co.");
  const move = (kind, id, ...steps) => {
    for (const status of steps) act({ type: "transition", kind, id, status });
  };
  const document = (kind, qty, extra = {}, id = null, more = {}) =>
    act({
      ...{ type: "document", kind, ...(id ? { id } : {}), ...more },
      data: {
        ...{ supplier: "Example Rim Co.", category: "Parts" },
        ...{ due: extra.due || "2027-01-10", requester: "Pat" },
        lines: [
          {
            ...{ sku: "WHEEL-26", item: "Item WHEEL-26", unit: "ea" },
            ...{ qty, price: 25, ...(extra.mr ? { mr: extra.mr } : {}) },
          },
        ],
      },
    });
  return { db, act, stock, move, document };
}
const left = (db, list) => outstanding(db, list).map((r) => r.left);

test("files made by the Production Demand Desk are read", () => {
  const list = reader(fixture, site)();
  assert.deepEqual(
    list.map((r) => [r.id, r.item, r.qty, r.need_date, r.stock_from]),
    [
      ["MR-0001", "TIRE-26", 120, "2027-01-18", "desk"],
      ["MR-0002", "WHEEL-26", 25, "2027-01-18", "purchasing"],
      ["MR-0003", "TIRE-26", 140, "2027-02-01", "desk"],
      ["MR-0004", "WHEEL-26", 110, "2027-02-01", "purchasing"],
      ["MR-0005", "TIRE-26", 20, "2027-02-15", "desk"],
      ["MR-0006", "WHEEL-26", 20, "2027-02-15", "purchasing"],
    ],
  );
});

test("each need names the sales behind it, without the customer's details", (t) => {
  const dir = join(folder(t), "desk");
  cpSync(fixture, dir, { recursive: true });
  const feed = watchNeeds(dir, site);
  const { reasons: found, salesError } = feed.view(initial("blank"));
  assert.equal(salesError, null);
  assert.deepEqual(found["MR-0004"], [
    {
      ...{ id: "DS-0002", forecast: false, order: null, item: "BIKE" },
      ...{ qty: 70, due: "2027-02-08" },
    },
  ]);
  const sale = {
    ...{ id: "DS-0009", kind: "sale", item: "KIT", description: "Kit" },
    ...{ qty: 3, due_date: "2027-01-10", order_reference: "SO-1001" },
    ...{ customer: "CUS-0001", price: 12345, ship_to: "1 Test Lane" },
  };
  const need = mr("MR-0001", 5, "2027-01-04", {
    sources: ["DS-0009", "DS-0010"],
  });
  assert.deepEqual(reasons([need], [sale]), {
    "MR-0001": [
      {
        ...{ id: "DS-0009", forecast: false, order: "SO-1001", item: "Kit" },
        ...{ qty: 3, due: "2027-01-10" },
      },
    ],
  });
  // A damaged sales file is reported, and the needs can still be requested.
  const before = feed.version();
  appendFileSync(join(dir, "desk.demand_signal.000002.jsonl"), "x");
  feed.refresh();
  const later = feed.view(initial("blank"));
  assert.notEqual(feed.version(), before);
  assert.equal(later.error, null);
  assert.match(later.salesError, /demand_signal\.000002.*contents changed/);
  assert.equal(later.rows.length, 6);
});

test("the newest version counts and files that break a rule are refused", (t) => {
  let dir;
  const fresh = () => publisher((dir = join(folder(t), "desk")));
  const read = () => reader(dir, site)();
  const refused = (pattern) => assert.throws(read, pattern);
  let put = fresh();
  assert.equal(reader(join(dir, "none"), site)(), null);
  put([mr("MR-0001", 5, "2027-01-04")]);
  const again = reader(dir, site);
  assert.equal(again()[0].qty, 5);
  const second = put([
    mr("MR-0001", 5, "2027-01-04", { status: "covered", extra: 1 }),
  ]);
  assert.equal(again()[0].status, "covered");
  appendFileSync(second, "x");
  assert.throws(again, /000002\.jsonl was refused: its contents changed/);
  rmSync(second);
  assert.throws(again, /it is missing/);
  const bad = (pattern, record, options) => {
    fresh()([mr("MR-0001", 5, "2027-01-04", record)], options);
    refused(pattern);
  };
  bad(/another site/, {}, { manifest: { site: "elsewhere" } });
  bad(/another module/, {}, { manifest: { module: "ledger" } });
  bad(/format is not supported/, {}, { manifest: { spec: "0.3.0" } });
  bad(/belongs somewhere else/, {}, { line: { site: "elsewhere" } });
  bad(/MR-0001: its status/, { status: "maybe" });
  bad(/MR-0001: its quantity/, { qty: 1.5 });
  bad(/MR-0001: a date/, { need_date: "2027-02-30" });
  bad(/MR-0001: its item ID/, { item: "wheel 26" });
  bad(/MR-0001: its sources/, { sources: "DS-0001" });
  bad(/MR-0001: a required field/, { sources: undefined });
  bad(/no valid number/, {}, { line: { id: "MR-1" } });
  put = fresh();
  put([mr("MR-0001", 5, "2027-01-04")]);
  writeFileSync(join(dir, "manifest.json"), "{");
  refused(/manifest\.json was refused: it could not be read/);
});

test("requests and orders on their way are not requested again", () => {
  const { db, act, move, document } = shop();
  const first = mr("MR-0001", 100, "2027-01-11"),
    later = mr("MR-0002", 50, "2027-02-08");
  const list = [later, first, mr("MR-0003", 9, "2027-01-04")];
  list[2].status = "covered";
  assert.deepEqual(
    outstanding(db, list).map((r) => [r.id, r.left]),
    [
      ["MR-0001", 100],
      ["MR-0002", 50],
    ],
  );
  const request = document("PR", 60, { mr: "MR-0001" });
  assert.deepEqual(left(db, list), [40, 50]);
  // A request for nobody in particular helps the earliest need first.
  const loose = document("PR", 45);
  assert.deepEqual(left(db, list), [0, 45]);
  move("PR", loose, "Rejected");
  assert.deepEqual(left(db, list), [40, 50]);
  // The link follows a request into its order, and an edit keeps it.
  move("PR", request, "Approved");
  const po = document("PO", 60, {}, null, { request });
  assert.equal(db.orders[0].lines[0].mr, "MR-0001");
  document("PO", 70, {}, po);
  assert.equal(db.orders[0].lines[0].mr, "MR-0001");
  assert.deepEqual(left(db, list), [30, 50]);
  move("PO", po, "Pending approval", "Approved", "Issued");
  // Issued, but the desk has not planned with it yet.
  assert.deepEqual(left(db, list), [30, 50]);
  // The desk has now subtracted it.
  const after = new Date(Date.now() + 1000).toISOString();
  Object.assign(first, { qty: 30, updated_at: after });
  assert.deepEqual(left(db, list), [30, 50]);
  // The desk plans without this app's stock: the linked order still covers it.
  Object.assign(first, { qty: 100, stock_from: "desk" });
  assert.deepEqual(left(db, list), [30, 50]);
  assert.equal(outstanding(db, list)[0].unaware, true);
  act({ type: "receive", kind: "PO", id: po, data: { q0: 20 } });
  assert.deepEqual(left(db, list), [30, 50]);
  // Closing short frees what will never arrive.
  act({ type: "closeShort", kind: "PO", id: po, data: { reason: "No more" } });
  assert.deepEqual(left(db, list), [80, 50]);
});

test("a need that moved and orders the desk has not seen yet still count", () => {
  const { db, move, document } = shop();
  const old = mr("MR-0001", 40, "2027-01-11"),
    moved = mr("MR-0002", 40, "2027-01-18");
  const po = document("PO", 40, { mr: "MR-0001" });
  old.status = "cancelled";
  assert.deepEqual(left(db, [old, moved]), [0]);
  move("PO", po, "Pending approval", "Approved", "Issued");
  assert.deepEqual(left(db, [old, moved]), [0]);
  // Too late for the need, so the desk will not count it either.
  assert.deepEqual(
    left(db, [old, { ...moved, need_date: "2027-01-04" }]),
    [40],
  );
  // Once the desk has planned again, its own figure stands.
  old.updated_at = new Date(Date.now() + 1000).toISOString();
  assert.deepEqual(left(db, [old, moved]), [40]);
});

test("needs become one request for each supplier and date", () => {
  const { db, stock } = shop();
  stock("TIRE-26", "Tire Town", 50);
  stock("TUBE-26", "Tire Town");
  const list = [
    mr("MR-0001", 120, "2027-01-18", { item: "TIRE-26" }),
    mr("MR-0002", 30, "2027-01-18", { item: "TUBE-26" }),
    mr("MR-0003", 25, "2027-01-18"),
    mr("MR-0004", 7, "2027-02-01"),
    mr("MR-0005", 3, "2027-02-01", { item: "PEDAL" }),
  ];
  const ask = (ids, user = boss) => requestNeeds(db, user, { ids }, list);
  assert.throws(() => ask(["MR-0005"]), /Add PEDAL to Inventory first/);
  assert.throws(() => ask(["MR-0009"]), /has changed/);
  assert.throws(() => ask([]));
  assert.throws(() => ask(["MR-0001"], { ...boss, role: "Receiver" }));
  assert.equal(db.requests.length, 0);
  ask(["MR-0001", "MR-0002", "MR-0003", "MR-0004"]);
  assert.deepEqual(
    db.requests
      .map((r) => [r.supplier, r.due, r.lines.map((l) => [l.mr, l.qty])])
      .sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0])),
    [
      ["Example Rim Co.", "2027-01-18", [["MR-0003", 25]]],
      [
        "Tire Town",
        "2027-01-18",
        [
          ["MR-0001", 150],
          ["MR-0002", 30],
        ],
      ],
      ["Example Rim Co.", "2027-02-01", [["MR-0004", 7]]],
    ],
  );
  assert.deepEqual(left(db, list), [0, 0, 0, 0, 3]);
  // A second click, or another person, cannot request the same need again.
  assert.throws(() => ask(["MR-0003"]), /has changed/);
});

test("the server shows new needs, requests them and shares the link", async (t) => {
  let server;
  t.after(async () => {
    if (server?.kill("SIGKILL")) await once(server, "exit");
  });
  const root = folder(t),
    dir = join(root, "outbox", "desk");
  writeFileSync(join(root, "site.json"), JSON.stringify(site));
  cpSync(fixture, dir, { recursive: true });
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
  const change = (c, status) =>
    call(
      "change",
      { ...c, revision: state.revision, uid: state.user.id },
      status,
    );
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
  assert.equal(state.needs.error, null);
  assert.equal(state.needs.rows.length, 6);
  assert.ok(state.needs.rows.every((r) => !r.stocked && r.left === r.qty));
  // The planner inside this app takes no plan beside the desk's.
  const demo = new URL("./desk/demo.json", import.meta.url);
  const plan = JSON.parse(readFileSync(demo));
  for (const c of [{ type: "plan", plan }, { type: "csv", csv: "" }])
    assert.match(
      (await change(c, 409)).error,
      /planned in the Production Demand Desk now/,
    );
  assert.equal((await call("desk/state")).closed, true);
  assert.equal((await call("apps")).open.payroll, false);
  state = await change({
    type: "inventory",
    data: {
      ...{ id: "WHEEL-26", name: "26 inch wheel", supplier: "Example Rim Co." },
      ...{ unit: "ea", safety: 0, point: 0, target: 50, multiple: 1, lead: 7 },
      ...{ price: 25, auto: false, onHand: 0 },
    },
  });
  await change({ type: "requestNeeds", ids: ["MR-0001"] }, 400);
  state = await change({ type: "requestNeeds", ids: ["MR-0002", "MR-0004"] });
  assert.equal(state.db.requests.length, 2);
  assert.equal(state.needs.rows.find((r) => r.id === "MR-0002").left, 0);
  await change({ type: "requestNeeds", ids: ["MR-0002"] }, 409);
  const out = join(root, "outbox", "purchasing");
  const shared = readdirSync(out)
    .filter((n) => n.includes("requisition"))
    .flatMap((n) =>
      readFileSync(join(out, n), "utf8").trimEnd().split("\n").map(JSON.parse),
    );
  assert.deepEqual(
    shared.flatMap((r) => r.record.lines.map((l) => l.mr)).sort(),
    ["MR-0002", "MR-0004"],
  );
  // A damaged file keeps the last needs and says why, without a new revision.
  const name = readdirSync(dir).find((n) => n.includes("requirement.000002"));
  appendFileSync(join(dir, name), "x");
  await change({ type: "requestNeeds", ids: ["MR-0002"] }, 409);
  const now = await call("revision");
  assert.equal(now.revision, state.revision);
  assert.notEqual(now.feedVersion, state.feedVersion);
  state = await call("state");
  assert.match(state.needs.error, /contents changed after it was written/);
  assert.equal(state.needs.rows.length, 6);
});
