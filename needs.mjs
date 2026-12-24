// Reads the material requirements the Production Demand Desk shares, as described
// in docs/alignment/outbox.md, and works out what still has to be requested.
// Nothing here writes to the desk's folder. A file that breaks a rule is refused,
// and the last requirements that could be trusted are kept.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { committed } from "./model.mjs";
import { apply, check, requireRole } from "./workflow.mjs";

const spec = (name) =>
  JSON.parse(
    readFileSync(
      new URL("./docs/alignment/" + name + ".json", import.meta.url),
      "utf8",
    ),
  );
const { common, records: required } = spec("records");
const statuses = spec("statuses").records.material_requirement;
const skuPattern = RegExp(spec("ids").other_formats.item.pattern);
export const whole = (n) => Number.isSafeInteger(n) && n >= 0;
export const object = (v) => !!v && typeof v === "object" && !Array.isArray(v);
export const date = (v) =>
  /^\d{4}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
class Refused extends Error {}
export const need = (ok, reason) => {
  if (!ok) throw new Refused(reason);
};
const reason = (e) =>
  e instanceof Refused ? e.message : "it could not be read";

function valid(r) {
  need(
    [...common, ...required.material_requirement].every((f) =>
      Object.hasOwn(r, f),
    ),
    "a required field is missing",
  );
  need(statuses.includes(r.status), "its status is not one of the shared ones");
  need(
    typeof r.item === "string" && skuPattern.test(r.item),
    "its item ID is not valid",
  );
  need(whole(r.qty), "its quantity is not a whole number");
  need(date(r.need_date) && date(r.release_date), "a date is not valid");
  need(
    Array.isArray(r.sources) && r.sources.every((s) => typeof s === "string"),
    "its sources are not valid",
  );
  need(
    Number.isFinite(Date.parse(r.updated_at)),
    "the time of its last change is not valid",
  );
}

const requirement = {
  module: "desk",
  type: "material_requirement",
  id: /^MR-\d{4,9}$/,
  valid,
};

const signals = spec("statuses").records.demand_signal;
const words = (v) =>
  (v ?? null) === null || (typeof v === "string" && v.length <= 500);
function validSignal(r) {
  need(
    [...common, ...required.demand_signal].every((f) => Object.hasOwn(r, f)),
    "a required field is missing",
  );
  need(signals.includes(r.status), "its status is not one of the shared ones");
  need(
    typeof r.kind === "string" && words(r.item) && whole(r.qty),
    "its kind, item or quantity is not valid",
  );
  need(date(r.due_date), "its date is not valid");
  need(
    words(r.order_reference) && words(r.description),
    "its order or description is not valid",
  );
}
const signal = {
  module: "desk",
  type: "demand_signal",
  id: /^DS-\d{4,9}$/,
  valid: validSignal,
};

// The sales and forecasts behind each requirement. The customer, price and
// address in those files are not needed for purchasing, so they stay there.
export function reasons(requirements, demand) {
  const byId = new Map(demand.map((d) => [d.id, d]));
  return Object.fromEntries(
    requirements.map((r) => [
      r.id,
      r.sources
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((d) => ({
          id: d.id,
          forecast: d.kind === "forecast",
          order: d.order_reference ?? null,
          item: d.description || d.item,
          qty: d.qty,
          due: d.due_date,
        })),
    ]),
  );
}

