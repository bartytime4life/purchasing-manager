import {
  supplierView,
  supplierSummary,
  externalActions,
  reminders,
} from "./portal.mjs";
import { deliver, queue } from "./connectors.mjs";
import { fetchRates, applyRates } from "./providers.mjs";
import { treasuryReport } from "./treasury.mjs";
import {
  submissions,
  reviewers,
  supplierCompliance,
  monitorCompliance,
} from "./compliance.mjs";
import { DatabaseSync } from "node:sqlite";
import { supplierNotifications } from "./notifications.mjs";
import { monitorRisk } from "./performance.mjs";
import { day } from "./model.mjs";
import { calculate } from "./desk/planning.mjs";
import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import {
  apply,
  check,
  initial,
  reconcile,
  replenish,
  requireRole,
  roles,
} from "./workflow.mjs";
import { dailyBackup, database, outboxPlace } from "./snapshot.mjs";
import { createOutbox, numberSuppliers } from "./outbox.mjs";
import { checkPlanner, requestNeeds, watchNeeds } from "./needs.mjs";
import { checkArrival, watchArrivals } from "./arrivals.mjs";
import { settleReturn, watchReturns } from "./returns.mjs";
import { checkBills, checkBooks, watchBills, watchBudgets } from "./bills.mjs";
import { addresses, openNow, siblings } from "./apps.mjs";
const sql = new DatabaseSync(database);
sql.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,login TEXT UNIQUE NOT NULL,role TEXT NOT NULL,hash TEXT NOT NULL,active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS recovery(uid INTEGER PRIMARY KEY,code TEXT NOT NULL,made TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS evidence(id TEXT PRIMARY KEY,supplier TEXT NOT NULL,filename TEXT NOT NULL,bytes BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS outbound(site TEXT PRIMARY KEY,journal TEXT,stamp TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,uid INTEGER,actor TEXT,event TEXT,stamp TEXT);`);
const get = (s, ...p) => sql.prepare(s).get(...p),
  run = (s, ...p) => sql.prepare(s).run(...p);
const digest = (s) => createHash("sha256").update(s).digest("hex");
const derive = (pw, salt) =>
  scryptSync(pw, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
function hash(pw) {
  check(
    typeof pw === "string" && pw.length >= 12 && pw.length <= 256,
    "Use 12–256 characters for the password.",
  );
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + derive(pw, salt).toString("hex");
}
// Recovery codes are kept as a fingerprint, like sign-ins.
const codeDigest = (s) =>
  digest(
    String(s ?? "")
      .toLowerCase()
      .replace(/[^0-9a-f]/g, ""),
  );
// Stands in for the stored password of an unknown login, so both take equally long.
const nobody = "0".repeat(32) + ":" + "0".repeat(128);
function verify(pw, stored) {
  const [salt, key] = stored.split(":");
  return (
    typeof pw === "string" &&
    pw.length <= 256 &&
    timingSafeEqual(derive(pw, salt), Buffer.from(key, "hex"))
  );
}
if (
  !sql
    .prepare("PRAGMA table_info(users)")
    .all()
    .some((c) => c.name === "supplier")
)
  sql.exec("ALTER TABLE users ADD COLUMN supplier TEXT");
const fields = "id,name,login,role,active,supplier";
const alerts = supplierNotifications(
  sql,
  process.env.PURCHASING_DB === ":memory:" ? {} : process.env,
);
const sendAlerts = () =>
  alerts.flush().catch(() => console.error("Check supplier webhook settings"));
if (alerts.status().enabled) setInterval(sendAlerts, 30000).unref();
const byId = (id) => get("SELECT " + fields + " FROM users WHERE id=?", id);
function addUser(v, role) {
  const login = String(v.login || "")
      .trim()
      .toLowerCase(),
    name = String(v.name || "").trim();
  check(
    /^[a-z0-9._@+-]{2,100}$/.test(login) &&
      name &&
      name.length <= 80 &&
      roles.includes(role),
    "Enter a display name, login and role.",
  );
  check(
    !get("SELECT id FROM users WHERE login=?", login),
    "Login already exists",
  );
  return byId(
    run(
      "INSERT INTO users(name,login,role,hash,supplier) VALUES(?,?,?,?,?)",
      name,
      login,
      role,
      hash(v.password),
      role === "Supplier" ? v.supplier : null,
    ).lastInsertRowid,
  );
}
function transact(fn) {
  sql.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    sql.exec("COMMIT");
    return value;
  } catch (e) {
    sql.exec("ROLLBACK");
    throw e;
  }
}
function audit(u, event) {
  run(
    "INSERT INTO audit(uid,actor,event,stamp) VALUES(?,?,?,?)",
    u.id,
    u.name + " (" + u.login + ")",
    event,
    new Date().toISOString(),
  );
}
// A browser keeps one sign-in for 127.0.0.1, whatever the port. The sample company needs
// a name of its own, or opening it would sign you out of the real app.
const cookie = () => (tour ? "pm_sample" : "pm_session");
function session(res, user, secure) {
  const secret = randomBytes(32).toString("hex");
  run("DELETE FROM sessions WHERE expires<=?", Date.now());
  run(
    "INSERT INTO sessions VALUES(?,?,?)",
    digest(secret),
    user.id,
    Date.now() + 28800000,
  );
  res.setHeader(
    "Set-Cookie",
    cookie() +
      "=" +
      secret +
      "; Path=/api; HttpOnly; SameSite=Strict; Max-Age=28800" +
      (secure ? "; Secure" : ""),
  );
}
// Records shared with Ledger and the Demand Desk. A problem there must not stop
// anyone's work: the change is saved, Settings shows the reason, and the next
// save or check catches up.
const outbox =
  outboxPlace?.site && createOutbox(sql, outboxPlace.dir, outboxPlace.site);
let shared =
  outboxPlace &&
  (outbox
    ? { files: 0, folder: outboxPlace.dir, held: 0, reasons: [] }
    : { off: "There is no site.json in the data folder." });
// What the Production Demand Desk says it needs. It is read, never stored here.
const needs =
  outboxPlace?.site && watchNeeds(outboxPlace.desk, outboxPlace.site);
// What reached the dock, from Shipping & Receiving. Also only read.
const arrivals =
  outboxPlace?.site && watchArrivals(outboxPlace.shipping, outboxPlace.site);
// What Shipping & Receiving sent back to vendors. Also only read.
const returns =
  outboxPlace?.site && watchReturns(outboxPlace.shipping, outboxPlace.site);
// The vendor bills Ledger keeps for this app's orders. Also only read.
const bills =
  outboxPlace?.site && watchBills(outboxPlace.ledger, outboxPlace.site);
// The budgets someone chose to share in Ledger. They limit nothing here.
const ledgerBudgets =
  outboxPlace?.site && watchBudgets(outboxPlace.ledger, outboxPlace.site);
const links = addresses(process.env);
// Changes whenever another app shares something new.
const feedVersion = () =>
  needs
    ? needs.version() +
      arrivals.version() +
      returns.version() +
      bills.version() +
      ledgerBudgets.version()
    : 0;
if (needs)
  setInterval(() => {
    needs.refresh();
    arrivals.refresh();
    returns.refresh();
    bills.refresh();
    ledgerBudgets.refresh();
  }, 15000).unref();
let held = [];
let staged = false;
function shareFailed(err) {
  if (shared?.error !== err.message)
    console.error("Sharing records failed", err.message);
  shared = { error: err.message };
}
// Call inside the transaction that saves the workspace.
function stage(db, user) {
  if (!outbox) return;
  if (db.demo) {
    shared = { off: "Demo data is not shared." };
    return;
  }
  sql.exec("SAVEPOINT outbox");
  try {
    held = outbox.stage(db, user);
    staged = true;
  } catch (err) {
    sql.exec("ROLLBACK TO outbox");
    staged = false;
    shareFailed(err);
  }
  sql.exec("RELEASE outbox");
}
// Call after that transaction has been committed.
function share(full = false) {
  if (!staged) return;
  try {
    outbox.flush(full || !!shared.error);
    shared = {
      ...outbox.summary(),
      folder: outboxPlace.dir,
      held: held.length,
      reasons: held.slice(0, 5).map((h) => h.id + ": " + h.reason),
    };
  } catch (err) {
    shareFailed(err);
  }
}
function save(db, user) {
  numberSuppliers(db);
  run(
    "UPDATE workspace SET revision=revision+1,data=? WHERE id=1",
    serializeWorkspace(db),
  );
  stage(db, user);
}
// At start, number the suppliers of an older workspace and share anything not
// shared yet. Later checks only retry after a failure.
function catchUp() {
  if (staged) return share(true);
  const system = { id: 0 };
  transact(() => {
    const row = get("SELECT data FROM workspace");
    if (!row) return;
    const db = JSON.parse(row.data);
    const old = !db.warehouses;
    if (old) reconcile(db);
    if (numberSuppliers(db) || old) save(db, system);
    else stage(db, system);
  });
  share(true);
}
const attempts = new Map();
// Puts the sample company into an empty database. Only demo.mjs calls this, in its own
// process, so a real workspace never offers these sign-ins.
let tour = null;
export function openSample({ db, log, evidence }, people, password) {
  check(!get("SELECT revision FROM workspace"), "This database is in use.");
  transact(() => {
    for (const p of people) addUser({ ...p, password }, p.role);
    for (const { id, supplier, filename, bytes } of evidence)
      run(
        "INSERT INTO evidence VALUES(?,?,?,?)",
        id,
        supplier,
        filename,
        bytes,
      );
    for (const { uid, actor, event, stamp } of log)
      run(
        "INSERT INTO audit(uid,actor,event,stamp) VALUES(?,?,?,?)",
        uid,
        actor,
        event,
        stamp,
      );
    run("INSERT INTO workspace VALUES(1,1,?)", serializeWorkspace(db));
    stage(db, { id: 0 });
  });
  share();
  saveBackup();
  tour = {
    company: db.company,
    password,
    people: people.map(({ name, login, role, page, tip }) => ({
      name,
      login,
      role,
      page,
      tip,
    })),
  };
  // Windows can't remove the sample's folder while its database is open.
  process.on("exit", () => sql.close());
}
import { accuracy, outlook as forecastOutlook } from "./forecast.mjs";
import { monitorTower } from "./tower.mjs";
function serializeWorkspace(db) {
  monitorTower(db);
  return JSON.stringify(db);
}
let lastCheck;
function refreshExpiry() {
  const today = day();
  if (lastCheck === today) return;
  transact(() => {
    const row = get("SELECT data FROM workspace");
    if (!row) return;
    const db = JSON.parse(row.data);
    const recordAlerts = alerts.watch(db);
    const notices = reminders(db) + monitorCompliance(db) + monitorRisk(db);
    recordAlerts();
    const refreshStock =
      notices || db.asOf !== today || !db.inventory?.every((x) => x.cost);
    if (!refreshStock && db.tower?.daily.at(-1)?.date === today) return;
    if (refreshStock) reconcile(db);
    const generated = refreshStock ? replenish(db) : [];
    if (generated.length)
      audit(
        { id: 0, name: "Replenishment", login: "system" },
        "Daily stock review · " + generated.join(", "),
      );
    save(db, { id: 0 });
  });
  share();
  lastCheck = today;
}
// A failed backup must not stop the app. Settings shows the problem instead,
// and the next check tries again.
let backup = null;
let copied;
function saveBackup() {
  try {
    const row = get("SELECT revision FROM workspace");
    if (!row || (row.revision === copied && backup?.day === day())) return;
    const latest = dailyBackup(database);
    backup = latest && { ...latest, day: day() };
    // A copy left by an earlier run may be older than the current records.
    if (!latest || latest.fresh) copied = row.revision;
  } catch (err) {
    if (!backup?.error) console.error("Daily backup failed", err.message);
    backup = { error: err.message };
  }
}
saveBackup();
refreshExpiry();
catchUp();
setInterval(() => {
  saveBackup();
  try {
    refreshExpiry();
  } catch (err) {
    console.error("Stock refresh failed", err.message);
  }
  try {
    if (outbox && !shared.off) catchUp();
  } catch (err) {
    shareFailed(err);
  }
}, 60000).unref();
import { ledgerReport, ledgerView } from "./ledger.mjs";
import { cashReport } from "./payables.mjs";
import { budgetReport } from "./budgets.mjs";
import { agreement } from "./sourcing.mjs";
import { liveTwin } from "./twin-plans.mjs";
import { networkSummary } from "./network.mjs";
import { exposure, continuityRoles } from "./continuity.mjs";
import { portalDevelopment, replies } from "./development.mjs";
import { scorecards } from "./performance.mjs";
let refreshing = false;
async function refreshFeed() {
  if (refreshing) return;
  const row = get("SELECT data FROM workspace");
  if (!row || !JSON.parse(row.data).feed?.length) return;
  refreshing = true;
  try {
    const rates = await fetchRates().catch(() => null);
    transact(() => {
      const db = JSON.parse(get("SELECT data FROM workspace").data);
      if (!db.feed?.length) return;
      const old = db.feedStatus;
      let count = 0;
      try {
        if (!rates) throw Error();
        count = applyRates(db, rates);
      } catch {
        db.feedStatus =
          "ECB refresh failed. Check codes, network and last rate dates.";
      }
      if (!count && old === db.feedStatus) return;
      audit(
        { name: "Rate feed", login: "system", id: 0 },
        db.feedStatus + " · " + count + " new rates",
      );
      run(
        "UPDATE workspace SET revision=revision+1,data=? WHERE id=1",
        serializeWorkspace(db),
      );
    });
  } finally {
    refreshing = false;
  }
}
const pollFeed = () =>
  refreshFeed().catch(() => console.error("Exchange rate refresh failed"));
if (process.env.PURCHASING_DB !== ":memory:") {
  pollFeed();
  setInterval(pollFeed, 3600000).unref();
}
import {
  fetchSignals,
  mergeSignals,
  forecasts,
  feedState,
  activeSignals,
} from "./intelligence.mjs";
let pollingRisk = false;
export async function pollRisk(
  now = Date.now(),
  env = process.env,
  send = fetch,
) {
  if (pollingRisk) return;
  const row = get("SELECT data FROM workspace");
  if (!row) return;
  const site = JSON.parse(row.data)
    .watches?.filter(
      (s) => !s.stopped && (!s.checked || now - s.checked >= 900000),
    )
    .sort((a, b) => (a.checked || 0) - (b.checked || 0))[0];
  if (!site) return;
  pollingRisk = true;
  try {
    const updates = await fetchSignals(site, now, env, send);
    transact(() => {
      const db = JSON.parse(get("SELECT data FROM workspace").data);
      const current = db.watches?.find((s) => s.id === site.id && !s.stopped);
      if (!current || current.checked !== site.checked) return;
      const count = mergeSignals(current, updates, now);
      if (count)
        audit(
          { name: "Risk monitor", login: "system", id: 0 },
          current.place + " · " + count + " new risk signals",
        );
      run(
        "UPDATE workspace SET revision=revision+1,data=? WHERE id=1",
        serializeWorkspace(db),
      );
    });
  } finally {
    pollingRisk = false;
  }
}
if (process.env.PURCHASING_DB !== ":memory:") {
  const tick = () =>
    pollRisk().catch(() => console.error("Risk refresh failed"));
  tick();
  setInterval(tick, 15000).unref();
}
const sending = new Set();
function snapshot(user, desk = false) {
  const { revision, data } = get("SELECT * FROM workspace");
  const db = JSON.parse(data);
  if (user.role === "Supplier") {
    check(!desk && user.supplier, "Supplier portal access only.", 403);
    return {
      revision,
      user,
      db: {
        ...supplierView(db, user.supplier),
        demo: db.demo,
        development: portalDevelopment(db, user.supplier),
        compliance: supplierCompliance(db, user.supplier),
      },
    };
  }
  if (!db.warehouses) reconcile(db);
  const cards = scorecards(db);
  const risks = exposure(db, cards);
  const estimates = forecasts(db);
  for (const r of risks) {
    const outlook = (r.outlook = estimates.get(r.id));
    if (outlook.kinds.length)
      r.signals.push(...outlook.kinds.map((k) => k + " signal"));
    if (outlook.predictive) r.signals.push("Delay exposure");
    if (outlook.elevated && r.risk === "Low") r.risk = "Watch";
  }
  const networkSites = networkSummary(db, risks);
  const forecastAccess = ["Admin", "Planner", "Buyer", "Approver"].includes(
    user.role,
  );
  const projection = forecastAccess ? forecastOutlook(db) : null;
  if (!forecastAccess) delete db.prediction;
  const budget = budgetReport(db);
  const cash = cashReport(db, budget);
  const treasury = treasuryReport(db, cash);
  for (const contract of db.contracts)
    contract.summary = agreement(db, contract);
  if (desk)
    return {
      projection: projection
        ? {
            live: db.prediction?.live?.id,
            pending: db.prediction?.runs.find((r) => r.status === "Pending")
              ?.id,
            dates: projection.dates,
            capacity: projection.capacity,
            publishedCapacity: db.prediction?.live?.capacity,
            products: projection.products.map(
              ({ id, count, model, signal, reason, forecast, signals }) => ({
                id,
                count,
                model: model + (signals.length ? " + adjustment" : ""),
                signal,
                reason: signals.length ? "" : reason,
                forecast,
              }),
            ),
            materials: projection.materials.map(
              ({ id, safety, qty, due, release, advice }) => ({
                id,
                safety,
                qty,
                due,
                release,
                advice,
              }),
            ),
          }
        : null,
      tower:
        continuityRoles.includes(user.role) && db.tower
          ? {
              stats: db.tower.daily.at(-1),
              cases: db.tower.cases
                .filter((c) => !c.closed)
                .map(
                  ({
                    id,
                    kind,
                    ref,
                    detail,
                    next,
                    status,
                    owner,
                    team,
                    severity,
                    due,
                  }) => ({
                    id,
                    kind,
                    ref,
                    detail,
                    next,
                    status,
                    owner,
                    team,
                    severity,
                    due,
                  }),
                ),
            }
          : null,
      twin: continuityRoles.includes(user.role) ? liveTwin(db, risks) : null,
      networkSites: continuityRoles.includes(user.role) ? networkSites : [],
      exposure: risks,
      ledger: {
        treasury,
        feedStatus: db.feedStatus,
        ...ledgerReport(db),
        pending: queue(db).map((s) => ({
          name: s.name,
          count: (db.journals?.length || 0) - s.sent,
        })),
      },
      supplierOrders: supplierSummary(db),
      cash: cash.months,
      budget: {
        balances: budget.balances,
        forecast: budget.forecast,
        enforced: !!db.enforceBudgets,
      },
      sourcing: db.requests
        .filter((r) => r.rfq && r.lines.some((l) => l.sku))
        .map((r) => ({
          id: r.rfq.id,
          request: r.id,
          materials: r.lines.map((l) => l.sku).filter(Boolean),
          status: r.rfq.status,
          deadline: r.rfq.deadline,
          bids: r.rfq.bids.filter((b) => !b.replaced).length,
          po: r.link,
          supplier: r.rfq.award
            ? db.orders.find((o) => o.id === r.link)?.supplier
            : undefined,
        })),
      contracts: db.contracts
        .filter((c) =>
          ["Active", "Scheduled", "Expiring", "Expired", "Terminated"].includes(
            c.summary.status,
          ),
        )
        .map((c) => ({
          id: c.id,
          supplier: c.supplier,
          status: c.summary.status,
          due: c.due,
          remaining: c.summary.remaining,
        })),
      quality: (db.quality || [])
        .filter(
          (q) =>
            q.status === "Pending inspection" ||
            q.status === "Rejected" ||
            q.status === "Return authorized" ||
            (q.scar && q.scar.status !== "Closed"),
        )
        .map((q) => ({
          id: q.id,
          po: q.po,
          sku: q.sku,
          supplier: q.supplier,
          status: q.status,
          held: q.shipment ? 0 : (q.rejected ?? q.qty),
          scar: q.scar?.status,
        })),
      suppliers: cards.map(
        ({
          name,
          materials,
          rate,
          risk,
          overdue,
          reviewDue,
          orders,
          development,
          qualification: q,
        }) => ({
          development,
          qualification: q.status,
          blocked: q.blocked,
          renewal: q.next,
          name,
          materials,
          rate,
          risk,
          overdue,
          reviewDue,
          open: orders
            .filter((o) => ["Open", "Overdue"].includes(o.outcome))
            .map((o) => o.id),
        }),
      ),
      revision,
      user,
      closed: !!needs?.shared() && !db.demo,
      currency: db.currency,
      scenario: db.scenario,
      plan: db.sync?.plan,
      outlook: db.sync ? calculate(db.sync.plan, db.scenario) : undefined,
      asOf: db.asOf,
      decisions: db.decisions,
      skipped: db.sync?.skipped,
      included: db.sync?.included,
      warehouses: db.warehouses,
      counts: (db.counts || [])
        .filter((a) => ["Pending approval", "Counting"].includes(a.status))
        .map((a) => ({
          id: a.id,
          status: a.status,
          skus: [...new Set(a.lines.map((l) => l.sku))],
        })),
      inventory: db.inventory
        .filter((x) => x.summary.planned)
        .map(
          ({
            id,
            onHand,
            point,
            target,
            auto,
            summary,
            site,
            available,
            balances,
            held,
            elsewhere,
            expired,
            expiring,
            blocked,
            pending,
            rotation,
            tracking,
            lots,
            cost,
          }) => ({
            costReview: cost.zero
              ? "Zero cost"
              : cost.estimated
                ? "Includes estimates"
                : "Recorded",
            averageValue: cost.average,
            fifoValue: cost.fifo,
            expired,
            expiring,
            blocked,
            pending,
            rotation,
            tracking,
            lots: lots
              .filter((l) => l.status !== "Depleted")
              .map(({ id, lot, serial, expiry, bins, status }) => ({
                id,
                lot,
                serial,
                expiry,
                bins,
                status,
              })),
            site,
            available,
            balances,
            held,
            elsewhere,
            id,
            onHand,
            point,
            target,
            auto,
            summary,
          }),
        ),
    };
  if (!reviewers.includes(user.role))
    for (const s of db.suppliers) {
      delete s.compliance;
      delete s.development;
    }
  db.ledger = ledgerView(db);
  db.treasury = treasury;
  if (["Admin", "Finance"].includes(user.role))
    db.connectors = queue(db).map((s) => ({
      ...s,
      uncertain: get("SELECT journal,stamp FROM outbound WHERE site=?", s.id),
    }));
  else {
    delete db.banks;
    if (user.role !== "Approver") delete db.runs;
    delete db.statements;
    delete db.deliveries;
  }
  db.cash = cash;
  if (user.role === "Admin") db.notifications = alerts.status();
  db.budgetReport = budget;
  db.scorecards = cards;
  db.exposure = risks;
  db.projection = projection;
  if (db.prediction)
    for (const run of db.prediction.runs)
      run.accuracy = accuracy(db.prediction, run);
  if (!continuityRoles.includes(user.role)) {
    delete db.tower;
    delete db.twinPlans;
    delete db.network;
    delete db.continuity;
    delete db.watches;
  } else
    for (const site of db.watches || []) {
      site.health = ["news", "weather", "government"].map((k) =>
        feedState(site, k),
      );
      const active = new Set(activeSignals(site).map((e) => e.id));
      for (const e of site.signals) e.current = active.has(e.id);
    }
  db.buyer = user.name;
  db.history = sql
    .prepare(
      "SELECT actor AS [by],event,stamp AS time FROM audit ORDER BY id DESC LIMIT 1000",
    )
    .all()
    .concat(db.history);
  return {
    revision,
    user,
    db,
    needs: needs && !db.demo ? needs.view(db) : null,
    arrivals: arrivals && !db.demo ? arrivals.view(db) : null,
    returns: returns && !db.demo ? returns.view(db) : null,
    bills: bills && !db.demo ? bills.view(db) : null,
    ledgerBudgets: ledgerBudgets && !db.demo ? ledgerBudgets.view() : null,
    apps:
      needs && !db.demo
        ? siblings(tour ? {} : links, {
            desk: [needs, needs.demand],
            shipping: [arrivals, returns],
            ledger: [bills, ledgerBudgets],
          })
        : null,
    feedVersion: feedVersion(),
    roles,
    backup: user.role === "Admin" ? backup : null,
    recovery:
      user.role === "Admin" && !tour
        ? (get("SELECT made FROM recovery WHERE uid=?", user.id)?.made ?? null)
        : null,
    shared: user.role === "Admin" ? shared : null,
    users:
      user.role === "Admin"
        ? sql.prepare("SELECT " + fields + " FROM users ORDER BY name").all()
        : [],
  };
}
export async function api(req, res, path) {
  const send = (status, value) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(value));
  };
  try {
    const origin = req.headers.origin,
      local = "http://" + req.headers.host;
    const external = process.env.PUBLIC_ORIGIN;
    const desk = path.startsWith("/api/desk/");
    const cross = desk && !!origin && origin === process.env.DESK_ORIGIN;
    if (cross) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST");
      if (req.method === "OPTIONS") return send(200, {});
    }
    check(["GET", "POST"].includes(req.method), "Unsupported method", 405);
    check(
      !origin || origin === local || (external && origin === external) || cross,
      "Unrecognized origin",
      403,
    );
    const post = req.method === "POST";
    let v = {};
    if (post) {
      check(
        origin && req.headers["content-type"] === "application/json",
        "Expected JSON from this application",
        403,
      );
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        check(size < 6 * 1024 * 1024, "File too large", 413);
        chunks.push(chunk);
      }
      v = JSON.parse(Buffer.concat(chunks));
      check(v && typeof v === "object");
    }
    const token = digest(
      req.headers.cookie?.match(
        new RegExp("(?:^|; *)" + cookie() + "=([a-f0-9]{64})"),
      )?.[1] || "",
    );
    const user = get(
      "SELECT u.* FROM users u JOIN sessions s ON u.id=s.uid WHERE s.token=? AND s.expires>? AND u.active=1",
      token,
      Date.now(),
    );
    if (user) delete user.hash;
    if (post && !cross && !tour && path === "/api/suite-drafts")
      return (await import("./suite-drafts.cjs")).default(req,res,"Purchasing",user,v);
    refreshExpiry();
    const exists = get("SELECT revision FROM workspace");
    if (!post && path === "/api/session")
      return send(200, { setup: !exists, user, tour });
    if (post && path === "/api/setup") {
      check(
        !exists &&
          !external &&
          /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin),
        "Create the first administrator on the local server before enabling public access.",
        403,
      );
      const admin = transact(() => {
        const u = addUser(v, "Admin");
        const db = initial(v.mode, v.legacy);
        if (v.solo === true)
          db.policy = { second: null, maximum: null, solo: true };
        if (v.company?.trim()) db.company = v.company.trim();
        numberSuppliers(db);
        run("INSERT INTO workspace VALUES(1,1,?)", serializeWorkspace(db));
        stage(db, u);
        audit(u, "Workspace initialized · " + v.mode);
        return u;
      });
      share();
      session(res, admin, false);
      return send(200, snapshot(admin));
    }
    if (post && (path === "/api/login" || (path === "/api/recover" && !tour))) {
      const login = String(v.login).trim().toLowerCase();
      const account = get("SELECT * FROM users WHERE login=?", login);
      const k = account?.id || 0;
      const recent = (attempts.get(k) || []).filter(
        (t) => t > Date.now() - 60000,
      );
      check(recent.length < 8, "Try again in a minute.", 429);
      attempts.set(k, [...recent, Date.now()]);
      // A recovery code works once, for an Admin, and ends every session they had.
      if (path === "/api/recover") {
        const fresh = hash(v.password);
        const kept =
          account && get("SELECT code FROM recovery WHERE uid=?", account.id);
        check(
          account?.active &&
            account.role === "Admin" &&
            kept?.code === codeDigest(v.code),
          "Check the login and recovery code. A code works once.",
          401,
        );
        transact(() => {
          run("UPDATE users SET hash=? WHERE id=?", fresh, account.id);
          run("DELETE FROM recovery WHERE uid=?", account.id);
          run("DELETE FROM sessions WHERE uid=?", account.id);
          audit(
            account,
            "Signed in with a recovery code and chose a new password",
          );
        });
        attempts.delete(k);
        session(res, account, external && origin === external);
        return send(200, snapshot(byId(account.id)));
      }
      const correct = verify(v.password, account?.hash || nobody);
      check(
        account?.active && correct,
        "Incorrect login or password.",
        401,
      );
      attempts.delete(k);
      run("DELETE FROM sessions WHERE token=?", token);
      session(res, account, external && origin === external);
      return send(200, snapshot(byId(account.id)));
    }
    check(user, "Please sign in.", 401);
    // It takes the password to make a code, so a screen left open is not enough.
    if (post && path === "/api/recovery") {
      check(user.role === "Admin" && !tour, "Admin access required.", 403);
      check(
        verify(
          v.current,
          get("SELECT hash FROM users WHERE id=?", user.id).hash,
        ),
        "Incorrect current password",
      );
      const code = randomBytes(10).toString("hex");
      transact(() => {
        run(
          "INSERT OR REPLACE INTO recovery VALUES(?,?,?)",
          user.id,
          codeDigest(code),
          new Date().toISOString(),
        );
        audit(user, "Made a recovery code");
      });
      return send(200, {
        code: code.match(/.{4}/g).join("-"),
        state: snapshot(byId(user.id)),
      });
    }
    if (post && path === "/api/qwen") {
      check(!cross && user.role !== "Supplier", "Internal users only.", 403);
      return (await import('./local-qwen.cjs')).default(req,res,v);
    }
    if (user.role === "Supplier") {
      check(!desk, "Supplier portal access only.", 403);
      if (post && path === "/api/change")
        check(
          [...externalActions, ...submissions, ...replies, "password"].includes(
            v.type,
          ),
          "Supplier portal access only.",
          403,
        );
    }
    if (!post && path.startsWith("/api/evidence/")) {
      const row = get("SELECT * FROM evidence WHERE id=?", path.slice(14));
      check(
        row &&
          (reviewers.includes(user.role) ||
            (user.role === "Supplier" && user.supplier === row.supplier)),
        "Document unavailable.",
        404,
      );
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": 'attachment; filename="' + row.filename + '"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(row.bytes);
      return;
    }
    if (!post && ["/api/revision", "/api/desk/revision"].includes(path))
      return send(200, {
        revision: exists.revision,
        uid: user.id,
        feedVersion: feedVersion(),
        ...(user.role === "Admin" && !desk ? { backup, shared } : {}),
      });
    if (!post && ["/api/state", "/api/desk/state"].includes(path))
      return send(200, snapshot(user, desk));
    if (!post && path === "/api/apps")
      return send(200, { open: needs && !tour ? await openNow(links) : {} });
    if (post && path === "/api/logout") {
      run("DELETE FROM sessions WHERE token=?", token);
      res.setHeader(
        "Set-Cookie",
        cookie() + "=; Path=/api; Max-Age=0; HttpOnly; SameSite=Strict",
      );
      return send(200, {});
    }
    check(
      post && ["/api/change", "/api/desk/change"].includes(path),
      "Unknown endpoint",
      404,
    );
    check(
      !desk ||
        [
          "plan",
          "scenario",
          "decision",
          "reportDisruption",
          "plantLoss",
          "captureTwin",
          "actualDemand",
          "submitForecast",
          "claimException",
        ].includes(v.type),
      "Desk action required",
      403,
    );
    delete v.result;
    let delivered, native;
    if (v.type === "deliver") {
      requireRole(user, "Finance");
      const record = get("SELECT * FROM workspace");
      if (!JSON.parse(record.data).demo) checkBooks(v);
      check(
        record.revision === v.revision && user.id === v.uid,
        "Refresh before sending.",
        409,
      );
      const data = JSON.parse(record.data);
      const site = queue(data).find((s) => s.id === v.id);
      check(site, "Unknown destination");
      if (site.native) {
        const journal = data.journals?.[site.sent];
        check(journal, "No pending journal");
        check(
          !get("SELECT site FROM outbound WHERE site=?", site.id),
          "Review previous delivery before retrying.",
        );
        run(
          "INSERT INTO outbound VALUES(?,?,?)",
          site.id,
          journal.id,
          new Date().toISOString(),
        );
        sending.add(site.id);
        native = true;
      }
      try {
        delivered = await deliver(data, v.id);
      } catch {
        check(
          false,
          native
            ? "Unconfirmed. Reopen Connectors and check the provider before retrying."
            : "Delivery unconfirmed. Check destination and retry with the same journal keys.",
          502,
        );
      } finally {
        sending.delete(site.id);
      }
    }
    delete v.steps;
    const message = transact(() => {
      const row = get("SELECT * FROM workspace");
      check(
        row.revision === v.revision && user.id === v.uid,
        "Workspace changed. Review the latest records and try again.",
        409,
      );
      const db = JSON.parse(row.data);
      if (!db.warehouses) reconcile(db);
      let msg;
      if (v.type === "resolveDelivery") {
        requireRole(user, "Finance");
        const site = queue(db).find((s) => s.native && s.id === v.id);
        const pending =
          site && get("SELECT * FROM outbound WHERE site=?", site.id);
        check(
          pending &&
            !sending.has(v.id) &&
            pending.journal === db.journals?.[site.sent]?.id,
          "No unresolved delivery available.",
        );
        const remote = v.data?.remote;
        check(
          typeof remote === "string" && remote.trim() && remote.length <= 120,
          "Record provider ID or ABSENT after checking.",
        );
        if (remote.trim() !== "ABSENT")
          delivered = [{ id: pending.journal, remote: remote.trim() }];
        run("DELETE FROM outbound WHERE site=?", v.id);
        msg =
          site.name + " " + pending.journal + " reviewed · " + remote.trim();
      }
      if (delivered) {
        const deliveries = (db.deliveries ??= {});
        const log = (deliveries[v.id] ??= []);
        for (const entry of delivered)
          log.push({
            ...(typeof entry === "string" ? { id: entry } : entry),
            by: user.name,
            time: new Date().toISOString(),
          });
        if (native) run("DELETE FROM outbound WHERE site=?", v.id);
        msg ??= native
          ? "Confirmed " + delivered[0].id + " · " + delivered[0].remote
          : "Delivered " + delivered.length + " journals";
      } else if (v.type === "resolveDelivery") {
        // Absence confirmed by Finance, so the next send may retry this journal.
      } else if (v.type === "invite") {
        requireRole(user);
        if (v.role === "Supplier")
          check(
            db.suppliers.some((s) => s.name === v.supplier),
            "Choose an existing supplier.",
          );
        const u = addUser(v, v.role);
        msg = "Added " + u.login + " · " + u.role;
      } else if (v.type === "account") {
        requireRole(user);
        const other = byId(v.id);
        check(
          other &&
            other.id !== user.id &&
            (other.role === "Supplier") === (v.role === "Supplier") &&
            roles.includes(v.role) &&
            typeof v.active === "boolean",
          "Select a different team member.",
        );
        run(
          "UPDATE users SET role=?,active=? WHERE id=?",
          v.role,
          +v.active,
          other.id,
        );
        if (v.password)
          run("UPDATE users SET hash=? WHERE id=?", hash(v.password), other.id);
        run("DELETE FROM sessions WHERE uid=?", other.id);
        if (v.password || !v.active)
          run("DELETE FROM recovery WHERE uid=?", other.id);
        msg =
          other.login +
          " · " +
          v.role +
          (v.active ? " active" : " disabled") +
          (v.password ? " · password reset" : "");
      } else if (v.type === "password") {
        check(
          verify(
            v.current,
            get("SELECT hash FROM users WHERE id=?", user.id).hash,
          ),
          "Incorrect current password",
        );
        run("UPDATE users SET hash=? WHERE id=?", hash(v.password), user.id);
        run("DELETE FROM sessions WHERE uid=? AND token<>?", user.id, token);
        msg = "Password changed";
      } else {
        if (!db.demo && (v.type === "submitBill" || (v.type === "reviewBill" && v.data?.accept)))
          check(false, "Vendor bills are recorded in Ledger now.");
        if (!db.demo) checkBooks(v);
        if (!db.demo) checkPlanner(v, needs);
        const recordAlerts = alerts.watch(db);
        const link = ["linkArrival", "unlinkArrival"].includes(v.type);
        const postArrival = v.type === "receive" && v.arrival !== undefined;
        if (postArrival || link) {
          check(
            arrivals && !db.demo,
            "Shipping & Receiving has shared nothing yet.",
            409,
          );
          arrivals.refresh();
          check(
            !arrivals.error(),
            "Check the files from Shipping & Receiving before posting or changing an arrival link.",
            409,
          );
        }
        if (link) {
          msg = arrivals.changeLink(db, user, v);
        } else if (v.type === "requestNeeds") {
          check(needs && !db.demo, "The Demand Desk has shared nothing yet.");
          needs.refresh();
          msg = requestNeeds(db, user, v, needs.records());
        } else if (v.type === "vendorReturn") {
          check(
            returns && !db.demo,
            "Shipping & Receiving has shared nothing yet.",
          );
          returns.refresh();
          check(
            !returns.error(),
            "Check the shipment files from Shipping & Receiving before adjusting stock.",
            409,
          );
          msg = settleReturn(db, user, v, returns.records());
        } else {
          if (postArrival) checkArrival(db, v, arrivals.records());
          if (
            bills &&
            !db.demo &&
            [
              ...["transition", "undoReceipt"],
              ...["invoice", "pay", "schedulePayment", "scheduleBatch"],
            ].includes(v.type)
          )
            bills.refresh();
          if (!db.demo || v.type !== "invoice") checkBills(db, v, bills && !db.demo ? bills.records() : []);
          msg = apply(db, user, v);
        }
        if (v.type === "supplierEvidence") {
          const doc = db.suppliers.find((s) => s.name === v.id).compliance
            .documents[0];
          run(
            "INSERT INTO evidence VALUES(?,?,?,?)",
            doc.id,
            v.id,
            doc.filename,
            Buffer.from(v.data.file, "base64"),
          );
        }
        monitorCompliance(db);
        monitorRisk(db);
        recordAlerts();
        if (
          [
            "plan",
            "scenario",
            "decision",
            "reportDisruption",
            "updateDisruption",
            "activatePlan",
            "recoverPlan",
            "transition",
            "reviewAck",
            "dispatch",
            "withdrawASN",
            "acknowledge",
            "awardRFQ",
            "assignCenter",
            "fundDocument",
            "approveBudget",
            "budgetControl",
            "vendorCredit",
            "reverse",
            "settleRun",
            "pay",
            "receive",
            "inspect",
            "shipReturn",
            "closeShort",
            "reopen",
            "withdraw",
            "undoReceipt",
            "document",
            "placeOrder",
            "requestNeeds",
            "vendorReturn",
            "csv",
            "importList",
            "clearPlan",
            "inventory",
            "removeItem",
            "movement",
            "approveCount",
            "transfer",
            "traceHold",
            "warehouse",
            "bin",
            "policy",
          ].includes(v.type) ||
          v.type === "restoreForecast" ||
          (v.type === "reviewForecast" && v.data?.decision === "Publish")
        ) {
          reconcile(db);
          const generated = replenish(db);
          if (generated.length && user.role !== "Supplier")
            msg += " · Automatic requests " + generated.join(", ");
        }
      }
      for (const step of v.steps || []) audit(user, step);
      audit(user, msg);
      save(db, user);
      return msg;
    });
    share();
    if (v.type === "feed") setImmediate(pollFeed);
    setImmediate(sendAlerts);
    return send(200, { ...snapshot(user, desk), message, result: v.result });
  } catch (e) {
    send(e.status || 400, {
      error: e.status
        ? e.message
        : "Invalid data. Check the entry and plan limits.",
    });
  }
}
