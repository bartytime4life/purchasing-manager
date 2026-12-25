// Publishes this module's records for the other apps, as
// described in docs/alignment/outbox.md. Nothing is read back from the folder:
// what has been published is remembered in the database, in the same transaction
// as the change itself, so a crash can delay a file but never lose or repeat one.
import { hash } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { tracked } from "./trace.mjs";

const spec = (name) =>
  JSON.parse(
    readFileSync(
      new URL("./docs/alignment/" + name + ".json", import.meta.url),
      "utf8",
    ),
  );
const { version } = spec("records");
const statuses = spec("statuses").maps_from_today.purchasing;
const ids = spec("ids");
const idPattern = RegExp(ids.pattern);
const skuPattern = RegExp(ids.other_formats.item.pattern);
const types = [
  "vendor",
  "item",
  "stock_balance",
  "requisition",
  "purchase_order",
  "receipt",
];

const plain = (s) =>
  String(s ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const finder = (suppliers) => {
  const exact = new Map(),
    loose = new Map();
  for (const s of suppliers) {
    exact.set(s.name, s);
    if (!loose.has(plain(s.name))) loose.set(plain(s.name), s);
  }
  return (name) => exact.get(name) ?? loose.get(plain(name));
};

// Give every supplier a permanent VEN- number, and add a supplier that so far
// exists only as a name on an order or an inventory item. Returns whether
// anything changed.
export function numberSuppliers(db) {
  let changed = false;
  const names = new Set(
    [...db.orders, ...(db.inventory || [])].map((x) => x.supplier),
  );
  const find = finder(db.suppliers);
  const added = new Set();
  for (const name of names)
    if (plain(name) && !find(name) && !added.has(plain(name))) {
      added.add(plain(name));
      db.suppliers.push({
        name,
        category: "General",
        terms: "Net 30",
        email: "",
      });
    }
  const used = new Set();
  const valid = /^VEN-\d{4,9}$/;
  for (const s of db.suppliers) {
    if (!valid.test(s.id) || used.has(s.id)) delete s.id;
    else used.add(s.id);
  }
  // Counts up only, so a number is never given out twice.
  let last = Math.max(
    db.vendorSeq || 0,
    ...[...used].map((id) => +id.slice(4)),
  );
  for (const s of db.suppliers)
    if (!s.id) {
      s.id = "VEN-" + String(++last).padStart(4, "0");
      changed = true;
    }
  if (db.vendorSeq !== last) {
    db.vendorSeq = last;
    changed = true;
  }
  return changed;
}

const person = (id) => (id == null ? null : id === 0 ? "system" : "u-" + id);

// "Net 30" and "2/10 net 30" are 30 days. Wording without a number of days is
// sent as null, beside the original text.
export function termsDays(terms) {
  const net =
    /\bnet\s*(\d{1,3})\b/i.exec(terms) ??
    /^\s*(\d{1,3})(?:\s*days?\b.*|\s*)$/i.exec(terms);
  if (net) return +net[1];
  return /\b(on|upon) (receipt|delivery)\b|\bcod\b|\bprepaid\b/i.test(terms)
    ? 0
    : null;
}

// Converts the workspace to the shared records. A record the shared rules
// cannot express is left out and listed in `held` with the reason.
export function records(db) {
  const out = [],
    held = [];
  const { currency } = db;
  const fail = (reason) => {
    throw Error(reason);
  };
  const whole = (n) =>
    Number.isSafeInteger(n) ? n : fail("quantity " + n + " is not whole");
  const cents = (n) =>
    Number.isFinite(n) && +n.toFixed(2) === n
      ? Math.round(n * 100)
      : fail("amount " + n + " is not in whole cents");
  const sku = (id) =>
    skuPattern.test(id) ? id : fail("item ID " + id + " does not fit");
  const status = (s) => statuses[s] ?? fail("status " + s + " is not shared");
  const vendor = finder(db.suppliers);
  function add(type, id, build) {
    try {
      if (["requisition", "purchase_order", "receipt"].includes(type))
        if (!idPattern.test(id)) fail("its number does not fit PO-0000");
      if (type === "item") sku(id);
      out.push({ type, id, record: { id, ...build() } });
    } catch (e) {
      held.push({ type, id, reason: e.message });
    }
  }
  const lines = (o, more = () => ({})) =>
    o.lines.map((l, i) => ({
      line: i + 1,
      item: l.sku ? sku(l.sku) : null,
      // Closing short lowers qty and keeps the approved quantity in ordered.
      qty: whole(l.ordered ?? l.qty),
      price: cents(l.price),
      currency,
      mr: l.mr ?? null,
      // Operations reads this mark in its check R01. Present only when set.
      ...(l.nonProduction && !l.mr ? { not_for_production: true } : {}),
      description: l.item,
      unit: l.unit,
      ...more(l),
    }));

  for (const s of db.suppliers)
    add("vendor", s.id, () => ({
      status: "active",
      name: s.name,
      terms_days: termsDays(s.terms ?? ""),
      terms: s.terms ?? "",
    }));
  // Counts that wait for approval. Their differences are not in stock yet.
  const counting = (db.counts || []).filter(
    (a) => a.status === "Pending approval",
  );
  // Workflow lists these for the approver. Present only while one waits.
  const waiting = (sku) => {
    const ids = counting
      .filter((a) => a.lines.some((l) => l.sku === sku && l.delta))
      .map((a) => a.id);
    return ids.length ? { counts_to_approve: ids } : {};
  };
  const approvers = (o) =>
    (o.reviews || [])
      .filter((r) => r.decision === "Approved")
      .map((r) => person(r.id));
  const bins = new Map(
    (db.warehouses || []).flatMap((w) =>
      w.bins.map((b) => [w.code + "/" + b.code, b.available]),
    ),
  );
  for (const x of db.inventory || []) {
    add("item", x.id, () => ({
      status: "active",
      name: x.name,
      base_unit: x.unit,
      // quantity, lot, serial or lot_serial
      tracking: (x.tracking || "Quantity").toLowerCase().replace(" + ", "_"),
      default_vendor: vendor(x.supplier || "")?.id ?? null,
      standard_cost: cents(x.price),
      currency,
      ...waiting(x.id),
    }));
    const usable = new Map();
    for (const l of x.lots || [])
      if (["Available", "Expiring"].includes(l.status))
        for (const [path, n] of Object.entries(l.bins))
          usable.set(path, (usable.get(path) || 0) + n);
    for (const [path, n] of Object.entries(x.balances || {})) {
      const [warehouse, bin] = path.split("/");
      add("stock_balance", x.id + "@" + path, () => ({
        status: "active",
        item: sku(x.id),
        warehouse,
        bin,
        qty: whole(n),
        // Free to use: not in a hold bin, and not an expired or held lot.
        available: !bins.get(path) ? 0 : tracked(x) ? usable.get(path) || 0 : n,
      }));
    }
  }
  for (const r of db.requests)
    add("requisition", r.id, () => ({
      status: status(r.status),
      requester: person(r.author),
      requester_name: r.requester,
      // Present only while a request that needs two reviews waits for one.
      ...(r.status === "Requested" && r.requiredReviews > 1
        ? { approvers: approvers(r), approvals_required: r.requiredReviews }
        : {}),
      lines: lines(r),
    }));
  for (const o of db.orders)
    add("purchase_order", o.id, () => ({
      // The shared list has no word for approved but not yet issued. Nothing
      // may be received or paid until it is issued, so it stays pending.
      status: o.closedShort
        ? "closed_short"
        : o.status === "Approved"
          ? "pending_approval"
          : status(o.status),
      vendor: vendor(o.supplier)?.id ?? fail("its supplier is missing"),
      requisition: o.request ?? null,
      author: person(o.author),
      approvers: approvers(o),
      // How far the review is, because pending_approval also covers an approved
      // order. Present only until it is issued.
      ...(["Pending approval", "Approved"].includes(o.status)
        ? {
            approvals_required: o.requiredReviews ?? 1,
            approved: o.status === "Approved",
          }
        : {}),
      due_date: o.due,
      lines: lines(o, (l) => ({ received_qty: whole(l.received) })),
    }));
  for (const r of db.receipts)
    add("receipt", r.id, () => ({
      status: r.undone ? "reversed" : "posted",
      purchase_order: r.po,
      ...(r.arrival ? { arrival: r.arrival } : {}),
      received_date: r.date,
      received_by: person(r.by),
      lines: (r.lines ?? fail("it was recorded without line details"))
        .map((l, i) => ({
          po_line: i + 1,
          item: l.sku ? sku(l.sku) : null,
          qty: whole(l.qty),
          bin: l.bin ?? null,
        }))
        .filter((l) => l.qty),
    }));
  return { out, held };
}

const fileName = (type, seq) =>
  `purchasing.${type}.${String(seq).padStart(6, "0")}.jsonl`;

export function createOutbox(sql, dir, site) {
  sql.exec(`CREATE TABLE IF NOT EXISTS outbox_record(type TEXT,id TEXT,rev INTEGER NOT NULL,hash TEXT NOT NULL,seq INTEGER NOT NULL,PRIMARY KEY(type,id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS outbox_file(type TEXT,seq INTEGER,site TEXT NOT NULL,bytes INTEGER NOT NULL,sha256 TEXT NOT NULL,records INTEGER NOT NULL,at TEXT NOT NULL,written INTEGER NOT NULL DEFAULT 0,body TEXT NOT NULL,PRIMARY KEY(type,seq)) WITHOUT ROWID;`);
  const all = (s, ...p) => sql.prepare(s).all(...p),
    get = (s, ...p) => sql.prepare(s).get(...p),
    run = (s, ...p) => sql.prepare(s).run(...p);

  // Runs inside the transaction that saves the workspace. Adds one batch per
  // record type for the records that differ from what was last published.
  function stage(db, user) {
    if (db.currency !== site.currency)
      throw Error(
        `This workspace uses ${db.currency} but site.json says ${site.currency}, so nothing is shared.`,
      );
    const other = get("SELECT site FROM outbox_file WHERE site<>?", site.site);
    if (other)
      throw Error(
        `These records were already shared as site ${other.site}, and site.json now says ${site.site}. Change it back to keep sharing.`,
      );
    const { out, held } = records(db);
    const at = new Date().toISOString().slice(0, 19) + "Z",
      by = person(user.id);
    const known = new Map(
      all("SELECT * FROM outbox_record").map((r) => [r.type + " " + r.id, r]),
    );
    // An item that was removed, and its stock, end as inactive.
    const present = new Set([...out, ...held].map((r) => r.type + " " + r.id));
    for (const [key, k] of known)
      if (!present.has(key) && ["item", "stock_balance"].includes(k.type)) {
        const last = get(
          "SELECT body FROM outbox_file WHERE type=? AND seq=?",
          k.type,
          k.seq,
        )
          .body.trimEnd()
          .split("\n")
          .map((line) => JSON.parse(line))
          .find((line) => line.id === k.id).record;
        delete last.updated_at;
        delete last.updated_by;
        last.status = "inactive";
        if (k.type === "stock_balance") last.qty = last.available = 0;
        out.push({ type: k.type, id: k.id, record: last });
      }
    for (const type of types) {
      const { seq } = get(
        "SELECT coalesce(max(seq),0)+1 AS seq FROM outbox_file WHERE type=?",
        type,
      );
      let body = "",
        count = 0;
      for (const { id, record } of out.filter((r) => r.type === type)) {
        const digest = hash("sha256", JSON.stringify(record));
        const prior = known.get(type + " " + id);
        if (prior?.hash === digest) continue;
        const rev = (prior?.rev || 0) + 1;
        body +=
          JSON.stringify({
            spec: version,
            site: site.site,
            module: "purchasing",
            type,
            id,
            rev,
            at,
            by,
            record: { ...record, updated_at: at, updated_by: by },
          }) + "\n";
        count++;
        run(
          "INSERT OR REPLACE INTO outbox_record VALUES(?,?,?,?,?)",
          type,
          id,
          rev,
          digest,
          seq,
        );
      }
      if (count)
        run(
          "INSERT INTO outbox_file(type,seq,site,bytes,sha256,records,at,body) VALUES(?,?,?,?,?,?,?,?)",
          type,
          seq,
          site.site,
          Buffer.byteLength(body),
          hash("sha256", body),
          count,
          at,
          body,
        );
    }
    return held;
  }

  function put(name, text) {
    const partial = join(dir, name + ".partial");
    const fd = openSync(partial, "w");
    try {
      const bytes = Buffer.from(text);
      for (let n = 0; n < bytes.length; ) n += writeSync(fd, bytes, n);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(partial, join(dir, name));
  }

  // Writes every batch that is not in the folder yet, then the manifest. With
  // `full`, also restores missing files and looks for files it did not write.
  function flush(full = false) {
    const waiting = all(
      "SELECT type,seq,sha256,body FROM outbox_file WHERE written=0 ORDER BY seq",
    );
    if (!waiting.length && !full) return;
    mkdirSync(dir, { recursive: true });
    const stranger = (name) => {
      throw Error(
        `${join(dir, name)} was not written from this database, which may have been restored from an older backup. Nothing was overwritten. See "Shared files in detail" in Help.`,
      );
    };
    if (full) {
      const found = new Set(
        readdirSync(dir).filter((f) => f.endsWith(".jsonl")),
      );
      const expected = all("SELECT type,seq,written FROM outbox_file");
      const names = new Set(expected.map((f) => fileName(f.type, f.seq)));
      for (const name of found) if (!names.has(name)) stranger(name);
      for (const f of expected)
        if (f.written && !found.has(fileName(f.type, f.seq)))
          waiting.push(
            get(
              "SELECT type,seq,sha256,body FROM outbox_file WHERE type=? AND seq=?",
              f.type,
              f.seq,
            ),
          );
    }
    for (const f of waiting) {
      const name = fileName(f.type, f.seq),
        file = join(dir, name);
      if (!existsSync(file)) put(name, f.body);
      else if (hash("sha256", readFileSync(file)) !== f.sha256) stranger(name);
      run(
        "UPDATE outbox_file SET written=1 WHERE type=? AND seq=?",
        f.type,
        f.seq,
      );
    }
    const manifest =
      JSON.stringify({
        spec: version,
        site: site.site,
        module: "purchasing",
        files: all(
          "SELECT type,seq,bytes,sha256,records FROM outbox_file WHERE written=1 ORDER BY type,seq",
        ).map((f) => ({
          name: fileName(f.type, f.seq),
          bytes: f.bytes,
          sha256: f.sha256,
          records: f.records,
        })),
      }) + "\n";
    const file = join(dir, "manifest.json");
    if (!existsSync(file) || readFileSync(file, "utf8") !== manifest)
      put("manifest.json", manifest);
  }
  const summary = () =>
    get("SELECT count(*) AS files,max(at) AS time FROM outbox_file");
  return { stage, flush, summary };
}