// Returns a function that gives the newest version of every record of one kind, or
// null when nothing has been shared. It throws the reason when a file is refused.
export function reader(dir, site, kind = requirement) {
  const { module, type } = kind;
  const fileName = RegExp(
    "^" + module + "\\.([a-z]+(?:_[a-z]+)*)\\.(\\d{6})\\.jsonl$",
  );
  let seen = new Map();
  function manifest() {
    let text;
    try {
      text = readFileSync(join(dir, "manifest.json"), "utf8");
    } catch (e) {
      if (e.code === "ENOENT") return null;
      throw Error("manifest.json could not be read.");
    }
    try {
      const data = JSON.parse(text);
      need(object(data) && Array.isArray(data.files), "it is not a file list");
      need(data.module === module, "it belongs to another module");
      need(data.site === site.site, "it belongs to another site");
      // A later 0.2.x only adds. Anything else could mean something different.
      need(/^0\.2\.\d+$/.test(data.spec), "its format is not supported");
      return data.files
        .map((f) => {
          const [, name, seq] = fileName.exec(f?.name) ?? [];
          need(
            name && whole(f.bytes) && typeof f.sha256 === "string",
            "an entry is not valid",
          );
          return { ...f, type: name, seq: +seq };
        })
        .filter((f) => f.type === type)
        .sort((a, b) => a.seq - b.seq);
    } catch (e) {
      throw Error("manifest.json was refused: " + reason(e) + ".");
    }
  }
  function rows({ name, bytes, sha256, records }) {
    const file = join(dir, name);
    const stat = statSync(file, { throwIfNoEntry: false });
    need(stat, "it is missing");
    // A corrected manifest can change the expected size or count while
    // the batch itself stays untouched. Revalidate either kind of change.
    const mark = JSON.stringify([
      sha256, bytes, records, stat.size, stat.mtimeMs, stat.ctimeMs,
    ]);
    if (seen.get(name)?.mark === mark) return seen.get(name).list;
    const body = readFileSync(file);
    need(
      body.length === bytes &&
        createHash("sha256").update(body).digest("hex") === sha256,
      "its contents changed after it was written",
    );
    const list = body
      .toString("utf8")
      .replace(/\n$/, "")
      .split("\n")
      .map((text) => {
        const line = JSON.parse(text);
        need(object(line), "a line is not a record");
        const { id, rev, record } = line;
        need(
          line.site === site.site && line.module === module,
          "a line belongs somewhere else",
        );
        need(
          line.type === type &&
            kind.id.test(id) &&
            whole(rev) &&
            object(record) &&
            record.id === id,
          "a line has no valid number",
        );
        try {
          kind.valid(record);
        } catch (e) {
          throw new Refused(id + ": " + reason(e));
        }
        return { id, rev, record };
      });
    need(list.length === records, "it holds a different number of records");
    seen.set(name, { mark, list });
    return list;
  }
  return () => {
    const files = manifest();
    if (!files) return null;
    const found = new Map();
    files.forEach((f, i) => {
      try {
        need(f.seq === i + 1, "an earlier file is missing");
        for (const row of rows(f))
          if (!(found.get(row.id)?.rev >= row.rev)) found.set(row.id, row);
      } catch (e) {
        throw Error(f.name + " was refused: " + reason(e) + ".");
      }
    });
    const names = new Set(files.map((f) => f.name));
    seen = new Map([...seen].filter(([name]) => names.has(name)));
    return [...found.values()].map((r) => r.record);
  };
}

// What is still open for each requirement. The desk already subtracts stock and
// issued orders when it plans with this app's figures (stock_from), but it cannot
// see requests and unissued orders, so those are subtracted here.
export function outstanding(db, requirements) {
  const wanted = requirements
    .filter((r) => r.status === "open" && r.qty)
    .sort(
      (a, b) =>
        a.need_date.localeCompare(b.need_date) || a.id.localeCompare(b.id),
    );
  const byId = new Map(wanted.map((r) => [r.id, r]));
  const rows = new Map(
    wanted.map((r) => [r.id, { requested: 0, ordered: 0, documents: [] }]),
  );
  // Quantities on their way through approval that no open requirement claims,
  // such as automatic replenishment or a need that has moved to another week.
  const spare = [];
  const free = (sku, qty, due = "") => spare.push({ sku, qty, due });
  // When the desk last changed anything for an item, so what it has counted.
  const planned = new Map();
  for (const r of requirements)
    if (r.stock_from === "purchasing")
      planned.set(
        r.item,
        Math.max(planned.get(r.item) || 0, Date.parse(r.updated_at)),
      );
  const pending = [
    ...db.requests.filter((r) =>
      ["Requested", "Approved", "Sourcing"].includes(r.status),
    ),
    ...db.orders.filter((o) =>
      ["Draft", "Pending approval", "Approved"].includes(o.status),
    ),
  ];
  const claim = (line) =>
    byId.get(line.mr)?.item === line.sku ? rows.get(line.mr) : null;
  const list = (row, id) => {
    if (!row.documents.includes(id)) row.documents.push(id);
  };
  for (const o of pending)
    for (const l of o.lines.filter((l) => l.sku)) {
      const row = claim(l);
      if (!row) {
        free(l.sku, l.qty);
        continue;
      }
      const used = Math.min(l.qty, byId.get(l.mr).qty - row.requested);
      row.requested += used;
      list(row, o.id);
      if (l.qty > used) free(l.sku, l.qty - used);
    }
  for (const o of db.orders.filter(committed))
    for (const l of o.lines.filter((l) => l.sku)) {
      const row = claim(l);
      const qty = o.closedShort ? l.received : l.qty;
      const issued = Date.parse(o.issuedAt);
      if (!row) {
        // Issued since the desk last planned, so it will count this next time.
        if (issued >= planned.get(l.sku)) free(l.sku, qty, o.due);
        continue;
      }
      list(row, o.id);
      const need = byId.get(l.mr);
      // Counted by the desk only once it has planned again after the issue.
      if (
        need.stock_from !== "purchasing" ||
        !(Date.parse(need.updated_at) > issued)
      )
        row.ordered += qty;
    }
  return wanted.map((r) => {
    const row = rows.get(r.id);
    let left = Math.max(0, r.qty - row.requested - row.ordered);
    for (const s of spare)
      if (s.sku === r.item && s.due <= r.need_date) {
        const used = Math.min(left, s.qty);
        s.qty -= used;
        row.requested += used;
        left -= used;
      }
    const x = db.inventory.find((x) => x.id === r.item);
    return {
      id: r.id,
      item: r.item,
      need: r.need_date,
      release: r.release_date,
      qty: r.qty,
      ...row,
      left,
      // Suppliers sell some items in fixed multiples.
      suggest: x ? Math.ceil(left / x.multiple) * x.multiple : left,
      stocked: !!x,
      // The desk planned without this app's stock, so it may ask for too much.
      unaware: !!x && r.stock_from !== "purchasing",
    };
  });
}

