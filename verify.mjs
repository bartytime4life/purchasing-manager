import { DatabaseSync } from "node:sqlite";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { Readable } from "node:stream";
import { day, lineage, invoiceStatus } from "./model.mjs";
import { dailyBackup } from "./snapshot.mjs";
import { calculate } from "./desk/planning.mjs";
import assert from "node:assert/strict";
import {
  initial,
  apply,
  reconcile,
  demandKey,
  replenish,
} from "./workflow.mjs";
if (!process.argv[2]) {
  const root = mkdtempSync(join(tmpdir(), "pm-test-"));
  try {
    const env = {
      ...process.env,
      PURCHASING_DB: join(root, "test.sqlite"),
      PASS: randomUUID(),
      PUBLIC_ORIGIN: "",
    };
    for (const stage of ["create", "restart", "backup"]) {
      if (stage === "backup") {
        const backup = spawnSync(process.execPath, ["backup.mjs"], {
          env,
          stdio: "inherit",
        });
        assert.equal(backup.status, 0);
        env.PURCHASING_DB = join(
          root,
          readdirSync(root).find((f) => /^test\.sqlite\.\d+\.sqlite$/.test(f)),
        );
      }
      const r = spawnSync(process.execPath, [process.argv[1], stage], {
        env,
        stdio: "inherit",
      });
      if (r.error) throw r.error;
      assert.equal(r.status, 0);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  const a = { id: 1, role: "Buyer" },
    b = { id: 2, role: "Approver" },
    r = { id: 3, role: "Requester" },
    p = { id: 4, role: "Planner" },
    w = { id: 5, role: "Receiver" },
    f = { id: 6, role: "Finance" };
  const db = initial("demo");
  const independent = initial("empty");
  function run(store, user, command) {
    apply(store, user, command);
    reconcile(store);
    return replenish(store);
  }
  const part = {
    id: "P-100",
    name: "Gaskets",
    unit: "ea",
    supplier: "Supplier",
    price: 4,
    lead: 2,
    point: 10,
    safety: 5,
    target: 35,
    multiple: 10,
    onHand: 11,
    auto: true,
  };
  const config = { type: "inventory", data: part };
  const tracked = initial("empty");
  const batch = {
    ...part,
    onHand: 0,
    auto: false,
    tracking: "Lot",
    rotation: "FEFO",
  };
  run(tracked, p, { type: "inventory", data: batch });
  const x = tracked.inventory[0];
  const postTrace = (kind, qty, extra = {}) =>
    run(tracked, w, {
      type: "movement",
      id: x.id,
      data: { kind, qty, reason: "test", ...extra },
    });
  postTrace("Add", 4, { lot: "A", expiry: day(50) });
  postTrace("Add", 3, { lot: "B", expiry: day(10) });
  postTrace("Add", 2, { lot: "C", expiry: day(-1) });
  assert.equal(x.expiring, 3);
  assert.equal(x.expired, 2);
  assert.equal(x.available, 7);
  assert.throws(() => postTrace("Issue", 1, { trace: x.lots[0].id }), /FEFO/);
  assert.throws(() => postTrace("Issue", 8), /Insufficient/);
  postTrace("Issue", 4, { job: "BUILD-1" });
  assert.deepEqual(
    x.lots.map((l) => l.bins["MAIN/GENERAL"]),
    [3, 0, 2],
  );
  assert.equal(tracked.movements.filter((m) => m.job === "BUILD-1").length, 2);
  run(tracked, p, {
    type: "inventory",
    id: x.id,
    data: { ...batch, rotation: "FIFO" },
  });
  postTrace("Add", 2, { lot: "D", expiry: day(1) });
  postTrace("Issue", 1);
  assert.equal(tracked.movements[0].lot, "A");
  postTrace("Dispose", 2, { trace: x.lots[2].id });
  assert.equal(x.expired, 0);
  run(tracked, p, {
    type: "inventory",
    data: { ...batch, id: "OUT", tracking: "Lot + serial" },
  });
  const y = tracked.inventory[1];
  const produced = {
    type: "movement",
    id: "OUT",
    data: {
      kind: "Add",
      reason: "Build",
      job: "BUILD-1",
      qty: 2,
      lot: "FIN",
      serials: "S1,S2",
    },
  };
  run(tracked, w, produced);
  assert.throws(() => run(tracked, w, produced), /already used/);
  assert.throws(
    () =>
      run(tracked, w, {
        ...produced,
        data: { ...produced.data, serials: "S3" },
      }),
    /one unique/,
  );
  const recall = {
    type: "traceHold",
    id: "OUT",
    trace: y.lots[1].id,
    reason: "Supplier recall",
    hold: true,
  };
  run(tracked, p, recall);
  assert.equal(y.available, 0);
  assert.equal(y.blocked, 2);
  run(tracked, p, { ...recall, hold: false });
  assert.equal(y.available, 2);
  run(tracked, p, {
    type: "warehouse",
    data: { code: "NORTH", name: "North" },
  });
  run(tracked, w, {
    type: "transfer",
    id: "OUT",
    data: {
      from: "MAIN/GENERAL",
      to: "NORTH/GENERAL",
      qty: 1,
      trace: y.lots[1].id,
      reason: "Dispatch",
    },
  });
  assert.equal(y.lots[1].bins["NORTH/GENERAL"], 1);
  assert.equal(y.lots[1].job, "BUILD-1");
  assert.ok(lineage(tracked, y.lots[1].id).components.has(x.lots[1].id));
  assert.ok(lineage(tracked, x.lots[1].id).products.has(y.lots[0].id));
  assert.equal(tracked.movements[0].trace, y.lots[1].id);
  const audit = structuredClone(tracked);
  const auditRun = (type, data = {}, user = w) =>
    run(audit, user, { type, id: audit.counts?.[0]?.id, data });
  auditRun("startCount", { kind: "Physical audit" });
  const full = audit.counts[0];
  const quantities = full.lines.map((l) => l.expected);
  const serial = full.lines.findIndex((l) => l.serial === "S2");
  assert.equal(full.lines[serial].bin, "NORTH/GENERAL");
  const submit = () =>
    auditRun("submitCount", { values: quantities, reason: "Missing serial" });
  quantities[serial] = 2;
  assert.throws(submit, /Serial/);
  quantities[serial] = 0;
  submit();
  assert.equal(full.lines[serial].cents, -400);
  assert.equal(audit.inventory[1].onHand, 2);
  auditRun("approveCount", { reason: "Rechecked" }, b);
  assert.equal(audit.inventory[1].onHand, 1);
  assert.equal(audit.inventory[1].lots[1].status, "Depleted");
  assert.equal(audit.movements[0].serial, "S2");
  const startCycle = () =>
    auditRun("startCount", {
      kind: "Cycle count",
      sku: x.id,
      location: "MAIN/GENERAL",
      interval: 30,
    });
  startCycle();
  const cycle = audit.counts[0];
  const values = cycle.lines.map((l) => l.expected);
  auditRun("saveCount", { values: values.map(() => null) });
  auditRun("submitCount", { values, reason: "Matched" });
  assert.equal(cycle.next, day(30));
  assert.equal(cycle.status, "Matched");
  startCycle();
  values[0]++;
  auditRun("submitCount", { values, reason: "Found extra" });
  run(audit, w, {
    type: "movement",
    id: x.id,
    data: { kind: "Issue", qty: 1, reason: "Build" },
  });
  const priorCount = audit.inventory[0].onHand;
  assert.throws(
    () => auditRun("approveCount", { reason: "Reviewed" }, b),
    /changed/,
  );
  auditRun("rejectCount", { reason: "Recount" }, b);
  assert.equal(audit.inventory[0].onHand, priorCount);
  startCycle();
  auditRun("cancelCount", { reason: "Shift end" });
  assert.equal(audit.counts[0].status, "Cancelled");
  console.log(
    "Physical audits, serial losses, cycles, stale adjustments and rejections passed",
  );
  const forecastCase = initial("demo").plan;
  const material = forecastCase.materials[0];
  material.stock = 500;
  material.layers = [{ qty: 500, expiry: forecastCase.start }];
  const buckets = calculate(forecastCase).materials[0].buckets;
  assert.equal(buckets[1].expired, 500 - buckets[0].demand);
  assert.equal(buckets[2].expired, 0);
  console.log(
    "FEFO, FIFO, expiration, serial uniqueness, lot holds and trace references passed",
  );
  const facilities = initial("demo");
  const itemAt = facilities.inventory[0];
  const original = itemAt.onHand;
  const west = {
    type: "warehouse",
    data: { code: "WEST", name: "Western depot" },
  };
  const holdBin = {
    type: "bin",
    data: { site: "WEST", code: "QA", available: false },
  };
  const transfer = (from, to, qty) => ({
    type: "transfer",
    id: itemAt.id,
    data: { from, to, qty, reason: "Relocation" },
  });
  const main = "MAIN/GENERAL",
    westBin = "WEST/GENERAL",
    qa = "WEST/QA";
  assert.throws(
    () => run(facilities, w, west),
    (e) => e.status === 403,
  );
  run(facilities, p, west);
  run(facilities, p, holdBin);
  assert.throws(() => run(facilities, p, holdBin), /unique bin/);
  assert.throws(
    () => run(facilities, p, transfer(main, qa, 1)),
    (e) => e.status === 403,
  );
  run(facilities, w, transfer(main, westBin, 20));
  assert.equal(itemAt.onHand, original);
  assert.equal(facilities.sync.plan.materials[0].stock, original);
  assert.equal(
    facilities.movements[0].reference,
    facilities.movements[1].reference,
  );
  const priorMoves = facilities.movements.length;
  assert.throws(
    () => run(facilities, w, transfer(westBin, main, 21)),
    /Insufficient/,
  );
  assert.throws(() => run(facilities, w, transfer(main, main, 1)), /different/);
  assert.throws(
    () => run(facilities, w, transfer(main, "WEST/NONE", 1)),
    /Unknown/,
  );
  assert.equal(facilities.movements.length, priorMoves);
  run(facilities, w, transfer(westBin, qa, 5));
  assert.equal(facilities.sync.plan.materials[0].stock, original - 5);
  run(facilities, w, {
    type: "movement",
    id: itemAt.id,
    data: { bin: westBin, kind: "Count", qty: 12, reason: "Cycle count" },
  });
  const adjustment = facilities.counts[0];
  assert.equal(itemAt.onHand, original);
  assert.equal(facilities.sync.plan.materials[0].stock, original - 5);
  const approve = {
    type: "approveCount",
    id: adjustment.id,
    data: { reason: "Verified" },
  };
  assert.throws(
    () => run(facilities, { ...w, role: "Admin" }, approve),
    /different person/,
  );
  assert.throws(() => run(facilities, p, approve), /role/);
  run(facilities, b, approve);
  assert.throws(() => run(facilities, b, approve), /no longer/);
  assert.equal(facilities.movements[0].reference, adjustment.id);
  assert.equal(itemAt.onHand, original - 3);
  assert.equal(itemAt.balances[main], original - 20);
  run(facilities, p, {
    type: "inventory",
    id: itemAt.id,
    data: { ...itemAt, site: "WEST", defaultBin: westBin },
  });
  assert.equal(facilities.sync.plan.materials[0].stock, 12);
  assert.equal(itemAt.held, 5);
  assert.equal(itemAt.elsewhere, original - 20);
  run(facilities, w, transfer(qa, westBin, 5));
  assert.equal(facilities.sync.plan.materials[0].stock, 17);
  const pooled = initial("empty");
  run(pooled, p, west);
  run(pooled, p, { ...config, data: { ...part, onHand: 50, site: "MAIN" } });
  const relocation = transfer(main, westBin, 50);
  relocation.id = part.id;
  assert.equal(run(pooled, w, relocation).length, 0);
  assert.equal(pooled.inventory[0].summary.hold, "Transfer available");
  run(pooled, w, {
    type: "movement",
    id: part.id,
    data: { kind: "Issue", bin: westBin, qty: 50, reason: "Dispatch" },
  });
  assert.equal(pooled.requests[0].lines[0].bin, main);
  const migration = initial("demo");
  delete migration.warehouses;
  for (const x of migration.inventory) {
    delete x.balances;
    delete x.defaultBin;
    delete x.site;
  }
  reconcile(migration);
  reconcile(migration);
  assert.deepEqual(migration.inventory[0].balances, { [main]: original });
  console.log(
    "Warehouse migration, hold bins, transfers, location counts and scoped planning passed",
  );
  assert.throws(
    () => run(independent, w, config),
    (e) => e.status === 403,
  );
  assert.equal(run(independent, p, config).length, 0);
  const issue = {
    type: "movement",
    id: part.id,
    data: { kind: "Issue", qty: 1, reason: "Assembly" },
  };
  assert.throws(
    () => run(independent, p, issue),
    (e) => e.status === 403,
  );
  assert.equal(run(independent, w, issue).length, 1);
  const generated = independent.requests[0];
  assert.equal(generated.status, "Requested");
  assert.equal(generated.lines[0].qty, 30);
  assert.equal(run(independent, w, issue).length, 0);
  assert.equal(independent.requests.length, 1);
  assert.throws(
    () => run(independent, w, { ...issue, data: { ...issue.data, qty: 10 } }),
    /Insufficient/,
  );
  run(independent, b, {
    type: "transition",
    id: generated.id,
    status: "Rejected",
  });
  assert.equal(independent.inventory[0].auto, false);
  assert.equal(independent.requests.length, 1);
  const buyerAdmin = { id: 99, role: "Admin", name: "Morgan" };
  run(independent, buyerAdmin, {
    type: "policy",
    data: { second: 100, maximum: 110 },
  });
  run(independent, p, { ...config, id: part.id });
  assert.equal(independent.inventory[0].summary.hold, "Over order limit");
  assert.equal(independent.requests.length, 1);
  run(independent, buyerAdmin, {
    type: "policy",
    data: { second: 100, maximum: 120 },
  });
  assert.equal(independent.requests[0].requiredReviews, 2);
  assert.equal(independent.requests.length, 2);
  const mixed = initial("demo");
  const tracks = mixed.inventory.slice(0, 2);
  run(mixed, p, {
    type: "inventory",
    id: tracks[0].id,
    data: { ...tracks[0], tracking: "Lot" },
  });
  run(mixed, w, {
    type: "movement",
    id: tracks[0].id,
    data: {
      kind: "Identify",
      lot: "INITIAL",
      qty: tracks[0].onHand,
      reason: "Initialize",
    },
  });
  const before = tracks.map((x) => x.onHand);
  const draft = {
    type: "document",
    kind: "PO",
    data: {
      supplier: "Test vendor",
      category: "Materials",
      requester: "Dock",
      due: mixed.plan.start,
      lines: tracks.map((x) => ({
        sku: x.id,
        item: x.name,
        qty: 8,
        unit: x.unit,
        price: 2,
      })),
    },
  };
  run(mixed, a, draft);
  for (const [actor, status] of [
    [a, "Pending approval"],
    [b, "Approved"],
    [a, "Issued"],
  ])
    run(mixed, actor, { type: "transition", id: draft.result, status });
  run(mixed, w, {
    type: "receive",
    id: draft.result,
    data: { q0: 2, q1: 5, lot0: "INBOUND" },
  });
  assert.equal(tracks[0].lots[1].source.receipt, mixed.receipts[0].id);
  assert.equal(tracks[0].lots[1].source.po, draft.result);
  assert.deepEqual(
    tracks.map((x) => x.onHand),
    [before[0] + 2, before[1] + 5],
  );
  assert.deepEqual(
    mixed.sync.included.map((l) => l.qty),
    [6, 3],
  );
  assert.deepEqual(mixed.sync.plan.purchasingOrders, [draft.result]);
  run(mixed, p, west);
  run(mixed, p, holdBin);
  run(mixed, w, {
    type: "receive",
    id: draft.result,
    data: { q0: 3, q1: 0, bin0: qa, lot0: "QA-BATCH" },
  });
  assert.equal(tracks[0].balances[qa], 3);
  assert.equal(tracks[0].summary.byBin[main], 3);
  assert.equal(mixed.sync.plan.materials[0].stock, before[0] + 2);
  assert.equal(mixed.sync.included[0].qty, 3);
  console.log(
    "Inventory, automatic requests, mixed receipts and order limits passed",
  );
  const planned = initial("demo"),
    m = planned.inventory[0];
  const forecast = m.summary.qty;
  assert.ok(forecast > 0);
  run(planned, p, { type: "scenario", delay: 2, uplift: 50 });
  assert.equal(m.summary.qty, forecast);
  run(planned, w, { ...issue, id: m.id });
  const balance = m.onHand;
  run(planned, p, { type: "plan", plan: structuredClone(planned.plan) });
  assert.equal(planned.sync.plan.materials[0].stock, balance);
  assert.equal(
    run(planned, p, {
      type: "inventory",
      id: m.id,
      data: { ...m, price: 2, auto: true },
    }).length,
    1,
  );
  assert.equal(
    run(planned, p, { type: "plan", plan: structuredClone(planned.plan) })
      .length,
    0,
  );
  assert.equal(planned.requests.filter((q) => q.automatic).length, 1);
  assert.equal(planned.sync.plan.materials[0].stock, balance);
  const action = db.demand[0];
  const cmd = (u, type, data = {}) => {
    const c = { type, ...data };
    apply(db, u, c);
    reconcile(db);
    return c.result;
  };
  const data = {
    supplier: action.supplier,
    category: "Test",
    requester: "User",
    due: action.date,
    lines: [{ item: action.name, qty: action.proposed, unit: "ea", price: 3 }],
  };
  const request = cmd(r, "document", {
    kind: "PR",
    data,
    demand: demandKey(action),
  });
  const transition = (u, id, status) => cmd(u, "transition", { id, status });
  assert.throws(() => transition(a, request, "Approved"));
  transition(b, request, "Rejected");
  cmd(r, "document", { id: request, kind: "PR", data });
  transition(b, request, "Approved");
  assert.throws(() => cmd(r, "document", { kind: "PO", data }));
  const make = () => cmd(a, "document", { kind: "PO", data, request });
  const id = make();
  assert.throws(() => transition(a, id, "Issued"));
  transition(a, id, "Pending approval");
  assert.throws(() => transition({ ...a, role: "Admin" }, id, "Approved"));
  transition(b, id, "Approved");
  transition(a, id, "Issued");
  assert.equal(db.sync.included.length, 1);
  const snapshot = structuredClone(db.sync);
  reconcile(db);
  assert.deepEqual(db.sync, snapshot);
  assert.throws(() => cmd(a, "receive", { id, data: { q0: 1 } }));
  const bill = cmd(f, "invoice", {
    data: {
      id: "SAMPLE",
      amount: action.proposed * 3,
      po: id,
      due: action.date,
    },
  });
  assert.throws(() => cmd(f, "pay", { id: "SAMPLE" }));
  cmd(w, "receive", { id, data: { q0: 1 } });
  const item = db.inventory.find((x) => x.id === action.id);
  assert.equal(
    item.onHand,
    db.plan.materials.find((x) => x.id === action.id).stock + 1,
  );
  assert.equal(item.summary.incoming, action.proposed - 1);
  assert.equal(db.sync.included[0].qty, action.proposed - 1);
  cmd(w, "receive", { id, data: { q0: action.proposed - 1 } });
  assert.equal(db.sync.included[0].qty, 0);
  assert.equal(item.summary.incoming, 0);
  assert.equal(db.movements.filter((m) => m.reference === id).length, 2);
  const old = structuredClone(db);
  delete old.inventory;
  delete old.movements;
  for (const doc of [...old.requests, ...old.orders])
    for (const line of doc.lines) delete line.sku;
  reconcile(old);
  reconcile(old);
  assert.equal(
    old.inventory.find((x) => x.id === action.id).onHand,
    item.onHand,
  );
  cmd(f, "pay", { id: "SAMPLE" });
  assert.equal(db.invoices[0].status, "Paid");
  const billing = initial("empty");
  const billingAct = (u, type, rest = {}) => {
    const c = { type, ...rest };
    apply(billing, u, c);
    return c.result;
  };
  const po = billingAct(a, "document", {
    kind: "PO",
    data: { ...data, lines: [{ item: "Bolt", unit: "ea", qty: 10, price: 5 }] },
  });
  for (const [u, status] of [
    [a, "Pending approval"],
    [b, "Approved"],
    [a, "Issued"],
  ])
    billingAct(u, "transition", { id: po, status });
  const invoice = (number, amount, extras, edit) =>
    billingAct(f, "invoice", {
      id: edit,
      data: { id: number, amount, extras, po, due: action.date },
    });
  const pay = (number) => billingAct(f, "pay", { id: number });
  invoice("I-1", 40, 8);
  assert.throws(() => pay("I-1"), /Receive/);
  billingAct(w, "receive", { id: po, data: { q0: 8 } });
  invoice("I-2", 10, 0);
  assert.throws(() => pay("I-2"), /Receive/);
  assert.throws(() => invoice("I-3", 1, 0), /every item/);
  assert.throws(() => invoice("I-2", 0, 5), /already recorded/);
  assert.throws(() => invoice("I-3", 0, 0), /above zero/);
  assert.throws(() => invoice("I-3", 0, 1.234), /two decimal/);
  invoice("I-3", 0, 5);
  pay("I-3");
  pay("I-1");
  assert.throws(() => invoice("I-1", 1, 0, "I-1"), /Check the invoice/);
  billingAct(w, "receive", { id: po, data: { q0: 2 } });
  invoice("I-2", 10.01, 0, "I-2");
  assert.throws(() => pay("I-2"), /Receive/);
  invoice("I-2", 10, 0, "I-2");
  pay("I-2");
  assert.ok(billing.invoices.every((i) => i.status === "Paid"));
  console.log("Partial, separate and extra charge invoices passed");
  cmd(p, "scenario", { uplift: 10, delay: 1 });
  const admin = { id: 7, role: "Admin", name: "Taylor" };
  const policy = (second, maximum) =>
    cmd(admin, "policy", { data: { second, maximum } });
  assert.throws(() => policy(-1, null));
  policy(100, 500);
  const create = (price, kind = "PO") =>
    cmd(a, "document", {
      kind,
      data: { ...data, lines: [{ item: "Test", unit: "ea", qty: 1, price }] },
    });
  const high = create(500.01);
  assert.throws(() => transition(a, high, "Pending approval"), /exceeds/);
  const edge = create(500);
  transition(a, edge, "Pending approval");
  transition(b, edge, "Approved");
  assert.equal(db.orders[0].status, "Pending approval");
  assert.throws(() => transition(b, edge, "Approved"), /different reviewer/);
  assert.throws(() => transition(a, edge, "Issued"));
  transition(admin, edge, "Approved");
  policy(null, 499);
  assert.throws(() => transition(a, edge, "Issued"), /exceeds/);
  transition(a, edge, "Draft");
  assert.deepEqual(db.orders[0].reviews, []);
  policy(100, 500);
  const at = create(100, "PR");
  policy(null, null);
  transition(b, at, "Approved");
  assert.equal(db.requests[0].status, "Requested");
  transition(admin, at, "Rejected");
  assert.equal(db.requests[0].status, "Rejected");
  policy(100, 500);
  const low = create(99.99, "PR");
  transition(b, low, "Approved");
  assert.equal(db.requests[0].status, "Approved");
  for (const type of [
    "inventory",
    "bin",
    "warehouse",
    "transfer",
    "traceHold",
    "startCount",
    "saveCount",
    "cancelCount",
    "submitCount",
    "approveCount",
    "rejectCount",
    "movement",
    "policy",
    "settings",
    "scenario",
    "document",
    "transition",
    "pay",
    "plan",
    "decision",
    "contract",
    "vendor",
    "receive",
    "closeShort",
    "reopen",
    "withdraw",
    "undoReceipt",
    "quote",
    "invoice",
    "csv",
  ])
    assert.throws(
      () => cmd({ role: "Viewer" }, type, { id, status: "Issued" }),
      (e) => e.status === 403,
    );
  policy(null, null);
  const recovery = initial("demo");
  const act = (u, type, rest = {}) => {
    const c = { type, ...rest };
    apply(recovery, u, c);
    reconcile(recovery);
    return c.result;
  };
  const move = (u, id, status) => act(u, "transition", { id, status });
  const need = recovery.demand.find((d) => d.proposed > 1);
  const wanted = {
    ...data,
    supplier: need.supplier,
    due: need.date,
    lines: [{ item: need.name, qty: need.proposed, unit: "ea", price: 3 }],
  };
  const ask = act(r, "document", {
    kind: "PR",
    data: wanted,
    demand: demandKey(need),
  });
  move(b, ask, "Approved");
  const orderIt = () =>
    act(a, "document", { kind: "PO", data: wanted, request: ask });
  const dropped = orderIt();
  assert.throws(() => act(a, "reopen", { id: ask }), /cancelled order/);
  move(a, dropped, "Cancelled");
  assert.throws(orderIt, /approved/);
  act(a, "reopen", { id: ask });
  assert.equal(recovery.requests[0].status, "Approved");
  assert.throws(() => act(a, "reopen", { id: ask }), /cancelled order/);
  const short = orderIt();
  move(a, short, "Pending approval");
  move(b, short, "Approved");
  move(a, short, "Issued");
  const close = (u, reason = "Discontinued") =>
    act(u, "closeShort", { id: short, data: { reason } });
  assert.throws(() => close(a), /partly received/);
  act(w, "receive", { id: short, data: { q0: 1 } });
  assert.throws(
    () => close(w),
    (e) => e.status === 403,
  );
  assert.throws(() => close(a, " "));
  const linkedDemand = () => recovery.demand.filter((d) => d.link === ask);
  assert.equal(linkedDemand().length, 1);
  close(a);
  const closed = recovery.orders[0];
  assert.equal(closed.status, "Received");
  assert.equal(closed.lines[0].qty, 1);
  assert.equal(closed.lines[0].ordered, need.proposed);
  assert.equal(closed.closedShort.reason, "Discontinued");
  assert.equal(linkedDemand().length, 0);
  assert.equal(
    recovery.inventory.find((i) => i.id === need.id).summary.incoming,
    0,
  );
  act(f, "invoice", {
    data: { id: "SHORT", amount: 3, po: short, due: need.date },
  });
  act(f, "pay", { id: "SHORT" });
  assert.equal(recovery.invoices[0].status, "Paid");
  assert.throws(() => close(a), /partly received/);
  console.log("Short closing and cancelled order recovery passed");
  const undoing = initial("empty");
  const go = (u, type, rest = {}) => {
    const c = { type, ...rest };
    run(undoing, u, c);
    return c.result;
  };
  for (const [sku, tracking] of [
    ["PLAIN", "Quantity"],
    ["TRACED", "Lot + serial"],
  ])
    go(p, "inventory", {
      data: { ...part, id: sku, name: sku, tracking, onHand: 0, auto: false },
    });
  const goods = {
    ...data,
    supplier: "  supplier ",
    lines: ["PLAIN", "TRACED"].map((sku) => ({
      sku,
      item: sku,
      qty: 2,
      unit: "ea",
      price: 5,
    })),
  };
  const addVendor = (name) =>
    go(a, "vendor", {
      data: {
        name,
        category: "Parts",
        terms: "Net 30",
        email: "",
        contact: "",
        notes: "",
      },
    });
  addVendor("Supplier");
  const buy = go(a, "document", { kind: "PO", data: goods });
  assert.equal(undoing.orders[0].supplier, "Supplier");
  assert.equal(undoing.suppliers.length, 1);
  assert.throws(() => addVendor("SUPPLIER"), /already saved as Supplier/);
  for (const [u, status] of [
    [a, "Pending approval"],
    [b, "Approved"],
    [a, "Issued"],
  ])
    go(u, "transition", { id: buy, status });
  const bills = (number, amount) =>
    go(f, "invoice", {
      data: { id: number, amount, po: buy, due: action.date },
    });
  bills("U-1", 20);
  assert.equal(
    invoiceStatus(undoing, undoing.invoices[0]),
    "Awaiting delivery",
  );
  go(f, "invoice", {
    id: "U-1",
    data: { id: "U-1", amount: 20.01, po: buy, due: action.date },
  });
  assert.equal(invoiceStatus(undoing, undoing.invoices[0]), "On hold");
  go(f, "invoice", {
    id: "U-1",
    data: { id: "U-1", amount: 20, po: buy, due: action.date },
  });
  const deliver = () => {
    go(w, "receive", {
      id: buy,
      data: { q0: 2, q1: 2, lot1: "L1", serials1: "A,B" },
    });
    return undoing.receipts[0].id;
  };
  const undo = (id, u = w) =>
    go(u, "undoReceipt", { id, data: { reason: "Wrong order" } });
  // The server rolls back a refused command. Mirror that for direct calls.
  const refuse = (fn, error) => {
    const before = structuredClone(undoing);
    assert.throws(fn, error);
    for (const k of Object.keys(undoing)) delete undoing[k];
    Object.assign(undoing, before);
  };
  const first = deliver();
  refuse(
    () => undo(first, a),
    (e) => e.status === 403,
  );
  undo(first);
  assert.equal(undoing.orders[0].status, "Issued");
  assert.deepEqual(
    undoing.inventory.map((i) => [i.onHand, i.lots.length, i.summary.incoming]),
    [
      [0, 0, 2],
      [0, 0, 2],
    ],
  );
  refuse(() => undo(first), /already undone/);
  const again = deliver();
  go(w, "movement", {
    id: "TRACED",
    data: { kind: "Issue", qty: 1, reason: "Used" },
  });
  refuse(() => undo(again), /used, moved or adjusted/);
  assert.equal(undoing.inventory[0].onHand, 2);
  const switched = structuredClone(undoing);
  switched.inventory[1].lots = [];
  switched.movements = switched.movements.filter((m) => !m.trace);
  assert.throws(
    () =>
      apply(switched, w, {
        type: "undoReceipt",
        id: again,
        data: { reason: "Tracking came later" },
      }),
    /used, moved or adjusted/,
  );
  go(f, "pay", { id: "U-1" });
  refuse(() => undo(again), /already paid/);
  const wish = (u) =>
    go(u, "document", {
      kind: "PR",
      data: { ...goods, lines: [{ ...goods.lines[0], sku: "" }] },
    });
  const withdraw = (u, id) =>
    go(u, "withdraw", { id, data: { reason: "Not needed" } });
  const mine = wish(r);
  assert.throws(
    () => withdraw({ ...r, id: 99 }, mine),
    (e) => e.status === 403,
  );
  withdraw(r, mine);
  assert.equal(undoing.requests[0].status, "Withdrawn");
  assert.throws(() => withdraw(r, mine), /withdrawn/);
  assert.throws(() => go(b, "transition", { id: mine, status: "Approved" }));
  go(p, "inventory", {
    id: "PLAIN",
    data: { ...undoing.inventory[0], auto: true },
  });
  const automatic = undoing.requests[0];
  assert.ok(automatic.automatic);
  withdraw(a, automatic.id);
  assert.equal(undoing.inventory[0].auto, false);
  assert.equal(undoing.requests[0].id, automatic.id);
  assert.equal(undoing.inventory[0].summary.waiting, undefined);
  console.log("Withdrawn requests, undone receipts and supplier names passed");
  const single = initial("empty");
  const owner = { id: 1, role: "Admin", name: "Sole user" };
  const by = (u, type, rest = {}) => {
    const c = { type, ...rest };
    run(single, u, c);
    return c.result;
  };
  const rules = (rest) =>
    by(owner, "policy", { data: { second: null, maximum: null, ...rest } });
  const plain = {
    ...data,
    lines: [{ item: "Desk", unit: "ea", qty: 1, price: 50 }],
  };
  const own = by(owner, "document", { kind: "PR", data: plain });
  const accept = (id, u = owner) =>
    by(u, "transition", { id, status: "Approved" });
  assert.throws(() => accept(own), /Another person/);
  assert.throws(() => rules({ solo: true, second: 10 }), /second approval/);
  assert.throws(() => rules({ solo: "yes" }), /Choose/);
  rules({ second: 10 });
  const two = by(owner, "document", { kind: "PR", data: plain });
  rules({ solo: true });
  accept(own);
  accept(two);
  assert.ok(single.requests.every((q) => q.status === "Approved"));
  const both = { id: 8, role: "Approver", name: "Approver" };
  single.requests[0].status = "Requested";
  single.requests[0].author = both.id;
  assert.throws(() => accept(two, both), /Another person/);
  accept(two);
  const solo = by(owner, "document", { kind: "PO", data: plain, request: own });
  by(owner, "transition", { id: solo, status: "Pending approval" });
  accept(solo);
  by(owner, "transition", { id: solo, status: "Issued" });
  by(owner, "receive", { id: solo, data: { q0: 1 } });
  by(owner, "invoice", {
    data: { id: "ONE", amount: 50, extras: 4, po: solo, due: action.date },
  });
  by(owner, "pay", { id: "ONE" });
  assert.equal(single.invoices[0].status, "Paid");
  by(owner, "inventory", { data: { ...part, auto: false } });
  by(owner, "movement", {
    id: part.id,
    data: { kind: "Count", qty: 9, reason: "Recount" },
  });
  const approveOwn = () =>
    by(owner, "approveCount", {
      id: single.counts[0].id,
      data: { reason: "Checked" },
    });
  rules({ solo: false });
  assert.throws(approveOwn, /different person/);
  rules({ solo: true });
  approveOwn();
  assert.equal(single.inventory[0].onHand, 9);
  console.log("Single-user approvals passed");
  {
    const shop = initial("empty");
    const boss = { id: 1, name: "Owner", role: "Admin" };
    const does = (type, more = {}) => {
      const c = { type, ...more };
      const message = apply(shop, boss, c);
      reconcile(shop);
      return message;
    };
    const sku = (id) => shop.inventory.find((x) => x.id === id);
    const adds = (id, more = {}) =>
      does("inventory", {
        data: { ...part, id, name: id, onHand: 0, auto: false, ...more },
      });
    const moves = (id, kind, qty, more = {}) =>
      does("movement", {
        id,
        data: { kind, qty, reason: "Test", bin: main, ...more },
      });
    adds("BOLT", { onHand: 9 });
    adds("GLUE", { tracking: "Lot" });
    adds("KIT", { tracking: "Serial" });
    // Lot numbers and build IDs match whatever their case.
    moves("GLUE", "Add", 3, { lot: "L1", expiry: "2099-01-01" });
    assert.throws(
      () => moves("GLUE", "Add", 1, { lot: "l1", expiry: "2099-02-01" }),
      /different expiration/,
    );
    moves("GLUE", "Add", 2, { lot: "l1", expiry: "2099-01-01" });
    assert.deepEqual(
      sku("GLUE").lots.map((l) => l.lot),
      ["L1", "L1"],
    );
    moves("GLUE", "Issue", 1, { job: "JOB-1" });
    moves("KIT", "Add", 1, { serials: "S1", job: "job-1" });
    assert.deepEqual(
      [...lineage(shop, sku("KIT").lots[0].id).components],
      [sku("GLUE").lots[0].id],
    );
    // Lots saved by earlier versions can still differ in case.
    sku("GLUE").lots[1].lot = "l1";
    const hold = (hold) =>
      does("traceHold", {
        id: "GLUE",
        trace: sku("GLUE").lots[0].id,
        hold,
        reason: "Check",
      });
    hold(true);
    assert.ok(sku("GLUE").lots.every((l) => l.hold));
    moves("GLUE", "Add", 1, { lot: "L1", expiry: "2099-01-01" });
    assert.ok(sku("GLUE").lots[2].hold);
    hold(false);
    // Hold bins stop issues for quantity-only stock too.
    does("bin", { data: { site: "MAIN", code: "HOLD", available: false } });
    does("transfer", {
      id: "BOLT",
      data: { from: main, to: "MAIN/HOLD", qty: 4, reason: "Inspect" },
    });
    assert.throws(
      () => moves("BOLT", "Issue", 1, { bin: "MAIN/HOLD" }),
      /hold bin/,
    );
    moves("BOLT", "Issue", 1);
    // A clean count needs no note. A difference does.
    const audits = (change) => {
      does("startCount", { data: { kind: "Physical audit" } });
      const count = shop.counts[0];
      const values = count.lines.map((l) => l.expected);
      values[0] += change;
      return [count, { id: count.id, data: { values, reason: "" } }];
    };
    const [clean, exact] = audits(0);
    assert.match(does("submitCount", exact), /Matched · 0 variances/);
    assert.equal(clean.status, "Matched");
    const [off, differs] = audits(-1);
    assert.throws(() => does("submitCount", differs), /Give a reason/);
    does("cancelCount", { id: off.id, data: { reason: "Test" } });
    // Remove mistakes, but keep anything with history.
    adds("TYPO", { onHand: 5 });
    does("startCount", { data: { kind: "Cycle count", sku: "BOLT" } });
    assert.throws(
      () => does("removeItem", { id: "TYPO" }),
      /open stock counts/,
    );
    does("cancelCount", { id: shop.counts[0].id, data: { reason: "Test" } });
    does("removeItem", { id: "TYPO" });
    assert.equal(sku("TYPO"), undefined);
    assert.ok(!shop.movements.some((m) => m.sku === "TYPO"));
    adds("TYPO");
    for (const id of ["BOLT", "GLUE"])
      assert.throws(() => does("removeItem", { id }), /stays in the history/);
    assert.throws(() => does("removeItem", { id: "NONE" }), /Choose/);
    assert.throws(
      () => apply(shop, w, { type: "removeItem", id: "TYPO" }),
      /role/,
    );
    // The demo plan can be taken out again.
    assert.throws(() => does("clearPlan"), /no production plan/);
    does("plan", { plan: structuredClone(initial("demo").plan) });
    const wanted = shop.demand[0];
    assert.throws(
      () => does("removeItem", { id: wanted.id }),
      /Remove the plan/,
    );
    does("document", {
      kind: "PR",
      demand: demandKey(wanted),
      data: {
        supplier: wanted.supplier,
        category: "Materials",
        requester: "Owner",
        due: wanted.date,
        lines: [
          {
            sku: wanted.id,
            item: wanted.id,
            qty: wanted.proposed,
            unit: "ea",
            price: 1,
          },
        ],
      },
    });
    assert.throws(() => apply(shop, a, { type: "clearPlan" }), /role/);
    does("clearPlan");
    assert.equal(shop.plan ?? shop.sync, undefined);
    assert.deepEqual(shop.demand, []);
    assert.equal(shop.requests.length, 1);
    assert.throws(
      () => does("removeItem", { id: wanted.id }),
      /stays in the history/,
    );
    for (const m of initial("demo").plan.materials)
      if (m.id !== wanted.id) does("removeItem", { id: m.id });
    assert.equal(shop.inventory.length, 5);
    console.log("Tracking case, hold bins, clean counts and removal passed");
  }
  console.log(
    "Role, approval, receipt, payment and reconciliation checks passed",
  );
  const place = mkdtempSync(join(tmpdir(), "pm-backup-"));
  try {
    const source = join(place, "live.sqlite");
    const live = new DatabaseSync(source);
    live.exec(
      "CREATE TABLE sessions(token TEXT); INSERT INTO sessions VALUES('x'); CREATE TABLE note(n INTEGER); INSERT INTO note VALUES(1)",
    );
    const folder = join(place, "backups");
    const files = () => readdirSync(folder).sort();
    const count = (file, table) => {
      const copy = new DatabaseSync(file, { readOnly: true });
      const { n } = copy.prepare("SELECT COUNT(*) AS n FROM " + table).get();
      copy.close();
      return n;
    };
    const first = dailyBackup(source, "2026-01-01");
    assert.equal(count(first.file, "note"), 1);
    assert.equal(count(first.file, "sessions"), 0);
    assert.equal(count(source, "sessions"), 1);
    live.exec("INSERT INTO note VALUES(2)");
    dailyBackup(source, "2026-01-01");
    assert.equal(count(first.file, "note"), 1);
    const past = new Date(Date.now() - 2 * 3600000);
    utimesSync(first.file, past, past);
    dailyBackup(source, "2026-01-01");
    assert.equal(count(first.file, "note"), 2);
    // Only this database's dated copies are cleared out.
    const others = ["live.sqlite.123.sqlite", "other.sqlite.2020-01-01.sqlite"];
    for (const name of others) writeFileSync(join(folder, name), "");
    for (let d = 2; d <= 16; d++)
      dailyBackup(source, "2026-01-" + String(d).padStart(2, "0"));
    const dated = files().filter((f) => !others.includes(f));
    assert.equal(dated.length, 14);
    assert.equal(dated[0], "live.sqlite.2026-01-03.sqlite");
    assert.ok(others.every((f) => files().includes(f)));
    assert.equal(dailyBackup(":memory:"), null);
    // Databases with the same name can share a chosen folder.
    const twin = join(place, "twin", "live.sqlite");
    mkdirSync(join(place, "twin"));
    live.prepare("VACUUM INTO ?").run(twin);
    process.env.PURCHASING_BACKUPS = join(place, "shared");
    try {
      const copies = [source, twin].map((f) => dailyBackup(f, "2026-01-01"));
      assert.ok(copies.every((c) => c.fresh));
      assert.notEqual(copies[0].file, copies[1].file);
      assert.equal(dailyBackup(source, "2026-01-01").fresh, false);
    } finally {
      delete process.env.PURCHASING_BACKUPS;
    }
    live.close();
    writeFileSync(source, "not a database, just text that is long enough");
    assert.throws(() => dailyBackup(source, "2026-02-01"));
    assert.equal(files().length, 16);
  } finally {
    rmSync(place, { recursive: true, force: true });
  }
  console.log("Daily backups, refresh and clean-up passed");
} else {
  const { api } = await import("./api.mjs");
  let cookie = "";
  async function call(path, v) {
    const req = Readable.from(v ? [Buffer.from(JSON.stringify(v))] : []);
    req.headers = {
      cookie,
      origin: "http://127.0.0.1:4320",
      host: "127.0.0.1:4320",
      "content-type": "application/json",
    };
    req.method = v ? "POST" : "GET";
    let code, body;
    const res = {
      setHeader(k, value) {
        if (k === "Set-Cookie") cookie = value.split(";")[0];
      },
      writeHead(n) {
        code = n;
      },
      end(s) {
        body = JSON.parse(s);
      },
    };
    await api(req, res, "/api/" + path);
    assert.equal(code, 200, body.error);
    return body;
  }
  const auth = { login: "admin", password: process.env.PASS };
  if (process.argv[2] === "create") {
    const st = await call("setup", { ...auth, mode: "empty", name: "Admin" });
    await call("change", {
      type: "vendor",
      data: {
        name: "Persistent Vendor",
        terms: "Net 30",
        category: "IT",
        email: "",
        contact: "",
        notes: "",
      },
      revision: st.revision,
      uid: st.user.id,
    });
    let revision = 2;
    for (const command of [
      { type: "warehouse", data: { code: "WEST", name: "West" } },
      {
        type: "inventory",
        data: {
          id: "BOX",
          name: "Box",
          unit: "ea",
          supplier: "Persistent Vendor",
          onHand: 10,
          point: 2,
          safety: 1,
          target: 12,
          lead: 1,
          multiple: 1,
          price: 2,
          auto: false,
        },
      },
      {
        type: "transfer",
        id: "BOX",
        data: {
          from: "MAIN/GENERAL",
          to: "WEST/GENERAL",
          qty: 6,
          reason: "Restock",
        },
      },
      {
        type: "movement",
        id: "BOX",
        data: {
          kind: "Count",
          bin: "WEST/GENERAL",
          qty: 5,
          reason: "Missing box",
        },
      },
    ])
      await call("change", {
        ...command,
        revision: revision++,
        uid: st.user.id,
      });
  } else {
    const st = await call("login", auth);
    assert.equal(st.db.suppliers[0].name, "Persistent Vendor");
    assert.equal(st.revision, 6);
    assert.equal(st.db.history.length, 6);
    assert.equal(st.db.counts[0].status, "Pending approval");
    assert.equal(st.db.counts[0].lines[0].cents, -200);
    assert.deepEqual(st.db.inventory[0].balances, {
      "MAIN/GENERAL": 4,
      "WEST/GENERAL": 6,
    });
    assert.equal(st.db.movements[0].reference, st.db.movements[1].reference);
    console.log("Accounts, records and activity survived a database restart");
  }
}