// Creates requests for the chosen requirements, one for each supplier and date.
export function requestNeeds(db, user, command, requirements) {
  requireRole(user, "Buyer", "Requester");
  const { ids } = command;
  check(Array.isArray(ids) && ids.length && ids.length <= 250);
  const open = outstanding(db, requirements).filter((r) => ids.includes(r.id));
  check(
    open.length === new Set(ids).size && open.every((r) => r.left),
    "What production needs has changed. Review the list and try again.",
    409,
  );
  const groups = new Map();
  for (const r of open) {
    const x = db.inventory.find((x) => x.id === r.item);
    check(x, "Add " + r.item + " to Inventory first.");
    const key = JSON.stringify([x.supplier || "", r.need]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ r, x });
  }
  command.steps = [];
  const made = [];
  for (const [key, list] of groups) {
    const [supplier, due] = JSON.parse(key);
    const c = {
      type: "document",
      kind: "PR",
      data: {
        supplier,
        due,
        category: "Materials",
        requester: user.name,
        notes:
          "Production Demand Desk · " + list.map(({ r }) => r.id).join(", "),
        lines: list.map(({ r, x }) => ({
          sku: x.id,
          item: x.name,
          unit: x.unit,
          qty: r.suggest,
          price: x.price,
          mr: r.id,
        })),
      },
    };
    command.steps.push(apply(db, user, c));
    made.push(c.result);
  }
  if (made.length === 1) command.result = made[0];
  return made.join(", ") + " · Requested for production";
}

// Production is planned in one place. Once the Production Demand Desk shares its needs, the
// planner inside this app takes no new plan. One that is already loaded works until removed.
export function checkPlanner(command, feed) {
  check(
    !["plan", "csv"].includes(command.type) || !feed?.shared(),
    "Production is planned in the Production Demand Desk now. Change the plan there.",
    409,
  );
}

// Keeps the latest records in memory and says when they change.
export function watch(read, name) {
  let records = null,
    error = null,
    version = 0;
  function refresh() {
    const before = JSON.stringify([records, error]);
    try {
      records = read();
      error = null;
    } catch (e) {
      if (error !== e.message) console.error(name + " files", e.message);
      error = e.message;
    }
    if (JSON.stringify([records, error]) !== before) version++;
  }
  refresh();
  return {
    refresh,
    version: () => version,
    records: () => records ?? [],
    error: () => error,
    shared: () => !!(records || error),
  };
}
export function watchNeeds(dir, site) {
  const feed = watch(reader(dir, site), "Production Demand Desk");
  const demand = watch(reader(dir, site, signal), "Demand Desk sales");
  return {
    ...feed,
    refresh() {
      feed.refresh();
      demand.refresh();
    },
    version: () => feed.version() + demand.version(),
    demand,
    view: (db) =>
      feed.shared()
        ? {
            error: feed.error(),
            // Needs can still be requested without knowing the sale behind them.
            salesError: demand.error(),
            rows: outstanding(db, feed.records()),
            reasons: reasons(feed.records(), demand.records()),
          }
        : null,
  };
}
