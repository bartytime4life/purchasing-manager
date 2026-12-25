import {
  lineage,
  rateAt,
  convertCents,
  vendorBase,
  day,
  total,
  open,
  committed,
  parseCSV,
  match,
  payable,
  invoiceIssues,
  discountCents,
  invoiceStatus,
  delivered,
  billed,
  paidFor,
  requiredReviews,
  selfReview,
  exceedsLimit,
} from "./model.mjs";
import { defaults, twin } from "./assets/twin.mjs";
import { modelNetwork, emptyNetwork } from "./assets/cascade.mjs";
import { calculate, shift } from "./desk/planning.mjs";
import { lists, readList, template } from "./intake.mjs";
import * as chart from "./assets/charts.mjs";
import * as help from "./assets/help.mjs";
const $ = (s) => document.querySelector(s),
  modal = $("dialog"),
  key = "purchasing-v1";
let backup = null,
  shared = null,
  recovery = null,
  tour = null,
  db = null,
  needs = null,
  arrivals = null,
  returns = null,
  bills = null,
  ledgerBudgets = null,
  apps = null,
  feedVersion,
  period = 30,
  filter = "",
  query = "",
  timer;
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (n, d = 2, currency = db.currency) =>
  Number(n).toLocaleString("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
const date = (v) =>
  new Date(v + "T12:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const rounded = (n) => money(n, 0);
const brief = (n) =>
  Number(n).toLocaleString("en-US", {
    style: "currency",
    currency: db.currency,
    notation: "compact",
    maximumFractionDigits: 1,
  });
// A moment in local words. Exports write the exact time instead.
const moment = (v) =>
  '<time datetime="' +
  esc(v) +
  '">' +
  new Date(v).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }) +
  "</time>";
const dated = (v) => '<time datetime="' + esc(v) + '">' + date(v) + "</time>";
const when = (v) => (v ? dated(v) : "—");
// The day something was recorded, by the clock on this computer.
const made = ({ time }) =>
  new Date(time).toLocaleDateString("en-US", { dateStyle: "medium" });
// Sentences the server wrote hold plain dates.
const friendly = (text) =>
  String(text).replace(/\b\d{4}-\d{2}-\d{2}\b/g, (v) => date(v));
const near = (n) => '<data value="' + money(n) + '">' + rounded(n) + "</data>";
const some = (list, limit = 2) =>
  '<data value="' +
  esc(list.join(", ")) +
  '">' +
  esc(list.slice(0, limit).join(", ")) +
  (list.length > limit
    ? " <small>+ " + (list.length - limit) + " more</small>"
    : "") +
  "</data>";
// What a number was and is. A number that did not change is written once.
const became = (from, to) => (from === to ? to : from + " → " + to);
const count = (n) => Number(n).toLocaleString("en-US");
// A day and month, for places where the year is clear.
const soon = (v) => date(v).split(",")[0];
const sum = (a) => a.reduce((s, o) => s + total(o), 0);
const logo =
  '<svg class="logo" viewBox="0 0 36 39" aria-hidden="true"><path fill="#36d6bc" d="M1 10 18 1l17 9-17 9z"/><path fill="#14ad9d" d="M1 14l17 9 17-9v6l-17 9-17-9z"/><path fill="#83f1d6" d="M1 24l17 9 17-9v5l-17 9-17-9z"/></svg>';
const icon = (n) => '<i data-lucide="' + n + '"></i>',
  icons = () => lucide.createIcons();
let actions = [],
  page;
chart.readByKeys(document);
function act(fn) {
  return 'data-click="' + (actions.push(fn) - 1) + '"';
}
function btn(label, fn, ic = "", cls = "") {
  if (
    (["New purchase order", "Add supplier", "New contract"].includes(label) &&
      !can("Buyer")) ||
    (["New requisition", "Create requisition"].includes(label) &&
      !can("Buyer", "Requester")) ||
    (label === "Import CSV" && !can("Planner", "Buyer"))
  )
    return "";
  return (
    '<button type="button" class="' +
    cls +
    '" ' +
    act(fn) +
    ">" +
    (ic ? icon(ic) : "") +
    esc(label) +
    "</button>"
  );
}
function tool(ic, title, fn) {
  return (
    '<button class="bare" title="' +
    title +
    '" aria-label="' +
    title +
    '" ' +
    act(fn) +
    ">" +
    icon(ic) +
    "</button>"
  );
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-click]");
  if (b) actions[b.dataset.click]?.();
  if (e.target === modal && e.clientX < modal.getBoundingClientRect().left)
    dismiss();
});
// Ask before closing a form that has unsaved entries.
let dirty = false;
const discard = () => !dirty || confirm("Discard what you have typed?");
function dismiss() {
  if (discard()) {
    globalThis.suiteDrafts?.discard();
    modal.close();
  }
}
modal.addEventListener("input", (e) => {
  if (e.target.closest("form")) dirty = true;
});
function toast(s) {
  (modal.open ? modal : document.body).append($("#toast"));
  $("#toast").textContent = s;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").textContent = ""), 4200);
}
let user,
  revision,
  users,
  roles,
  busy = false,
  stale = false,
  behind = false,
  opened;
const can = (...allowed) =>
  user?.role === "Admin" || allowed.includes(user?.role);
const keyOf = (a) => JSON.stringify([a.id, a.supplier, a.date]);
async function api(path, body) {
  const r = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await r.json();
  if (!r.ok) {
    if (r.status === 401 && user) location.reload();
    throw Object.assign(Error(data.error), { status: r.status });
  }
  return data;
}
function accept(state) {
  if (revision > state.revision) return;
  ({ user, revision, users, roles, db, backup, shared, recovery } = state);
  ({ needs, arrivals, returns, bills, ledgerBudgets, apps, feedVersion } =
    state);
  stale = false;
  document.body.classList.remove("locked");
  render();
  startDrafts();
}
// The records a command edits, without calculated stock figures.
function edited(command, { db, users }) {
  if (command.receipt)
    return JSON.stringify(db.receipts.find((r) => r.id === command.receipt));
  if (command.type === "policy") return JSON.stringify(db.policy);
  if (command.type === "settings")
    return JSON.stringify([db.company, db.currency]);
  if (command.type === "clearPlan") return JSON.stringify(db.plan);
  if (command.type === "decision")
    return JSON.stringify(db.decisions?.[command.key]);
  // Invoice numbers, SKUs and supplier names are typed in, so they can match an
  // ID from another list. Look only at the kind of record being edited.
  const lists = {
    vendor: db.suppliers,
    contract: db.contracts,
    invoice: db.invoices,
    pay: db.invoices,
    account: users,
    inventory: db.inventory,
    movement: db.inventory,
    transfer: db.inventory,
    traceHold: db.inventory,
    removeItem: db.inventory,
  };
  const ids = [command.id, command.request, command.order].filter(
    (id) => id != null,
  );
  const records = (
    lists[command.type] || [...db.orders, ...db.requests, ...(db.counts || [])]
  )
    // A supplier is edited by name. Its number is only for other modules.
    .filter((x) => ids.includes(command.type === "vendor" ? x.name : x.id))
    .map((x) => ({ ...x, summary: undefined }));
  const demand =
    command.demand && db.demand.find((a) => keyOf(a) === command.demand);
  return JSON.stringify([records, demand && [demand.proposed, demand.link]]);
}
// Save an open form over unrelated workspace changes. If someone changed the
// same record, keep the form open instead of overwriting their work.
async function save(command) {
  for (let tries = 0; ; tries++) {
    try {
      return await api("change", { ...command, revision, uid: user.id });
    } catch (e) {
      if (e.status !== 409 || !modal.querySelector("form")) throw e;
      const latest = await api("state");
      if (latest.user.id !== user.id) {
        location.reload();
        throw keep(Error("A different account is signed in."));
      }
      if (latest.revision === revision || tries === 3) throw keep(e);
      // Password changes are not visible here, so never retry over one.
      if (command.type === "account" && command.password)
        throw keep(
          Error(
            "The workspace changed while this was open. Close and reopen this member before resetting the password.",
          ),
        );
      if (edited(command, opened) !== edited(command, latest))
        throw keep(
          Error(
            "Someone else changed this record. Your entries are still here. Copy what you need, then close and reopen it.",
          ),
        );
      ({ user, revision, users, roles, db, backup, shared, recovery } = latest);
      ({ needs, arrivals, returns, bills, ledgerBudgets, apps, feedVersion } =
        latest);
      behind = true;
    }
  }
}
const keep = (e) => Object.assign(e, { keep: true });
async function change(command, follow = false) {
  if (busy) return;
  busy = true;
  const shown = modal.open;
  try {
    const state = await save(command);
    globalThis.suiteDrafts?.discard();
    // A window that was closed while this was being saved stays closed.
    const left = shown && !modal.open;
    modal.close();
    accept(state);
    toast(state.message);
    if (follow && !left)
      detail(
        [...db.orders, ...db.requests].find(
          (o) => o.id === (state.result || command.order || command.id),
        ),
      );
  } catch (e) {
    if ((e.status === 409 && !e.keep) || (command.type === "deliver" && e.status === 502)) {
      modal.close();
      accept(await api("state"));
    }
    toast(e.message);
  } finally {
    busy = false;
  }
}
// What Settings says about the files shared with Ledger and the Demand Desk.
function sharing() {
  if (!shared) return "";
  if (shared.error)
    return (
      '<p class="danger">Sharing records failed: ' + esc(shared.error) + "</p>"
    );
  if (shared.off)
    return "<p>Records are not shared. " + esc(shared.off) + "</p>";
  return (
    "<p>" +
    (shared.time
      ? "Records last shared " +
        moment(shared.time) +
        " · " +
        shared.files +
        (shared.files === 1 ? " file" : " files")
      : "No records to share yet") +
    "<br><small>" +
    esc(shared.folder) +
    "</small></p>" +
    (shared.held
      ? '<p class="danger">' +
        shared.held +
        (shared.held === 1 ? " record is" : " records are") +
        " not shared or not up to date in the shared files.<br><small>" +
        shared.reasons.map(esc).join("<br>") +
        "</small></p>"
      : "")
  );
}
async function refresh() {
  if (!user || busy) return;
  try {
    const r = await api("revision");
    if (r.uid !== user.id) return location.reload();
    const status = $("#network");
    if (status) {
      status.textContent = "Live";
      status.classList.remove("offline");
    }
    if (r.revision !== revision && !busy) {
      if (modal.open) {
        if (!stale && !modal.querySelector("form"))
          toast("Workspace updated. Close to refresh.");
        stale = true;
        return;
      }
      const s = await api("state");
      if (!busy && !modal.open && s.revision > revision) accept(s);
    } else if (r.feedVersion !== feedVersion && !busy && !modal.open) {
      // Another app shared something new. No record here has changed.
      const s = await api("state");
      if (!busy && !modal.open) accept(s);
    } else if (
      (r.backup || r.shared) &&
      !busy &&
      !modal.open &&
      (r.backup?.time !== backup?.time ||
        r.backup?.error !== backup?.error ||
        JSON.stringify(r.shared) !== JSON.stringify(shared))
    ) {
      // Backups and shared files finish or fail without changing any records.
      backup = r.backup;
      shared = r.shared;
      if (page === "Settings") render();
    }
  } catch {
    const el = $("#network");
    if (el) {
      el.textContent = "Reconnecting";
      el.classList.add("offline");
    }
  }
}
function lock(setup) {
  document.body.classList.add("locked");
  const hasLegacy = setup && localStorage.getItem(key);
  $("main").innerHTML =
    '<section class="card auth"><div class="authbrand">' +
    logo +
    " Purchasing Manager</div><h1>" +
    (setup ? "Set up your workspace" : "Welcome back") +
    "</h1><p>" +
    (setup
      ? "Create the first administrator for this shared workspace."
      : "Sign in to your shared purchasing workspace.") +
    '</p><form id="auth">' +
    (setup
      ? field("Your name", "name") +
        field("Company", "company") +
        field("Who will use this?", "people", "", ["A team", "Just me"]) +
        field("Starting data", "mode", "", [
          "Empty workspace",
          ...(hasLegacy ? ["Import this browser’s records"] : []),
          "Demo workspace",
        ])
      : "") +
    field("Login", "login", "", "text", 'required autocomplete="username"') +
    field(
      setup ? "Password · at least 12 characters" : "Password",
      "password",
      "",
      "password",
      'required autocomplete="' +
        (setup ? "new-password" : "current-password") +
        '"',
    ) +
    '<button class="primary">' +
    (setup ? "Create workspace" : "Sign in") +
    '</button><div id="error" role="alert"></div></form>' +
    (setup ? "" : btn("Forgot your password?", forgot)) +
    "</section>";
  icons();
  $("#auth").onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    const submit = $("#auth button");
    submit.disabled = true;
    try {
      if (setup) {
        data.solo = data.people === "Just me";
        delete data.people;
        data.mode = data.mode.startsWith("Import")
          ? "legacy"
          : data.mode.startsWith("Demo")
            ? "demo"
            : "empty";
        if (data.mode === "legacy")
          data.legacy = JSON.parse(localStorage.getItem(key));
      }
      accept(await api(setup ? "setup" : "login", data));
    } catch (err) {
      $("#error").textContent = err.message;
      submit.disabled = false;
    }
  };
}
function forgot() {
  $("main").innerHTML =
    '<section class="card auth"><div class="authbrand">' +
    logo +
    " Purchasing Manager</div><h1>Forgot your password?</h1><p>An Admin can give you a new one. An Admin with a recovery code can choose a new password here.</p>" +
    '<form id="auth">' +
    field("Login", "login", "", "text", 'required autocomplete="username"') +
    field(
      "Recovery code",
      "code",
      "",
      "text",
      'required maxlength="40" autocomplete="off" spellcheck="false"',
    ) +
    field(
      "New password · at least 12 characters",
      "password",
      "",
      "password",
      'required minlength="12" autocomplete="new-password"',
    ) +
    '<button class="primary">Save and sign in</button><div id="error" role="alert"></div></form>' +
    btn("Back to sign-in", () => lock(false)) +
    "</section>";
  icons();
  $("#auth").onsubmit = async (e) => {
    e.preventDefault();
    const submit = $("#auth button");
    submit.disabled = true;
    try {
      accept(
        await api("recover", Object.fromEntries(new FormData(e.target))),
      );
      toast("Password changed. That recovery code no longer works.");
    } catch (err) {
      $("#error").textContent = err.message;
      submit.disabled = false;
    }
  };
}
// In the sample company, a person is chosen instead of a login typed in.
function seats() {
  const initials = (name) => name.replace(/[^A-Z]/g, "");
  return (
    '<div class="seats">' +
    tour.people
      .map(
        (p) =>
          '<button class="seat' +
          (p.login === user?.login ? " here" : "") +
          '" ' +
          act(() => sit(p)) +
          '><span class="avatar">' +
          esc(initials(p.name)) +
          "</span><span><strong>" +
          esc(p.name) +
          "</strong><em>" +
          esc(p.role) +
          "</em><small>" +
          esc(p.tip) +
          "</small></span></button>",
      )
      .join("") +
    "</div>"
  );
}
async function sit({ login, page = "" }) {
  try {
    if (user) await api("logout", {});
    user = null;
    await api("login", { login, password: tour.password });
    history.replaceState({}, "", "#" + encodeURIComponent(page));
    location.reload();
  } catch (e) {
    toast(e.message);
  }
}
function welcome() {
  document.body.classList.add("locked");
  $("main").innerHTML =
    '<section class="card auth visit"><div class="authbrand">' +
    logo +
    " Purchasing Manager</div><h1>Welcome to " +
    esc(tour.company) +
    "</h1><p>A sample bike maker with a year of purchasing behind it. Choose whose desk to sit at. You can switch at any time.</p>" +
    seats() +
    "<p><small>Every name and number here is invented. Try anything: changes are gone when the sample stops.</small></p></section>";
}
async function start() {
  try {
    const status = await api("session");
    tour = status.tour;
    if (status.user) accept(await api("state"));
    else if (tour) welcome();
    else lock(status.setup);
    setInterval(refresh, 1300);
  } catch {
    $("main").textContent =
      "Cannot connect to the shared server. Restart Purchasing Manager, then reload.";
  }
}
modal.addEventListener("close", () => {
  if ($("#toast")) document.body.append($("#toast"));
  if (modal.open) return;
  globalThis.suiteDrafts?.discard();
  dirty = false;
  if (behind) render();
});
modal.addEventListener("cancel", (e) => {
  if (e.target === modal && !discard()) e.preventDefault();
});
let draftEditor;
function startDrafts() {
  const owner = user.id;
  globalThis.suiteDrafts?.start(["Purchasing", owner, user.role, db.company], {
    active: () => user?.id === owner,
    root: () => modal.open ? modal : null,
    context: () => ({
      revision, ...draftEditor,
      rows: [...modal.querySelectorAll("#lines .line")].map(row => ({
        mr: row.dataset.mr, sku: row.querySelector("[name=sku]")?.value,
      })),
    }),
    open(d) {
      if (modal.open || d.revision !== revision) return false;
      if (d.kind === "supplier") vendorForm(db.suppliers.find(s => s.name === d.id));
      else if (d.kind === "contract") contractForm(db.contracts.find(c => c.id === d.id));
      else if (d.kind === "invoice") invoiceForm(db.invoices.find(i => i.id === d.id));
      else if (d.kind === "stock") stockForm(db.inventory.find(i => i.id === d.id));
      else if (["PR","PO"].includes(d.kind) && d.rows.length && d.rows.length <= 1000) {
        const record = [...db.orders,...db.requests].find(o => o.id === d.id);
        if (d.id && !record) return false;
        editor(d.kind, {...record, demand:d.demand, lines:d.rows}, d.edit);
      } else return false;
      return modal.open;
    },
    after() {
      dirty = true;
      if (modal.querySelector("#lines")) modal.querySelector("form").oninput?.();
    },
  });
}
function show(title, body) {
  draftEditor = null;
  if (!user) return;
  document.body.append($("#toast"));
  modal.innerHTML =
    '<div class="split"><h2>' +
    esc(title) +
    "</h2>" +
    tool("x", "Close", dismiss) +
    "</div>" +
    body;
  dirty = false;
  opened = { db, users };
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  icons();
}
const nav = {
  Overview: "layout-dashboard",
  "Control tower": "radio",
  Demand: "layers",
  Forecast: "chart-column",
  Requisitions: "clipboard-list",
  Sourcing: "git-compare-arrows",
  "Purchase orders": "shopping-cart",
  Approvals: "circle-check-big",
  Suppliers: "building-2",
  Scorecards: "chart-column",
  Contracts: "file-signature",
  Receiving: "package-check",
  Quality: "clipboard-check",
  Inventory: "boxes",
  Traceability: "scan-barcode",
  Counts: "clipboard-list",
  Valuation: "calculator",
  Warehouses: "warehouse",
  Invoices: "receipt-text",
  Budgets: "wallet",
  Reports: "chart-column",
  Activity: "history",
  Help: "circle-question-mark",
  Settings: "settings",
};
const labels = {
  Demand: "Demand Desk",
  Forecast: "Demand intelligence",
  Sourcing: "Sourcing & RFQs",
  Overview: "Overview",
};
function go(p, f = "") {
  filter = f;
  query = "";
  modal.close();
  document.body.classList.remove("mobile");
  history.pushState({}, "", "#" + encodeURIComponent(p));
  render();
  scrollTo(0, 0);
}
window.onpopstate = () => {
  filter = query = "";
  modal.close();
  render();
};
// Whether this person may review work submitted by the given account.
const canReview = (uid) => uid !== user.id || selfReview(db, user);
const approval = () =>
  selfReview(db, user) ? "approval" : "independent approval";
const pending = () => [
  ...db.requests.filter((o) => o.status === "Requested"),
  ...db.orders.filter((o) => o.status === "Pending approval"),
];
const late = (o) => open(o) && o.due < day();
const expiring = (o) => o.summary?.status === "Expiring";
// The bill in Ledger that took over an invoice recorded here before.
const ledgerBill = (i) => bills?.rows.find((b) => b.id === bills.taken[i.id]);
const unpaidHere = (i) => i.status !== "Paid" && !ledgerBill(i);
const held = (i) => !ledgerBill(i) && invoiceStatus(db, i) === "On hold";
// Production is planned in one place: in the Production Demand Desk once it shares its needs.
const deskAddress = () => apps?.find((a) => a.app === "desk")?.url;
const planner = () => [
  needs ? "Open Production Demand Desk" : "Open Demand Desk",
  () =>
    !needs
      ? (location.href = "/desk/")
      : deskAddress()
        ? window.open(deskAddress(), "_blank", "noopener")
        : toast("Open Production Demand Desk at its own address."),
];
const planFirst = (what) =>
  needs
    ? "<p>Production is planned in the Production Demand Desk. " +
      what +
      " needs a plan in this app, and only one that was loaded earlier still works.</p>"
    : "";
function alerts() {
  const plans = (db.twinPlans || []).filter((p) => !p.archived);
  const reviews =
    can("Approver") &&
    plans.filter((p) => p.status === "Pending" && canReview(p.uid)).length;
  const due =
    can("Planner", "Buyer") &&
    plans
      .filter((p) => p.status === "Approved")
      .reduce(
        (n, p) =>
          n +
          p.result.tasks.filter(
            (x, i) => x.due <= day() && !p.done.some((d) => d.index === i),
          ).length,
        0,
      );
  const signals = (db.watches || [])
    .filter((s) => !s.stopped)
    .reduce(
      (n, s) => n + s.signals.filter((e) => e.current && !e.review).length,
      0,
    );
  const outages = db.network?.events.filter((e) => !e.closed).length || 0;
  const degraded = (db.watches || []).filter(
    (s) =>
      !s.stopped && s.health.some((h) => h !== "Pending" && h !== "Current"),
  ).length;
  const forecast = can("Buyer", "Quality", "Planner", "Approver")
    ? db.exposure.filter((r) => r.outlook.predictive).length
    : 0;
  const responses =
    can("Approver") &&
    db.tower?.cases.filter(
      (c) => c.status === "Review" && canReview(c.owner.id),
    ).length;
  const urgent = db.tower?.cases.filter(
    (c) => c.status === "New" && c.severity === "Critical",
  ).length;
  return [
    ...(can("Approver") &&
    db.prediction?.runs.some((r) => r.status === "Pending" && canReview(r.uid))
      ? [
          [
            "chart-column",
            "Supply plan awaiting review",
            1,
            "Forecast",
            "",
            "blue",
          ],
        ]
      : []),
    ...(responses
      ? [
          [
            "clipboard-check",
            "Responses to review",
            responses,
            "Control tower",
            "Review",
            "blue",
          ],
        ]
      : []),
    ...(urgent
      ? [
          [
            "radio",
            "Unclaimed critical exceptions",
            urgent,
            "Control tower",
            "Critical",
            "red",
          ],
        ]
      : []),
    ...(db.tower?.daily.at(-1)?.escalated
      ? [
          [
            "radio",
            "Escalated exceptions",
            db.tower.daily.at(-1).escalated,
            "Control tower",
            "Escalated",
            "red",
          ],
        ]
      : []),
    ...(reviews
      ? [["layers", "Contingency reviews", reviews, "Twin", "", "orange"]]
      : []),
    ...(due
      ? [["layers", "Contingency tasks due", due, "Twin", "", "red"]]
      : []),
    ...(outages
      ? [["network", "Open facility outages", outages, "Network", "", "red"]]
      : []),
    ...(degraded
      ? [
          [
            "radio",
            "Risk feeds need attention",
            degraded,
            "Intelligence",
            "",
            "orange",
          ],
        ]
      : []),
    ...(forecast
      ? [
          [
            "chart-column",
            "Predicted delay exposure",
            forecast,
            "Intelligence",
            "",
            "orange",
          ],
        ]
      : []),
    ...(signals
      ? [
          [
            "radio",
            "New external risk alerts",
            signals,
            "Intelligence",
            "",
            "orange",
          ],
        ]
      : []),
    ...(can("Buyer", "Planner", "Quality", "Approver") &&
    db.exposure.some((r) => r.incidents || r.active)
      ? [
          [
            "shield-alert",
            "Active supply disruptions",
            db.exposure.filter((r) => r.incidents || r.active).length,
            "Continuity",
            "",
            "orange",
          ],
        ]
      : []),
    [
      "shield-alert",
      "Supplier compliance alerts",
      db.scorecards.filter(
        (s) => s.qualification.blocked || s.qualification.warning,
      ).length,
      "Scorecards",
      "Compliance alert",
      "orange",
    ],
    [
      "calendar-clock",
      "Scheduled payments due",
      db.invoices.filter(
        (i) => unpaidHere(i) && i.scheduled && i.scheduled <= day(),
      ).length,
      "Invoices",
      "Payment due",
      "orange",
    ],
    [
      "calendar-clock",
      "RFQs ready to close",
      db.requests.filter(readyToClose).length,
      "Sourcing",
      "Ready to close",
      "orange",
    ],
    [
      "clipboard-check",
      "Incoming inspections",
      inspections().filter(pendingQuality).length,
      "Quality",
      "Pending inspection",
      "orange",
    ],
    [
      "calendar-clock",
      "Corrective actions due",
      inspections().filter((q) => scarOpen(q) && q.scar.due <= day()).length,
      "Quality",
      "Follow-up due",
      "red",
    ],
    [
      "calendar-clock",
      "Supplier follow-ups",
      db.scorecards.filter((s) => s.reviewDue).length,
      "Scorecards",
      "Follow-up due",
      "orange",
    ],
    [
      "clipboard-check",
      "Pending approvals",
      pendingTotal(),
      "Approvals",
      "",
      "orange",
    ],
    [
      "truck",
      "Overdue deliveries",
      db.orders.filter(late).length,
      "Receiving",
      "Overdue",
      "red",
    ],
    ...(db.invoices.length
      ? [
          [
            "file-warning",
            "Invoice discrepancies",
            db.invoices.filter(held).length,
            "Invoices",
            "On hold",
            "purple",
          ],
        ]
      : []),
    [
      "calendar-clock",
      "Contracts expiring",
      db.contracts.filter(expiring).length,
      "Contracts",
      "Due within 30 days",
      "blue",
    ],
    ...(needs
      ? [
          [
            "factory",
            "Needed by production",
            needs.rows.filter((r) => r.left).length,
            "Requisitions",
            "",
            "orange",
          ],
        ]
      : []),
    ...(arrivals
      ? [
          [
            "package-check",
            "Arrivals to post",
            arrivals.rows.length,
            "Receiving",
            "",
            "orange",
          ],
        ]
      : []),
  ];
}
// What has to be paid in each of the next eight weeks, with anything late in the first.
function dueByWeek(unpaid, left) {
  if (unpaid.length < 3) return "";
  const list = Array.from({ length: 8 }, (_, i) => {
    const from = day(7 * i),
      to = day(7 * i + 6);
    const due = unpaid.filter((b) => b.due <= to && (!i || b.due >= from));
    const late = i ? [] : due.filter((b) => b.due < from);
    const owed = (bills) => bills.reduce((n, b) => n + left(b), 0);
    return {
      name: soon(from) + " – " + soon(to),
      label: soon(from),
      value: owed(due),
      note: due.length + (due.length === 1 ? " bill" : " bills"),
      ...(late.length && { part: owed(late) }),
    };
  });
  return (
    '<div class="dues"><h3>To pay, by the week it is due</h3>' +
    chart.columns(list, {
      title: "Unpaid bills by the week they are due",
      names: list[0].part ? [["To pay"], ["Already late", "hot"]] : [],
      format: rounded,
      short: brief,
    }) +
    "</div>"
  );
}
// Invoices already paid here that someone entered in Ledger as well.
function paidTwice() {
  const twice = db.invoices.filter((i) => {
    const b = i.status === "Paid" && ledgerBill(i);
    return b && b.total > b.paid + b.credited;
  });
  return twice.length
    ? '<p class="danger">Already marked paid here, and open in Ledger too: ' +
      esc(twice.map((i) => i.id).join(", ")) +
      ". Check before you pay again.</p>"
    : "";
}
// Vendor bills and payments are recorded in Ledger, and shown here.
function ledgerBills() {
  const rows = bills?.rows ?? [];
  const left = (b) =>
    b.status === "Void" ? 0 : Math.max(0, b.total - b.paid - b.credited);
  const unpaid = rows.filter(left),
    late = unpaid.filter((b) => b.due < day()),
    soonDue = unpaid.filter((b) => b.due >= day() && b.due <= day(7));
  const owed = (name, list) => [
    name,
    money(
      list.reduce((n, b) => n + left(b), 0),
      0,
    ),
    list.length + (list.length === 1 ? " bill" : " bills"),
  ];
  return (
    '<section class="card table needs"><div class="toolbar"><h2>Bills in Ledger</h2></div>' +
    (bills?.error
      ? '<p class="danger">The files from Ledger could not be used: ' +
        esc(bills.error) +
        " The list below may be out of date.</p>"
      : "") +
    paidTwice() +
    (!bills
      ? "<p>Vendor bills and payments are recorded in Ledger, so nothing is entered twice. To see them here, give both apps the same shared data folder. Then in Ledger choose <b>Settings → Purchasing Manager → Read orders</b>.</p>"
      : rows.length
        ? chart.stats([
            owed("Unpaid", unpaid),
            owed("Overdue", late),
            owed("Due within 7 days", soonDue),
            [
              "Paid",
              rounded(rows.reduce((n, b) => n + b.paid, 0)),
              "On " + rows.length + " bills for orders here",
            ],
          ]) +
          dueByWeek(unpaid, left) +
          shortlist(
            "bills",
            [
              ["Bill", "Supplier", "Order", "Amount", "Due", "Status"],
              rows.map((b) =>
                row(
                  [
                    esc(b.number),
                    esc(b.supplier),
                    esc(b.orders.join(", ")),
                    money(b.total),
                    date(b.due),
                    badge(b.status),
                  ],
                  () => billDetail(b),
                ),
              ),
            ],
            12,
            render,
          )
        : '<p class="empty">Ledger has no bills for these orders yet. Enter one there under Bills → Orders.</p>') +
    "</section>"
  );
}
function billDetail(b, i) {
  const left = Math.max(0, b.total - b.paid - b.credited);
  show(
    "Bill " + b.number,
    (i
      ? '<p class="wide">Recorded here before for ' +
        money(payable(i)) +
        ". It is now corrected and paid in Ledger. If the bill is voided there, the invoice opens here again.</p>"
      : "") +
      '<div class="split"><h3>' +
      esc(b.supplier) +
      "</h3>" +
      badge(b.status) +
      "</div><p>Issued " +
      date(b.date) +
      " · Due " +
      date(b.due) +
      " · " +
      esc(b.id) +
      " in Ledger</p>" +
      table([
        ["Item", "Order", "Qty", "Cost", "Total"],
        b.lines.map((l) =>
          row([
            esc(l.item),
            esc(l.order || "Extra charge"),
            esc(l.qty),
            money(l.price),
            money(l.qty * l.price),
          ]),
        ),
      ]) +
      "<h2>Total " +
      money(b.total) +
      "</h2><p>Paid " +
      money(b.paid) +
      (b.credited ? " · Credited " + money(b.credited) : "") +
      (b.status === "Void" ? "" : " · Unpaid " + money(left)) +
      "<br>Correct or pay this bill in Ledger.</p>" +
      b.orders
        .map((id) =>
          btn("View " + id, () => detail(db.orders.find((o) => o.id === id))),
        )
        .join(""),
  );
}
// Goods that Shipping & Receiving recorded at the dock.
function atDock() {
  if (!arrivals) return "";
  const { rows, error } = arrivals;
  if (!rows.length && !error) return "";
  return (
    '<section class="card table needs"><div class="toolbar"><h2>Arrivals to post</h2></div>' +
    (error
      ? '<p class="danger">The files from Shipping &amp; Receiving could not be used: ' +
        esc(error) +
        " The list below may be out of date.</p>"
      : "") +
    (rows.length
      ? table([
          ["Arrival", "Order", "Supplier", "Arrived", "Items", "Next step"],
          rows.map((a) =>
            row(
              [
                esc(a.id),
                esc(a.po),
                esc(a.supplier),
                date(a.date),
                esc(
                  a.lines
                    .map(
                      (l) =>
                        l.qty +
                        " × " +
                        l.name +
                        (l.damaged ? " (" + l.damaged + " damaged)" : ""),
                    )
                    .join(", "),
                ),
                error
                  ? "Check shared files"
                  : a.matches.length
                    ? badge("Review receipts")
                    : esc(a.problem || (can("Receiver") ? "Post receipt" : "Waiting")),
              ],
              () => arrivalDetail(a),
            ),
          ),
        ])
      : "") +
    "</section>"
  );
}
// Shipping may have matched the delivery locally. A quantity match alone
// isn't permission to link records or to put the goods into stock again.
function reviewReceipts(o, a) {
  const receiver = can("Receiver");
  const title = "Review " + a.id;
  const dock =
    '<div class="wide dock-review"><strong>' +
    esc(o.id + " · " + o.supplier) +
    "</strong><div>" +
    esc([date(a.date), a.carrier, a.tracking].filter(Boolean).join(" · ")) +
    "</div>" +
    a.lines
      .map((l) =>
        "<div><b>" + esc(l.name) + "</b> · " +
        esc([
          l.qty + " arrived",
          l.damaged && l.damaged + " damaged",
          l.qty - l.damaged + " to receive",
          l.lot && "Lot " + l.lot,
          l.serials.join(", "),
        ].filter(Boolean).join(" · ")) +
        "</div>",
      )
      .join("") +
    "</div>";
  const choices = a.matches.map((id) => {
    const r = db.receipts.find((r) => r.id === id);
    const serials = db.inventory.flatMap((x) =>
      x.lots.filter((l) => l.source.receipt === id && l.serial).map((l) => l.serial),
    );
    return (
      '<label class="wide tick receipt-choice">' +
      (receiver
        ? '<input type="radio" name="receipt" required value="' + esc(id) + '">'
        : "") +
      "<span><strong>" + esc(id) + " · " + date(r.date) + "</strong><br>" +
      esc(r.items) +
      (serials.length ? "<br>Serials kept · " + esc(serials.join(", ")) : "") +
      "</span></label>"
    );
  }).join("");
  if (!receiver)
    return show(
      title,
      dock + "<p>A Receiver or Admin can link a matching receipt.</p>" +
        choices + btn("View " + o.id, () => detail(o)),
    );
  form(
    title,
    dock +
      '<p class="wide">These receipts cover the same quantities. Check the dock paperwork and any match in Shipping &amp; Receiving. Choose a receipt only if it covers this delivery. Linking leaves stock unchanged.</p>' +
      choices,
    "Link receipt",
    ({ receipt }) =>
      change({ type: "linkArrival", id: o.id, arrival: a.id, receipt }, true),
    '<div class="controls">' +
      btn("View " + o.id, () => detail(o)) +
      (a.problem
        ? ""
        : btn("Receive a separate delivery", () => receive(o, a))) +
      "</div>",
  );
}
function arrivalDetail(a) {
  const o = db.orders.find((o) => o.id === a.po);
  if (arrivals.error)
    return show(
      a.id,
      "<p>The dock list may be out of date. Check the shared files before posting or linking a delivery.</p>" +
        (o ? btn("View " + o.id, () => detail(o)) : ""),
    );
  if (a.matches.length) return reviewReceipts(o, a);
  if (o && !a.problem && can("Receiver")) return receive(o, a);
  show(
    a.id,
    "<p>" +
      esc(a.problem || "A Receiver or Admin can post this arrival.") +
      (a.problem ? "<br>Correct it in Shipping &amp; Receiving." : "") +
      "</p>" +
      (o ? btn("View " + o.id, () => detail(o)) : ""),
  );
}
// Goods that Shipping & Receiving sent back to a vendor.
function goingBack() {
  // Both lists come from the same folder, so its problems show once, above, if they can.
  if (!returns || (!returns.rows.length && !returns.error)) return "";
  return (
    '<section class="card table needs"><div class="toolbar"><h2>Vendor returns</h2></div>' +
    (returns.error && returns.error !== arrivals?.error
      ? '<p class="danger">The files from Shipping &amp; Receiving could not be used: ' +
        esc(returns.error) +
        " The list below may be out of date.</p>"
      : "") +
    (returns.rows.length
      ? table([
          ["Shipment", "Order", "Supplier", "Shipped", "Items", "Next step"],
          returns.rows.map((s) =>
            row(
              [
                esc(s.id),
                esc(s.order ?? ""),
                esc(s.supplier),
                s.date ? date(s.date) : "",
                esc(s.lines.map((l) => l.qty + " × " + l.name).join(", ")),
                returns.error
                  ? "Check shared files"
                  : !can("Receiver")
                    ? "Waiting"
                    : s.cancelled
                      ? "Cancelled · Put back in stock"
                      : "Take out of stock",
              ],
              () => returnDetail(s),
            ),
          ),
        ])
      : "") +
    "</section>"
  );
}
function returnDetail(s) {
  if (returns.error)
    return show(
      s.id,
      "<p>Stock changes are paused until Purchasing can verify the shipment files from Shipping &amp; Receiving.</p>",
    );
  if (!can("Receiver"))
    return show(s.id, "<p>A Receiver or Admin can settle this return.</p>");
  if (s.cancelled)
    return show(
      s.id + " was cancelled",
      "<p>Put the units that were taken out for it back where they came from.</p>" +
        btn(
          "Put back in stock",
          () => change({ type: "vendorReturn", id: s.id }),
          "",
          "primary",
        ) +
        " " +
        btn("Already corrected", () =>
          change({ type: "vendorReturn", id: s.id, byHand: true }),
        ),
    );
  form(
    "Take " + s.id + " out of stock",
    '<p class="wide">' +
      (s.receipt
        ? esc(s.arrival + " · Receipt " + s.receipt) + "<br>"
        : s.localOrder
          ? "Match " + esc(s.arrival || s.order) +
            " to its receipt before taking stock. Check existing receipts first.<br>"
          : "") +
      "Enter only the quantity that went into stock. Enter 0 if all units on a line were left out of the receipt.</p>" +
      s.lines
        .map((l) => {
          const x = db.inventory.find((x) => x.id === l.sku);
          if (!x)
            return (
              '<p class="wide">' +
              esc(l.qty + " × " + l.name) +
              " is not in Inventory, so nothing is taken out.</p>"
            );
          const serial =
            tracked(x) && x.tracking.toLowerCase().includes("serial");
          const marks = [
            l.lot && "Lot " + l.lot,
            l.serials.length && "Serials " + l.serials.join(", "),
          ].filter(Boolean);
          const has = (path) => (x.balances[path] || 0) >= l.qty;
          return (
            field(
              esc(l.name) + " (" + esc(x.unit) + ")",
              "q" + l.line,
              l.qty,
              "number",
              'required step="1" min="0" max="' + l.qty + '"',
            ) +
            (serial
              ? ""
              : chooseBin(
                  "Take from",
                  "bin" + l.line,
                  has(x.defaultBin)
                    ? x.defaultBin
                    : binList().find((b) => has(b.path))?.path,
                  x,
                )) +
            (marks.length
              ? '<p class="wide">' + esc(marks.join(" · ")) + "</p>"
              : "")
          );
        })
        .join(""),
    "Take out of stock",
    (v) =>
      change({
        type: "vendorReturn",
        id: s.id,
        lines: s.lines.map((l) => ({
          line: l.line,
          qty: Number(v["q" + l.line] ?? 0),
          bin: v["bin" + l.line],
        })),
      }),
  );
}
// The sales and forecasts a production requirement comes from.
const reasonsFor = (mr) => needs?.reasons[mr] || [];
const reasonNames = (mr) =>
  [
    ...new Set(
      reasonsFor(mr).map((s) => s.order || (s.forecast ? "Forecast" : s.id)),
    ),
  ].join(", ");
// Material requirements shared by the Production Demand Desk.
function production() {
  if (!needs) return "";
  const { rows, error } = needs,
    ready = rows.filter((r) => r.left && r.stocked),
    unaware = [...new Set(rows.filter((r) => r.unaware).map((r) => r.item))];
  const mayRequest = can("Buyer", "Requester");
  const documents = (r) => {
    const names = r.documents.join(", ");
    if (!r.left) return names || "Covered by other requests";
    if (!r.stocked) return "Add this item ID in Inventory first";
    return (
      (names ? names + " · " : "") + (mayRequest ? "Request" : "Not requested")
    );
  };
  return (
    '<section class="card table needs"><div class="toolbar"><h2>Needed by production</h2>' +
    (ready.length > 1 && mayRequest
      ? btn(
          "Request all " + ready.length,
          () =>
            confirm(
              "Submit requests for all " +
                ready.length +
                " open needs? Needs with the same supplier and date go on one request.",
            ) && change({ type: "requestNeeds", ids: ready.map((r) => r.id) }),
          "plus",
          "primary",
        )
      : "") +
    "</div>" +
    (error
      ? '<p class="danger">The Demand Desk\'s files could not be used: ' +
        esc(error) +
        " The list below may be out of date.</p>"
      : needs.salesError
        ? '<p class="danger">The sales behind these needs may be missing or out of date: ' +
          esc(needs.salesError) +
          "</p>"
        : "") +
    (unaware.length
      ? "<p>The desk is not counting this app's stock and orders for " +
        esc(unaware.join(", ")) +
        ". Check stock before requesting, or turn on <b>Purchasing → Use Purchasing Manager</b> in the desk.</p>"
      : "") +
    (rows.length
      ? table([
          [
            "Requirement",
            "Item",
            "For",
            "Needed by",
            "Order by",
            "Needed",
            "Requested or ordered",
            "Still to request",
            "Next step",
          ],
          rows.map((r) =>
            row(
              [
                esc(r.id),
                esc(r.item),
                esc(reasonNames(r.id) || "—"),
                date(r.need),
                r.left && r.release < day()
                  ? '<span class="danger">' + date(r.release) + "</span>"
                  : date(r.release),
                esc(r.qty),
                esc(r.requested + r.ordered),
                esc(r.left),
                esc(documents(r)),
              ],
              () => needDetail(r),
            ),
          ),
        ])
      : '<p class="empty">Production needs nothing beyond stock and orders.</p>') +
    "</section>"
  );
}
function needDetail(r) {
  const x = db.inventory.find((x) => x.id === r.item);
  show(
    x?.name || r.item,
    "<p>" +
      esc(r.id + " · " + r.item) +
      "<br>Needed by " +
      date(r.need) +
      " · order by " +
      date(r.release) +
      "<br>" +
      esc(
        [
          r.qty + " needed",
          r.requested && r.requested + " requested",
          r.ordered && r.ordered + " ordered",
          r.left + " still to request",
        ]
          .filter(Boolean)
          .join(" · "),
      ) +
      (r.left && r.suggest !== r.left
        ? "<br>Sold in multiples of " +
          esc(x.multiple) +
          ", so the request is for " +
          esc(r.suggest) +
          "."
        : "") +
      (x
        ? ""
        : "<br>No inventory item has this ID. Add it in Inventory, or correct the item ID in the desk under Settings → Item policies.") +
      "</p>" +
      (reasonsFor(r.id).length
        ? "<h3>Needed for</h3>" +
          reasonsFor(r.id)
            .map(
              (s) =>
                "<p>" +
                esc(
                  [
                    s.order || (s.forecast ? "Forecast" : "Sale"),
                    s.id,
                    s.item + " × " + s.qty,
                  ].join(" · "),
                ) +
                " · due " +
                date(s.due) +
                "</p>",
            )
            .join("")
        : "") +
      r.documents
        .map((id) =>
          btn("View " + id, () =>
            detail([...db.orders, ...db.requests].find((o) => o.id === id)),
          ),
        )
        .join("") +
      (x && r.left
        ? btn(
            "Create requisition",
            () =>
              editor("PR", {
                supplier: x.supplier,
                due: r.need,
                category: "Materials",
                notes: "Production Demand Desk · " + r.id,
                lines: [
                  {
                    item: x.name,
                    sku: x.id,
                    qty: r.suggest,
                    unit: x.unit,
                    price: x.price,
                    mr: r.id,
                  },
                ],
              }),
            "plus",
            "primary",
          )
        : ""),
  );
}
// The guides come from this computer, each read once.
const guideText = new Map();
async function readGuide(guide) {
  if (!guideText.has(guide.id)) {
    const r = await fetch("/docs/" + guide.file).catch(() => {});
    if (!r?.ok)
      throw Error(
        "The guides could not be read. Check that Purchasing Manager is still running, then try again.",
      );
    guideText.set(guide.id, await r.text());
  }
  return guideText.get(guide.id);
}
function openHelp(path = "") {
  modal.close();
  location.hash = "Help" + (path && "/" + path);
}
const guideLinks = (current) =>
  '<nav class="guideList" aria-label="All guides">' +
  [...new Set(help.guides.map((g) => g.group))]
    .map(
      (group) =>
        "<h6>" +
        group +
        "</h6>" +
        help.guides
          .filter((g) => g.group === group)
          .map(
            (g) =>
              `<a href="#Help/${g.id}"${g === current ? ' aria-current="page"' : ""}>${esc(g.title)}</a>`,
          )
          .join(""),
    )
    .join("") +
  "</nav>";
const helpSearch = (hint) =>
  `<label class="helpSearch">${icon("search")}<input id="helpSearch" type="search" placeholder="${esc(hint)}" aria-label="Search the guides" autocomplete="off"></label>`;
function helpHome() {
  return (
    '<div class="helpHero"><h1>How can we help?</h1><p>Every guide is on this computer, so all of it works without the internet.</p>' +
    helpSearch("Search the guides, such as “second approval” or “restore”") +
    '</div><div id="helpFound" aria-live="polite"></div><div class="helpBody">' +
    [...new Set(help.guides.map((g) => g.group))]
      .map(
        (group) =>
          '<h2 class="helpGroup">' +
          group +
          '</h2><div class="guideCards">' +
          help.guides
            .filter((g) => g.group === group)
            .map(
              (g) =>
                `<a class="card" href="#Help/${g.id}"><span class="tile teal">${icon(g.icon)}</span><span><strong>${esc(g.title)}</strong><small>${esc(g.about)}</small></span></a>`,
            )
            .join("") +
          "</div>",
      )
      .join("") +
    "</div>"
  );
}
function helpGuide(guide, text) {
  const at = help.guides.indexOf(guide),
    before = help.guides[at - 1],
    after = help.guides[at + 1];
  const parts = help.sections(text).filter((s) => s.level === 2);
  const turn = (g, label, cls) =>
    g
      ? `<a class="${cls}" href="#Help/${g.id}"><small>${label}</small>${esc(g.title)}</a>`
      : "<span></span>";
  return (
    '<div class="helpColumns"><div class="helpSide">' +
    helpSearch("Search the guides") +
    guideLinks(guide) +
    '</div><div><div id="helpFound" aria-live="polite"></div><article class="guide helpBody" tabindex="-1"><p class="trail"><a href="#Help">Help</a>' +
    icon("chevron-right") +
    guide.group +
    "</p>" +
    help.markdown(text, help.addresses(guide)) +
    '<footer class="turn">' +
    turn(before, "Before this", "back") +
    turn(after, "Next", "next") +
    "</footer></article></div>" +
    (parts.length > 1
      ? '<nav class="onPage" aria-label="On this page"><h6>On this page</h6>' +
        parts
          .map(
            (s) => `<a href="#Help/${guide.id}/${s.slug}">${esc(s.title)}</a>`,
          )
          .join("") +
        "</nav>"
      : "<span></span>") +
    "</div>"
  );
}
// Help is made of plain links, so it can stay as it is while other people's
// changes redraw the rest of the screen.
let reading;
async function helpPage([id = "", part = ""]) {
  const main = $("main"),
    guide = help.guides.find((g) => g.id === id),
    at = [guide?.id || "", part].join("/");
  icons();
  reading = at;
  if (main.firstElementChild?.dataset.help === at) return;
  let html,
    done = at;
  try {
    html = guide ? helpGuide(guide, await readGuide(guide)) : helpHome();
  } catch (e) {
    html = `<p class="empty">${esc(e.message)}</p><p class="empty"><a href="#Help">All guides</a></p>`;
    // With no name on it, the page is read again the next time it is asked for.
    done = "";
  }
  // The person may have moved on while the guide was read.
  if (page !== "Help" || reading !== at) return;
  document.title =
    (guide ? guide.title + " · Help" : "Help") + " · Purchasing Manager";
  main.innerHTML = `<div class="help" data-help="${esc(done)}">${html}</div>`;
  icons();
  if (guide) followReading(main);
  scrollToPart(part);
  main.querySelector("article")?.focus({ preventScroll: true });
}
function scrollToPart(part) {
  const heading = part && document.getElementById("help-" + part);
  if (heading) heading.scrollIntoView();
  else scrollTo(0, 0);
}
// Marks the part being read in "On this page".
function followReading(main) {
  const links = [...main.querySelectorAll(".onPage a")];
  const heads = links.map((a) =>
    document.getElementById("help-" + a.hash.split("/").pop()),
  );
  const mark = () => {
    if (!main.contains(heads[0])) return removeEventListener("scroll", mark);
    const now = heads.findLastIndex((h) => h.getBoundingClientRect().top < 150);
    links.forEach((a, i) => a.classList.toggle("now", i === Math.max(now, 0)));
  };
  if (!links.length) return;
  addEventListener("scroll", mark, { passive: true });
  mark();
}
let library;
const readLibrary = () =>
  (library ||= Promise.all(
    help.guides.map(async (guide) => ({
      guide,
      parts: help.sections(await readGuide(guide)),
    })),
  ).catch((e) => {
    library = null;
    throw e;
  }));
async function searchHelp(query) {
  let found, trouble;
  try {
    found = help.find(query, await readLibrary());
  } catch (e) {
    trouble = e.message;
  }
  if ($("#helpSearch")?.value !== query) return;
  const words = new RegExp(
    "(" + (help.terms(query).join("|") || "$^") + ")",
    "giu",
  );
  // Every other piece of the split is a word that was looked for.
  const marked = (text) =>
    text
      .split(words)
      .map((s, i) => (i % 2 ? "<mark>" + esc(s) + "</mark>" : esc(s)))
      .join("");
  $(".help").classList.toggle("searching", !!query.trim());
  $("#helpFound").innerHTML = !query.trim()
    ? ""
    : trouble
      ? '<p class="empty">' + esc(trouble) + "</p>"
      : found.length
        ? found
            .map(
              ({ guide, part, snippet }) =>
                `<a class="found" href="#Help/${guide.id}${part.level > 1 ? "/" + part.slug : ""}"><small>${esc(guide.title)}</small><strong>${marked(part.title)}</strong><span>${marked(snippet)}</span></a>`,
            )
            .join("")
        : '<p class="empty">Nothing found for “' +
          esc(query) +
          "”. Try fewer or simpler words.</p>";
}
document.addEventListener("input", (e) => {
  if (e.target.id === "helpSearch") searchHelp(e.target.value);
});
// The browser does nothing with a link to the address it is already at. Someone who
// has scrolled away still wants to go back to that heading.
document.addEventListener("click", (e) => {
  const link = e.target.closest?.(".help a");
  if (link?.hash && link.hash === location.hash)
    scrollToPart(link.hash.split("/")[2]);
});
// Suppliers see their own short guide.
async function supplierHelp() {
  const guide = help.guides.find((g) => g.id === "for-suppliers");
  try {
    const text = await readGuide(guide);
    show(
      "Help for suppliers",
      '<div class="guide">' +
        help.markdown(text.replace(/^# .+\n/, ""), {
          ...help.addresses(guide),
          link: () => null,
        }) +
        "</div>",
    );
  } catch (e) {
    toast(e.message);
  }
}
// Says that this is the sample, and lets a visitor look from another desk.
function sampleTag() {
  return tour
    ? '<button class="sample" title="Sit at another desk" ' +
        act(() => show("Whose desk next?", seats())) +
        ">" +
        icon("users-round") +
        "<span>Sample company</span></button>"
    : "";
}
// What needs someone, the most urgent first. Checks that found nothing are only counted.
function attention(limit = Infinity) {
  const checks = alerts(),
    found = checks.filter((a) => a[2]),
    clear = checks.length - found.length;
  const order = ["red", "orange", "purple", "blue"];
  found.sort((a, b) => order.indexOf(a[5]) - order.indexOf(b[5]));
  const more = found.length > limit ? found.splice(limit - 1).length : 0;
  const open = {
    Twin: showTwin,
    Network: supplierNetwork,
    Continuity: continuityList,
    Intelligence: intelligence,
  };
  return (
    found
      .map(
        ([ic, s, n, p, f, c]) =>
          '<button class="alert" ' +
          act(() => (open[p] ? open[p]() : go(p, f))) +
          '><span class="tile ' +
          c +
          '">' +
          icon(ic) +
          '</span><span class="what">' +
          s +
          '</span><b class="' +
          c +
          '">' +
          n +
          "</b>" +
          icon("chevron-right") +
          "</button>",
      )
      .join("") +
    (more
      ? btn(
          "Show " + more + " more",
          () => show("Needs attention", attention()),
          "chevron-down",
          "link more",
        )
      : "") +
    (clear && !more
      ? '<p class="clear">' +
        icon("circle-check") +
        (found.length
          ? clear + (clear === 1 ? " other check is" : " other checks are")
          : "All " + clear + " checks are") +
        " clear</p>"
      : "")
  );
}
function render() {
  if (!user) return;
  behind = false;
  actions = [];
  if (user.role === "Supplier") return renderSupplier();
  const [p, ...path] = decodeURIComponent(location.hash.slice(1)).split("/");
  page =
    Object.hasOwn(nav, p) &&
    (p !== "Control tower" || db.tower) &&
    (p !== "Forecast" || forecastAccess())
      ? p
      : "Overview";
  const title = labels[page] || page;
  document.title = title + " · Purchasing Manager";
  $("aside").innerHTML =
    '<div class="brand">' +
    logo +
    "<strong>Purchasing<small>MANAGER</small></strong></div><nav>" +
    Object.entries(nav)
      .filter(
        ([k]) =>
          (k !== "Control tower" || db.tower) &&
          (k !== "Forecast" || forecastAccess()),
      )
      .map(
        ([k, ic]) =>
          (({
            Overview: "<h6>Workspace</h6>",
            Requisitions: "<h6>Procurement</h6>",
            Receiving: "<h6>Operations</h6>",
            Reports: "<h6>Insights</h6>",
            Help: '</nav><div class="foot">',
          })[k] || "") +
          '<button title="' +
          k +
          '" class="' +
          (k === page ? "active" : "") +
          '" ' +
          act(() => go(k)) +
          ">" +
          icon(ic) +
          "<span>" +
          (labels[k] || k) +
          "</span>" +
          (k === "Approvals" && pendingTotal()
            ? "<b>" + pendingTotal() + "</b>"
            : "") +
          "</button>",
      )
      .join("") +
    '<button class="org" ' +
    act(settings) +
    ">" +
    icon("building-2") +
    "<span>" +
    esc(db.company) +
    "<small>" +
    (tour
      ? "Sample company"
      : db.demo
        ? "Demo workspace"
        : esc(user.role)) +
    "</small></span>" +
    icon("chevrons-up-down") +
    "</button></div>";
  $("header").innerHTML =
    tool("panel-left", "Toggle navigation", () =>
      document.body.classList.toggle(innerWidth <= 850 ? "mobile" : "mini"),
    ) +
    '<span class="crumb">Workspace ' +
    icon("chevron-right") +
    "</span>" +
    title +
    sampleTag() +
    '<button class="search" ' +
    act(search) +
    ">" +
    icon("search") +
    '<span>Search anything...</span><kbd>Ctrl K</kbd></button>' +
    (page === "Help"
      ? ""
      : tool("circle-question-mark", "Help with this page", () =>
          openHelp(help.topics[page]),
        )) +
    '<div class="bell">' +
    tool("bell", "Notifications", () => show("Needs attention", attention())) +
    (alerts().some((a) => a[2]) ? "<em></em>" : "") +
    '</div><span id="network">Live</span><button class="avatar" title="' +
    esc(user.name) +
    " · " +
    esc(user.role) +
    '" ' +
    act(settings) +
    ">" +
    esc(
      db.buyer
        .split(" ")
        .map((x) => x[0])
        .join("")
        .slice(0, 2)
        .toUpperCase(),
    ) +
    "</button>";
  if (page === "Settings")
    $("main").innerHTML =
      '<div class="heading"><h1>Settings</h1></div>' + settingsBody();
  else if (page === "Forecast") forecastDashboard();
  else if (page === "Control tower") towerDashboard();
  else if (page === "Overview") dashboard();
  else if (page === "Reports") reports();
  else if (page === "Help") return helpPage(path);
  else listing();
  icons();
}
// Spend by day of order. `ago` counts back whole periods, so 1 is the one before.
function spending(days, ago = 0) {
  const first = day(1 - days * (ago + 1)),
    last = day(-days * ago);
  return db.orders.filter(
    (o) => committed(o) && o.date >= first && o.date <= last,
  );
}
function spendChart(days) {
  const now = spending(days),
    then = spending(days, 1);
  const between = (list, a, b) =>
    sum(list.filter((o) => o.date >= day(a) && o.date <= day(b)));
  const list = chart.spans(days).map(([a, b]) => {
    const from = 1 - days + a,
      to = 1 - days + b;
    return {
      name: soon(day(from)) + (a < b ? " – " + soon(day(to)) : ""),
      label: soon(day(from)),
      value: between(now, from, to),
      ...(then.length && { before: between(then, from - days, to - days) }),
    };
  });
  return now.length || then.length
    ? chart.columns(list, {
        title: "Spend over the last " + days + " days",
        names: then.length ? [["This period"], ["Period before", "was"]] : [],
        format: rounded,
        short: brief,
      })
    : '<p class="empty">No orders were issued in this period or the one before.</p>';
}
// How this period compares with the one before, in words.
function versus(now, then) {
  if (!then) return "Nothing in the period before";
  const n = (now / then - 1) * 100;
  return (
    (Math.abs(n) < 0.05
      ? "Same as"
      : (n > 0 ? "↗ " : "↘ ") +
        Math.abs(n).toFixed(1) +
        "% " +
        (n > 0 ? "more" : "less") +
        " than") + " the period before"
  );
}
// The next deliveries, with the late ones first.
// How far off a day is, in words and a tone.
function wait(due) {
  const days = Math.round((Date.parse(due) - Date.parse(day())) / 864e5);
  if (days < 0)
    return [-days + (days === -1 ? " day late" : " days late"), "red"];
  if (days < 2) return [days ? "Tomorrow" : "Today", "teal"];
  return ["In " + days + " days", "gray"];
}
function arriving() {
  const dock = new Set((arrivals?.rows || []).map((a) => a.po));
  const list = db.orders
    .filter(open)
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, 5);
  return list.length
    ? '<div class="arriving">' +
        list
          .map((o) => {
            const [text, tone] = dock.has(o.id)
              ? ["At the dock", "blue"]
              : wait(o.due);
            const due = new Date(o.due + "T12:00");
            const items = o.lines.map((l) => l.item).join(", ");
            return (
              '<button class="arrival" ' +
              act(() => detail(o)) +
              "><time><b>" +
              due.getDate() +
              "</b>" +
              due.toLocaleDateString("en-US", { month: "short" }) +
              "</time><span><strong>" +
              esc(o.supplier) +
              "</strong><small>" +
              esc(o.id + " · " + items) +
              '</small></span><em class="' +
              tone +
              '">' +
              text +
              "</em></button>"
            );
          })
          .join("") +
        "</div>"
    : '<p class="empty">No open deliveries.</p>';
}
function dashboard() {
  const now = sum(spending(period)),
    then = sum(spending(period, 1));
  const overdue = db.orders.filter(late).length;
  const soonDue = db.orders.filter(
    (o) => open(o) && o.due >= day() && o.due <= day(7),
  ).length;
  const metrics = [
    [
      "wallet",
      "Total spend",
      rounded(now),
      "teal",
      versus(now, then),
      "Reports",
    ],
    [
      "shopping-cart",
      "Open orders",
      db.orders.filter(open).length,
      "blue",
      soonDue + " due in 7 days",
      "Purchase orders",
      "Open",
    ],
    [
      "clipboard-check",
      "Pending approvals",
      pendingTotal(),
      "orange",
      rounded(sum(pending())) + " in requests and orders",
      "Approvals",
    ],
    [
      "truck",
      "Overdue deliveries",
      overdue,
      overdue ? "red" : "green",
      overdue ? "Needs a follow-up" : "All on schedule",
      "Receiving",
      "Overdue",
      overdue ? "bad" : "good",
    ],
  ];
  const at = (list, ...states) => list.filter((o) => states.includes(o.status));
  const left = (o) =>
    o.lines.reduce((n, l) => n + Math.max(0, l.qty - l.received) * l.price, 0);
  const stage = (name, list, page, filter, value = total) => ({
    name,
    count: list.length,
    value: list.reduce((n, o) => n + value(o), 0),
    attrs: act(() => go(page, filter)),
  });
  const pipeline = [
    stage("Requested", at(db.requests, "Requested"), "Requisitions", "Requested"),
    stage(
      "Ready to order",
      at(db.requests, "Approved", "Sourcing"),
      "Sourcing",
      "",
    ),
    ...["Draft", "Pending approval", "Approved", "Issued", "In transit"].map(
      (s) =>
        stage(
          s.replace("Pending", "In"),
          at(db.orders, s),
          "Purchase orders",
          s,
        ),
    ),
    stage(
      "Partly received",
      at(db.orders, "Partial"),
      "Purchase orders",
      "Partial",
      left,
    ),
  ];
  const categories = Object.entries(
    Object.groupBy(spending(period), (o) => o.category || "No category"),
  ).map(([name, list]) => ({ name, value: sum(list) }));
  $("main").innerHTML =
    '<div class="heading"><h1>Purchasing overview</h1><div class="tools"><label class="picker">' +
    icon("calendar-days") +
    '<select id="period">' +
    [7, 30, 90, 365]
      .map(
        (n) =>
          '<option value="' +
          n +
          '" ' +
          (period === n ? "selected" : "") +
          ">Last " +
          n +
          " days</option>",
      )
      .join("") +
    "</select>" +
    icon("chevron-down") +
    "</label>" +
    btn("New purchase order", () => editor("PO"), "plus", "primary") +
    "</div></div>" +
    firstSteps() +
    metricTiles(metrics) +
    '<div class="charts"><section class="card"><div class="split"><h2>Spend trend</h2>' +
    btn("View report", () => go("Reports"), "arrow-up-right", "link") +
    "</div>" +
    spendChart(period) +
    '</section><section class="card attention"><h2>Needs attention</h2>' +
    attention(7) +
    '</section></div><section class="card pipeline"><div class="split"><h2>Open work by stage</h2>' +
    btn("All orders", () => go("Purchase orders", "Open"), "arrow-right", "link") +
    "</div>" +
    chart.stages(pipeline, rounded) +
    '</section><div class="halves"><section class="card"><div class="split"><h2>Spend by category</h2><small>Last ' +
    period +
    " days</small></div>" +
    (categories.length
      ? chart.ranked(categories, { format: rounded, limit: 7 })
      : '<p class="empty">No orders were issued in this period.</p>') +
    '</section><section class="card"><div class="split"><h2>Arriving next</h2>' +
    btn("Receiving", () => go("Receiving", "Open"), "arrow-right", "link") +
    "</div>" +
    arriving() +
    '</section></div><section class="card table"><div class="split"><h2>Recent purchase orders</h2>' +
    btn("View all", () => go("Purchase orders"), "arrow-right", "link") +
    "</div>" +
    table(orderRows(db.orders.slice(0, 6))) +
    "</section>";
  $("#period").onchange = (e) => {
    period = +e.target.value;
    render();
  };
}
// Headline numbers that lead to the records behind them: icon, label, number, colour,
// note, page, filter, and whether the note is good or bad news.
function metricTiles(list) {
  return (
    '<div class="metrics">' +
    list
      .map(
        ([ic, label, n, c, note, p, f = "", tone = ""]) =>
          '<button class="card metric" ' +
          act(() => go(p, f)) +
          '><div><span class="tile ' +
          c +
          '">' +
          icon(ic) +
          "</span>" +
          label +
          "</div><strong>" +
          n +
          '</strong><small class="' +
          tone +
          '">' +
          esc(note) +
          "</small></button>",
      )
      .join("") +
    "</div>"
  );
}
// What a status means at a glance. Anything not listed is waiting for someone.
const tones = {
  green: [
    ...["Accepted", "Active", "Approved", "Available", "Awarded", "Converted"],
    ...["Covered", "Credited", "Matched", "Paid", "Received", "Recorded"],
    ...["Reviewed", "Signed"],
  ],
  blue: [
    ...["Counting", "In Ledger", "In progress", "In transit", "Open"],
    ...["Partly paid", "Scheduled", "Sourcing", "Upcoming"],
  ],
  purple: ["Issued", "Requested"],
  red: ["Expired", "High", "On hold", "Overdue", "Rejected", "Revised"],
  gray: [
    ...["Cancelled", "Depleted", "Disabled", "Draft", "Ended", "Terminated"],
    ...["Unreviewed", "Void", "Withdrawn"],
  ],
};
const tone = (s) =>
  Object.keys(tones).find((t) => tones[t].includes(s)) ?? "orange";
const badge = (s) =>
  '<span class="badge ' + tone(s) + '">' + esc(s) + "</span>";
function supplier(s) {
  const i =
    Math.max(
      0,
      db.suppliers.findIndex((v) => v.name === s),
    ) % 5;
  return (
    '<span class="vendor"><b class="' +
    ["blue", "orange", "purple", "gray", "green"][i] +
    '">' +
    icon(["triangle", "box", "hexagon", "layers", "leaf"][i]) +
    "</b>" +
    esc(s || "Unassigned") +
    "</span>"
  );
}
const row = (data, fn, status = "", extra = "") => ({
  data,
  fn,
  status,
  extra,
});
function orderRows(list) {
  return [
    [
      "Order number",
      "Supplier",
      "Order date",
      "Total amount",
      "Status",
      "Expected delivery",
    ],
    list.map((o) =>
      row(
        [
          esc(o.id),
          supplier(o.supplier),
          date(o.date),
          money(total(o)),
          badge(o.status),
          late(o)
            ? '<span class="danger">' + date(o.due) + "</span>"
            : date(o.due),
        ],
        () => detail(o),
        o.status,
        o.lines.map((l) => l.item).join(" ") +
          (open(o) ? " Open" : "") +
          (late(o) ? " Overdue" : ""),
      ),
    ),
  ];
}
function table([head, rows]) {
  return (
    '<div class="scroll"><table' +
    (head.length > 8 ? ' class="dense"' : "") +
    "><thead><tr>" +
    head.map((s) => "<th>" + esc(s) + "</th>").join("") +
    "<th></th></tr></thead><tbody>" +
    rows
      .map(
        (r) =>
          "<tr " +
          (r.fn ? act(r.fn) : "") +
          ">" +
          r.data
            .map(
              (d, i) =>
                "<td>" +
                (i === 0 && r.fn
                  ? '<button class="text">' + d + "</button>"
                  : d) +
                "</td>",
            )
            .join("") +
          "<td>" +
          (r.fn ? icon("chevron-right") : "") +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></div>" +
    (!rows.length ? '<p class="empty">No records to show.</p>' : "")
  );
}
// The first rows of a long list, and a button for the rest.
const unfolded = new Set();
function shortlist(name, [head, rows], limit, redraw) {
  const all = unfolded.has(name) || rows.length <= limit;
  return (
    table([head, all ? rows : rows.slice(0, limit)]) +
    (all
      ? ""
      : '<div class="rest">' +
        limit +
        " of " +
        rows.length +
        " shown" +
        btn("Show all", () => {
          unfolded.add(name);
          redraw();
        }) +
        "</div>")
  );
}
const reqRows = (list) => [
  ["Request", "Description", "Requester", "Needed by", "Estimate", "Status"],
  list.map((o) =>
    row(
      [
        esc(o.id),
        esc(o.lines[0].item),
        esc(o.requester),
        date(o.due),
        money(total(o)),
        badge(o.status),
      ],
      () => detail(o),
      o.status,
      [...o.lines.map((l) => l.item), o.supplier, o.project].join(" "),
    ),
  ),
];
const binList = () =>
  db.warehouses.flatMap((w) =>
    w.bins.map((b) => ({
      ...b,
      site: w.code,
      warehouse: w.name,
      path: w.code + "/" + b.code,
    })),
  );
function chooseBin(title, name, selected, x, locations = binList()) {
  return (
    "<label>" +
    title +
    '<select required name="' +
    name +
    '">' +
    locations
      .filter((b) => !b.quality)
      .map(
        (b) =>
          '<option value="' +
          esc(b.path) +
          '" ' +
          (selected === b.path ? "selected" : "") +
          ">" +
          esc(
            b.path +
              (b.available ? "" : " · Hold") +
              (x ? " · " + (x.balances[b.path] || 0) + " " + x.unit : ""),
          ) +
          "</option>",
      )
      .join("") +
    "</select></label>"
  );
}
function locationForm(isBin) {
  form(
    isBin ? "Add bin" : "Add warehouse",
    (isBin
      ? field(
          "Warehouse",
          "site",
          "",
          db.warehouses.map((w) => w.code),
        )
      : field("Warehouse name", "name")) +
      field(
        isBin ? "Bin code" : "Warehouse code",
        "code",
        "",
        "text",
        'required maxlength="20"',
      ) +
      (isBin
        ? field("Planning availability", "availability", "Available", [
            "Available",
            "Hold",
          ]) +
          '<p class="wide">Hold bins count toward physical stock only. Transfer stock out of hold to release it.</p>'
        : '<p class="wide">Every warehouse starts with an available GENERAL bin.</p>'),
    isBin ? "Save bin" : "Save warehouse",
    (v) =>
      change({
        type: isBin ? "bin" : "warehouse",
        data: { ...v, available: v.availability === "Available" },
      }),
  );
}
function scanner(onCode = lookup) {
  const box = document.createElement("dialog");
  box.innerHTML =
    '<div class="split"><h2>Scan barcode</h2><button type="button" id="stopScan">Close</button></div><p>Use a keyboard scanner, enter a code, or decode a label on this device.</p><form><input id="scanCode" required autofocus placeholder="SKU, barcode, lot or serial"><div class="controls"><button class="primary">Use code</button><button type="button" id="camera">Camera</button><button type="button" id="photo">Image file</button></div></form><input type="file" hidden id="scanFile" accept="image/*"><p role="status"></p><video muted playsinline style="max-width:100%"></video>';
  document.body.append(box);
  const el = (s) => box.querySelector(s),
    video = el("video"),
    status = el("[role=status]");
  let stream, loop;
  const stop = () => {
    clearInterval(loop);
    stream?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  box.onclose = () => {
    stop();
    box.remove();
  };
  el("#stopScan").onclick = () => box.close();
  const finish = (value) => {
    if (!box.open || !value.trim()) return;
    stop();
    box.close();
    onCode(value.trim());
  };
  el("form").onsubmit = (e) => {
    e.preventDefault();
    finish(el("#scanCode").value);
  };
  const canvas = document.createElement("canvas");
  function decode(source, w, h) {
    const scale = Math.min(1, 1600 / Math.max(w, h));
    canvas.width = w * scale;
    canvas.height = h * scale;
    canvas
      .getContext("2d")
      .drawImage(source, 0, 0, canvas.width, canvas.height);
    const z = window.ZXing;
    const bitmap = new z.BinaryBitmap(
      new z.HybridBinarizer(new z.HTMLCanvasElementLuminanceSource(canvas)),
    );
    const reader = new z.MultiFormatReader();
    reader.setHints(new Map());
    finish(reader.decodeWithState(bitmap).getText());
  }
  el("#photo").onclick = () => el("#scanFile").click();
  el("#scanFile").onchange = async (e) => {
    stop();
    let img;
    try {
      img = await createImageBitmap(e.target.files[0]);
      decode(img, img.width, img.height);
    } catch {
      status.textContent =
        "Could not read this label. Try a closer, sharper image or enter the code.";
    } finally {
      img?.close();
      e.target.value = "";
    }
  };
  el("#camera").onclick = async (e) => {
    stop();
    e.target.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (!box.open) return stop();
      video.srcObject = stream;
      await video.play();
      status.textContent = "Keep the label centered and steady.";
      loop = setInterval(() => {
        try {
          decode(video, video.videoWidth, video.videoHeight);
        } catch {}
      }, 300);
    } catch {
      stop();
      status.textContent =
        "Camera unavailable. Use HTTPS or localhost and allow camera access, or use an image or keyboard scanner.";
    } finally {
      e.target.disabled = false;
    }
  };
  box.showModal();
}
const tracked = (x) => x?.tracking && x.tracking !== "Quantity";
const traces = () => db.inventory.flatMap((x) => x.lots.map((l) => ({ x, l })));
const traceLabel = (l) =>
  [l.id, l.lot, l.serial, l.expiry && date(l.expiry)]
    .filter(Boolean)
    .join(" · ");
function lookup(value) {
  const eq = (s) => s && s.toUpperCase() === value.toUpperCase();
  const matches = traces().filter(({ l }) =>
    [l.id, l.lot, l.serial, l.barcode].some(eq),
  );
  const items = db.inventory.filter((x) => eq(x.id) || eq(x.barcode));
  if (matches.length + items.length === 1)
    return matches.length
      ? traceDetail(matches[0].x, matches[0].l)
      : stockDetail(items[0]);
  show(
    "Barcode lookup",
    "<p>" +
      esc(value) +
      "</p>" +
      (matches
        .map(({ x, l }) =>
          btn(
            x.id + " · " + traceLabel(l),
            () => traceDetail(x, l),
            "scan-barcode",
            "result",
          ),
        )
        .join("") +
        items
          .map((x) =>
            btn(x.id + " · " + x.name, () => stockDetail(x), "boxes", "result"),
          )
          .join("") || "<p>No matching labels or items.</p>") +
      btn("Scan again", () => scanner(), "scan-barcode"),
  );
}
function scanField(label, name, value = "") {
  return (
    '<div class="scanfield">' +
    field(label, name, value, "text", "") +
    btn(
      "Scan",
      () =>
        scanner((code) => {
          const input = modal.querySelector('[name="' + name + '"]');
          if (!input) return;
          input.value =
            name.startsWith("serials") && input.value
              ? input.value + ", " + code
              : code;
          dirty = true;
        }),
      "scan-barcode",
      "link",
    ) +
    "</div>"
  );
}
function traceFields(x, suffix = "") {
  return (
    (x.tracking.includes("Lot")
      ? scanField("Lot number", "lot" + suffix)
      : "") +
    (x.tracking.toLowerCase().includes("serial")
      ? scanField("Serials · comma separated", "serials" + suffix)
      : "") +
    field("Use through · optional", "expiry" + suffix, "", "date", "") +
    scanField("Label barcode · optional", "barcode" + suffix)
  );
}
function pickField(x, path, selected = "") {
  const batches = x.lots
    .filter((l) => l.bins[path])
    .sort(
      (a, b) =>
        (x.rotation === "FEFO"
          ? (a.expiry || "9999").localeCompare(b.expiry || "9999")
          : 0) || a.seq - b.seq,
    );
  return (
    '<label class="wide">Trace record<select name="trace"><option value="">Automatic · ' +
    x.rotation +
    "</option>" +
    batches
      .map(
        (l) =>
          '<option value="' +
          esc(l.id) +
          '" ' +
          (l.id === selected ? "selected" : "") +
          ">" +
          esc(traceLabel(l) + " · " + l.bins[path] + " · " + l.status) +
          "</option>",
      )
      .join("") +
    "</select></label>"
  );
}
function traceDetail(x, l) {
  const moves = db.movements.filter((m) => m.trace === l.id);
  const { components, products } = lineage(db, l.id);
  const related = traces().filter(
    (t) =>
      components.has(t.l.id) ||
      products.has(t.l.id) ||
      (t.l.id !== l.id && l.lot && x.id === t.x.id && l.lot === t.l.lot),
  );
  const relation = (t) =>
    components.has(t.l.id)
      ? "Component"
      : products.has(t.l.id)
        ? "Where used"
        : "Same lot";
  const rows = [
    ["When", "Bin", "Change", "Event", "Reference", "Work order", "By"],
    moves.map((m) =>
      row([
        moment(m.time),
        esc(m.bin),
        m.assigned ? "Assigned " + m.assigned : m.delta,
        esc(m.reason),
        esc(m.reference),
        esc(m.job),
        esc(m.by),
      ]),
    ),
  ];
  const bins = Object.entries(l.bins).filter(([, q]) => q);
  const movable = bins.find(
    ([path]) => !binList().some((b) => b.quality && b.path === path),
  );
  const inspection = inspections().find((q) => q.trace === l.id);
  const order = db.orders.find((o) => o.id === l.source.po);
  show(
    traceLabel(l),
    '<div class="split"><h3>' +
      esc(x.id + " · " + x.name) +
      "</h3>" +
      badge(l.status) +
      "</div><p>" +
      esc(
        [
          l.source.kind,
          l.source.supplier,
          l.source.po,
          l.source.receipt,
          l.barcode,
        ]
          .filter(Boolean)
          .join(" · "),
      ) +
      "<br>" +
      esc(
        bins.map(([path, q]) => path + " × " + q).join(" · ") ||
          "No remaining units",
      ) +
      "</p>" +
      '<div class="tools">' +
      btn("View item", () => stockDetail(x), "boxes") +
      (order ? btn(order.id, () => detail(order), "shopping-cart") : "") +
      (can("Receiver", "Planner")
        ? btn(
            l.hold ? "Release hold" : "Place hold",
            () =>
              form(
                l.hold ? "Release hold" : "Place hold",
                field("Reason", "reason") +
                  '<p class="wide">' +
                  (l.lot
                    ? "Applies to all records of this SKU and lot."
                    : "Applies to this serial.") +
                  "</p>",
                "Confirm",
                (v) =>
                  change({
                    type: "traceHold",
                    id: x.id,
                    trace: l.id,
                    hold: !l.hold,
                    reason: v.reason,
                  }),
              ),
            "shield",
          )
        : "") +
      (inspection
        ? btn(
            "Inspection " + inspection.id,
            () => qualityDetail(inspection),
            "clipboard-check",
          )
        : "") +
      (can("Receiver") && movable
        ? btn(
            "Record movement",
            () => movement(x, movable[0], l.id),
            "clipboard-list",
          )
        : "") +
      (can("Receiver") &&
      movable &&
      binList().filter((b) => !b.quality).length > 1
        ? btn(
            "Transfer",
            () => transferForm(x, movable[0], l.id),
            "arrow-left-right",
          )
        : "") +
      '</div><div class="split"><h3>Trace history</h3>' +
      btn("Export", () => csv(...rows), "download", "link") +
      "</div>" +
      table(rows) +
      (related.length
        ? '<div class="split"><h3>Product trace</h3>' +
          btn(
            "Export trace",
            () =>
              csv(
                [
                  "Relationship",
                  "SKU",
                  "Trace",
                  "Lot",
                  "Serial",
                  "Job",
                  "PO",
                  "Status",
                  "Bins",
                ],
                related.map((t) =>
                  row(
                    [
                      relation(t),
                      t.x.id,
                      t.l.id,
                      t.l.lot,
                      t.l.serial,
                      t.l.job,
                      t.l.source.po,
                      t.l.status,
                      Object.entries(t.l.bins)
                        .filter(([, n]) => n)
                        .map(([b, n]) => b + " × " + n)
                        .join(", "),
                    ].map(esc),
                  ),
                ),
              ),
            "download",
            "link",
          ) +
          "</div>" +
          related
            .map((t) =>
              btn(
                relation(t) + " · " + t.x.id + " · " + traceLabel(t.l),
                () => traceDetail(t.x, t.l),
                "link",
                "result",
              ),
            )
            .join("")
        : ""),
  );
}
function transferForm(x, from, trace) {
  const sources = binList().filter((b) => !b.quality && x.balances[b.path] > 0);
  const source = sources.find((b) => b.path === from)?.path || sources[0]?.path;
  form(
    "Transfer · " + x.id,
    chooseBin("From bin", "from", source, x, sources) +
      chooseBin(
        "To bin",
        "to",
        null,
        x,
        binList().filter((b) => b.path !== source),
      ) +
      whole(
        "Quantity (" + esc(x.unit) + ")",
        "qty",
        "",
        1,
        x.balances[source],
      ) +
      (tracked(x) ? pickField(x, source, trace) : "") +
      field("Reason or reference", "reason") +
      '<p class="wide">Posting moves stock immediately. Moving into a hold bin or outside the planning warehouse reduces supply available to production.</p>',
    "Post transfer",
    (v) =>
      change({
        type: "transfer",
        id: x.id,
        data: { ...v, qty: Number(v.qty) },
      }),
  );
  $("dialog [name=from]").onchange = (e) => {
    const src = e.target.value;
    if (tracked(x))
      $("dialog [name=trace]").parentElement.outerHTML = pickField(x, src);
    $("dialog [name=qty]").max = x.balances[src];
    $("dialog [name=to]").parentElement.outerHTML = chooseBin(
      "To bin",
      "to",
      null,
      x,
      binList().filter((b) => b.path !== src),
    );
  };
}
function binDetail(b) {
  const rows = db.inventory.filter(
    (x) => x.balances[b.path] || x.summary.byBin[b.path],
  );
  show(
    b.path,
    "<p>" +
      esc(b.warehouse) +
      " · " +
      (b.available ? "Available" : "Hold") +
      "</p>" +
      table([
        ["SKU", "Item", "On hand", "Incoming"],
        rows.map((x) =>
          row(
            [
              esc(x.id),
              esc(x.name),
              x.balances[b.path] || 0,
              x.summary.byBin[b.path] || 0,
            ],
            () => (b.quality ? go("Quality", b.path) : stockDetail(x, b.path)),
          ),
        ),
      ]) +
      (can("Receiver") && !b.quality && db.inventory.length
        ? "<h3>Record stock in this bin</h3>" +
          db.inventory
            .map((x) =>
              btn(
                x.id + " · " + x.name,
                () => movement(x, b.path),
                "package",
                "result",
              ),
            )
            .join("")
        : ""),
  );
}
const valueAmount = (n) => money(n / 100);
function costRows(item) {
  const list = item ? [item] : db.inventory;
  const rows = [];
  for (const x of list) {
    const events = db.movements.filter((m) => m.sku === x.id && m.cost);
    const opening = x.cost.opening;
    if (opening)
      events.push({
        time: opening.time,
        reason: opening.source,
        delta: opening.qty,
        by: "Migration",
        cost: {
          average: opening.value,
          fifo: opening.value,
          averageBalance: opening.value,
          fifoBalance: opening.value,
        },
      });
    for (const m of events)
      rows.push(
        row([
          moment(m.time),
          esc(x.id),
          esc(m.reason),
          esc(m.receipt || m.reference),
          esc(m.reference),
          esc(m.bin),
          esc(m.trace),
          m.delta,
          (m.landed || 0) / 100,
          m.cost.average / 100,
          m.cost.fifo / 100,
          m.cost.averageBalance / 100,
          m.cost.fifoBalance / 100,
          esc(db.currency),
          esc(m.by),
        ]),
      );
  }
  return [
    [
      "Time (UTC)",
      "SKU",
      "Event",
      "Source",
      "Reference",
      "Bin",
      "Trace",
      "Units",
      "Landed charges",
      "Average change",
      "FIFO change",
      "Average balance",
      "FIFO balance",
      "Currency",
      "By",
    ],
    rows,
  ];
}
function valuationOverview() {
  const items = db.inventory;
  const sum = (k) => items.reduce((s, x) => s + x.cost[k], 0);
  const average = sum("average"),
    fifo = sum("fifo");
  return (
    chart.stats([
      ["Weighted average", valueAmount(average)],
      ["FIFO", valueAmount(fifo)],
      ["FIFO less average", valueAmount(fifo - average)],
    ]) +
    "<p>All warehouses, including held and expired stock. Choose a SKU to review cost layers and movement values. Zero-cost units can understate both totals. Physical picking follows each item’s rotation rule.</p>" +
    (items.filter((x) => x.cost.average > 0).length > 2
      ? '<section class="card"><div class="split"><h2>Where the money is</h2><small>Weighted average</small></div>' +
        chart.ranked(
          items.map((x) => ({
            name: x.id + " · " + x.name,
            value: x.cost.average / 100,
          })),
          { format: rounded, limit: 10 },
        ) +
        "</section>"
      : "")
  );
}
function valuationRows() {
  return [
    [
      "SKU",
      "Item",
      "On hand",
      "Avg. per unit",
      "Weighted average",
      "FIFO",
      "Difference",
      "Review",
    ],
    db.inventory.map((x) => {
      const c = x.cost;
      const status = c.zero
        ? "Zero cost"
        : !c.active && !c.confirmed && x.onHand
          ? "Opening estimate"
          : c.estimated
            ? "Includes estimates"
            : "Recorded";
      return row(
        [
          esc(x.id),
          esc(x.name),
          x.onHand,
          x.onHand ? money(c.average / 100 / x.onHand, 4) : "—",
          valueAmount(c.average),
          valueAmount(c.fifo),
          valueAmount(c.fifo - c.average),
          badge(status),
        ],
        () => valueDetail(x),
        status,
      );
    }),
  ];
}
function valueDetail(x) {
  const c = x.cost;
  const [head, events] = costRows(x);
  const layers = c.layers.map((l) =>
    row([
      esc(made(l)),
      esc(l.source),
      l.qty,
      money(l.value / 100 / l.qty, 4),
      valueAmount(l.value),
    ]),
  );
  show(
    x.id + " · " + x.name,
    chart.stats([
      ["On hand", x.onHand + " " + esc(x.unit)],
      ["Weighted average", valueAmount(c.average)],
      ["FIFO", valueAmount(c.fifo)],
    ]) +
      "<h3>Remaining FIFO layers</h3>" +
      table([["Date", "Source", "Units", "Cost per unit", "Value"], layers]) +
      "<h3>Value movements · " +
      esc(db.currency) +
      "</h3>" +
      table([["Time", ...head.slice(1)], events]) +
      '<div class="controls">' +
      btn(
        "Export cost ledger",
        () => csv(head, events, x.id + "-costs"),
        "download",
      ) +
      (can("Finance") && x.onHand && !c.active && !c.confirmed
        ? btn(
            "Confirm opening cost",
            () =>
              form(
                "Confirm opening cost · " + x.id,
                '<p class="wide">This sets both opening values for ' +
                  x.onHand +
                  " units once. Enter the documented cost per unit and a source reference. The planning price stays unchanged.</p>" +
                  amount("Opening cost per unit", "price", "") +
                  field("Source reference", "reason"),
                "Confirm valuation",
                (data) => change({ type: "openingCost", id: x.id, data }),
              ),
            "check",
            "primary",
          )
        : "") +
      "</div>",
  );
}
function stockOverview() {
  const items = db.inventory;
  const cards = [
    ["boxes", "Tracked items", items.length, "blue"],
    [
      "package-search",
      "To replenish",
      items.filter((x) => x.summary.qty && !x.summary.waiting).length,
      "orange",
    ],
    ["refresh-cw", "Automatic", items.filter((x) => x.auto).length, "teal"],
    [
      "wallet",
      "Weighted average value",
      valueAmount(items.reduce((sum, x) => sum + x.cost.average, 0)),
      "purple",
    ],
  ];
  return (
    '<div class="metrics">' +
    cards
      .map(
        ([ic, label, n, c]) =>
          '<section class="card metric"><div><span class="tile ' +
          c +
          '">' +
          icon(ic) +
          "</span>" +
          label +
          "</div><strong>" +
          n +
          "</strong></section>",
      )
      .join("") +
    "</div><p>Choose an item to record a movement or set replenishment rules. Suggestions use the base production plan. Open Valuation to compare weighted average and FIFO costs.</p>" +
    (items.length
      ? chart.key([
          ["On hand"],
          ["On order", "coming"],
          ["Reorder point", "mark"],
        ])
      : "")
  );
}
const whole = (title, name, value, min = 0, max = 1000000) =>
  field(
    title,
    name,
    value,
    "number",
    'required step="1" min="' + min + '" max="' + max + '"',
  );
function stockForm(x) {
  form(
    x ? "Replenishment · " + x.id : "Add inventory item",
    (x
      ? ""
      : field("SKU", "id", "", "text", 'required maxlength="20"') +
        field("Unit", "unit", "ea") +
        whole("Opening stock", "onHand", 0)) +
      field("Item name", "name", x?.name) +
      field(
        "Tracking",
        "tracking",
        x?.tracking || "Quantity",
        x?.lots.length
          ? [x.tracking]
          : ["Quantity", "Lot", "Serial", "Lot + serial"],
      ) +
      field(
        "Incoming inspection",
        "inspection",
        x?.inspection ? "Required" : "Optional",
        ["Optional", "Required"],
      ) +
      field("Rotation", "rotation", x?.rotation || "FIFO", ["FIFO", "FEFO"]) +
      scanField("Item barcode", "barcode", x?.barcode) +
      '<p class="wide">After enabling tracking, identify opening stock before use. Tracking mode locks after the first record.</p>' +
      field("Planning warehouse", "site", x?.site || "All warehouses", [
        "All warehouses",
        ...db.warehouses.map((w) => w.code),
      ]) +
      chooseBin(
        "Default receiving bin",
        "defaultBin",
        x?.defaultBin,
        null,
        binList().filter((b) => b.available && (!x?.site || b.site === x.site)),
      ) +
      supplierInput(x?.supplier) +
      amount("Estimated unit cost", "price", x?.price ?? 0) +
      whole("Safety stock", "safety", x?.safety ?? 0) +
      whole("Reorder point", "point", x?.point ?? 0) +
      whole("Target stock", "target", x?.target ?? 1, 1) +
      whole("Order multiple", "multiple", x?.multiple ?? 1, 1) +
      whole("Lead time in weeks", "lead", x?.lead ?? 0, 0, 52) +
      field("Replenishment", "mode", x?.auto ? "Automatic" : "Manual", [
        "Manual",
        "Automatic",
      ]) +
      '<label class="wide tick"><input type="checkbox" name="nonProduction" ' +
      (x?.nonProduction ? "checked" : "") +
      "> Not used in production. New order lines for this item start with that mark.</label>" +
      '<p class="wide">Automatic mode submits a requisition for approval when stock reaches the reorder point or the base forecast predicts a shortage. Existing requests and orders block repeats.</p>',
    "Save item",
    (v) => {
      const data = {
        ...v,
        site: v.site === "All warehouses" ? "" : v.site,
        auto: v.mode === "Automatic",
        inspection: v.inspection === "Required",
        nonProduction: Object.hasOwn(v, "nonProduction"),
      };
      for (const k of [
        "price",
        "onHand",
        "point",
        "target",
        "safety",
        "lead",
        "multiple",
      ])
        if (k in data) data[k] = Number(data[k]);
      change({ type: "inventory", id: x?.id, data });
    },
  );
  $("dialog [name=site]").onchange = (e) => {
    $("dialog [name=defaultBin]").parentElement.outerHTML = chooseBin(
      "Default receiving bin",
      "defaultBin",
      x?.defaultBin,
      null,
      binList().filter(
        (b) =>
          b.available &&
          (e.target.value === "All warehouses" || b.site === e.target.value),
      ),
    );
  };
  draftEditor = { kind: "stock", id: x?.id };
}
function movement(x, path = x.defaultBin, trace = "") {
  form(
    "Record movement · " + x.id,
    chooseBin("Bin and current stock", "bin", path, x) +
      field(
        "Movement",
        "kind",
        x.unassigned[path] && !trace ? "Identify" : "Issue",
        tracked(x)
          ? ["Issue", "Add", "Count", "Identify", "Dispose"]
          : ["Issue", "Add", "Count"],
      ) +
      whole("Quantity (" + esc(x.unit) + ")", "qty", "") +
      field("Reason or reference", "reason") +
      (tracked(x)
        ? '<div id="trackingFields" class="fields wide"></div>'
        : '<p class="wide">Total across all bins ' +
          x.onHand +
          ". Issue subtracts and Add increases stock. Count submits a proposed adjustment for approval. Record order deliveries through Receiving.</p>"),
    "Post movement",
    (v) =>
      change({
        type: "movement",
        id: x.id,
        data: { ...v, qty: Number(v.qty) },
      }),
  );
  if (tracked(x)) {
    function refreshTrace() {
      const kind = $("dialog [name=kind]").value,
        bin = $("dialog [name=bin]").value;
      $("#trackingFields").innerHTML =
        (["Add", "Identify"].includes(kind)
          ? traceFields(x)
          : pickField(x, bin, trace)) +
        (["Issue", "Add"].includes(kind)
          ? scanField("Work order or build ID", "job")
          : "") +
        '<p class="wide">' +
        {
          Identify:
            "Assign existing units without increasing stock. Unidentified here " +
            (x.unassigned[bin] || 0),
          Add: "Adds new stock. Use the same build ID as component issues to link a finished product.",
          Count: "Select a record. Count differences require approval.",
          Dispose:
            "Select the exact record to remove, including expired stock.",
          Issue:
            "Automatic picks use " +
            x.rotation +
            " in this bin, skipping expired and held records. Enter a work order to link production.",
        }[kind] +
        "</p>";
      icons();
    }
    $("dialog [name=kind]").onchange = refreshTrace;
    $("dialog [name=bin]").onchange = refreshTrace;
    refreshTrace();
  }
}
// What was on the shelf at the end of each of the last thirteen weeks. The movements
// come with the newest first. An item that is new here has nothing to show yet.
function stockByWeek(x, moves) {
  if (!moves.length || Date.parse(moves.at(-1).time) > Date.now() - 12096e5)
    return "";
  const list = Array.from({ length: 13 }, (_, i) => {
    const on = day(7 * (i - 12)),
      end = Date.parse(on + "T23:59:59");
    return {
      name: soon(on),
      label: soon(on),
      value: moves.find((m) => Date.parse(m.time) <= end)?.balance ?? 0,
      ...(x.point && { before: x.point }),
    };
  });
  return (
    "<h3>On hand, week by week</h3>" +
    chart.columns(list, {
      title: "On hand at the end of each week",
      names: x.point ? [["On hand"], ["Reorder point now", "was"]] : [],
      format: (n) => n + " " + x.unit,
      short: String,
      whole: true,
    })
  );
}
function stockDetail(x, path = x.defaultBin) {
  const s = x.summary,
    doc = [...db.orders, ...db.requests].find((o) => o.id === s.waiting);
  const moves = db.movements.filter((m) => m.sku === x.id);
  const history = [
    [
      "Date",
      "Bin",
      "Change",
      "Bin balance",
      "Total",
      "Trace",
      "Reason",
      "Reference",
      "By",
    ],
    moves.map((m) =>
      row([
        moment(m.time),
        esc(m.bin),
        (m.delta > 0 ? "+" : "") + m.delta,
        m.binBalance ?? "—",
        m.balance,
        esc(m.trace),
        esc(m.reason),
        esc(m.reference),
        esc(m.by),
      ]),
    ),
  ];
  show(
    x.id + " · " + x.name,
    '<div class="split">' +
      supplier(x.supplier) +
      badge(x.auto ? "Automatic" : "Manual") +
      "</div>" +
      chart.stats([
        ["On hand", x.onHand + " " + esc(x.unit)],
        [
          "Available for production",
          x.available,
          x.site || "In all warehouses",
        ],
        ["On order", s.incoming],
        [
          "Inventory position",
          s.position,
          "Reorder at " + x.point + " · Target " + x.target,
        ],
      ]) +
      '<div class="wideLevel">' +
      chart.key([
        ["On hand"],
        ["On order", "coming"],
        ["Reorder point", "mark"],
      ]) +
      chart.level({
        used: x.onHand,
        coming: s.incoming,
        top: Math.max(x.target, 1),
        mark: x.point,
      }) +
      "</div><p>Elsewhere " +
      x.elsewhere +
      " · On hold " +
      (x.held + x.blocked) +
      (tracked(x)
        ? " · Expired " +
          x.expired +
          " · Unidentified " +
          x.pending +
          " · " +
          esc(x.tracking) +
          " · " +
          esc(x.rotation)
        : "") +
      " · Other scheduled receipts " +
      s.external +
      "<br>Safety stock " +
      x.safety +
      " · Order multiple " +
      x.multiple +
      " · Lead time " +
      x.lead +
      " weeks" +
      (s.planned
        ? "<br>Lowest projected balance " + s.minimum + " · Base plan"
        : "") +
      "</p><h3>" +
      s.reason +
      " · " +
      s.qty +
      " " +
      esc(x.unit) +
      "</h3>" +
      (s.qty
        ? "<p>Release by " +
          date(s.release) +
          " · Needed " +
          date(s.due) +
          " · Estimate " +
          money(s.qty * x.price) +
          "</p>"
        : "") +
      (s.hold
        ? '<p class="danger">' + esc(s.hold) + " · Review manually</p>"
        : "") +
      '<div class="tools">' +
      btn("View valuation", () => valueDetail(x), "calculator") +
      (centers().length && can("Finance")
        ? btn(
            "Funding · " + (x.center || "Unassigned"),
            () =>
              form(
                "Replenishment funding",
                fundingSelect(x.center),
                "Save funding",
                (data) => change({ type: "assignCenter", id: x.id, data }),
              ),
            "wallet",
          )
        : "") +
      (can("Buyer", "Planner")
        ? btn("Edit rules", () => stockForm(x), "settings") +
          (unused(x) ? btn("Remove item", () => removeForm(x)) : "")
        : "") +
      (can("Receiver")
        ? btn("Record movement", () => movement(x, path), "clipboard-list") +
          (binList().some((b) => !b.quality && x.balances[b.path] > 0) &&
          binList().filter((b) => !b.quality).length > 1
            ? btn(
                "Transfer",
                () => transferForm(x, x.balances[path] ? path : null),
                "arrow-left-right",
              )
            : "")
        : "") +
      (doc
        ? btn("View " + doc.id, () => detail(doc), "file-text", "primary")
        : btn(
            "Create requisition",
            () =>
              editor("PR", {
                supplier: x.supplier,
                category: "Materials",
                due: s.due,
                lines: [
                  {
                    sku: x.id,
                    item: x.name,
                    qty: s.qty || x.multiple,
                    unit: x.unit,
                    price: x.price,
                  },
                ],
              }),
            "plus",
            "primary",
          )) +
      "</div>" +
      stockByWeek(x, moves) +
      "<h3>Bin balances</h3>" +
      table([
        ["Bin", "On hand", "Incoming", "Planning"],
        binList()
          .filter(
            (b) =>
              b.path === x.defaultBin || x.balances[b.path] || s.byBin[b.path],
          )
          .map((b) =>
            row([
              esc(b.path),
              x.balances[b.path] || 0,
              s.byBin[b.path] || 0,
              b.available
                ? !x.site || x.site === b.site
                  ? "Available"
                  : "Other warehouse"
                : "Hold",
            ]),
          ),
      ]) +
      (tracked(x) ? "<h3>Lots and serials</h3>" + table(traceRows(x)) : "") +
      '<div class="split"><h3>Stock movements</h3>' +
      btn("Export", () => csv(...history), "download", "link") +
      "</div>" +
      table(history),
  );
}
const unused = (x) =>
  !db.plan?.materials.some((m) => m.id === x.id) &&
  !x.lots.length &&
  db.movements.every((m) => m.sku !== x.id || m.reason === "Opening balance") &&
  ![...db.requests, ...db.orders, ...counts()].some((o) =>
    o.lines.some((l) => l.sku === x.id),
  );
function removeForm(x) {
  form(
    "Remove " + x.id,
    '<p class="wide">This deletes ' +
      esc(x.name) +
      " and its opening stock of " +
      x.onHand +
      " " +
      esc(x.unit) +
      ". You can add the SKU again later.</p>",
    "Remove",
    () => change({ type: "removeItem", id: x.id }),
  );
}
function removePlan() {
  form(
    "Remove production plan",
    '<p class="wide">This removes ' +
      esc(db.plan.title) +
      " and its demand from this workspace. Inventory items, requests and orders stay. Use Export plan first if you want a copy.</p>",
    "Remove",
    () => change({ type: "clearPlan" }),
  );
}
function traceRows(item) {
  const jobs = new Map();
  for (const m of db.movements)
    if (m.job && m.trace)
      jobs.set(m.trace, [...(jobs.get(m.trace) || []), m.job]);
  return [
    [
      "Trace",
      "SKU",
      "Lot",
      "Serial",
      "Use through",
      "Remaining",
      "Status",
      "Source",
      "Work orders",
    ],
    traces()
      .filter(({ x }) => !item || item === x)
      .sort((a, b) =>
        (a.l.expiry || "9999").localeCompare(b.l.expiry || "9999"),
      )
      .map(({ x, l }) =>
        row(
          [
            esc(l.id),
            esc(x.id),
            esc(l.lot || "—"),
            esc(l.serial || "—"),
            l.expiry ? dated(l.expiry) : "—",
            Object.values(l.bins).reduce((s, n) => s + n, 0),
            badge(l.status),
            esc(
              [l.source.supplier, l.source.po, l.source.receipt]
                .filter(Boolean)
                .join(" · ") || l.source.kind,
            ),
            some([...new Set(jobs.get(l.id))]),
          ],
          () => traceDetail(x, l),
          l.status,
          [x.name, l.barcode, x.barcode, ...Object.keys(l.bins)].join(" "),
        ),
      ),
  ];
}
const centers = () => db.centers || [];
const budgets = () => db.budgets || [];
const pendingBudgets = () =>
  budgets().filter((b) => b.status === "Pending approval");
const balanceFor = (b) => db.budgetReport.balances.find((r) => r.id === b.id);
const fundingSelect = (selected = "", locked = false) =>
  '<label>Cost center<select name="center" ' +
  (locked ? "disabled" : "") +
  '><option value="">Unassigned</option>' +
  centers()
    .map(
      (c) =>
        '<option value="' +
        esc(c.code) +
        '" ' +
        (selected === c.code ? "selected" : "") +
        ">" +
        esc(c.code + " · " + c.department + " · " + c.name) +
        "</option>",
    )
    .join("") +
  "</select></label>";
function centerForm(c) {
  form(
    c ? "Edit " + c.code : "New cost center",
    field(
      "Code",
      "code",
      c?.code,
      "text",
      c ? "readonly" : "required maxlength=20",
    ) +
      field(
        "Department",
        "department",
        c?.department,
        "text",
        c ? "readonly" : "required",
      ) +
      field("Center name", "name", c?.name) +
      field(
        "Allowed purchaser logins",
        "buyers",
        c?.buyers.join(", "),
        "text",
        "",
      ) +
      '<p class="wide">Separate logins with commas. Leave blank for all Buyers and Requesters. Admins and automatic replenishment use the same spending limits.</p>',
    "Save center",
    (data) => change({ type: "costCenter", id: c?.code, data }),
  );
}
function centersPanel() {
  const manage = can("Finance");
  show(
    "Cost centers",
    table([
      ["Code", "Department", "Name", "Allowed purchasers"],
      centers().map((c) =>
        row(
          [
            esc(c.code),
            esc(c.department),
            esc(c.name),
            esc(c.buyers.join(", ") || "All"),
          ],
          manage ? () => centerForm(c) : null,
        ),
      ),
    ]) +
      (manage
        ? btn("Add cost center", () => centerForm(), "plus", "primary")
        : "") +
      "<h3>Replenishment funding</h3>" +
      table([
        ["SKU", "Material", "Center", "Estimated cost"],
        db.inventory.map((x) =>
          row(
            [
              esc(x.id),
              esc(x.name),
              esc(x.center || "Unassigned"),
              money(x.price),
            ],
            manage
              ? () =>
                  form(
                    "Funding · " + x.id,
                    fundingSelect(x.center),
                    "Save funding",
                    (data) => change({ type: "assignCenter", id: x.id, data }),
                  )
              : null,
          ),
        ),
      ]),
  );
}
function budgetForm(prior) {
  if (!centers().length) return centerForm();
  const departments = [...new Set(centers().map((c) => c.department))];
  form(
    prior ? "Revise " + prior.id : "New budget",
    field(
      "Department",
      "department",
      prior?.department,
      prior ? [prior.department] : departments,
    ) +
      amount(
        "Department ceiling",
        "limit",
        prior ? prior.limit / 100 : "",
        0.01,
      ) +
      field(
        "From",
        "start",
        prior?.start || day().slice(0, 4) + "-01-01",
        "date",
        prior ? "readonly" : "required",
      ) +
      field(
        "Through",
        "end",
        prior?.end || day().slice(0, 4) + "-12-31",
        "date",
        prior ? "readonly" : "required",
      ) +
      '<p class="wide">Center limits share the department ceiling. Use zero to block spending at a center. Approval replaces the prior version for the entire period.</p><div class="fields wide" id="allocations"></div>' +
      field("Business justification", "reason"),
    "Submit budget",
    (v) => {
      const allocations = Object.fromEntries(
        centers()
          .filter((c) => c.department === v.department)
          .map((c) => [c.code, v["limit_" + c.code]]),
      );
      change({
        type: "proposeBudget",
        id: prior?.id,
        data: {
          department: v.department,
          start: v.start,
          end: v.end,
          limit: v.limit,
          reason: v.reason,
          allocations,
        },
      });
    },
  );
  const select = $("dialog [name=department]");
  select.onchange = () => {
    $("#allocations").innerHTML = centers()
      .filter((c) => c.department === select.value)
      .map((c) =>
        amount(
          esc(c.code + " · " + c.name),
          "limit_" + c.code,
          (prior?.allocations.find((a) => a.code === c.code)?.limit || 0) / 100,
        ),
      )
      .join("");
  };
  select.onchange();
}
const budgetFigures = (s, show = valueAmount) =>
  [
    s.limit,
    s.reserved,
    s.committed,
    s.paid,
    s.free,
    s.base,
    s.scenario,
    s.free - s.scenario,
  ].map((n) => show(n));
const budgetHeads = [
  "Limit",
  "Reserved",
  "Committed",
  "Paid",
  "Available",
  "Base needs",
  "Scenario needs",
  "Projected",
];
function budgetRows() {
  return [
    ["Budget", "Department", "Period", ...budgetHeads, "Status"],
    budgets().map((b) => {
      const s = balanceFor(b);
      return row(
        [
          esc(b.id),
          esc(b.department),
          soon(b.start) + " – " + date(b.end),
          ...(s
            ? budgetFigures(s, (n) => near(n / 100))
            : [near(b.limit / 100), ...Array(7).fill("—")]),
          badge(b.status),
        ],
        () => budgetDetail(b),
        b.status,
        b.allocations.map((a) => a.code).join(" "),
      );
    }),
  ];
}
function fundingRows(list) {
  return [
    ["Document", "Center", "Supplier", "Delivery", "Stage", "Amount"],
    list.map((e) =>
      row(
        [
          esc(e.id),
          esc(e.center || "Unassigned"),
          esc(e.supplier),
          dated(e.due),
          esc(e.stage),
          valueAmount(e.amount),
        ],
        () => detail([...db.requests, ...db.orders].find((o) => o.id === e.id)),
      ),
    ),
  ];
}
function budgetDetail(b) {
  const s = balanceFor(b),
    reviewable =
      b.status === "Pending approval" &&
      can("Approver") &&
      canReview(b.author.uid);
  const decide = (type, label) =>
    form(label + " · " + b.id, field("Review note", "reason"), label, (data) =>
      change({ type, id: b.id, data }),
    );
  const allocations = [
    ["Center", ...budgetHeads],
    (s || b).allocations.map((a) =>
      row([
        esc(a.code),
        ...(s
          ? budgetFigures(a)
          : [valueAmount(a.limit), ...Array(7).fill("—")]),
      ]),
    ),
  ];
  const docs = fundingRows(
    db.budgetReport.entries.filter((e) => e.budget === b.id),
  );
  show(
    b.id + " · " + b.department,
    chart.stats([
      ["Limit", valueAmount(b.limit)],
      ["Period", soon(b.start) + " – " + date(b.end)],
      ["Status", badge(b.status)],
    ]) +
      "<p>" +
      esc(b.author.by + " · " + b.reason) +
      (b.prior ? " · Revises " + esc(b.prior) : "") +
      "</p>" +
      (b.review
        ? "<p>" +
          esc(
            b.review.by +
              " · " +
              b.review.reason +
              " · " +
              made(b.review),
          ) +
          "</p>"
        : "") +
      table(allocations) +
      '<div class="tools">' +
      (reviewable
        ? btn("Reject budget", () =>
            decide("rejectBudget", "Confirm rejection"),
          ) +
          btn(
            "Approve budget",
            () => decide("approveBudget", "Confirm approval"),
            "check",
            "primary",
          )
        : "") +
      (s && can("Finance")
        ? btn("Revise budget", () => budgetForm(b), "pencil")
        : "") +
      (s
        ? btn(
            "Export centers",
            () => csv(...allocations, b.id + "-centers"),
            "download",
          ) +
          btn(
            "Export documents",
            () => csv(...docs, b.id + "-documents"),
            "download",
          )
        : "") +
      "</div>" +
      (s ? "<h3>Funding ledger</h3>" + table(docs) : ""),
  );
}
function budgetForecast() {
  const { entries, forecast } = db.budgetReport;
  const months = new Map();
  function add(e, key) {
    const date = e.due.slice(0, 7);
    if (!months.has(date))
      months.set(date, {
        reserved: 0,
        committed: 0,
        paid: 0,
        base: 0,
        scenario: 0,
      });
    months.get(date)[key] += e.amount;
  }
  entries.forEach((e) => add(e, e.stage));
  forecast.forEach((e) => add(e, e.mode));
  const month = (m, size) =>
    new Date(m + "-15T12:00").toLocaleDateString("en-US", {
      month: size,
      year: "numeric",
    });
  const scenario = [...months.values()].some((e) => e.base !== e.scenario);
  const columns = [...months.keys()].sort().map((m) => {
    const e = months.get(m),
      funded = e.reserved + e.committed + e.paid;
    return {
      name: month(m, "long"),
      label: month(m, "short").split(" ")[0],
      value: (funded + e.scenario) / 100,
      part: funded / 100,
      ...(scenario && { before: (funded + e.base) / 100 }),
    };
  });
  const monthly = [
    [
      "Delivery month",
      "Reserved",
      "Committed",
      "Paid",
      "Base total",
      "Scenario total",
    ],
    [...months.keys()].sort().map((m) => {
      const e = months.get(m),
        funded = e.reserved + e.committed + e.paid;
      return row([
        '<data value="' + m + '">' + month(m, "short") + "</data>",
        ...[
          e.reserved,
          e.committed,
          e.paid,
          funded + e.base,
          funded + e.scenario,
        ].map(valueAmount),
      ]);
    }),
  ];
  const items = [
    [
      "Plan",
      "Need date",
      "SKU",
      "Center",
      "Budget",
      "Units",
      "Unit cost",
      "Value",
    ],
    forecast.map((e) =>
      row([
        e.mode,
        dated(e.due),
        esc(e.sku),
        esc(e.center || "Unassigned"),
        esc(e.budget || "Unfunded"),
        e.qty,
        e.price || "Missing",
        e.price ? e.amount / 100 : "—",
      ]),
    ),
  ];
  show(
    "Financial forecast",
    "<p>All delivery months, including unassigned documents. Each total combines documents with the remaining production needs for that scenario. Missing prices contribute zero.</p>" +
      chart.columns(columns, {
        title: "Spend by delivery month",
        names: [
          ["Production needs still to order", "coming"],
          ["On requests and orders"],
          ...(scenario ? [["Without the scenario", "was"]] : []),
        ],
        format: rounded,
        short: brief,
      }) +
      table(monthly) +
      '<div class="controls">' +
      btn(
        "Export months",
        () => csv(...monthly, "Monthly-forecast"),
        "download",
      ) +
      btn("Export needs", () => csv(...items, "Production-needs"), "download") +
      "</div><h3>Additional production needs</h3>" +
      table(items),
  );
}
function budgetOverview() {
  const { balances, forecast, entries } = db.budgetReport;
  const noBudget = entries.filter((e) => !e.budget);
  const risk = balances.filter((b) =>
    [b, ...b.allocations].some((a) => a.free < a.scenario),
  );
  const control = () =>
    form(
      "Budget controls",
      field(
        "Cost center on new purchases",
        "mode",
        db.enforceBudgets ? "Required" : "Optional",
        ["Required", "Optional"],
      ) +
        '<p class="wide">Assigned purchases always follow approved limits. Required also blocks unassigned submissions, approvals, issues and automatic requests.</p>',
      "Save controls",
      (v) =>
        change({
          type: "budgetControl",
          data: { enabled: v.mode === "Required" },
        }),
    );
  return (
    '<div class="tools">' +
    btn("Cost centers", centersPanel, "building-2") +
    btn("Financial forecast", budgetForecast, "chart-column") +
    btn(
      "Unfunded documents · " + noBudget.length,
      () => show("Unfunded documents", table(fundingRows(noBudget))),
      "file-text",
    ) +
    (can() ? btn("Budget controls", control, "settings") : "") +
    "</div>" +
    "<p>Cost centers are " +
    (db.enforceBudgets ? "required" : "optional") +
    ". Open a department budget for center balances and source documents. Available funds exclude reservations, commitments and payments.</p>" +
    chart.stats([
      ["Approved periods", balances.length],
      ["At risk", risk.length],
      [
        "Unfunded scenario needs",
        valueAmount(
          forecast
            .filter((e) => e.mode === "scenario" && !e.budget)
            .reduce((s, e) => s + e.amount, 0),
        ),
      ],
      [
        "Missing prices",
        new Set(forecast.filter((e) => !e.price).map((e) => e.sku)).size,
      ],
    ]) +
    budgetUse(balances)
  );
}
// How much of each budget that runs today is spoken for, with its cost centers.
function budgetUse(balances) {
  const running = balances.filter((b) => b.start <= day() && day() <= b.end);
  const line = (name, b) =>
    "<li><span>" +
    esc(name) +
    "</span>" +
    chart.level({
      used: b.committed + b.paid,
      coming: b.reserved,
      top: b.limit,
    }) +
    "<strong>" +
    chart.share(b.committed + b.paid + b.reserved, b.limit) +
    "</strong><small>" +
    brief(b.free / 100) +
    " left</small></li>";
  return running.length
    ? '<section class="card"><div class="split"><h2>In use now</h2></div>' +
        chart.key([["Committed"], ["Reserved", "coming"]]) +
        '<div class="uses">' +
        running
          .map(
            (b) =>
              "<div><h3>" +
              esc(b.department) +
              "<small>" +
              rounded(b.limit / 100) +
              " through " +
              soon(b.end) +
              '</small></h3><ul class="use">' +
              line("All centers", b) +
              b.allocations.map((a) => line(a.code, a)).join("") +
              "</ul></div>",
          )
          .join("") +
        "</div></section>"
    : "";
}
// Ledger's budgets are for accounts, not departments, so they are only shown here.
// How much of one is used is known only in Ledger.
function accountBudgets() {
  if (!ledgerBudgets) return "";
  const { error, rows } = ledgerBudgets;
  const today = day();
  const state = (b) =>
    b.end < today ? "Ended" : b.start > today ? "Upcoming" : "Active";
  const order = ["Active", "Upcoming", "Ended"];
  const list = rows
    .map((b) => ({ ...b, state: state(b) }))
    .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
  return (
    '<section class="card table needs"><div class="toolbar"><h2>Budgets in Ledger</h2></div>' +
    (error
      ? '<p class="danger">The budgets from Ledger could not be used: ' +
        esc(error) +
        " The list below may be out of date.</p>"
      : "") +
    (list.length
      ? "<p>Set in Ledger for whole accounts. They don't limit orders here. Ledger shows how much of each is used.</p>" +
        shortlist(
          "ledgerBudgets",
          [
            ["Account", "Period", "Amount", "Status"],
            list.map((b) =>
              row([
                esc(b.account + (b.name ? " · " + b.name : "")),
                date(b.start) + " – " + date(b.end),
                money(b.amount, 2, b.currency),
                badge(b.state),
              ]),
            ),
          ],
          12,
          render,
        )
      : error
        ? ""
        : '<p class="empty">Ledger shares no budgets. To show one here, open it in Ledger under Budgets and tick the box that shares it with the other apps.</p>') +
    "</section>"
  );
}
const counts = () => db.counts || [];
const pendingCounts = () =>
  counts().filter((a) => a.status === "Pending approval");
const pendingTotal = () =>
  pending().length +
  pendingCounts().length +
  pendingContracts().length +
  pendingBudgets().length;
const scopeName = (a) =>
  [a.scope.location || "All warehouses", a.scope.sku]
    .filter(Boolean)
    .join(" · ");
const countMoney = (a, n) => money(n, 2, a.currency);
const variance = (a, test = () => true) =>
  a.lines.reduce((s, l) => s + (test(l) ? l.cents || 0 : 0), 0) / 100;
const countLabel = (l) =>
  [
    l.sku,
    l.name,
    l.bin,
    l.lot,
    l.serial,
    l.trace,
    l.tracking !== "Quantity" && !l.trace ? "Unidentified" : "",
  ]
    .filter(Boolean)
    .join(" · ");
function startSheet(previous) {
  const all = "All warehouses",
    every = "All items";
  form(
    "Start inventory count",
    field("Count type", "kind", previous?.kind || "Cycle count", [
      "Cycle count",
      "Physical audit",
    ]) +
      field("Warehouse or bin", "location", previous?.scope.location || all, [
        all,
        ...db.warehouses.map((w) => w.code),
        ...binList().map((b) => b.path),
      ]) +
      field("SKU", "sku", previous?.scope.sku || every, [
        every,
        ...db.inventory.map((x) => x.id),
      ]) +
      whole(
        "Repeat after days (0 for one-time)",
        "interval",
        previous?.interval || 0,
        0,
        365,
      ) +
      '<p class="wide">Choose a SKU or location for a cycle count. A physical audit covers all items in one or all warehouses. Pause movements in the selected area until review is complete.</p>',
    "Start count",
    (v) =>
      change({
        type: "startCount",
        data: {
          ...v,
          location: v.location === all ? "" : v.location,
          sku: !v.sku || v.sku === every ? "" : v.sku,
          interval: Number(v.interval || 0),
        },
      }),
  );
  const f = $("dialog form").elements;
  f.kind.onchange = () => {
    const full = f.kind.value === "Physical audit";
    f.sku.disabled = f.interval.disabled = full;
    for (const opt of f.location.options)
      opt.disabled = full && opt.value.includes("/");
    if (full && f.location.value.includes("/")) f.location.value = all;
  };
  f.kind.onchange();
}
function countRows() {
  return [
    [
      "Count",
      "Scope",
      "Counter",
      "Started",
      "Lines counted",
      "Variances",
      "Net value",
      "Next due",
      "Status",
    ],
    counts().map((a) =>
      row(
        [
          esc(a.id),
          esc(a.kind + " · " + scopeName(a)),
          esc(a.owner.name),
          made(a.owner),
          a.lines.filter((l) => l.actual != null).length +
            " / " +
            a.lines.length,
          a.submitted ? a.lines.filter((l) => l.delta).length : "—",
          a.submitted ? countMoney(a, variance(a)) : "—",
          a.next ? date(a.next) : "—",
          badge(a.status),
        ],
        () => countDetail(a),
        a.status,
        a.lines.map(countLabel).join(" "),
      ),
    ),
  ];
}
function countDetail(a) {
  const id = a.id,
    editing = a.status === "Counting",
    owner = a.owner.id === user.id;
  const intro =
    '<p class="wide">' +
    esc(scopeName(a) + " · " + a.owner.name + " · " + a.status) +
    "</p>";
  const decide = (type, label) =>
    form(label + " · " + id, field("Review note", "reason"), label, (data) =>
      change({ type, id, data }),
    );
  const cancel =
    editing && (owner || can())
      ? btn("Cancel count", () => decide("cancelCount", "Confirm cancellation"))
      : "";
  if (editing && owner && can("Receiver")) {
    const values = (v) =>
      a.lines.map((l, i) => (v["n" + i] === "" ? null : Number(v["n" + i])));
    form(
      id + " · " + a.kind,
      intro +
        '<p class="wide">Enter physical quantities, including zeros. Save partial counts to resume later. Submit all lines. Differences need a reason.</p>' +
        a.lines
          .map((l, i) =>
            field(
              esc(countLabel(l) + " (" + l.unit + ")"),
              "n" + i,
              l.actual ?? "",
              "number",
              'min="0" step="1" max="' + (l.serial ? 1 : 1000000) + '"',
            ),
          )
          .join("") +
        field(
          "Notes, or the reason for differences",
          "reason",
          a.draftNote || "",
          "text",
          'maxlength="250"',
        ),
      "Submit count",
      (v) =>
        change({
          type: "submitCount",
          id,
          data: { values: values(v), reason: v.reason },
        }),
      '<div class="tools">' +
        btn(
          "Save progress",
          () => {
            const f = $("dialog form");
            if (!f.reportValidity()) return;
            const v = Object.fromEntries(new FormData(f));
            change({
              type: "saveCount",
              id,
              data: { values: values(v), reason: v.reason },
            });
          },
          "save",
        ) +
        cancel +
        "</div>",
    );
    return;
  }
  const review =
    a.status === "Pending approval" &&
    (!owner || selfReview(db, user)) &&
    can("Approver");
  const report = [
    ["Item / location / trace", "Book", "Counted", "Variance", "Cost", "Value"],
    a.lines.map((l) =>
      row([
        esc(countLabel(l)),
        l.expected,
        l.actual ?? "—",
        l.delta ?? "—",
        countMoney(a, l.price),
        l.cents == null ? "—" : countMoney(a, l.cents / 100),
      ]),
    ),
  ];
  const exportLines = () =>
    csv(
      [
        "Reference",
        "Status",
        "Counter",
        "Submitted",
        "Reason",
        "Reviewer",
        "Decision time",
        "Review note",
        "SKU",
        "Bin",
        "Trace",
        "Lot",
        "Serial",
        "Expiry",
        "Unit",
        "Book",
        "Counted",
        "Variance",
        "Unit cost",
        "Value",
        "Currency",
      ],
      a.lines.map((l) =>
        row(
          [
            id,
            a.status,
            a.owner.name,
            a.submitted,
            a.reason,
            a.review?.name,
            a.review?.time,
            a.review?.reason,
            l.sku,
            l.bin,
            l.trace,
            l.lot,
            l.serial,
            l.expiry,
            l.unit,
            l.expected,
            l.actual,
            l.delta,
            l.price,
            l.cents / 100,
            a.currency,
          ].map(esc),
        ),
      ),
      id + "-variances",
    );
  show(
    id + " · " + a.kind,
    intro +
      (a.submitted
        ? "<p>" +
          esc(a.reason) +
          "</p>" +
          chart.stats([
            [
              "Shortage",
              countMoney(
                a,
                variance(a, (l) => l.delta < 0),
              ),
            ],
            [
              "Overage",
              countMoney(
                a,
                variance(a, (l) => l.delta > 0),
              ),
            ],
            ["Net", countMoney(a, variance(a))],
          ])
        : "") +
      table(report) +
      (a.review
        ? "<p>" +
          esc(a.review.name + " · " + a.review.time + " · " + a.review.reason) +
          "</p>"
        : "") +
      '<div class="controls">' +
      cancel +
      (a.submitted ? btn("Export variances", exportLines, "download") : "") +
      (review
        ? btn("Reject", () => decide("rejectCount", "Confirm rejection")) +
          btn(
            "Approve adjustment",
            () => decide("approveCount", "Confirm adjustment"),
            "check",
            "primary",
          )
        : "") +
      (!editing && can("Receiver")
        ? btn("Count again", () => startSheet(a), "repeat")
        : "") +
      "</div>",
  );
}
function countOverview() {
  const due = counts().filter(
    (a, i) =>
      a.next &&
      a.next <= day() &&
      !counts()
        .slice(0, i)
        .some(
          (n) =>
            n.status !== "Cancelled" &&
            n.status !== "Rejected" &&
            n.scope.sku === a.scope.sku &&
            n.scope.location === a.scope.location &&
            n.scope.trace === a.scope.trace,
        ),
  );
  return (
    '<p>Open a count to enter quantities or inspect variances. Only approved adjustments change stock and Demand Desk forecasts.</p><div class="tools">' +
    ["Counting", "Pending approval", "Approved", "Rejected"]
      .map((status) =>
        btn(
          status + " · " + counts().filter((a) => a.status === status).length,
          () => go("Counts", status),
        ),
      )
      .join("") +
    due
      .map((a) =>
        btn("Due · " + scopeName(a), () => countDetail(a), "calendar-clock"),
      )
      .join("") +
    "</div>"
  );
}
const cardFor = (name) => db.scorecards.find((s) => s.name === name);
const onTime = (s) => (s.rate == null ? "—" : s.rate + "%");
const riskBadge = (name) => {
  const s = cardFor(name);
  return s ? badge(s.risk) : "—";
};
function scoreRows() {
  return [
    [
      "Supplier",
      "POs",
      "Committed",
      "On time",
      "Late",
      "Overdue",
      "Actions",
      "Net PPV",
      "Follow-up",
      "Risk",
      "Qualification",
      "Renewal",
    ],
    db.scorecards.map((s) =>
      row(
        [
          esc(s.name),
          s.orders.length,
          near(s.spend / 100),
          onTime(s) +
            (s.rate == null ? "" : chart.level({ used: s.rate, top: 100 })),
          s.late,
          s.overdue,
          s.corrective,
          s.priced ? near(s.ppv / 100) : "—",
          s.review?.due ? date(s.review.due) : "—",
          badge(s.risk),
          esc(s.qualification.status),
          s.qualification.next ? date(s.qualification.next) : "—",
        ],
        () => scoreDetail(s),
        s.risk,
        [
          ...s.materials,
          ...s.orders.map((o) => o.id),
          s.reviewDue ? "Follow-up due" : "",
          s.qualification.blocked || s.qualification.warning
            ? "Compliance alert"
            : "",
        ].join(" "),
      ),
    ),
  ];
}
function scoreOverview() {
  const cards = db.scorecards;
  const sum = (k) => cards.reduce((t, s) => t + s[k], 0);
  const measured = sum("onTime") + sum("late") + sum("overdue");
  return (
    chart.stats([
      [
        "On-time deliveries",
        chart.share(sum("onTime"), measured),
        sum("onTime") + " of " + measured + " orders",
      ],
      ["Overdue now", sum("overdue")],
      [
        "Net price variance",
        sum("priced") ? valueAmount(sum("ppv")) : "—",
        sum("ppv") > 0 ? "Paid above benchmark" : "At or below benchmark",
      ],
      ["Lines without benchmark", sum("missing")],
    ]) +
    "<p>All committed POs. On-time delivery requires full receipt by the due date. Open overdue orders count as misses. Positive purchase price variance (PPV) means PO prices exceeded the benchmark. Choose a supplier to inspect the source orders.</p>" +
    '<div class="tools">' +
    ["High", "Watch", "Follow-up due"]
      .map((k) =>
        btn(
          k +
            " · " +
            cards.filter((s) =>
              k === "Follow-up due" ? s.reviewDue : s.risk === k,
            ).length,
          () => go("Scorecards", k),
        ),
      )
      .join("") +
    "</div>"
  );
}
function riskForm(s) {
  form(
    "Risk review · " + s.name,
    field("Assessment", "level", s.review?.level || "Watch", [
      "Watch",
      "High",
      "Reviewed",
    ]) +
      field(
        "Follow-up",
        "due",
        s.review?.due >= day() ? s.review.due : day(14),
        "date",
      ) +
      field("Findings and next action", "reason") +
      '<p class="wide">Reviewed clears the manual flag. Overdue orders still trigger Watch. Risk flags are advisory and do not block orders.</p>',
    "Save review",
    (data) => change({ type: "supplierRisk", id: s.name, data }),
  );
  const f = $("dialog form").elements;
  f.level.onchange = () => {
    f.due.disabled = f.level.value === "Reviewed";
  };
  f.level.onchange();
}
function scoreDetail(s) {
  const vendor = db.suppliers.find((v) => v.name === s.name);
  const orders = new Map(db.orders.map((o) => [o.id, o]));
  const ppv = [
    [
      "Order",
      "Item",
      "Received",
      "Unit",
      "PO price",
      "Benchmark",
      "Source",
      "PPV (" + esc(db.currency) + ")",
    ],
    s.orders.flatMap((o) =>
      orders
        .get(o.id)
        .lines.map((l, i) =>
          row(
            [
              esc(o.id),
              esc(l.sku || l.item),
              l.received,
              esc(l.unit),
              l.price,
              l.benchmark?.price ?? "—",
              esc(l.benchmark?.source || "—"),
              o.lines[i] == null ? "—" : o.lines[i] / 100,
            ],
            () => detail(orders.get(o.id)),
          ),
        ),
    ),
  ];
  const delivery = [
    ["Order", "Due", "Completed", "Delivery", "Committed"],
    s.orders.map((o) =>
      row(
        [
          esc(o.id),
          dated(o.due),
          when(o.completed),
          esc(o.outcome),
          money(total(orders.get(o.id))),
        ],
        () => detail(orders.get(o.id)),
      ),
    ),
  ];
  show(
    s.name,
    chart.stats([
      ["On time", onTime(s)],
      ["Overdue", s.overdue],
      ["Net price variance", s.priced ? valueAmount(s.ppv) : "—"],
      ["Risk", badge(s.risk)],
    ]) +
      "<p>" +
      s.onTime +
      " on time · " +
      s.late +
      " late · " +
      s.unknown +
      " missing completion dates · " +
      s.missing +
      " received lines without benchmarks</p>" +
      (s.signals.length
        ? "<p>Risk signals · " + esc(s.signals.join(" · ")) + "</p>"
        : "") +
      (vendor && can("Buyer", "Quality", "Approver")
        ? btn(
            "Qualification file",
            () => qualificationFile(vendor.name),
            "shield-check",
          )
        : "") +
      (s.materials.length
        ? "<p>Materials · " + esc(s.materials.join(", ")) + "</p>"
        : "") +
      '<div class="tools">' +
      (can("Buyer")
        ? btn("Review risk", () => riskForm(s), "shield-check", "primary")
        : "") +
      (vendor
        ? btn("Supplier details", () => vendorForm(vendor), "building-2")
        : "") +
      btn(
        "Export deliveries",
        () => csv(...delivery, "Deliveries-" + s.name),
        "download",
      ) +
      btn("Export PPV", () => csv(...ppv, "PPV-" + s.name), "download") +
      "</div>" +
      "<h3>Risk reviews</h3>" +
      ((vendor?.riskHistory || [])
        .map(
          (h) =>
            "<p>" +
            badge(h.level) +
            " " +
            esc(h.by) +
            " · " +
            esc(made(h)) +
            (h.due ? " · Follow-up " + date(h.due) : "") +
            "<br>" +
            esc(h.reason) +
            "</p>",
        )
        .join("") || "<p>No manual reviews recorded.</p>") +
      "<h3>Delivery history</h3>" +
      table(delivery) +
      "<h3>Purchase price variance</h3><p>Received quantity × (PO price − benchmark at issue). Excludes landed charges and lines without a benchmark.</p>" +
      table(ppv),
  );
}
const inspections = () => db.quality || [];
const pendingQuality = (q) => q.status === "Pending inspection";
const scarOpen = (q) => q.scar && q.scar.status !== "Closed";
const heldQuality = (q) => (q.shipment ? 0 : (q.rejected ?? q.qty));
function qualityRows() {
  return [
    [
      "Inspection",
      "Receipt",
      "PO",
      "Supplier",
      "SKU",
      "Lot / serial",
      "Received",
      "Accepted",
      "Rejected",
      "Quarantined",
      "Status",
      "Return",
      "Corrective action",
      "Target",
    ],
    inspections().map((q) =>
      row(
        [
          esc(q.id),
          esc(q.receipt),
          esc(q.po),
          esc(q.supplier),
          esc(q.sku),
          esc([q.lot, q.serial].filter(Boolean).join(" / ") || "—"),
          q.qty,
          q.accepted ?? "—",
          q.rejected ?? "—",
          heldQuality(q),
          badge(q.status),
          esc(q.rtv || "—"),
          q.scar ? esc(q.scar.id + " · " + q.scar.status) : "—",
          q.scar?.due ? dated(q.scar.due) : "—",
        ],
        () => qualityDetail(q),
        q.status,
        [
          q.path,
          q.destination,
          q.sku,
          q.trace,
          q.authorization?.reference,
          q.shipment?.reference,
          q.credit?.reference,
          scarOpen(q) ? "Corrective actions" : "",
          scarOpen(q) && q.scar.due <= day() ? "Follow-up due" : "",
        ].join(" "),
      ),
    ),
  ];
}
function qualityOverview() {
  const groups = [
    ["Pending inspection", pendingQuality],
    ["Rejected", (q) => q.status === "Rejected"],
    ["Return authorized", (q) => q.status === "Return authorized"],
    ["Awaiting credit", (q) => q.status === "Awaiting credit"],
    ["Corrective actions", scarOpen],
    ["Follow-up due", (q) => scarOpen(q) && q.scar.due <= day()],
  ];
  return (
    '<p>Choose Inspect during receiving or require it under Inventory → Edit rules. Quarantine keeps units out of production until accepted. Open a record to inspect, return, or verify corrective action.</p><div class="tools">' +
    groups
      .map(([label, test]) =>
        btn(label + " · " + inspections().filter(test).length, () =>
          go("Quality", label),
        ),
      )
      .join("") +
    "</div>"
  );
}
function qualityDetail(q) {
  const id = q.id,
    credit = valueAmount((q.rejected || 0) * q.unitCents);
  const submit = (type, label, body) =>
    form(label + " · " + id, body, label, (v) =>
      change({
        type,
        id,
        data: type === "inspect" ? { ...v, accepted: Number(v.accepted) } : v,
      }),
    );
  const action = (type, label, body) =>
    btn(label, () => submit(type, label, body), "check", "primary");
  const history = [
    ["Received", q.received],
    ["Inspection", q.inspected],
    ["Authorization", q.authorization],
    ["Shipment", q.shipment],
    ["Credit", q.credit],
    ["Supplier response", q.scar?.response],
    ["Verification", q.scar?.verification],
  ]
    .filter(([, v]) => v)
    .map(([label, v]) =>
      row([
        label,
        esc(v.by),
        esc(made(v)),
        esc(
          [v.reference, v.findings, v.cause, v.action, v.evidence]
            .filter(Boolean)
            .join(" · "),
        ),
      ]),
    );
  show(
    q.id + " · " + q.sku,
    '<div class="split"><h3>' +
      esc(q.supplier) +
      "</h3>" +
      badge(q.status) +
      "</div>" +
      (q.rtv
        ? chart.steps(
            ["Received", "Inspected", "Return agreed", "Shipped back", "Credited"],
            [q.received, q.inspected, q.authorization, q.shipment, q.credit]
              .filter(Boolean).length - 1,
          )
        : "") +
      "<p>" +
      esc([q.po, q.receipt, q.trace, q.lot, q.serial].filter(Boolean).join(" · ")) +
      "</p><p>" +
      esc(q.path + " → " + q.destination) +
      " · " +
      q.qty +
      " " +
      esc(q.unit) +
      " received · " +
      heldQuality(q) +
      " in quarantine</p>" +
      (q.inspected
        ? "<p>" + q.accepted + " accepted · " + q.rejected + " rejected</p>"
        : "") +
      '<div class="tools">' +
      (pendingQuality(q) && can("Quality")
        ? action(
            "inspect",
            "Record inspection",
            whole("Accepted units", "accepted", "", 0, q.qty) +
              field("Findings or test reference", "findings") +
              '<p class="wide">All remaining units will be rejected and held for return. This decision is final.</p>',
          )
        : "") +
      btn(
        "View order",
        () => detail(db.orders.find((o) => o.id === q.po)),
        "file-text",
      ) +
      "</div>" +
      (q.scar
        ? "<h3>" +
          esc(q.rtv) +
          " · " +
          credit +
          '</h3><div class="tools">' +
          (q.status === "Rejected" && can("Buyer")
            ? action(
                "authorizeReturn",
                "Authorize return",
                field("Supplier authorization or RMA", "reference"),
              )
            : "") +
          (q.status === "Return authorized" && can("Receiver")
            ? action(
                "shipReturn",
                "Record shipment",
                field("Carrier / tracking reference", "reference") +
                  '<p class="wide">This removes ' +
                  q.rejected +
                  " rejected units from physical stock.</p>",
              )
            : "") +
          (q.status === "Awaiting credit" && can("Finance")
            ? action(
                "vendorCredit",
                "Confirm credit",
                field("Credit memo reference", "reference") +
                  '<p class="wide">Confirm a supplier credit for ' +
                  credit +
                  " at the PO price. Enter the net invoice separately.</p>",
              )
            : "") +
          "</div>" +
          "<h3>" +
          esc(q.scar.id) +
          " · " +
          badge(q.scar.status) +
          "</h3><p>Corrective action due " +
          date(q.scar.due) +
          "</p>" +
          (q.scar.status === "Open" && can("Buyer", "Quality")
            ? action(
                "supplierResponse",
                "Record response",
                field("Root cause", "cause") +
                  field("Corrective action", "action"),
              )
            : "") +
          (q.scar.status === "Verify" && can("Quality")
            ? action(
                "verifyResponse",
                "Verify action",
                field("Effectiveness evidence", "evidence"),
              )
            : "")
        : "") +
      "<h3>History</h3>" +
      table([["Step", "By", "Date", "Details"], history]),
  );
}
function records(p) {
  switch (p) {
    case "Valuation":
      return valuationRows();
    case "Counts":
      return countRows();
    case "Traceability":
      return traceRows();
    case "Warehouses":
      return [
        [
          "Warehouse",
          "Bin",
          "SKU",
          "Item",
          "On hand",
          "Incoming",
          "Bin status",
        ],
        binList().flatMap((b) => {
          const items = db.inventory.filter(
            (x) => x.balances[b.path] || x.summary.byBin[b.path],
          );
          const status = b.available ? "Available" : "On hold";
          return (items.length ? items : [null]).map((x) =>
            row(
              [
                esc(b.site + " · " + b.warehouse),
                esc(b.code),
                esc(x?.id || "—"),
                esc(x?.name || "Empty bin"),
                x ? (x.balances[b.path] || 0) + " " + esc(x.unit) : 0,
                x?.summary.byBin[b.path] || 0,
                badge(status),
              ],
              () => binDetail(b),
              status,
              b.path,
            ),
          );
        }),
      ];
    case "Inventory":
      return [
        [
          "SKU",
          "Item",
          "On hand",
          "Available",
          "On order",
          "Reorder at",
          "Suggested",
          "Mode",
          "Status",
        ],
        db.inventory.map((x) => {
          const s = x.summary,
            status = s.waiting
              ? "In progress"
              : s.hold || (s.qty ? "Reorder" : "Covered");
          return row(
            [
              esc(x.id),
              esc(x.name),
              x.onHand +
                " " +
                esc(x.unit) +
                chart.level({
                  used: x.onHand,
                  coming: s.incoming,
                  top: Math.max(x.target, 1),
                  mark: x.point,
                }),
              x.available,
              s.incoming,
              x.point,
              s.qty,
              x.auto ? "Automatic" : "Manual",
              badge(status),
            ],
            () => stockDetail(x),
            status,
            [x.supplier, x.barcode].join(" "),
          );
        }),
      ];
    case "Requisitions":
      return reqRows(db.requests);
    case "Sourcing":
      return sourcingRows();
    case "Budgets":
      return budgetRows();
    case "Approvals":
      return [
        [
          "Reference",
          "Description",
          "Supplier",
          "Due",
          "Value",
          "Reviews",
          "Status",
        ],
        [
          ...pendingBudgets().map((b) =>
            row(
              [
                esc(b.id),
                esc(b.department),
                "—",
                date(b.end),
                valueAmount(b.limit),
                "0 of 1",
                badge(b.status),
              ],
              () => budgetDetail(b),
              b.status,
            ),
          ),
          ...pendingContracts().map((c) =>
            row(
              [
                esc(c.id),
                esc(c.name),
                supplier(c.supplier),
                date(c.due),
                money(c.value),
                "0 of 1",
                badge(c.status),
              ],
              () => contractDetail(c),
              c.status,
            ),
          ),
          ...pendingCounts().map((a) =>
            row(
              [
                esc(a.id),
                esc(a.kind + " · " + scopeName(a)),
                "—",
                "—",
                countMoney(a, variance(a)),
                "0 of 1",
                badge(a.status),
              ],
              () => countDetail(a),
              a.status,
            ),
          ),
          ...pending().map((o) =>
            row(
              [
                esc(o.id),
                esc(o.lines[0].item),
                supplier(o.supplier),
                date(o.due),
                money(total(o)),
                (o.reviews?.length || 0) + " of " + (o.requiredReviews ?? 1),
                badge(o.status),
              ],
              () => detail(o),
              o.status,
            ),
          ),
        ],
      ];
    case "Purchase orders":
      return orderRows(db.orders);
    case "Receiving":
      return orderRows(
        db.orders.filter(committed).sort((a, b) => open(b) - open(a)),
      );
    case "Quality":
      return qualityRows();
    case "Scorecards":
      return scoreRows();
    case "Suppliers":
      return [
        [
          "Supplier",
          "Number",
          "Category",
          "Contact",
          "Terms",
          "Committed spend",
        ],
        db.suppliers.map((s) =>
          row(
            [
              supplier(s.name),
              esc(s.id),
              esc(s.category),
              esc(s.email),
              esc(s.terms),
              money(
                sum(
                  db.orders.filter(
                    (o) => committed(o) && o.supplier === s.name,
                  ),
                ),
              ),
            ],
            () => vendorForm(s),
          ),
        ),
      ];
    case "Contracts":
      return [
        [
          "Contract",
          "Supplier",
          "Agreement",
          "Ceiling",
          "Used",
          "Remaining",
          "Expires",
          "Status",
        ],
        db.contracts.map((c) => {
          const { status: s, used, reserved } = c.summary;
          const ceiling = Math.round(c.value * 100);
          return row(
            [
              esc(c.id),
              supplier(c.supplier),
              esc(c.name),
              near(c.value),
              chart.share(used + reserved, ceiling) +
                chart.level({ used, coming: reserved, top: ceiling }),
              near(c.summary.remaining / 100),
              date(c.due),
              badge(s),
            ],
            () => contractDetail(c),
            s,
            expiring(c) ? "Due within 30 days" : "",
          );
        }),
      ];
    case "Invoices":
      return invoiceRows();
    case "Activity":
      return [
        ["Event", "By", "Recorded"],
        db.history.map((a) => row([esc(a.event), esc(a.by), moment(a.time)])),
      ];
    case "Demand":
      return [
        [
          "Material",
          "Supplier",
          "Need week",
          "Release by",
          "Units",
          "Decision",
          "Request",
        ],
        db.demand.map((a) =>
          row(
            [
              esc(a.id),
              supplier(a.supplier),
              date(a.date),
              date(a.release),
              esc(a.proposed),
              esc(a.decision),
              a.covered
                ? badge("Covered")
                : a.revised
                  ? badge("Revised")
                  : esc(a.link || (can("Buyer", "Requester") ? "Create" : "—")),
            ],
            () => demandDetail(a),
          ),
        ),
      ];
  }
}
function listing() {
  const selectedWarehouse =
    page === "Warehouses" ? $("#siteFilter")?.value || "" : "";
  const create = {
    Budgets:
      can("Finance") && centers().length
        ? ["New budget", () => budgetForm()]
        : can("Finance")
          ? ["New cost center", () => centerForm()]
          : null,
    Counts:
      can("Receiver") && db.inventory.length
        ? ["New count", () => startSheet()]
        : null,
    Inventory: can("Buyer", "Planner") ? ["Add item", () => stockForm()] : null,
    Warehouses: can("Planner")
      ? ["Add warehouse", () => locationForm(false)]
      : null,
    Requisitions: ["New requisition", () => editor("PR")],
    Sourcing: ["New requisition", () => editor("PR")],
    "Purchase orders": ["New purchase order", () => editor("PO")],
    Suppliers: ["Add supplier", () => vendorForm()],
    Contracts: ["New contract", () => contractForm()],
    Demand: planner(),
  };
  const action = create[page],
    [head, rows] = records(page);
  const options = [
    ...new Set(
      [
        ...rows.map((r) => r.status).filter(Boolean),
        ...({
          Receiving: ["Overdue", "Open"],
          "Purchase orders": ["Open"],
          Contracts: ["Due within 30 days"],
        }[page] || []),
        filter,
      ].filter(Boolean),
    ),
  ];
  $("main").innerHTML =
    '<div class="heading"><h1>' +
    (labels[page] || page) +
    '</h1><div class="tools">' +
    (["Suppliers", "Scorecards", "Demand", "Inventory"].includes(page) &&
    can("Buyer", "Quality", "Approver", "Planner")
      ? btn("Continuity", continuityList, "shield-alert") +
        btn("Digital twin", () => showTwin(), "layers")
      : "") +
    (["Suppliers", "Scorecards"].includes(page) &&
    can("Buyer", "Quality", "Approver")
      ? btn("Qualification", qualificationList, "shield-check") +
        btn("Development", developmentList, "trending-up")
      : "") +
    (["Inventory", "Traceability", "Receiving"].includes(page)
      ? btn("Scan barcode", () => scanner(), "scan-barcode", "primary")
      : "") +
    (page === "Suppliers"
      ? btn("View scorecards", () => go("Scorecards"), "chart-column")
      : "") +
    (page === "Warehouses" && can("Planner")
      ? btn("Add bin", () => locationForm(true), "plus")
      : "") +
    (page === "Valuation"
      ? btn(
          "Export cost ledger",
          () => csv(...costRows(), "Inventory-costs"),
          "download",
        )
      : "") +
    (page === "Inventory"
      ? btn("View warehouses", () => go("Warehouses"), "warehouse")
      : "") +
    (page === "Demand"
      ? (db.plan
          ? btn("Export plan", exportPlan, "download") +
            (can("Planner") ? btn("Remove plan", removePlan) : "")
          : "") +
        (needs
          ? ""
          : btn("Import CSV", () => $("#file").click(), "upload") +
            '<input hidden id="file" type="file" accept=".csv">')
      : "") +
    (page === "Suppliers" && can("Buyer")
      ? btn("Import list", () => importList("suppliers"), "upload")
      : page === "Inventory" && can("Buyer", "Planner")
        ? btn("Import list", () => importList("items"), "upload")
        : "") +
    (action
      ? btn(...action, page === "Demand" ? "arrow-up-right" : "plus", "primary")
      : "") +
    "</div></div>" +
    (["Invoices", "Purchase orders", "Receiving", "Suppliers"].includes(page)
      ? '<div class="tools">' +
        btn("Supplier activity", supplierInbox, "messages-square") +
        "</div>"
      : "") +
    (page === "Invoices" ? apOverview() : "") +
    (page === "Budgets" ? budgetOverview() + accountBudgets() : "") +
    (page === "Sourcing" ? sourcingOverview() : "") +
    (page === "Contracts"
      ? "<p>Submit drafts for " +
        approval() +
        ", then record the signed document. Submitted orders reserve contract capacity.</p>"
      : "") +
    (page === "Quality" ? qualityOverview() : "") +
    (page === "Scorecards" ? scoreOverview() : "") +
    (page === "Valuation" ? valuationOverview() : "") +
    (page === "Counts" ? countOverview() : "") +
    (page === "Inventory" ? stockOverview() : "") +
    (page === "Requisitions" ? production() : "") +
    (page === "Receiving" ? atDock() + goingBack() : "") +
    (page === "Invoices"
      ? ledgerBills() +
        (db.invoices.length
          ? "<h2>Recorded here before Ledger</h2><p>" +
            (bills
              ? "To finish an unpaid one in Ledger, enter it there under <b>Bills → Orders</b> with the same invoice number. It then shows <b>In Ledger</b> and can't be paid here as well. You can also still correct it and mark it paid here."
              : "Unpaid ones can still be corrected and marked paid here. Don't enter them in Ledger as well.") +
            "</p>"
          : "")
      : "") +
    (page === "Traceability"
      ? '<p>Search a lot, serial, work order, barcode or purchase order. Choose a record to trace movements and related products. Enable tracking under Inventory → Edit rules.</p><div class="tools">' +
        ["Expired", "Expiring", "On hold"]
          .map((s) =>
            btn(
              s + " · " + traces().filter((t) => t.l.status === s).length,
              () => go("Traceability", s),
              "calendar-clock",
            ),
          )
          .join("") +
        "</div>"
      : "") +
    (page === "Warehouses"
      ? "<p>" +
        db.warehouses.length +
        " warehouses · " +
        binList().length +
        " bins · Select a row to view its contents or record stock.</p>"
      : "") +
    (page === "Demand"
      ? "<p>" +
        (db.sync
          ? esc(db.plan.title) +
            " · " +
            db.sync.included.length +
            " linked orders · Forecast +" +
            db.scenario.uplift +
            "% · Delay " +
            db.scenario.delay +
            " weeks" +
            (db.sync.skipped.length
              ? " · Review exclusions " + esc(db.sync.skipped.join(", "))
              : "")
          : needs
            ? "Production is planned in the Production Demand Desk."
            : "Open Demand Desk to load a shared plan.") +
        (needs
          ? db.plan
            ? "<br><b>This plan is no longer updated.</b> The Production Demand Desk plans for this site now. Remove this plan once its materials are planned there, so nothing is bought twice.</p>"
            : "</p><p>What it needs is listed under <b>Requisitions</b>, ready to request.</p>" +
              btn("Needed by production", () => go("Requisitions"), "factory")
          : "<br>Demand updates automatically. Select a material to review it or create a requisition.</p>")
      : "") +
    '<section class="card table"' +
    ((page === "Invoices" && !db.invoices.length) ||
    (page === "Demand" && needs && !db.demand.length)
      ? " hidden"
      : "") +
    '><div class="toolbar"><input id="q" placeholder="Search ' +
    page.toLowerCase() +
    '…" value="' +
    esc(query) +
    '">' +
    (page === "Warehouses"
      ? '<select id="siteFilter" aria-label="Warehouse"><option value="">All warehouses</option>' +
        db.warehouses
          .map(
            (w) =>
              '<option value="' +
              esc(w.code) +
              '" ' +
              (w.code === selectedWarehouse ? "selected" : "") +
              ">" +
              esc(w.code) +
              "</option>",
          )
          .join("") +
        "</select>"
      : "") +
    (options.length
      ? '<select aria-label="Status" id="filter"><option value="">All statuses</option>' +
        options
          .map(
            (s) =>
              "<option " +
              (filter === s ? "selected" : "") +
              ">" +
              esc(s) +
              "</option>",
          )
          .join("") +
        "</select>"
      : "") +
    btn("Export", () => csv(head, filtered()), "download") +
    '</div><div id="rows"></div></section>';
  const filtered = () =>
    rows.filter(
      (r) =>
        (!$("#siteFilter")?.value ||
          r.extra.startsWith($("#siteFilter").value + "/")) &&
        (!filter || r.status === filter || r.extra.includes(filter)) &&
        (plain(r.data.join(" ")) + " " + r.extra)
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
  const offset = actions.length;
  let shown = 100;
  function refresh() {
    actions.length = offset;
    const found = filtered();
    $("#rows").innerHTML =
      table([head, found.slice(0, shown)]) +
      (found.length > shown
        ? '<div class="rest">' +
          shown +
          " of " +
          found.length +
          " shown" +
          btn("Show 100 more", () => {
            shown += 100;
            refresh();
          }) +
          "</div>"
        : "");
    icons();
  }
  if ($("#siteFilter")) $("#siteFilter").onchange = refresh;
  $("#q").oninput = (e) => {
    query = e.target.value;
    refresh();
  };
  if ($("#filter"))
    $("#filter").onchange = (e) => {
      filter = e.target.value;
      refresh();
    };
  if ($("#file"))
    $("#file").onchange = async (e) => {
      try {
        const csv = await e.target.files[0].text();
        review(parseCSV(csv), false, csv);
      } catch (err) {
        toast(err.message);
      }
      e.target.value = "";
    };
  refresh();
}
function plain(html) {
  const el = document.createElement("div");
  el.innerHTML = html;
  // Screens show a time in local words, a round amount or the start of a long list. A
  // file keeps the whole thing.
  for (const t of el.querySelectorAll("time, data"))
    t.textContent = t.dateTime ?? t.value;
  return el.textContent;
}
function download(name, content, type = "text/csv") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
function csv(head, rows, filename = page) {
  download(
    filename + ".csv",
    [head, ...rows.map((r) => r.data.map(plain))]
      .map((r) =>
        r
          .map(
            (v) =>
              '"' +
              String(v)
                .replace(/^(?=\s*[=+@-])/, /^-\d+(\.\d+)?$/.test(v) ? "" : "'")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n"),
  );
}
function search() {
  show(
    "Search workspace",
    '<input id="global" placeholder="Search orders, items, suppliers…" autofocus><div id="results"></div>',
  );
  const all = [
    "Purchase orders",
    "Requisitions",
    "Suppliers",
    "Invoices",
    "Inventory",
    "Traceability",
    "Contracts",
    "Demand",
  ]
    .flatMap((p) => records(p)[1].map((r) => ({ ...r, p })))
    .concat(
      help.guides.map((g) => ({
        p: "Help",
        data: [g.title],
        extra: g.about,
        fn: () => openHelp(g.id),
      })),
    );
  const update = () => {
    $("#results").innerHTML =
      all
        .filter((r) =>
          (plain(r.data.join(" ")) + " " + r.extra)
            .toLowerCase()
            .includes($("#global").value.toLowerCase()),
        )
        .slice(0, 10)
        .map((r) =>
          btn(
            r.p + " · " + plain(r.data.slice(0, 2).join("  ")),
            r.fn,
            nav[r.p],
            "result",
          ),
        )
        .join("") || "<p>No matches</p>";
    icons();
  };
  $("#global").oninput = update;
  $("#global").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("#results button")?.click();
  });
  update();
}
document.addEventListener("keydown", (e) => {
  if (
    user &&
    user.role !== "Supplier" &&
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === "k"
  ) {
    e.preventDefault();
    if (discard()) search();
  }
  if (e.key === "Escape") {
    document.body.classList.remove("mobile");
    // Handled here because browsers let a repeated Escape skip "cancel".
    if (dirty && document.querySelectorAll("dialog[open]").length === 1) {
      e.preventDefault();
      dismiss();
    }
  }
});
function field(label, name, value = "", type = "text", opts = "required") {
  return (
    "<label>" +
    label +
    (Array.isArray(type)
      ? '<select name="' +
        name +
        '" ' +
        opts +
        ">" +
        type
          .map(
            (s) =>
              "<option " +
              (value === s ? "selected" : "") +
              ">" +
              esc(s) +
              "</option>",
          )
          .join("") +
        "</select>"
      : '<input name="' +
        name +
        '" type="' +
        type +
        '" value="' +
        esc(value) +
        '" ' +
        opts +
        ">") +
    "</label>"
  );
}
const amount = (label, name, v, min = 0) =>
  field(label, name, v, "number", 'required min="' + min + '" step="0.01"');
const vendors = () =>
  '<datalist id="vendors">' +
  db.suppliers.map((v) => '<option value="' + esc(v.name) + '">').join("") +
  "</datalist>";
const supplierInput = (s, required = true) =>
  field(
    "Supplier",
    "supplier",
    s,
    "text",
    'list="vendors" ' + (required ? "required" : ""),
  ) + vendors();
function form(title, body, label, submit, other = "", second = "") {
  show(
    title,
    '<form><div class="fields">' +
      body +
      '</div><div class="controls"><button class="' +
      (second ? "" : "primary") +
      '" type="submit">' +
      label +
      "</button>" +
      (second
        ? '<button class="primary" type="submit" value="second">' +
          second +
          "</button>"
        : "") +
      "</div></form>" +
      other,
  );
  $("dialog form").onsubmit = (e) => {
    e.preventDefault();
    const values = Object.fromEntries(
      [...new FormData(e.target)].map(([k, v]) => [
        k,
        ["current", "password"].includes(k) ? v : v.trim(),
      ]),
    );
    if ([...e.target.elements].some((x) => x.required && !x.value.trim()))
      return toast("Complete all required fields.");
    submit(values, e.target, e.submitter?.value === "second");
  };
}
const stocked = (sku) => db.inventory.find((x) => x.id === sku);
// Lines that name no production requirement, for the buyer to mark.
function productionUse(o) {
  form(
    "Production use · " + o.id,
    '<p class="wide">Tick what production does not use, such as office supplies. Operations asks about order lines that have neither a production requirement nor this mark. Approvals and amounts do not change.</p>' +
      o.lines
        .map((l, i) =>
          l.mr
            ? '<p class="wide">' + esc(l.item + " · " + l.mr) + "</p>"
            : '<label class="wide tick"><input type="checkbox" name="n' +
              i +
              '" ' +
              (l.nonProduction ? "checked" : "") +
              "> " +
              esc(l.item) +
              "</label>",
        )
        .join(""),
    "Save",
    (v) =>
      change(
        {
          type: "productionUse",
          id: o.id,
          lines: o.lines.map((l, i) => Object.hasOwn(v, "n" + i)),
        },
        true,
      ),
  );
}
function editor(kind, source = {}, edit = false) {
  const po = kind === "PO",
    lines = source.lines || [{ qty: 1, unit: "ea" }];
  const line = (l) =>
    '<div class="line" data-mr="' +
    esc(l.mr || "") +
    '">' +
    (db.inventory.length
      ? '<label class="wide">Inventory SKU<select name="sku"><option value="">Untracked item or service</option>' +
        db.inventory
          .map(
            (x) =>
              '<option value="' +
              esc(x.id) +
              '" ' +
              (x.id === l.sku ? "selected" : "") +
              ">" +
              esc(x.id + " · " + x.name) +
              "</option>",
          )
          .join("") +
        '</select></label><div class="wide destination" ' +
        (l.sku ? "" : "hidden") +
        ">" +
        chooseBin(
          "Planned receiving bin",
          "destination",
          l.bin || db.inventory.find((x) => x.id === l.sku)?.defaultBin,
        ) +
        "</div>"
      : "") +
    field("Item or service", "item", l.item) +
    field("Qty", "qty", l.qty, "number", 'required min="0.001" step="0.001"') +
    field("Unit", "unit", l.unit) +
    amount("Unit cost", "price", source.fx ? l.vendorCents / 100 : l.price) +
    '<button type="button" class="bare remove" aria-label="Remove line">' +
    icon("x") +
    "</button>" +
    (apps
      ? '<label class="wide tick" ' +
        (l.mr ? "hidden" : "") +
        '><input type="checkbox" name="nonProduction" ' +
        ((l.nonProduction ?? stocked(l.sku)?.nonProduction) ? "checked" : "") +
        "> Not for production</label>"
      : "") +
    "</div>";
  form(
    (edit ? "Edit " : "New ") + (po ? "purchase order" : "requisition"),
    supplierInput(source.supplier, po) +
      (po
        ? contractChoices("", source.contract) +
          field(
            "Supplier currency",
            "currency",
            source.fx?.currency || db.currency,
            currencies(),
          ) +
          '<p class="wide" id="fxQuote"></p>'
        : "") +
      field("Category", "category", source.category || "General") +
      field(
        po ? "Expected delivery" : "Needed by",
        "due",
        source.due || day(7),
        "date",
      ) +
      field(
        po ? "Deliver to" : "Requester",
        "requester",
        source.requester || (po ? db.company : db.buyer),
      ) +
      (centers().length
        ? fundingSelect(
            source.center ||
              db.inventory.find((x) => x.id === lines[0]?.sku)?.center,
            !!(po && source.center && (source.request || (!edit && source.id))),
          )
        : "") +
      field("Project", "project", source.project, "text", "") +
      field("Notes / terms", "notes", source.notes, "text", "") +
      '<div class="wide" id="lines">' +
      lines.map(line).join("") +
      '</div><div class="wide split"><button type="button" id="add">+ Add line</button><strong id="total"></strong></div>',
    po ? "Save draft" : "Submit request",
    (v, f, place) => {
      const data = [...f.querySelectorAll(".line")].map((div) => {
        const [item, qty, unit, price] = [...div.querySelectorAll("input")].map(
          (x) => x.value.trim(),
        );
        return {
          item,
          qty: +qty,
          unit,
          price: +price,
          received: 0,
          sku: div.querySelector("[name=sku]")?.value,
          mr: div.dataset.mr || null,
          nonProduction: div.querySelector("[name=nonProduction]")?.checked,
          bin: div.querySelector("[name=destination]")?.value,
        };
      });
      const o = {
        date: edit ? source.date : day(),
        status: po ? "Draft" : "Requested",
        supplier: v.supplier,
        currency: v.currency,
        contract: v.contract,
        category: v.category,
        due: v.due,
        requester: v.requester,
        project: v.project,
        center: v.center || source.center || "",
        notes: v.notes,
        lines: data,
        quotes: [],
      };
      change(
        {
          type: "document",
          kind,
          id: edit ? source.id : null,
          request: po && !edit ? source.id : null,
          recovery: source.recovery,
          demand: source.demand ? keyOf(source.demand) : null,
          data: o,
          place,
        },
        true,
      );
    },
    "",
    po && selfReview(db, user) ? "Place order" : "",
  );
  function update() {
    const unit = modal.querySelector("[name=currency]")?.value || db.currency;
    const fx = rateAt(db, unit, day());
    if (po)
      $("#fxQuote").textContent = fx
        ? "Enter supplier unit prices in " +
          unit +
          ". Saving locks " +
          fx.rate / 1e6 +
          " " +
          db.currency +
          " per " +
          unit +
          " (" +
          fx.date +
          ")."
        : "Prices in " + db.currency;
    $("#total").textContent = money(
      [...modal.querySelectorAll(".line")].reduce(
        (s, r) =>
          s +
          Number(r.querySelector("[name=qty]").value) *
            Number(r.querySelector("[name=price]").value),
        0,
      ),
      2,
      unit,
    );
  }
  $("#add").onclick = () => {
    $("#lines").insertAdjacentHTML("beforeend", line({ qty: 1, unit: "ea" }));
    dirty = true;
    icons();
    update();
    globalThis.suiteDrafts?.save();
  };
  $("#lines").onclick = (e) => {
    if (e.target.closest(".remove") && $("#lines").children.length > 1) {
      e.target.closest(".line").remove();
      globalThis.suiteDrafts?.save();
      dirty = true;
      update();
    }
  };
  $("#lines").onchange = (e) => {
    if (e.target.name !== "sku") return;
    const x = db.inventory.find((a) => a.id === e.target.value);
    const r = e.target.closest(".line");
    // Another item no longer answers the same production requirement.
    r.dataset.mr = "";
    const other = r.querySelector("[name=nonProduction]");
    if (other) {
      other.parentElement.hidden = false;
      other.checked = !!x?.nonProduction;
    }
    r.querySelector(".destination").hidden = !x;
    if (!x) return;
    r.querySelector("[name=destination]").value = x.defaultBin;
    for (const [name, value] of Object.entries({
      item: x.name,
      unit: x.unit,
      price:
        modal.querySelector("[name=currency]")?.value &&
        modal.querySelector("[name=currency]").value !== db.currency
          ? ""
          : x.price,
    }))
      r.querySelector("[name=" + name + "]").value = value;
    if (!$("dialog [name=supplier]").value)
      $("dialog [name=supplier]").value = x.supplier;
    update();
  };
  if (po)
    $("dialog [name=currency]").onchange = () => {
      for (const input of modal.querySelectorAll("[name=price]"))
        input.value = "";
      update();
    };
  draftEditor = { kind, id: source.id, demand: source.demand, edit };
  $("dialog form").oninput = update;
  update();
}
// How far a request or order has come. Nothing is shown once it has been stopped.
function progress(o) {
  const [names, states] = o.id.startsWith("PO-")
    ? [
        ["Draft", "In review", "Approved", "Issued", "In transit", "Received"],
        ["Draft", "Pending approval", "Approved", "Issued", "In transit", "Received"],
      ]
    : [
        ["Requested", "Approved", "Sourcing", "Ordered"],
        ["Requested", "Approved", "Sourcing", "Converted"],
      ];
  const at = states.indexOf(o.status === "Partial" ? "In transit" : o.status);
  if (at < 0) return "";
  if (o.status === "Partial") names[4] = "Partly received";
  return chart.steps(names, at);
}
function detail(o) {
  const po = o.id.startsWith("PO-"),
    s = o.status;
  const blocked =
    po &&
    ["Draft", "Pending approval", "Approved"].includes(s) &&
    exceedsLimit(db, o);
  const reviews = o.reviews || [];
  // Someone who approves their own work can finish every step in one press.
  const quick =
    po &&
    !blocked &&
    ["Draft", "Pending approval", "Approved"].includes(s) &&
    selfReview(db, user);
  const transition = (label, status, primary = false) =>
    btn(
      label,
      () => {
        change({ type: "transition", id: o.id, status }, true);
      },
      "",
      primary ? "primary" : "",
    );
  let tools =
    po && (committed(o) || o.portal)
      ? btn("Supplier activity", () => exchange(o), "messages-square")
      : "";
  if (
    !o.award &&
    ["Draft", "Rejected"].includes(s) &&
    (can("Buyer") || (!po && can("Requester") && o.author === user.id))
  )
    tools +=
      btn("Edit", () => editor(po ? "PO" : "PR", o, true), "pencil") +
      (po && s === "Draft" && !blocked && !quick
        ? transition("Submit for approval", "Pending approval", true)
        : "");
  if (po && o.award && s === "Draft" && can("Buyer") && !blocked)
    tools += transition("Submit for approval", "Pending approval", true);
  if (po && can("Buyer") && ["Pending approval", "Approved"].includes(s))
    tools += btn("Return to draft", () => {
      if (confirm("Clear all approvals and return this order to draft?"))
        change({ type: "transition", id: o.id, status: "Draft" }, true);
    });
  if (
    ["Requested", "Pending approval"].includes(s) &&
    can("Approver") &&
    (selfReview(db, user) ||
      (!reviews.some((r) => r.id === user.id) &&
        ![o.author, o.editor, o.submittedBy].includes(user.id)))
  )
    tools +=
      transition("Reject", "Rejected") +
      (blocked || quick ? "" : transition("Approve", "Approved", true));
  if (
    !po &&
    can("Buyer") &&
    (!o.rfq || o.rfq.status === "Cancelled") &&
    ["Approved", "Sourcing"].includes(s)
  )
    tools +=
      btn("Start RFQ", () => startRFQ(o), "send", "primary") +
      btn("RFQ", () => exportRFQ(o), "download") +
      btn("Record quote", () => quote(o), "plus") +
      btn(
        "Create purchase order",
        () => editor("PO", { ...o, requester: db.company }),
        "shopping-cart",
        "primary",
      );
  if (
    !o.center &&
    centers().length &&
    can("Finance") &&
    db.budgetReport.entries.some((e) => e.id === o.id)
  )
    tools += btn(
      "Assign funding",
      () =>
        form("Fund " + o.id, fundingSelect(), "Assign center", (data) =>
          change({ type: "fundDocument", id: o.id, data }, true),
        ),
      "wallet",
    );
  if (quick)
    tools += btn(
      "Place order",
      () => change({ type: "placeOrder", id: o.id }, true),
      "shopping-cart",
      "primary",
    );
  if (po && !blocked && !quick && can("Buyer") && s === "Approved")
    tools += transition("Mark issued", "Issued", true);
  if (po && can("Buyer") && s === "Partial")
    tools += btn("Close short", () =>
      form(
        "Close " + o.id + " short",
        '<p class="wide">Use this when the rest of the order is not coming. The quantities already received become final, and the order total changes to match them. This cannot be undone.</p>' +
          field("Reason", "reason", "", "text", 'required maxlength="250"'),
        "Close order",
        (data) => change({ type: "closeShort", id: o.id, data }, true),
      ),
    );
  if (po && can("Buyer") && s === "Issued")
    tools += transition("Mark in transit", "In transit");
  if (open(o) && can("Receiver"))
    tools += btn("Receive items", () => receive(o), "package-check", "primary");
  if (po && committed(o) && can("Finance") && db.demo)
    tools += btn("Invoice", () => invoiceForm(db.invoices.find(i => i.po === o.id), o), "receipt-text");
  if (po && committed(o)) {
    for (const i of db.invoices.filter((i) => i.po === o.id))
      tools += btn(i.id, () => invoiceForm(i), "receipt-text");
    for (const b of bills?.rows.filter((b) => b.orders.includes(o.id)) ?? [])
      tools += btn(
        "Bill " + b.number + " · " + b.status,
        () => billDetail(b),
        "receipt-text",
      );
  }
  if (o.link)
    tools += btn(o.link, () => detail(db.orders.find((x) => x.id === o.link)));
  if (
    po &&
    can("Buyer") &&
    [
      "Draft",
      "Approved",
      "Rejected",
      "Pending approval",
      "Issued",
      "In transit",
    ].includes(s) &&
    !db.invoices.some((i) => i.po === o.id) &&
    !bills?.rows.some((b) => b.status !== "Void" && b.orders.includes(o.id))
  )
    tools += btn("Cancel order", () => {
      if (confirm("Cancel " + o.id + "?")) {
        change({ type: "transition", id: o.id, status: "Cancelled" });
      }
    });
  if (
    !po &&
    ["Requested", "Rejected", "Approved", "Sourcing"].includes(s) &&
    (can("Buyer") || (can("Requester") && o.author === user.id))
  )
    tools += btn("Withdraw request", () =>
      form(
        "Withdraw " + o.id,
        '<p class="wide">The request stays in the list as withdrawn and can no longer be approved or ordered.</p>' +
          field("Reason", "reason", "", "text", 'required maxlength="250"'),
        "Withdraw",
        (data) => change({ type: "withdraw", id: o.id, data }, true),
      ),
    );
  if (
    po &&
    apps &&
    can("Buyer") &&
    !["Rejected", "Cancelled"].includes(s) &&
    o.lines.some((l) => !l.mr)
  )
    tools += btn("Production use", () => productionUse(o));
  const source = db.requests.find((x) => po && x.id === o.request);
  if (source) tools += btn(source.id, () => detail(source));
  const linked = db.orders.find((x) => x.id === o.link);
  if (can("Buyer") && s === "Converted" && linked?.status === "Cancelled")
    tools += btn(
      "Reopen request",
      () => change({ type: "reopen", id: o.id }, true),
      "",
      "primary",
    );
  show(
    o.id,
    '<div class="split"><h3>' +
      esc(o.supplier || "Supplier pending") +
      (cardFor(o.supplier)
        ? " " +
          btn(
            "Scorecard · " + cardFor(o.supplier).risk,
            () => scoreDetail(cardFor(o.supplier)),
            "chart-column",
          )
        : "") +
      "</h3>" +
      badge(s) +
      "</div>" +
      progress(o) +
      "<p>" +
      esc(db.company) +
      " · " +
      esc(o.category) +
      " · " +
      date(o.date) +
      "<br>Due " +
      date(o.due) +
      " · " +
      esc(o.requester) +
      (o.project ? " · " + esc(o.project) : "") +
      (o.center ? " · Center " + esc(o.center) : "") +
      "<br>" +
      esc(o.notes) +
      (o.fx
        ? "<br>Supplier prices · " +
          esc(o.fx.currency) +
          " @ " +
          o.fx.rate / 1e6 +
          " " +
          esc(db.currency) +
          " · " +
          esc(o.fx.date) +
          " · " +
          money(
            o.lines.reduce((s, l) => s + (l.qty * l.vendorCents) / 100, 0),
            2,
            o.fx.currency,
          )
        : "") +
      "</p>" +
      table([
        ["Item", "Qty", "Unit", "Cost", "Received", "Total"],
        o.lines.map((l) =>
          row([
            esc((l.sku ? l.sku + " · " : "") + l.item) +
              (l.bin ? "<br><small>" + esc(l.bin) + "</small>" : "") +
              (l.mr
                ? '<br><small class="internal">' +
                  esc(
                    [l.mr, reasonNames(l.mr)].filter(Boolean).join(" · for "),
                  ) +
                  "</small>"
                : l.nonProduction
                  ? '<br><small class="internal">Not for production</small>'
                  : ""),
            esc(l.qty) +
              (l.ordered ? "<br><small>of " + esc(l.ordered) + "</small>" : ""),
            esc(l.unit),
            money(l.price) +
              (o.fx
                ? "<br>" + money(l.vendorCents / 100, 2, o.fx.currency)
                : ""),
            esc(l.received) +
              (po && ["Issued", "In transit", "Partial", "Received"].includes(s)
                ? chart.level({ used: l.received, top: l.qty })
                : ""),
            money(l.price * l.qty),
          ]),
        ),
      ]) +
      "<h3>Total " +
      money(total(o)) +
      "</h3>" +
      (o.contract ? "<p>Contract · " + esc(o.contract) + "</p>" : "") +
      (o.award
        ? "<p>" +
          esc(
            o.award.rfq +
              " · " +
              o.award.bid +
              " · " +
              o.award.reason +
              " · Valid through " +
              o.award.valid,
          ) +
          "</p>"
        : "") +
      bidPanel(o) +
      (o.quotes?.length
        ? "<h3>Supplier quotes</h3>" +
          table([
            ["Supplier", "Risk", "Lead days", "Total", "Award"],
            o.quotes.map((q) =>
              row(
                [
                  esc(q.supplier),
                  riskBadge(q.supplier),
                  esc(q.lead),
                  money(total(q)),
                  "Select",
                ],
                o.link ||
                  (o.rfq && o.rfq.status !== "Cancelled") ||
                  !can("Buyer")
                  ? null
                  : () => editor("PO", { ...o, ...q, requester: db.company }),
              ),
            ),
          ])
        : "") +
      (blocked
        ? '<p class="danger">Above the current order limit of ' +
          money(db.policy.maximum) +
          ". Reduce the draft total before submitting.</p>"
        : "") +
      reviews
        .map(
          (r) =>
            "<p>" +
            esc(r.decision) +
            " · " +
            esc(r.name) +
            " · " +
            moment(r.time) +
            "</p>",
        )
        .join("") +
      (o.reviewedBy && !reviews.length
        ? "<p>Reviewed by " +
          esc(o.reviewer) +
          " · " +
          esc(o.reviewedAt) +
          "</p>"
        : ["Requested", "Pending approval"].includes(s)
          ? o.requiredReviews === 2
            ? "<p>" +
              reviews.length +
              " of 2 approvals · Two independent reviewers required.</p>"
            : selfReview(db, user)
              ? "<p>Waiting for approval. You can approve this yourself.</p>"
              : "<p>Requires an independent approver.</p>"
          : s === "Draft" && requiredReviews(db, o) === 2
            ? "<p>Two independent reviewers required on submission.</p>"
            : "") +
      (o.closedShort
        ? "<p>Closed short · " +
          esc(o.closedShort.name) +
          " · " +
          moment(o.closedShort.time) +
          " · " +
          esc(o.closedShort.reason) +
          "</p>"
        : "") +
      db.receipts
        .filter((r) => r.po === o.id)
        .map(
          (r) =>
            "<p>" +
            esc(r.id) +
            " · " +
            date(r.date) +
            " · " +
            esc(r.items) +
            (r.arrival ? " · " + esc(r.arrival) : "") +
            (r.linkedAfterPosting && !r.undone && can("Receiver")
              ? " " + btn("Unlink " + r.arrival, () => unlinkArrival(r), "", "link")
              : "") +
            (r.undone
              ? "<br>Undone · " +
                esc(r.undone.name) +
                " · " +
                esc(r.undone.reason)
              : r.lines && !o.closedShort && can("Receiver")
                ? " " + btn("Undo " + r.id, () => undoReceipt(r), "", "link")
                : "") +
            "</p>",
        )
        .join("") +
      '<div class="controls">' +
      tool("printer", "Print / PDF", () => window.print()) +
      tools +
      "</div>",
  );
}
function unlinkArrival(r) {
  form(
    "Unlink " + r.arrival + " from " + r.id,
    '<p class="wide">Use this to correct a mistaken match. The receipt and stock stay in place. If the arrival is still active, it will appear in Receiving again.</p>' +
      field("Reason", "reason", "", "text", 'required maxlength="250"'),
    "Remove link",
    (data) =>
      change(
        { type: "unlinkArrival", id: r.po, arrival: r.arrival, receipt: r.id, data },
        true,
      ),
  );
}
async function undoReceipt(r) {
  // The page can be a moment behind, and a bill may just have been paid.
  let latest;
  try {
    latest = await api("state");
  } catch (e) {
    return toast(e.message);
  }
  const order = latest.db.orders.find((o) => o.id === r.po);
  const paid = paidFor(order, r, latest.bills?.rows ?? []);
  form(
    "Undo " + r.id,
    '<p class="wide">' +
      esc(r.items) +
      '</p><p class="wide">Use this for a delivery recorded by mistake. The units leave stock and the order goes back to waiting for them. Undoing is refused if the stock was used or a paid invoice covers it.</p>' +
      (latest.bills?.error
        ? '<p class="wide danger">The files from Ledger could not be used, so newer payments may be missing here. Check Ledger first.</p>'
        : "") +
      (paid.length
        ? '<p class="wide danger">Ledger has already paid for these goods: ' +
          paid
            .map(
              (b) =>
                esc(b.number) +
                " (" +
                money(b.paid) +
                " of " +
                money(b.total) +
                " paid)",
            )
            .join(", ") +
          ". Undoing leaves them paid but not received. It does not change the bill or the payment.</p>" +
          '<label class="wide tick"><input type="checkbox" name="known" required> Undo the delivery anyway</label>'
        : "") +
      field("Reason", "reason", "", "text", 'required maxlength="250"'),
    "Undo receipt",
    ({ reason }) =>
      change(
        {
          type: "undoReceipt",
          id: r.id,
          order: r.po,
          data: { reason },
          paid: paid.map((b) => b.id),
        },
        true,
      ),
  );
}
function quote(o) {
  form(
    "Record supplier quote",
    supplierInput("") +
      field("Lead time in days", "lead", 7, "number", 'required min="0"') +
      o.lines
        .map((l, i) => amount(esc(l.item) + " · unit price", "p" + i, l.price))
        .join(""),
    "Add quote",
    (v) => {
      change({ type: "quote", id: o.id, data: v }, true);
    },
  );
}
let supplierFilter = "All orders";
const transit = (o) =>
  (o.portal?.shipments || []).filter((s) => s.status === "In transit");
const portalBill = (o) => o.portal?.bills[0];
function intelligence(offset = 0) {
  if (!Number.isInteger(offset)) offset = 0;
  const sites = (db.watches || []).filter((s) => !s.stopped);
  const events = sites
    .flatMap((site) => site.signals.map((e) => ({ site, e })))
    .sort(
      (a, b) =>
        Number(b.e.current && !b.e.review) -
          Number(a.e.current && !a.e.review) || b.e.created - a.e.created,
    );
  const time = (ms) => (ms ? new Date(ms).toLocaleString() : "Never");
  const add = () =>
    form(
      "Monitor a location",
      '<p class="wide">Enter a public port, country or regional name. The server sends the place name to the news service and GOV.UK and the coordinates to Open-Meteo when enabled. Material IDs stay local.</p>' +
        field("Public place name", "place") +
        field("Material IDs · comma separated", "skus") +
        field(
          "Latitude",
          "lat",
          "",
          "number",
          'required min="-90" max="90" step="any"',
        ) +
        field(
          "Longitude",
          "lon",
          "",
          "number",
          'required min="-180" max="180" step="any"',
        ),
      "Start monitoring",
      (data) => change({ type: "watchSite", data }),
    );
  const detail = (s) =>
    show(
      s.place,
      "<p>" +
        esc(s.skus.join(", ")) +
        " · " +
        s.lat +
        ", " +
        s.lon +
        "</p>" +
        table([
          ["Feed", "Status", "Last attempt", "Last success"],
          ["news", "weather", "government"].map((key, i) => {
            const f = s.feeds[key];
            return row([
              esc(f?.provider || key),
              esc(s.health[i]),
              time(f?.attempt),
              time(f?.success),
            ]);
          }),
        ]) +
        (can()
          ? btn("Stop monitoring", () =>
              form(
                "Stop monitoring",
                '<p class="wide">Stop updates and remove this site from active alerts and forecasts?</p>',
                "Stop watch",
                () => change({ type: "stopWatch", id: s.id }),
              ),
            )
          : "") +
        btn("Back", intelligence),
    );
  const signal = (s, e) => {
    const review =
      !e.review && can("Buyer", "Quality", "Planner")
        ? btn("Review signal", () =>
            form(
              "Review signal",
              field("Decision", "status", "Acknowledged", [
                "Acknowledged",
                "Dismissed",
              ]) + field("Review notes", "notes"),
              "Save review",
              (data) =>
                change({
                  type: "reviewSignal",
                  id: s.id,
                  data: { ...data, signal: e.id },
                }),
            ),
          )
        : "";
    show(
      e.kind + " · " + s.place,
      "<h3>" +
        esc(e.title) +
        "</h3><p>" +
        esc(e.provider) +
        " · " +
        time(e.at) +
        " · " +
        esc(s.skus.join(", ")) +
        "</p>" +
        (e.url
          ? '<p><a target="_blank" rel="noopener noreferrer" href="' +
            esc(e.url) +
            '">Read article · ' +
            esc(new URL(e.url).hostname) +
            "</a></p>"
          : "") +
        (e.review
          ? "<p>" +
            esc(
              e.review.status + " · " + e.review.by + " · " + e.review.notes,
            ) +
            "</p>"
          : "") +
        '<p>Verify the source before reporting an incident. Select a material to review its suppliers and report confirmed impact.</p><div class="tools">' +
        review +
        s.skus
          .map((id) => db.exposure.find((x) => x.id === id))
          .filter(Boolean)
          .map((r) => btn(r.id, () => continuityFile(r)))
          .join("") +
        btn("Back", intelligence) +
        "</div>",
    );
  };
  show(
    "Risk intelligence",
    '<div class="tools">' +
      (can() ? btn("Monitor location", add, "plus", "primary") : "") +
      btn("Supply continuity", continuityList) +
      "</div>" +
      '<p>News covers the last 24 hours. GOV.UK announcements cover seven days. Contains public sector information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="noopener noreferrer">Open Government Licence v3.0</a>. Weather flags forecast daily precipitation of 50 mm or gusts of 80 km/h and above over seven days. Feeds refresh about every 15 minutes. <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather data by Open-Meteo</a> · thresholds applied locally.</p>' +
      table([
        ["Location", "Materials", "News", "Weather", "GOV.UK", "Last poll"],
        sites.map((s) =>
          row(
            [
              esc(s.place),
              esc(s.skus.join(", ")),
              ...s.health.map(esc),
              time(s.checked),
            ],
            () => detail(s),
          ),
        ),
      ]) +
      "<h3>Disruption alerts</h3>" +
      table([
        ["Location", "Signal", "Source", "Headline or forecast", "Status"],
        events
          .slice(offset, offset + 100)
          .map(({ site, e }) =>
            row(
              [
                esc(site.place),
                e.kind,
                e.provider,
                esc(e.title),
                e.review?.status ||
                  (e.current ? "New" : e.withdrawn ? "Withdrawn" : "Inactive"),
              ],
              () => signal(site, e),
            ),
          ),
      ]) +
      (events.length > 100
        ? '<div class="tools">' +
          (offset
            ? btn("Previous alerts", () => intelligence(offset - 100))
            : "") +
          (offset + 100 < events.length
            ? btn("More alerts", () => intelligence(offset + 100))
            : "") +
          "</div>"
        : "") +
      "<h3>Delay outlook</h3><p>Late estimates use up to 365 days of completed orders, with a minimum of five. A one-week receipt delay is applied to the base forecast. Weighted extra units estimate added peak shortages using historical delays rounded up to weeks and capped at four. Estimates include one on-time and one week-late example for smoothing.</p>" +
      table([
        [
          "Material",
          "Late / sample",
          "Late estimate",
          "Base shortage",
          "One-week delay",
          "First short week",
          "Weighted extra units",
        ],
        db.exposure.map((r) => {
          const o = r.outlook;
          return row(
            [
              esc(r.id),
              o.late + " / " + o.sample,
              o.rate == null ? "Insufficient history" : o.rate + "%",
              o.normal ?? "—",
              o.shock ?? "—",
              when(o.first),
              o.weighted ?? "—",
            ],
            () => continuityFile(r),
          );
        }),
      ]),
  );
}
function facilityForm(s) {
  const watches = (db.watches || []).filter((w) => !w.stopped);
  const suppliers = [
    ...new Set([
      ...db.exposure.flatMap((r) => [
        r.primary,
        ...r.routes.map((a) => a.supplier),
      ]),
      ...db.suppliers.map((s) => s.name),
    ]),
  ].filter(Boolean);
  form(
    s ? "Edit facility" : "Add facility",
    field("Facility name", "name", s?.name) +
      field(
        "Supplier",
        "supplier",
        s?.supplier,
        "text",
        'required list="plantVendors"',
      ) +
      '<datalist id="plantVendors">' +
      suppliers
        .map((n) => '<option value="' + esc(n) + '"></option>')
        .join("") +
      "</datalist>" +
      field("Country or region", "region", s?.region) +
      (watches.length
        ? '<label>Existing risk watch<select name="watch"><option value="">No watch</option>' +
          watches
            .map(
              (w) =>
                '<option value="' +
                esc(w.id) +
                '" ' +
                (s?.watch === w.id ? "selected" : "") +
                ">" +
                esc(w.place + " · " + w.lat + ", " + w.lon) +
                "</option>",
            )
            .join("") +
          "</select></label>"
        : "") +
      field(
        "Latitude",
        "lat",
        s?.lat,
        "number",
        'required step="any" min="-90" max="90"',
      ) +
      field(
        "Longitude",
        "lon",
        s?.lon,
        "number",
        'required step="any" min="-180" max="180"',
      ) +
      '<p class="wide">For a direct facility use the exact material supplier name. For upstream sites you can enter a new supplier. Mapping does not onboard a vendor.</p>',
    "Save facility",
    (data) => change({ type: s ? "editPlant" : "addPlant", id: s?.id, data }),
  );
}
function supplierNetwork(simulation = null) {
  const net = db.network || emptyNetwork();
  const report = modelNetwork(db, db.exposure, day(), simulation);
  const byId = (id) => net.sites.find((s) => s.id === id);
  const point = (id) => {
    const s = byId(id);
    return [(180 + s.lon) * 4, (90 - s.lat) * 4];
  };
  const arrows = net.links
    .map((e) => {
      const [x, y] = point(e.from),
        [a, b] = point(e.to);
      const wrap = Math.abs(x - a) > 720 ? (a > x ? -1440 : 1440) : 0;
      return (
        '<path d="M' +
        x +
        " " +
        y +
        "L" +
        (a + wrap) +
        " " +
        b +
        (wrap ? "M" + (x - wrap) + " " + y + "L" + a + " " + b : "") +
        '" stroke="#638592" stroke-width="3" opacity=".7" marker-end="url(#head)"/>'
      );
    })
    .join("");
  const color = (s) =>
    s.incident || s.simulated
      ? "#bf3443"
      : s.loss
        ? "#bb6004"
        : s.alerts
          ? "#2563b9"
          : s.materials.length > 1
            ? "#6947bd"
            : "#04796b";
  const pins = report.sites
    .map((s, i) => {
      const [x, y] = point(s.id);
      return (
        '<button type="button" class="mapPin" title="' +
        esc(s.name) +
        '" aria-label="Locate ' +
        esc(s.name) +
        '" style="left:' +
        x / 14.4 +
        "%;top:" +
        y / 7.2 +
        "%;background:" +
        color(s) +
        '" ' +
        act(() => plant(s.id)) +
        ">" +
        (i + 1) +
        "</button>"
      );
    })
    .join("");
  let scale = 1;
  const zoom = (step) => {
    const pane = $(".networkViewport"),
      canvas = $(".networkMap");
    const centerX =
      (pane.scrollLeft + pane.clientWidth / 2) / canvas.offsetWidth;
    const centerY =
      (pane.scrollTop + pane.clientHeight / 2) / canvas.offsetHeight;
    scale = step ? Math.max(1, Math.min(8, scale * step)) : 1;
    canvas.style.width = scale * 100 + "%";
    pane.scrollLeft = centerX * canvas.offsetWidth - pane.clientWidth / 2;
    pane.scrollTop = centerY * canvas.offsetHeight - pane.clientHeight / 2;
  };
  const map =
    '<div class="networkViewport" tabindex="0" role="region" aria-label="Facility map"><div class="networkMap"><svg viewBox="0 0 1440 720" aria-hidden="true"><defs><marker id="head" orient="auto" markerWidth="8" markerHeight="8" refX="13" refY="4"><path fill="#426978" d="M0 0L8 4L0 8Z"/></marker></defs>' +
    arrows +
    "</svg>" +
    pins +
    '</div></div><div class="networkKey">' +
    tool("zoom-in", "Zoom in", () => zoom(2)) +
    tool("zoom-out", "Zoom out", () => zoom(0.5)) +
    tool("maximize", "Fit world", () => zoom(0)) +
    '<span style="--mark:#bf3443">Outage</span><span style="--mark:#bb6004">Affected</span><span style="--mark:#2563b9">Location alert</span><span style="--mark:#6947bd">Shared site</span><span style="--mark:#04796b">Other site</span> Land data by Natural Earth</div>';
  const button = (label, type, body, save, id, extra = {}) =>
    btn(label, () =>
      form(label, body, save, (data) =>
        change({ type, id, data: { ...data, ...extra } }),
      ),
    );
  const back = () => supplierNetwork(simulation);
  const simulate = (id) =>
    form(
      "Simulate outage",
      field(
        "Facility",
        "site",
        byId(id)?.name,
        net.sites.map((s) => s.name),
      ) +
        field("Scope", "scope", "Single facility", [
          "Single facility",
          "Entire region",
        ]) +
        whole("Lost capacity %", "percent", 100, 1, 100) +
        whole("Duration · days", "days", 28, 1, 365) +
        '<p class="wide">Starts ' +
        report.start +
        " and includes other open facility outages. No records or orders will change.</p>",
      "Run simulation",
      (v) =>
        supplierNetwork({
          site: net.sites.find((s) => s.name === v.site).id,
          regional: v.scope === "Entire region",
          percent: +v.percent,
          days: +v.days,
        }),
    );
  function plant(id) {
    const s = byId(id),
      state = report.sites.find((n) => n.id === id);
    const open = net.events.find((e) => e.site === id && !e.closed);
    const edit = !simulation && can("Buyer"),
      operator = !simulation && can("Planner", "Buyer", "Quality");
    const sources = net.sites.filter(
      (a) =>
        a.id !== id && !net.links.some((e) => e.to === id && e.from === a.id),
    );
    const skus = db.exposure
      .filter(
        (r) =>
          [r.primary, ...r.routes.map((a) => a.supplier)].includes(
            s.supplier,
          ) &&
          !net.bindings.some(
            (b) => b.supplier === s.supplier && b.sku === r.id,
          ),
      )
      .map((r) => r.id);
    const attached = net.bindings.filter((b) => b.site === id);
    const remove = (data) =>
      edit
        ? button(
            "Remove link",
            "unlinkPlant",
            '<p class="wide">Remove this dependency from the live network?</p>',
            "Remove",
            id,
            data,
          )
        : "";
    const deps = net.links.filter((e) => e.to === id || e.from === id);
    show(
      s.name,
      "<p>" +
        esc(s.supplier + " · " + s.region + " · " + s.lat + ", " + s.lon) +
        "</p><p>Linked materials · " +
        esc(state.materials.join(", ") || "None") +
        '</p><div class="tools">' +
        btn("Network", back) +
        (s.watch ? btn("Risk intelligence", intelligence) : "") +
        btn("Simulate outage", () => simulate(id)) +
        (edit ? btn("Edit facility", () => facilityForm(s)) : "") +
        (edit && !deps.length && !attached.length && !open
          ? button(
              "Archive facility",
              "archivePlant",
              '<p class="wide">Remove this facility from the map? Its history remains in the database.</p>',
              "Confirm archive",
              id,
            )
          : "") +
        (edit && skus.length
          ? button(
              "Map material",
              "plantSupply",
              field("Direct material", "sku", skus[0], skus),
              "Save mapping",
              id,
            )
          : "") +
        (edit && sources.length
          ? btn("Add upstream", () =>
              form(
                "Add upstream · " + s.name,
                field(
                  "Upstream facility",
                  "from",
                  sources[0].name,
                  sources.map((s) => s.name),
                ) +
                  whole("Share of supply %", "share", 100, 1, 100) +
                  whole("Buffer days", "buffer", 0, 0, 365),
                "Link facility",
                (data) =>
                  change({
                    type: "plantLink",
                    id,
                    data: {
                      ...data,
                      from: sources.find((s) => s.name === data.from).id,
                    },
                  }),
              ),
            )
          : "") +
        (operator
          ? open
            ? button(
                "Restore facility",
                "restorePlant",
                field("Recovery notes", "notes"),
                "Confirm restoration",
                id,
              )
            : button(
                "Report outage",
                "plantLoss",
                field("Cause and impact", "reason") +
                  whole("Lost capacity %", "percent", 100, 1, 100) +
                  field("Expected recovery", "due", day(14), "date"),
                "Confirm outage",
                id,
              )
          : "") +
        "</div>" +
        (edit && !skus.length && !attached.length
          ? "<p>To map a material directly, match its primary or alternate supplier. Otherwise link this facility from a downstream site.</p>"
          : "") +
        "<h3>Direct materials</h3>" +
        table([
          ["Material", ""],
          attached.map((b) => row([esc(b.sku), remove({ sku: b.sku })])),
        ]) +
        "<h3>Dependencies</h3>" +
        table([
          ["Upstream", "Downstream", "Share", "Buffer", ""],
          deps.map((e) =>
            row([
              btn(byId(e.from).name, () => plant(e.from)),
              btn(byId(e.to).name, () => plant(e.to)),
              e.share + "%",
              e.buffer + "d",
              e.to === id ? remove({ from: e.from }) : "",
            ]),
          ),
        ]) +
        "<h3>Outage history</h3>" +
        table([
          ["Start", "Cause", "Loss", "Expected", "Outcome"],
          net.events
            .filter((e) => e.site === id)
            .map((e) =>
              row([
                dated(e.start),
                esc(e.reason),
                e.percent + "%",
                dated(e.due),
                esc(e.closed?.notes || "Open"),
              ]),
            ),
        ]),
    );
  }
  const sites = [
    [
      "Facility",
      "Region",
      "Deepest tier",
      "Materials",
      "Capacity loss",
      "Alerts",
    ],
    report.sites.map((s, i) =>
      row(
        [
          esc(i + 1 + " · " + s.name),
          esc(s.region),
          s.tier || "—",
          esc(s.materials.join(", ") || "—"),
          s.loss + "%",
          s.alerts,
        ],
        () => plant(s.id),
      ),
    ),
  ];
  const impact = [
    [
      "Material",
      "Tiers",
      "Upstream outages",
      "Products",
      "Missed units",
      "Added deficit",
      "Mitigation",
    ],
    report.rows.map((r, i) =>
      row(
        [
          esc(r.id),
          r.depth || "—",
          esc(r.affected.join(", ") || "—"),
          esc(r.products.join(", ") || "—"),
          r.extra == null ? "—" : r.missed,
          r.extra ?? "—",
          esc(r.advice),
        ],
        () =>
          show(
            r.id + " · Cascade analysis",
            "<p>" +
              esc(r.advice) +
              "</p><p>Common upstream sites · " +
              esc(r.shared.join(", ") || "None mapped") +
              "</p>" +
              btn("Network", back) +
              btn("Review continuity", () => continuityFile(db.exposure[i])) +
              "<h3>Primary dependencies</h3>" +
              table([
                ["Tier", "Facility", "Supplier", "Feeds", "Capacity loss"],
                r.dependencies.map((d) =>
                  row(
                    [
                      d.tier,
                      esc(byId(d.id).name),
                      esc(byId(d.id).supplier),
                      esc(
                        net.links
                          .filter(
                            (e) =>
                              e.from === d.id &&
                              r.dependencies.some((a) => a.id === e.to),
                          )
                          .map((e) => byId(e.to).name + " · " + e.share + "%")
                          .join(", ") || r.id,
                      ),
                      d.loss + "%",
                    ],
                    () => plant(d.id),
                  ),
                ),
              ]) +
              "<h3>Weekly balances</h3>" +
              table([
                [
                  "Week",
                  "Scheduled balance",
                  "Missed receipts",
                  "Revised balance",
                ],
                r.weeks.map((w) => row([soon(w.date), w.base, w.lost, w.balance])),
              ]) +
              "<h3>Ready alternates</h3>" +
              table([
                ["Supplier", "Shared dependency", "Exposure"],
                r.options.map((a) =>
                  row([
                    esc(a.supplier),
                    esc(a.shared.join(", ") || "—"),
                    !a.mapped
                      ? "Unmapped"
                      : a.compromised
                        ? "Outage"
                        : a.warning
                          ? "Verify alert"
                          : "No mapped outage",
                  ]),
                ),
              ]),
          ),
      ),
    ),
  ];
  const affectedRows = report.rows.filter((r) => r.affected.length);
  const productCount = new Set(affectedRows.flatMap((r) => r.products)).size;
  show(
    simulation ? "Outage simulation" : "Supplier network",
    chart.stats([
      ["Facilities", report.sites.length],
      ["Exposed materials", affectedRows.length],
      ["Linked products", productCount],
    ]) +
      (simulation
        ? "<p>" +
          esc(
            simulation.regional
              ? byId(simulation.site).region + " · entire region"
              : byId(simulation.site).name,
          ) +
          " · " +
          simulation.percent +
          "% loss for " +
          simulation.days +
          " days from " +
          report.start +
          " · Simulation only</p>"
        : "<p>Map direct suppliers to materials, then open each downstream site to add its upstream dependencies.</p>") +
      '<div class="tools">' +
      (simulation
        ? btn("Live network", () => supplierNetwork())
        : can("Buyer")
          ? btn("Add facility", () => facilityForm(), "plus", "primary")
          : "") +
      (net.sites.length
        ? btn("Simulate outage", () =>
            simulate(simulation?.site || net.sites[0].id),
          )
        : "") +
      btn(
        "Export analysis",
        () =>
          csv(...impact, simulation ? "Simulated-cascade" : "Supply-network"),
        "download",
      ) +
      "</div>" +
      map +
      table(sites) +
      "<h3>Material impact and recommendations</h3><p>Capacity loss at " +
      report.start +
      ". Select a material for weekly effects. Product links come from bills of materials. Actual production losses require review.</p>" +
      table(impact),
  );
}
function towerDetail(c) {
  const { id, status, owner } = c;
  const mine = owner?.id === user.id;
  const operate = can("Buyer", "Quality", "Planner");
  const action = (type, title) =>
    btn(title, () =>
      form(
        title,
        (type === "reviewException"
          ? field("Decision", "decision", "Accept", ["Accept", "Return"])
          : "") + field("Evidence or reason", "notes"),
        "Record decision",
        (data) => change({ type, id, data }),
      ),
    );
  const source = () => {
    switch (c.kind) {
      case "Inbound":
        return detail(db.orders.find((o) => o.id === c.ref));
      case "Disruption":
        return continuityFile(db.exposure.find((x) => x.id === c.ref));
      case "Outage":
        return supplierNetwork();
      case "Intelligence":
        return intelligence();
      case "Quality":
        return qualityDetail(inspections().find((q) => q.id === c.ref));
      case "Contingency":
        return showTwin(
          null,
          db.twinPlans.find((p) => p.id === c.ref),
        );
      default:
        return showTwin();
    }
  };
  show(
    id + " · " + c.kind + " · " + c.ref,
    "<p>" +
      esc(friendly(c.detail)) +
      "</p><p><strong>" +
      esc(c.status + " · " + (owner?.name || c.team) + " · due " + date(c.due)) +
      "</strong></p><h3>Recommended response</h3><p>" +
      esc(friendly(c.next)) +
      "</p>" +
      '<div class="tools">' +
      (!c.closed ? btn("Inspect source", source, "arrow-up-right") : "") +
      (operate && status === "New"
        ? btn(
            "Claim exception",
            () => change({ type: "claimException", id }),
            "user-check",
            "primary",
          )
        : "") +
      (operate && mine && status === "Working"
        ? action("respondException", "Submit response")
        : "") +
      (operate && (mine || can()) && status === "Working"
        ? action("releaseException", "Release to team")
        : "") +
      (can("Approver") && status === "Review" && canReview(owner.id)
        ? action("reviewException", "Review response")
        : "") +
      "</div><p>Accepted responses remain under monitoring until the source clears. A change in impact requires another review.</p>" +
      table([
        ["When", "By", "Event", "Notes"],
        c.log.map((e) =>
          row([
            moment(e.time),
            esc(e.by),
            esc(e.event),
            esc(friendly(e.notes)),
          ]),
        ),
      ]),
  );
}
function towerRules() {
  const rules = db.tower.rules || [];
  show(
    "Response rules",
    "<p>New cases go to the selected queue. Deadlines use calendar days. Zero means due today. Open cases retain their existing queue and deadlines.</p>" +
      table([
        ["Source", "Queue", "Critical days", "High days", "Updated by"],
        rules.map((r) =>
          row(
            [
              esc(r.kind),
              esc(r.team),
              r.critical,
              r.high,
              esc(r.updated?.by || "Default"),
            ],
            () =>
              form(
                "Routing · " + r.kind,
                field("Queue", "team", r.team, [
                  "Buyer",
                  "Planner",
                  "Quality",
                ]) +
                  whole("Critical · days", "critical", r.critical, 0, 30) +
                  whole("High · days", "high", r.high, 0, 30),
                "Save rule",
                (v) =>
                  change({
                    type: "setTowerRule",
                    id: r.kind,
                    data: {
                      team: v.team,
                      critical: +v.critical,
                      high: +v.high,
                    },
                  }),
              ),
          ),
        ),
      ]),
  );
}
function towerExecutive() {
  const { cases, daily } = db.tower,
    stats = daily.at(-1);
  const active = cases.filter((c) => !c.closed);
  const n = Number(query) || 7;
  const start = shift(stats.date, 1 - n);
  const opened = cases.filter((c) => c.opened >= start);
  const closed = cases.filter((c) => c.closed >= start);
  const avg = closed.length
    ? (
        closed.reduce(
          (sum, c) =>
            sum + (Date.parse(c.closed) - Date.parse(c.opened)) / 86400000,
          0,
        ) / closed.length
      ).toFixed(1) + " days"
    : "—";
  const inbound = new Set(
    active.filter((c) => c.kind === "Inbound").map((c) => c.ref),
  );
  const orders = db.orders.filter(open),
    exposure = orders.filter((o) => inbound.has(o.id));
  const openValue = (list) =>
    list.reduce(
      (sum, o) =>
        sum +
        o.lines.reduce(
          (s, l) =>
            s + Math.round(Math.max(0, l.qty - l.received) * l.price * 100),
          0,
        ),
      0,
    ) / 100;
  const cards = db.scorecards;
  const ontime = cards.reduce((s, c) => s + c.onTime, 0);
  const measured = cards.reduce((s, c) => s + c.onTime + c.late + c.overdue, 0);
  const vendors = cards
    .map((c) => ({ c, orders: exposure.filter((o) => o.supplier === c.name) }))
    .filter((x) => x.orders.length || x.c.risk === "High")
    .sort((a, b) => openValue(b.orders) - openValue(a.orders));
  const vendorRows = [
    [
      "Supplier",
      "Risk",
      "On time",
      "Flagged orders",
      "Outstanding value",
      "Corrective actions",
    ],
    vendors.map(({ c, orders }) =>
      row(
        [
          esc(c.name),
          esc(c.risk),
          onTime(c),
          orders.length,
          money(openValue(orders)),
          c.corrective,
        ],
        () => scoreDetail(c),
      ),
    ),
  ];
  const teams = [
    [
      "Queue",
      "Active",
      "Unclaimed",
      "In review",
      "Past deadline",
      "Cleared in period",
    ],
    ["Buyer", "Planner", "Quality"].map((team) => {
      const items = active.filter((c) => c.team === team);
      return row([
        team,
        items.length,
        items.filter((c) => !c.owner).length,
        items.filter((c) => c.status === "Review").length,
        items.filter((c) => c.escalated && c.status !== "Monitoring").length,
        closed.filter((c) => c.team === team).length,
      ]);
    }),
  ];
  const totals = [
    [
      "At-risk inbound value",
      money(openValue(exposure), 0),
      exposure.length + " of " + orders.length + " open orders",
      "truck",
      "orange",
      () => {
        query = "Inbound";
        filter = "Active";
        render();
      },
    ],
    [
      "Delivery performance",
      measured ? Math.round((1000 * ontime) / measured) / 10 + "%" : "—",
      ontime + " on time / " + measured + " measured",
      "chart-column",
      "blue",
      () => go("Scorecards"),
    ],
    [
      "Cases cleared",
      closed.length,
      opened.length + " opened in " + n + " days",
      "circle-check-big",
      "teal",
      () => {
        query = "";
        filter = "Cleared";
        render();
      },
    ],
    [
      "Mean time to clear",
      avg,
      "Cases cleared in " + n + " days",
      "history",
      "blue",
      () => {
        query = "";
        filter = "Cleared";
        render();
      },
    ],
  ];
  // By the month a delivery was due, for up to a year. A month without any is left out.
  const months = new Map();
  for (const o of cards.flatMap((c) => c.orders).sort((a, b) => a.due.localeCompare(b.due))) {
    if (!["On time", "Late", "Overdue"].includes(o.outcome)) continue;
    const key = o.due.slice(0, 7);
    const month = months.get(key) ?? { all: 0, good: 0 };
    month.all++;
    if (o.outcome === "On time") month.good++;
    months.set(key, month);
  }
  const delivered = [...months].slice(-12).map(([key, { all, good }]) => {
    const name = (options) =>
      new Date(key + "-15T12:00").toLocaleDateString("en-US", options);
    return {
      name: name({ month: "long", year: "numeric" }),
      label: name({ month: "short" }),
      value: Math.round((100 * good) / all),
      note: good + " of " + all + " on time",
    };
  });
  const history = [
    [
      "Date",
      "Active",
      "Critical",
      "Escalated",
      "Materials short",
      "Products exposed",
      "Orders overdue",
    ],
    daily
      .filter((d) => d.date >= start)
      .reverse()
      .map((d) =>
        row([
          dated(d.date),
          d.active,
          d.critical,
          d.escalated,
          d.short,
          d.products,
          d.late,
        ]),
      ),
  ];
  $("main").innerHTML =
    '<div class="heading"><h1>Executive dashboard</h1><div class="tools">' +
    btn("Operations", () => go("Control tower"), "radio") +
    btn(
      "Export daily metrics",
      () => csv(...history, "Operations-daily"),
      "download",
    ) +
    '</div></div><div class="tools towerPeriod">Reporting window ' +
    [7, 14, 30]
      .map((x) =>
        btn(
          x + " days",
          () => {
            query = String(x);
            render();
          },
          "",
          x === n ? "primary" : "",
        ),
      )
      .join("") +
    "</div>" +
    '<div class="metrics">' +
    totals
      .map(
        ([label, value, note, ic, color, fn]) =>
          '<button class="card metric" ' +
          act(fn) +
          '><div><span class="tile ' +
          color +
          '">' +
          icon(ic) +
          "</span>" +
          label +
          "</div><strong>" +
          esc(value) +
          "</strong><small>" +
          esc(note) +
          "</small></button>",
      )
      .join("") +
    "</div>" +
    '<p class="towerStamp">Exposure uses outstanding line value on flagged open orders. Delivery performance covers all dated completions and open overdue orders. The reporting window applies to case activity and daily history.</p>' +
    '<div class="towerCharts"><section class="card trend"><h2>Open cases by day</h2>' +
    chart.columns(
      daily
        .filter((d) => d.date >= start)
        .map((d) => ({
          name: date(d.date),
          label: soon(d.date),
          value: d.active,
          part: d.critical,
        })),
      {
        title: "Open cases by day",
        names: [["Open"], ["Critical", "hot"]],
        whole: true,
      },
    ) +
    '</section><section class="card trend"><h2>Deliveries on time</h2>' +
    (delivered.length
      ? '<div class="key">By the month they were due</div>' +
        chart.columns(delivered, {
          title: "Deliveries on time by the month they were due",
          format: (n) => n + "%",
          full: 100,
        })
      : "<p>Nothing has been due yet.</p>") +
    "</section></div>" +
    '<section class="card towerList"><div class="split"><h2>Supplier exposure</h2>' +
    btn(
      "Export suppliers",
      () => csv(...vendorRows, "Supplier-exposure"),
      "download",
    ) +
    "</div><p>High-risk suppliers and suppliers with inbound exceptions. Select a supplier for its scorecard.</p>" +
    table(vendorRows) +
    "</section>" +
    '<section class="card towerList"><h2>Response by queue</h2>' +
    table(teams) +
    "</section>" +
    '<section class="card towerList"><h2>Daily operations</h2><p>Latest snapshot per recorded day. Today is still in progress.</p>' +
    table(history) +
    "</section>";
}
const forecastAccess = () => can("Planner", "Buyer", "Approver");
function importActuals() {
  const p = db.projection;
  form(
    "Import weekly actuals",
    '<p class="wide">Use completed Monday–Sunday weeks. Matching product and week values will be replaced. Import at least 12 consecutive weeks per product. Enter zero for weeks with no demand. Products · ' +
      esc(p.products.map((x) => x.id).join(", ")) +
      '</p><label class="wide">CSV file<input type="file" accept=".csv" id="actualFile"></label><label class="wide">Paste or check CSV<textarea name="csv" rows="9" required placeholder="Product,Week,Actual"></textarea></label>',
    "Import actuals",
    (data) => change({ type: "actualDemand", data }),
  );
  $("#actualFile").onchange = async (e) => {
    const f = e.target.files[0];
    if (f) $("dialog textarea").value = await f.text();
  };
}
function forecastPolicy() {
  const { weight, service } = db.projection.policy;
  form(
    "Planning policy",
    field("Model weight %", "weight", String(weight), [
      "25",
      "50",
      "70",
      "100",
    ]) +
      field("Buffer percentile", "service", String(service), [
        "90",
        "95",
        "99",
      ]) +
      '<p class="wide">The remaining weight comes from the original plan. Safety stock uses historical lead-time errors and never falls below inventory policy. Changes affect the preview until published.</p>',
    "Update policy",
    (v) =>
      change({
        type: "forecastPolicy",
        data: { weight: +v.weight, service: +v.service },
      }),
  );
}
const forecastTotal = (xs) => xs.reduce((a, b) => a + b, 0);
// Completed weeks first, then the weeks of the plan: firm orders at the foot and the
// forecast on top. A completed week counts only when every product reported it.
function forecastChart(t) {
  const past = t.products
    .map((p) => db.prediction?.history?.[p.id] || [])
    .filter((weeks) => weeks.length);
  const done = (past[0] || [])
    .map(({ week }) => ({
      week,
      found: past.map((weeks) => weeks.find((w) => w.week === week)),
    }))
    .filter((w) => w.week < t.dates[0] && w.found.every(Boolean))
    .sort((a, b) => a.week.localeCompare(b.week))
    .slice(-12)
    .map(({ week, found }) => ({
      name: "Week of " + date(week),
      label: soon(week),
      value: forecastTotal(found.map((w) => w.qty)),
      kind: "past",
      note: "Completed demand",
    }));
  const plan = t.dates.map((d, i) => ({
    name: "Week of " + date(d),
    label: soon(d),
    value: forecastTotal(t.products.map((p) => p.forecast[i])),
    part: forecastTotal(t.products.map((p) => p.orders[i])),
    before: forecastTotal(
      t.products.map((p) => Math.max(p.base[i], p.orders[i])),
    ),
  }));
  return chart.columns([...done, ...plan], {
    title: "Weekly demand in units",
    names: [
      ["Forecast", "coming"],
      ["Firm orders"],
      ["Original plan", "was"],
      ...(done.length ? [["Completed demand", "past"]] : []),
    ],
    format: (n) => count(n) + (n === 1 ? " unit" : " units"),
    short: count,
    whole: true,
  });
}
function productForecast(p, t) {
  const scores = p.scores.map((x) => row([esc(x.name), x.mae]));
  show(
    p.id + " · " + p.name,
    "<p>" +
      esc(
        p.reason ||
          p.model +
            " · " +
            p.count +
            " consecutive weeks through " +
            date(p.last) +
            " · " +
            p.gap +
            " intervening weeks",
      ) +
      "</p><p>Recent shift compares the last two completed weeks with the prior six. The capped adjustment decays each week. Firm orders set the minimum.</p>" +
      forecastChart({ ...t, products: [p] }) +
      table([
        ["Week", "Original", "Orders", "Signal", "Proposed"],
        t.dates.map((d, i) =>
          row([
            soon(d),
            p.base[i],
            p.orders[i],
            p.signals.find((s) => s.week === d)?.delta ?? "—",
            p.forecast[i],
          ]),
        ),
      ]) +
      (scores.length
        ? "<h3>One-week backtest · " +
          p.errors.length +
          " forecasts</h3><p>Lower mean absolute error is better. Each prediction uses only earlier observations.</p>" +
          table([["Candidate", "Mean absolute error · units"], scores]) +
          table([
            ["Week", "Actual minus model"],
            p.errors.map((e) => row([dated(e.week), e.delta])),
          ])
        : ""),
  );
}
function materialForecast(m, t) {
  const action = db.demand.find(
    (a) => a.live && !a.covered && a.id === m.id && a.date === m.due,
  );
  show(
    m.id + " · " + m.name,
    "<p>" +
      esc(m.supplier + " · " + m.advice + " · " + m.lead + " weeks lead time") +
      "</p><p>Safety stock " +
      m.base +
      " → " +
      m.safety +
      " · " +
      m.windows +
      " aligned historical windows. " +
      (m.windows < 4
        ? "Inventory safety stock retained."
        : "Buffer uses the " +
          t.policy.service +
          "th percentile of lead-time errors.") +
      "</p>" +
      "<p>First planned lot " +
      m.firstQty +
      " · " +
      esc(
        m.price
          ? money(m.firstQty * m.price, 2, t.currency)
          : "Price unavailable",
      ) +
      " · " +
      (m.auto ? "Automatic replenishment enabled" : "Manual purchasing") +
      "</p><p>" +
      esc(
        "Eligible stock " +
          m.stock +
          " · order multiple " +
          m.multiple +
          " · replenishment including reorder policy " +
          m.replenish +
          " · peak shortfall " +
          m.peak,
      ) +
      (m.hold ? " · " + esc(m.hold) : "") +
      (m.exposed.length
        ? "</p><p>" +
          esc(m.atRisk + " receipt units exposed · " + m.exposed.join(", "))
        : "") +
      (m.alternate
        ? "</p><p>" +
          esc(
            "Independent alternate for the first lot · " +
              m.alternate.supplier +
              " · " +
              m.alternate.lead +
              " days · capacity " +
              m.alternate.capacity +
              ". Confirm terms and availability.",
          )
        : "") +
      "</p>" +
      table([
        [
          "Week",
          "Demand",
          "Receipts",
          "Expired",
          "Without new supply",
          "Proposed lot",
          "Release by",
        ],
        m.weeks.map((w) =>
          row([
            soon(w.date),
            w.demand,
            w.receipt,
            w.expired,
            w.baseline,
            w.proposed,
            w.proposed ? soon(w.release) : "—",
          ]),
        ),
      ]) +
      (action
        ? btn("Inspect live demand", () => demandDetail(action), "layers")
        : "") +
      btn("Inventory", () => go("Inventory"), "boxes"),
  );
}
function capacityEditor(t, c) {
  const number = (key, val) =>
    '<input required type="number" min="0" step="1" max="1000000" aria-label="' +
    key +
    '" name="' +
    key +
    '" value="' +
    val +
    '">';
  const weekly = t.dates.map((d, i) =>
    row([
      soon(d),
      number("regular" + i, c?.regular[i] ?? 2400),
      number("downtime" + i, c?.downtime[i] ?? 0),
      number("overtime" + i, c?.overtime[i] ?? 0),
    ]),
  );
  form(
    c ? "Edit work center" : "Add work center",
    field("Work center name", "name", c?.name || "") +
      '<p class="wide">Enter whole minutes. Zero minutes per unit skips this center. Only assign products that require this step.</p>' +
      t.products
        .map((p, i) =>
          whole(
            esc(p.id) + " · minutes per unit",
            "rate" + i,
            c?.rates[i] ?? 0,
          ),
        )
        .join("") +
      '<div class="wide capacityForm">' +
      btn("Copy first week to all", () => {
        const f = $("dialog form").elements;
        for (const k of ["regular", "downtime", "overtime"])
          t.dates.forEach((_, i) => (f[k + i].value = f[k + 0].value));
      }) +
      table([
        ["Week", "Regular min", "Downtime min", "Overtime limit"],
        weekly,
      ]) +
      "</div>",
    "Save capacity",
    (v) => {
      const data = {
        name: v.name,
        rates: t.products.map((_, i) => +v["rate" + i]),
      };
      for (const k of ["regular", "downtime", "overtime"])
        data[k] = t.dates.map((_, i) => +v[k + i]);
      change({ type: "saveCenterCapacity", id: c?.id, data });
    },
    c
      ? btn("Remove work center", () => {
          if (
            confirm(
              "Remove this center from the preview? The published schedule stays in effect until replaced.",
            )
          )
            change({ type: "removeCenterCapacity", id: c.id });
        })
      : "",
  );
}
function capacitySection(t, editable = false) {
  const cap = t.capacity;
  if (!cap && !editable) return "";
  const add = editable
    ? btn("Add work center", () => capacityEditor(t), "plus")
    : "";
  const header =
    '<section class="card towerList"><div class="split"><h2>Production capacity</h2><div class="tools">' +
    add;
  if (!cap)
    return (
      header +
      "</div></div><p>Add work centers to check weekly production time before publishing. Until then the plan assumes unlimited capacity.</p></section>"
    );
  const issues = cap.resources.flatMap((c) =>
    c.weeks
      .filter((w) => !w.closed && w.over)
      .map((w) =>
        row([
          esc(c.name),
          soon(w.date),
          w.firm,
          w.limit,
          w.over,
          w.firm > w.limit
            ? "Firm orders alone exceed the limit. Review shifts or committed dates."
            : "No earlier slot found. Review routing, overtime and downtime.",
        ]),
      ),
  );
  const changes = (cap.changes || []).map((x) =>
    row([
      esc(x.id),
      dated(x.week),
      x.original + " → " + x.demand,
      x.priorLot + " → " + x.lot,
      x.lot ? x.release : "—",
      x.expedite ? "Expedite or resequence" : "—",
    ]),
  );
  const exportRows = cap.resources.flatMap((c) =>
    c.weeks.map((w, i) =>
      row([
        esc(c.name),
        w.date,
        w.firm,
        w.before,
        w.regular,
        c.overtime[i],
        w.used,
        w.extra,
        w.over,
      ]),
    ),
  );
  const load = cap.resources.map((c) =>
    row(
      [
        esc(c.name),
        ...c.weeks.map(
          (w) =>
            '<div class="load"><strong>' +
            count(w.used) +
            " / " +
            count(w.limit) +
            '</strong><span class="' +
            (w.closed ? "" : w.over ? "over" : w.extra ? "warn" : "") +
            '">' +
            chart.bar(w.used, w.limit || 1) +
            "</span><small" +
            (!w.closed && w.over ? ' class="bad"' : "") +
            ">" +
            (w.closed
              ? "Closed"
              : w.over
                ? count(w.over) + " min over"
                : w.extra
                  ? count(w.extra) + " min overtime"
                  : count(w.regular - w.used) + " min free") +
            "</small></div>",
        ),
      ],
      editable
        ? () => capacityEditor(t, c)
        : () =>
            show(
              c.name,
              table([
                ["Product", "Minutes per unit"],
                t.products.map((p, i) => row([esc(p.id), c.rates[i]])),
              ]),
            ),
    ),
  );
  return (
    header +
    btn(
      "Export capacity",
      () =>
        csv(
          [
            "Center",
            "Week",
            "Firm load",
            "Original load",
            "Net regular",
            "Overtime limit",
            "Scheduled",
            "Overtime used",
            "Overload",
          ],
          exportRows,
          "Work-center-load",
        ),
      "download",
    ) +
    "</div></div><p><strong>" +
    (cap.over
      ? cap.over + " excess minutes · resolve before submission"
      : "Within configured limits") +
    "</strong> · " +
    cap.extra +
    " overtime minutes · " +
    cap.moves.reduce((s, m) => s + m.qty, 0) +
    " units advanced" +
    (cap.trials > 1
      ? " · " + cap.trials + " scheduling sequences compared"
      : "") +
    "</p>" +
    (cap.unmapped.length
      ? "<p>Unconstrained products · " + esc(cap.unmapped.join(", ")) + "</p>"
      : "") +
    "<p>Minutes used / available after downtime, including allowed overtime. Select a center for its routing.</p>" +
    table([["Work center", ...t.dates.map(soon)], load]) +
    (issues.length
      ? "<h3>Capacity exceptions</h3>" +
        table([
          ["Center", "Week", "Firm min", "Available", "Excess", "Next step"],
          issues,
        ])
      : "") +
    "<h3>Scheduled production · units</h3>" +
    table([
      ["Product", ...t.dates.map(soon)],
      cap.schedule.map((s) => row([esc(s.id), ...s.build])),
    ]) +
    (changes.length
      ? '<div class="split"><h3>Material changes from scheduling</h3>' +
        btn(
          "Export changes",
          () =>
            csv(
              [
                "Material",
                "Week",
                "Demand before and after",
                "Lots before and after",
                "Release",
                "Action",
              ],
              changes,
              "Capacity-impact",
            ),
          "download",
        ) +
        "</div>" +
        table([
          [
            "Material",
            "Week",
            "Demand",
            "Purchase lot",
            "Release by",
            "Action",
          ],
          changes,
        ])
      : "") +
    (cap.moves.length
      ? "<h3>Advance builds</h3>" +
        table([
          ["Product", "Demand week", "Build week", "Units", "Status"],
          cap.moves.map((m) =>
            row([
              esc(m.id),
              soon(t.dates[m.from]),
              soon(t.dates[m.to]),
              m.qty,
              m.frozen ? "Prior schedule" : "Advanced",
            ]),
          ),
        ])
      : "") +
    "</section>"
  );
}
function forecastTables(t, editable = false) {
  const signals = t.products.flatMap((p) =>
    p.signals.map((s) =>
      row([esc(s.id), dated(s.week), s.delta, esc(s.by), esc(s.notes)]),
    ),
  );
  const products = [
    [
      "Product",
      "Weeks",
      "Selected model",
      "Recent shift",
      "Error · units",
      "Firm orders",
      "Proposed units",
    ],
    t.products.map((p) =>
      row(
        [
          esc(p.id),
          p.count,
          esc(p.reason || p.model),
          p.signal == null ? "—" : (p.signal > 0 ? "+" : "") + p.signal + "%",
          p.scores[0]?.mae ?? "—",
          forecastTotal(p.orders),
          forecastTotal(p.forecast),
        ],
        () => productForecast(p, t),
      ),
    ),
  ];
  const materials = [
    [
      "Material",
      "Supplier",
      "Safety → target",
      "Live → proposed",
      "First release",
      "First need",
      "Recommendation",
    ],
    [...t.materials]
      .sort((a, b) => (a.release || "z").localeCompare(b.release || "z"))
      .map((m) =>
        row(
          [
            esc(m.id),
            esc(m.supplier),
            became(m.base, m.safety),
            became(m.previous, m.qty),
            m.release ? soon(m.release) : "—",
            m.due ? soon(m.due) : "—",
            esc(m.advice),
          ],
          () => materialForecast(m, t),
        ),
      ),
  ];
  return (
    (signals.length
      ? '<section class="card towerList"><h2>Demand signals</h2>' +
        table([
          ["Product", "Week", "Adjustment", "Planner", "Reason"],
          signals,
        ]) +
        "</section>"
      : "") +
    capacitySection(t, editable) +
    '<section class="card towerList"><h2>Weekly demand · units</h2>' +
    forecastChart(t) +
    '</section><section class="card towerList"><h2>Demand sensing</h2><p>Select a product for weekly quantities and model comparisons.</p>' +
    table(products) +
    '</section><section class="card towerList"><div class="split"><h2>Purchasing recommendations</h2>' +
    btn(
      "Export supply plan",
      () =>
        csv(
          [
            "Material",
            "Supplier",
            "Week",
            "Demand",
            "Receipts",
            "Expired",
            "Safety",
            "Lot",
            "Release",
            "Action",
          ],
          t.materials.flatMap((m) =>
            m.weeks.map((w) =>
              row([
                esc(m.id),
                esc(m.supplier),
                w.date,
                w.demand,
                w.receipt,
                w.expired,
                m.safety,
                w.proposed,
                w.proposed ? w.release : "",
                esc(m.advice),
              ]),
            ),
          ),
          "Supply-plan",
        ),
      "download",
    ) +
    "</div><p>Totals span the plan horizon. Select a material for lot sizes, expected receipts and release dates.</p>" +
    table(materials) +
    "</section>"
  );
}
function forecastRun(r) {
  const t = r.result;
  const review = r.status === "Pending" && can("Approver") && canReview(r.uid);
  show(
    r.id + " · " + r.status,
    "<p>" +
      esc(
        t.title +
          " · " +
          date(t.start) +
          " · " +
          r.by +
          " · " +
          t.policy.weight +
          "% model weight · P" +
          t.policy.service,
      ) +
      "</p>" +
      (r.review
        ? "<p>" + esc(r.review.by + " · " + r.review.notes) + "</p>"
        : "") +
      (review
        ? btn(
            "Review supply plan",
            () =>
              form(
                "Review supply plan",
                field("Decision", "decision", "Publish", [
                  "Publish",
                  "Return",
                ]) +
                  field("Review notes", "notes") +
                  '<p class="wide">Publishing updates shared demand and planning buffers. Enabled replenishment rules can submit requisitions for normal approval. Existing orders stay unchanged.</p>',
                "Record forecast review",
                (data) => change({ type: "reviewForecast", id: r.id, data }),
              ),
            "clipboard-check",
            "primary",
          )
        : "") +
      (r.accuracy?.length
        ? "<h3>Published forecast vs completed demand</h3><p>Errors and bias are in units. Positive bias means the forecast was high. WAPE divides total absolute error by actual volume.</p>" +
          table([
            [
              "Product",
              "Weeks",
              "Original MAE",
              "Published MAE",
              "Bias",
              "WAPE",
            ],
            r.accuracy.map((a) =>
              row([
                esc(a.id),
                a.count,
                a.baseMae,
                a.mae,
                a.bias,
                a.wape == null ? "—" : a.wape + "%",
              ]),
            ),
          ])
        : r.status === "Published"
          ? "<p>Import actuals for completed forecast weeks to measure accuracy.</p>"
          : "") +
      forecastTables(t),
  );
}
function demandSignal(t) {
  const weeks = t.dates.filter((d) => shift(d, 7) > day());
  const products = t.products.map((p) => p.id);
  form(
    "Demand signal",
    field("Product", "id", products[0], products) +
      field("Week", "week", weeks[0], weeks) +
      whole("Adjustment · units", "delta", 0, -1000000, 1000000) +
      field("Reason", "notes") +
      '<p class="wide">Use positive units for additional demand or negative units for a reduction. Each entry replaces the prior adjustment for this week. Zero removes it. Firm orders remain the minimum. Publication requires approval.</p>',
    "Update signal",
    (v) => change({ type: "demandSignal", data: { ...v, delta: +v.delta } }),
  );
  const fields = $("dialog form").elements;
  const loadSignal = () => {
    const s = t.products
      .find((p) => p.id === fields.id.value)
      .signals.find((s) => s.week === fields.week.value);
    fields.delta.value = s?.delta || 0;
    fields.notes.value = s?.notes || "";
  };
  fields.id.onchange = fields.week.onchange = loadSignal;
  loadSignal();
}
function forecastDashboard() {
  const t = db.projection,
    state = db.prediction;
  if (!t) {
    $("main").innerHTML =
      "<h1>Demand intelligence</h1>" +
      (planFirst("Demand intelligence") ||
        "<p>Load a shared production plan to start forecasting.</p>") +
      btn(...planner());
    return;
  }
  const trained = t.products.filter((p) => !p.reason).length;
  const adjusted = t.products.some((p) => p.signals.length);
  const edit = can("Planner");
  const runRows = (state?.runs || []).map((r) =>
    row(
      [
        r.id,
        esc(r.result.title),
        esc(r.by),
        moment(r.time),
        r.status + (r.id === state.live?.id ? " · Live" : ""),
      ],
      () => forecastRun(r),
    ),
  );
  const history = Object.entries(state?.history || {}).flatMap(([id, items]) =>
    items.map((h) => row([esc(id), h.week, h.qty])),
  );
  const submit = () => {
    if (
      confirm(
        "Submit this forecast and buffer proposal for independent review? Any pending forecast will be superseded.",
      )
    )
      change({ type: "submitForecast" });
  };
  const restore = () => {
    if (
      confirm(
        "Restore the original forecast and inventory buffers? This recalculates demand and enabled replenishment rules. Existing documents stay unchanged.",
      )
    )
      change({ type: "restoreForecast" });
  };
  $("main").innerHTML =
    '<div class="heading"><h1>Demand intelligence</h1><div class="tools">' +
    (history.length
      ? btn(
          "Actuals CSV",
          () => csv(["Product", "Week", "Actual"], history, "Product-demand"),
          "download",
        )
      : "") +
    (edit
      ? btn("Import weekly actuals", importActuals, "upload") +
        btn("Planning policy", forecastPolicy, "settings") +
        (state?.live ? btn("Restore original", restore, "history") : "") +
        (t.dates.some((d) => shift(d, 7) > day())
          ? btn("Demand signal", () => demandSignal(t), "radio")
          : "") +
        (!t.capacity?.over &&
        (trained || adjusted || t.capacity || state?.live?.capacity)
          ? btn("Submit supply plan", submit, "send", "primary")
          : "")
      : "") +
    "</div></div>" +
    '<p class="towerStamp">' +
    esc(
      t.title +
        " · starts " +
        date(t.start) +
        " · Live basis " +
        (state?.live?.id || "original plan"),
    ) +
    "</p>" +
    '<section class="card towerList"><h2>Planning preview</h2><p>' +
    trained +
    " of " +
    t.products.length +
    " products modeled · " +
    t.policy.weight +
    "% model weight · P" +
    t.policy.service +
    " buffer · " +
    t.materials.filter((m) => m.qty).length +
    " materials need supply</p><p>Uses the original plan, completed demand and eligible receipts. Scenario sliders are excluded. Publication requires " +
    approval() +
    ".</p>" +
    (!trained
      ? "<p>Import 12 or more consecutive completed weeks per product. Products without recent data use the original plan, adjustments and firm orders.</p>"
      : "") +
    (runRows.length
      ? table([["Run", "Plan", "Submitted by", "Time", "Status"], runRows])
      : "") +
    "</section>" +
    forecastTables(t, edit);
}
function towerDashboard() {
  if (filter === "Executive") return towerExecutive();
  const { cases, daily } = db.tower,
    stats = daily.at(-1);
  const active = cases.filter((c) => !c.closed);
  const escalated = (c) => c.escalated && c.status !== "Monitoring";
  const views = {
    Active: (c) => !c.closed,
    Critical: (c) => !c.closed && c.severity === "Critical",
    Escalated: (c) => !c.closed && escalated(c),
    "My work": (c) => !c.closed && c.owner?.id === user.id,
    Review: (c) => c.status === "Review",
    Monitoring: (c) => c.status === "Monitoring",
    Cleared: (c) => !!c.closed,
  };
  const choice = Object.hasOwn(views, filter) ? filter : "Active";
  const kinds = [...new Set(cases.map((c) => c.kind))].sort();
  const select = (view, kind = "") => {
    filter = view;
    query = kind;
    render();
  };
  const rank = (c) =>
    Number(!!escalated(c)) * 2 + Number(c.severity === "Critical");
  const list = cases
    .filter((c) => views[choice](c) && (!query || query === c.kind))
    .sort((a, b) => rank(b) - rank(a) || a.due.localeCompare(b.due));
  const dataset = [
    ["Case", "Priority", "Source", "Impact", "Owner / queue", "Due", "Status"],
    list.map((c) =>
      row(
        [
          c.id,
          '<span class="towerTag ' +
            (c.severity === "Critical" ? "hot" : "") +
            '">' +
            c.severity +
            "</span>",
          esc(c.kind + " · " + c.ref),
          esc(friendly(c.detail)),
          esc(c.owner?.name || c.team),
          dated(c.due),
          esc(c.status + (!c.closed && escalated(c) ? " · Escalated" : "")),
        ],
        () => towerDetail(c),
      ),
    ),
  ];
  const metrics = [
    [
      "radio",
      "Active exceptions",
      stats.active,
      "blue",
      stats.critical + " critical · " + stats.escalated + " escalated",
      "Active",
      "",
      stats.critical || stats.escalated ? "bad" : "good",
    ],
    [
      "boxes",
      "Material shortages",
      stats.materials ? stats.short + " / " + stats.materials : "—",
      "orange",
      stats.materials
        ? stats.products + " products exposed"
        : "No production plan",
      "Active",
      "Shortage",
    ],
    [
      "truck",
      "Overdue orders",
      stats.late + " / " + stats.orders,
      "red",
      "Across open purchase orders",
      "Active",
      "Inbound",
    ],
    [
      "clipboard-check",
      "Awaiting review",
      cases.filter(views.Review).length,
      "green",
      cases.filter((c) => c.closed === day()).length + " cleared today",
      "Review",
      "",
    ],
  ];
  const bars = kinds
    .map((k) => [k, active.filter((c) => c.kind === k).length])
    .filter((x) => x[1])
    .sort((a, b) => b[1] - a[1]);
  const history = daily.slice(-14);
  $("main").innerHTML =
    '<div class="heading"><h1>Control tower</h1><div class="tools">' +
    btn("Digital twin", () => showTwin(), "layers") +
    btn("Executive dashboard", () => select("Executive"), "chart-column") +
    (can() && db.tower.rules
      ? btn("Response rules", towerRules, "settings")
      : "") +
    btn("Export queue", () => csv(...dataset, "Exceptions"), "download") +
    "</div></div>" +
    '<p class="towerStamp">' +
    esc(
      (db.sync?.plan?.title || "No shared plan") +
        " · Checked " +
        new Date().toLocaleString("en-US", {
          dateStyle: "medium",
          timeStyle: "short",
        }),
    ) +
    "</p>" +
    '<div class="metrics">' +
    metrics
      .map(
        ([ic, label, n, color, note, view, kind, tone = ""]) =>
          '<button class="card metric" ' +
          act(() => select(view, kind)) +
          '><div><span class="tile ' +
          color +
          '">' +
          icon(ic) +
          "</span>" +
          label +
          "</div><strong>" +
          n +
          '</strong><small class="' +
          tone +
          '">' +
          note +
          "</small></button>",
      )
      .join("") +
    "</div>" +
    '<div class="towerCharts"><section class="card"><h2>Active by source</h2>' +
    (bars
      .map(
        ([k, n]) =>
          '<button class="towerBar" ' +
          act(() => select("Active", k)) +
          ">" +
          esc(k) +
          '<span><i style="width:' +
          // A single case never looks like a full load.
          (100 * n) / Math.max(5, bars[0][1]) +
          '%"></i></span><strong>' +
          n +
          "</strong></button>",
      )
      .join("") || "<p>No open exceptions.</p>") +
    '</section><section class="card trend"><h2>Daily workload</h2>' +
    chart.columns(
      history.map((d) => ({
        name: date(d.date),
        label: soon(d.date),
        value: d.active,
        part: d.critical,
      })),
      {
        title: "Active exceptions by day",
        names: [["Active"], ["Critical", "hot"]],
        whole: true,
      },
    ) +
    "</section></div>" +
    '<section class="card towerList cases"><div class="split"><h2>Exception queue</h2><select aria-label="Exception source" id="towerKind"><option value="">All sources</option>' +
    kinds
      .map(
        (k) =>
          "<option " +
          (query === k ? "selected" : "") +
          ">" +
          esc(k) +
          "</option>",
      )
      .join("") +
    '</select></div><div class="tools">' +
    Object.keys(views)
      .map((v) =>
        btn(v, () => select(v, query), "", choice === v ? "primary" : ""),
      )
      .join("") +
    "</div>" +
    table(dataset) +
    "</section>";
  $("#towerKind").onchange = (e) => select(choice, e.target.value);
}
function twinChart(weeks) {
  if (!weeks) return "";
  return (
    "<h3>Weekly shortages · units</h3>" +
    chart.groups(
      weeks.map((w) => ({
        name: "Week of " + date(w.date),
        label: soon(w.date),
        values: [w.base, w.stress, w.recovery],
      })),
      {
        title: "Units short by week",
        names: [["Base", "past"], ["Scenario", "risk"], ["With recovery"]],
        format: count,
        whole: true,
      },
    )
  );
}
function twinGrid(settings) {
  const levels = [...new Set([0, 10, 25, 50, settings.uplift])].sort(
    (a, b) => a - b,
  );
  const delays = [0, 1, 2, 3, 4];
  const rows = levels.map((uplift) =>
    row([
      uplift + "%",
      ...delays.map((delay) => {
        const scenario = { ...settings, uplift, delay };
        const t = twin(db, db.exposure, scenario, day());
        const severity = t.metrics.peak ? "gap" : "clear";
        return (
          '<div class="twinCase ' +
          severity +
          '">' +
          btn(t.stress.score + " → " + t.metrics.score, () =>
            showTwin(scenario),
          ) +
          "<small>" +
          t.metrics.peak +
          " short</small></div>"
        );
      }),
    ]),
  );
  show(
    "Demand and delivery sensitivity",
    '<div class="twin"><p>Each cell shows scenario and recovery scores plus the sum of remaining peak shortages. Select a score to open that case. Other inputs stay fixed.</p>' +
      btn("Back to scenario", () => showTwin(settings)) +
      table([["Uplift", ...delays.map((n) => n + "w delay")], rows]) +
      "</div>",
  );
}
function twinForm(seed = db.scenario) {
  const s = { ...defaults, ...seed },
    sites = db.network?.sites || [];
  const suppliers = [
    ...new Set(
      [
        ...sites.map((s) => s.supplier),
        ...db.exposure.flatMap((r) => [
          r.primary,
          ...r.routes.map((a) => a.supplier),
        ]),
      ].filter(Boolean),
    ),
  ];
  form(
    "What-if scenario",
    whole("Forecast uplift %", "uplift", s.uplift, 0, 100) +
      whole("Receipt delay · weeks", "delay", s.delay, 0, 4) +
      field("Unavailable supplier", "blocked", s.blocked || "None", [
        "None",
        ...suppliers,
      ]) +
      field(
        "Facility outage",
        "site",
        sites.find((x) => x.id === s.site)?.name || "None",
        ["None", ...sites.map((x) => x.name)],
      ) +
      field("Outage area", "scope", s.regional ? "Entire region" : "Facility", [
        "Facility",
        "Entire region",
      ]) +
      whole("Capacity loss %", "percent", s.percent, 1, 100) +
      whole("Duration · days", "days", s.days, 1, 365) +
      field(
        "Spending limit · " + esc(db.currency),
        "budget",
        s.budget == null ? "" : s.budget / 100,
        "number",
        'min="0" max="10000000000" step="0.01"',
      ) +
      field(
        "Unit limit per supplier",
        "cap",
        s.cap ?? "",
        "number",
        'min="1" max="100000000" step="1"',
      ) +
      whole("Price premium %", "premium", s.premium, 0, 1000) +
      field(
        "Recovery target",
        "buffer",
        s.buffer ? "Restore safety stock" : "Cover demand",
        ["Cover demand", "Restore safety stock"],
      ) +
      '<p class="wide">Blank limits are unrestricted. Outages start at the later of today and the plan start. Simulating leaves live orders and inventory unchanged.</p>',
    "Run what-if",
    (v) =>
      showTwin({
        ...v,
        uplift: +v.uplift,
        delay: +v.delay,
        site: sites.find((x) => x.name === v.site)?.id || "",
        blocked: v.blocked === "None" ? "" : v.blocked,
        regional: v.scope === "Entire region",
        percent: +v.percent,
        days: +v.days,
        budget: v.budget === "" ? null : Math.round(+v.budget * 100),
        cap: v.cap === "" ? null : +v.cap,
        premium: +v.premium,
        buffer: v.buffer === "Restore safety stock",
      }),
  );
}
function showTwin(settings = db.scenario, saved = null) {
  const t = saved?.result || twin(db, db.exposure, settings, day());
  const scenarios = (db.twinPlans || []).filter((p) => !p.archived);
  if (!t)
    return show(
      "Digital twin",
      (planFirst("The digital twin") ||
        "<p>Load a production plan in Demand Desk to start.</p>") +
        btn(...planner()) +
        scenarios
          .map((p) => btn(p.id + " · " + p.name, () => showTwin(null, p)))
          .join(""),
    );
  const s = t.settings,
    edit = can("Planner", "Buyer");
  const back = () => showTwin(s, saved);
  const cost = (o) =>
    money(o.spent / 100, 2, o.currency || t.currency) +
    (o.unpriced ? " + " + o.unpriced + " unpriced units" : "");
  const save = () =>
    form(
      "Save contingency scenario",
      field("Scenario name", "name") +
        field("Response owner", "owner", user.name) +
        '<p class="wide">Stores a snapshot and submits the proposed tasks for ' +
          approval() +
          '. Purchasing actions require their usual approvals.</p>',
      "Submit scenario",
      (v) => change({ type: "saveTwin", data: { ...v, settings: s } }),
    );
  const metric = (title, m) =>
    "<div><span>" +
    title +
    "</span><strong>" +
    m.score +
    "<small> / 100</small></strong>" +
    chart.level({ used: m.score, top: 100 }) +
    "<span>" +
    m.service +
    "% covered · " +
    m.peak +
    " units short</span></div>";
  const playbook = [
    ["Material", "Due", "Contingency task", "Status"],
    t.tasks.map((x, i) => {
      const done = saved?.done.find((d) => d.index === i);
      return row([
        esc(x.sku),
        dated(x.due),
        esc(friendly(x.action)),
        done
          ? esc("Done · " + done.by + " · " + done.notes)
          : saved?.status === "Approved" && edit
            ? btn("Complete", () =>
                form(
                  "Complete task · " + x.sku,
                  field("Completion evidence", "notes"),
                  "Record completion",
                  (v) =>
                    change({
                      type: "closeTwinTask",
                      id: saved.id,
                      data: { ...v, index: i },
                    }),
                ),
              )
            : saved?.status || "Proposed",
      ]);
    }),
  ];
  const first = (r) => r.first || r.weeks?.find((w) => w.balance < 0)?.date;
  const materials = [
    [
      "Material",
      "Products",
      "First shortage",
      "Peak after recovery",
      "Allocation",
    ],
    t.rows.map((r) =>
      row(
        [
          esc(r.id),
          esc(r.products.join(", ")),
          first(r) ? soon(first(r)) : "—",
          r.gap ?? Math.max(0, ...r.weeks.map((w) => -w.recovered)),
          esc(
            r.allocations.map((a) => a.supplier + " × " + a.qty).join(", ") ||
              "—",
          ),
        ],
        () =>
          show(
            r.id + " · Recovery analysis",
            "<p>" +
              esc(r.advice) +
              "</p>" +
              btn("Back to scenario", back) +
              btn("Review continuity", () =>
                continuityFile(db.exposure.find((x) => x.id === r.id)),
              ) +
              (r.weeks
                ? "<h3>Weekly balance</h3>" +
                  table([
                    [
                      "Week",
                      "Demand",
                      "Receipts",
                      "Expired",
                      "Before outage losses",
                      "Missed receipts",
                      "Scenario",
                      "With recovery",
                    ],
                    r.weeks.map((w) =>
                      row([
                        soon(w.date),
                        w.demand,
                        w.receipt,
                        w.expired,
                        w.base,
                        w.lost,
                        w.balance,
                        w.recovered,
                      ]),
                    ),
                  ])
                : "") +
              "<h3>Proposed supply</h3>" +
              table([
                ["Source", "Release by", "Arrival", "Qty", "Estimated cost"],
                r.allocations.map((a) =>
                  row([
                    esc(a.supplier),
                    soon(a.deadline),
                    soon(a.date),
                    a.qty,
                    a.cents
                      ? money((a.qty * a.cents) / 100, 2, t.currency)
                      : "Unpriced",
                  ]),
                ),
              ]),
          ),
      ),
    ),
  ];
  const changes = [
    s.uplift && "Demand +" + s.uplift + "%",
    s.delay && "Receipts " + s.delay + (s.delay === 1 ? " week" : " weeks") + " late",
    s.blocked && "Unavailable · " + s.blocked,
    s.site &&
      (s.regional ? "Regional" : "Facility") +
        " loss " +
        s.percent +
        "% · " +
        s.days +
        " days · " +
        (t.siteName ||
          db.network?.sites.find((x) => x.id === s.site)?.name ||
          s.site),
    s.budget != null && "Limit " + money(s.budget / 100, 2, t.currency),
    s.cap && s.cap + " units per supplier",
    s.premium && "Premium " + s.premium + "%",
    s.buffer && "Include safety stock",
  ].filter(Boolean);
  show(
    saved ? saved.id + " · " + saved.name : "Supply chain digital twin",
    '<div class="twin"><p>' +
      esc(
        t.title +
          " · " +
          "starts " +
          date(t.start) +
          " · " +
          (saved ? "snapshot of " + date(t.today) : "live inputs"),
      ) +
      "</p><p>" +
      esc(changes.join(" · ") || "The plan as it stands, with no changes") +
      "</p>" +
      '<div class="twinScores">' +
      metric("Base resilience", t.base) +
      metric("Scenario", t.stress) +
      metric("With recovery", t.metrics) +
      "</div>" +
      "<p>Score weights · 70% of points for material weeks without shortage, 20% for independent backup coverage and 10% for approved plans. Shortage totals sum each material’s peak.</p>" +
      "<p><strong>" +
      esc(t.policy + " strategy · " + cost(t)) +
      "</strong> · " +
      t.metrics.backup +
      " materials with backups · " +
      t.metrics.plans +
      " approved plans</p>" +
      (saved
        ? "<p>" +
          esc(
            saved.status +
              " · Owner " +
              saved.owner +
              " · Submitted by " +
              saved.by +
              (saved.review
                ? " · " + saved.review.by + " · " + saved.review.notes
                : ""),
          ) +
          "</p>"
        : "") +
      '<div class="tools">' +
      btn(
        saved ? "Recalculate" : "What-if scenario",
        () => twinForm(s),
        "sliders-horizontal",
        "primary",
      ) +
      (!saved ? btn("Sensitivity grid", () => twinGrid(s), "grid-3x3") : "") +
      (!saved && edit ? btn("Save scenario", save, "save") : "") +
      (saved ? btn("Live twin", () => showTwin()) : "") +
      (saved?.status === "Pending" && can("Approver") && canReview(saved.uid)
        ? btn("Review contingency", () =>
            form(
              "Review contingency",
              field("Decision", "status", "Approved", [
                "Approved",
                "Returned",
              ]) + field("Review notes", "notes"),
              "Record review",
              (data) => change({ type: "reviewTwin", id: saved.id, data }),
            ),
          )
        : "") +
      (saved && edit
        ? btn("Archive scenario", () =>
            form(
              "Archive scenario",
              field("Reason", "notes"),
              "Archive",
              (data) => change({ type: "archiveTwin", id: saved.id, data }),
            ),
          )
        : "") +
      btn(
        "Export tasks",
        () => csv(...playbook, "Contingency-tasks"),
        "download",
      ) +
      "</div>" +
      (!saved && scenarios.length
        ? "<h3>Saved scenarios</h3>" +
          table([
            [
              "Scenario",
              "Name",
              "Owner",
              "Stress → recovery",
              "Cost",
              "Status",
            ],
            scenarios.map((p) =>
              row(
                [
                  p.id,
                  esc(p.name),
                  esc(p.owner),
                  p.result.stress.score + " → " + p.result.metrics.score,
                  esc(cost(p.result)),
                  p.status,
                ],
                () => showTwin(null, p),
              ),
            ),
          ])
        : "") +
      twinChart(t.weekly) +
      "<h3>Network optimization</h3>" +
      table([
        ["Priority", "Score", "Short unit-weeks", "Peak deficit", "Cost"],
        t.comparison.map((c) =>
          row([c.policy, c.score, c.short, c.peak, esc(cost(c))]),
        ),
      ]) +
      "<h3>Materials</h3>" +
      table(materials) +
      "<h3>Contingency tasks</h3>" +
      table(playbook) +
      "</div>",
  );
}
function continuityList() {
  const risks = db.exposure;
  const report = [
    [
      "Material",
      "Primary",
      "Risk",
      "Incidents",
      "Largest share",
      "Suppliers",
      "Ready",
      "Regions",
      "Plan",
      "Response",
      "Next recovery",
      "Drivers",
    ],
    risks.map((r) =>
      row(
        [
          esc(r.id),
          esc(r.primary || "—"),
          badge(r.risk),
          r.incidents,
          esc(r.largest ? r.largest + " · " + r.share + "%" : "—"),
          r.vendors,
          r.ready,
          r.regions,
          r.state,
          esc(r.active || "—"),
          when(r.next),
          esc(r.signals.join(" · ") || "—"),
        ],
        () => continuityFile(r),
      ),
    ),
  ];
  show(
    "Supply continuity",
    chart.stats([
      ["High risk", risks.filter((r) => r.risk === "High").length],
      ["Without backup", risks.filter((r) => !r.ready).length],
      ["Open disruptions", risks.reduce((n, r) => n + r.incidents, 0)],
    ]) +
      "<p>Select a material to review risk and plan recovery. Supplier shares use ordered units over 365 days. Regions count distinct locations among ready alternates.</p>" +
      btn("Supplier network", () => supplierNetwork(), "network") +
      btn("Risk intelligence", intelligence, "radio") +
      btn(
        "Export exposure",
        () => csv(...report, "Supply-continuity"),
        "download",
      ) +
      table(report),
  );
}
function simulateDelay(r, plan) {
  const input = db.sync.plan;
  const ready = r.routes.filter((a) => !a.reason);
  form(
    "Simulate delay · " + r.id,
    '<p class="wide">Delay all scheduled receipts for this material from the start of the base production plan. A selected alternate supplies the plan quantity once, at the first weekly boundary after its lead time. Proposed orders are excluded.</p>' +
      whole("Receipt delay · weeks", "delay", 2, 1, 4) +
      (plan && ready.length
        ? field("Backup source", "backup", "None", [
            "None",
            ...ready.map((a) => a.id + " · " + a.supplier),
          ])
        : ""),
    "Compare balances",
    (v) => {
      const source = ready.find((a) => a.id + " · " + a.supplier === v.backup);
      const buckets = (delay) =>
        calculate(input, { delay }).materials.find((m) => m.id === r.id)
          .buckets;
      const original = buckets(0),
        delayed = buckets(+v.delay);
      const arrival = source ? Math.ceil(source.lead / 7) : Infinity;
      const balances = delayed.map(
        (b, i) => b.baseline + (i >= arrival ? plan.qty : 0),
      );
      const shortage = delayed.find((b, i) => balances[i] < 0);
      show(
        "Delay impact · " + r.id,
        "<p>" +
          v.delay +
          " week delay · " +
          (source
            ? esc(source.supplier) +
              " · " +
              plan.qty +
              " units · " +
              (delayed[arrival]
                ? date(delayed[arrival].date)
                : "arrival outside forecast")
            : "No backup supply") +
          "</p><p>" +
          (shortage
            ? "First shortage · " + date(shortage.date)
            : "No shortage in forecast") +
          " · Peak deficit " +
          Math.max(0, -Math.min(...balances)) +
          " units</p>" +
          table([
            [
              "Week",
              "Demand",
              "Base balance",
              "Delayed balance",
              "With response",
            ],
            delayed.map((b, i) =>
              row([
                soon(b.date),
                b.demand,
                original[i].baseline,
                b.baseline,
                balances[i],
              ]),
            ),
          ]) +
          btn("Change scenario", () => simulateDelay(r, plan)) +
          btn("Back to material", () => continuityFile(r)),
      );
    },
  );
}
function continuityFile(r) {
  const x = db.inventory.find((x) => x.id === r.id);
  const f = db.continuity?.find((f) => f.id === x.id) || {
    sources: [],
    plans: [],
    incidents: [],
    responses: [],
  };
  const plan = f.plans[0],
    active = f.responses.find((a) => !a.closed);
  const manage = can("Buyer", "Planner"),
    report = can("Buyer", "Planner", "Quality");
  const submit =
    (type, extra = {}) =>
    (data) =>
      change({ type, id: x.id, data: { ...data, ...extra } });
  const action = (label, type, fields, save, extra) =>
    btn(label, () =>
      form(label + " · " + x.id, fields, save, submit(type, extra)),
    );
  const notes = field("Notes and evidence", "notes");
  const due = field("Expected recovery", "due", day(7), "date");
  const decision =
    field("Decision", "status", "Approved", ["Approved", "Rejected"]) + notes;
  const line = (label, v) =>
    v == null ? "" : "<p><strong>" + label + "</strong> · " + esc(v) + "</p>";
  const stamp = (e) =>
    [made(e), e.by, e.status, e.result, e.notes]
      .filter(Boolean)
      .join(" · ");
  const names = [
    ...new Set(
      [
        r.primary,
        ...f.sources
          .filter((s) => s.status === "Approved")
          .map((s) => s.supplier),
      ].filter(Boolean),
    ),
  ];
  const alternates = db.suppliers
    .map((s) => s.name)
    .filter(
      (s) =>
        s !== r.primary &&
        !f.sources.some(
          (a) => a.supplier === s && ["Pending", "Approved"].includes(a.status),
        ),
    );
  const tools =
    btn("All materials", continuityList) +
    btn("Risk intelligence", intelligence) +
    (db.sync?.plan.materials.some((m) => m.id === r.id)
      ? btn("Simulate delay", () => simulateDelay(r, plan))
      : "") +
    (report && names.length
      ? action(
          "Report disruption",
          "reportDisruption",
          field("Affected source", "supplier", r.primary, names) +
            field("Disruption and impact", "title") +
            field("Severity", "severity", "Major", [
              "Moderate",
              "Major",
              "Critical",
            ]) +
            due,
          "Submit incident",
        )
      : "") +
    (can("Buyer") && alternates.length
      ? action(
          "Add alternate",
          "addSource",
          field("Supplier", "supplier", alternates[0], alternates) +
            field("Supply region", "region") +
            amount(
              "Estimated unit price · " +
                esc(db.currency) +
                " (0 uses inventory price)",
              "estimate",
              0,
            ) +
            whole("Lead days", "lead", 7) +
            whole(
              "Available capacity · " + esc(x.unit),
              "capacity",
              x.multiple || 1,
              1,
            ) +
            field("Valid through", "until", day(180), "date"),
          "Submit alternate",
        )
      : "") +
    (manage && !active && r.primary
      ? action(
          plan ? "Revise plan" : "Create plan",
          "writeContinuity",
          field("Recovery owner", "owner", plan?.owner) +
            whole("Recovery target · days", "days", plan?.days || 14, 1) +
            whole(
              "Minimum supply · " + esc(x.unit),
              "qty",
              plan?.qty || x.multiple || 1,
              1,
            ) +
            field("Activation criteria", "trigger", plan?.trigger) +
            field("Recovery steps and contacts", "steps", plan?.steps) +
            field("Review by", "review", day(90), "date") +
            '<p class="wide">Submitting replaces the current plan and requires ' +
              approval() +
              '.</p>',
          "Submit plan",
        )
      : "");
  const incidents = table([
    ["Incident", "Source", "Impact", "Severity", "Expected", "Status"],
    f.incidents.map((i) =>
      row(
        [i.id, esc(i.supplier), esc(i.title), i.severity, dated(i.due), i.status],
        () =>
          show(
            i.id + " · " + i.supplier,
            line("Reported", stamp(i)) +
              line("Impact", i.title) +
              line("Expected recovery", date(i.due)) +
              i.updates.map((e) => line("Update", stamp(e))).join("") +
              (i.status !== "Resolved" && report
                ? action(
                    "Update incident",
                    "updateDisruption",
                    field("Status", "status", "Mitigating", [
                      "Mitigating",
                      "Resolved",
                    ]) +
                      due +
                      notes,
                    "Save update",
                    { incident: i.id },
                  )
                : "") +
              btn("Back", () => continuityFile(r)),
          ),
      ),
    ),
  ]);
  const routes = table([
    [
      "Source",
      "Supplier",
      "Region",
      "Days",
      "Capacity",
      "Valid through",
      "Readiness",
    ],
    f.sources.map((a) => {
      const route = r.routes.find((s) => s.id === a.id);
      const status = route ? route.reason || "Ready" : a.status;
      const extra = { route: a.id };
      return row(
        [
          a.id,
          esc(a.supplier),
          esc(a.region),
          a.lead,
          a.capacity + " " + esc(a.unit),
          dated(a.until),
          status,
        ],
        () =>
          show(
            a.id + " · " + a.supplier,
            line("Readiness", status) +
              line(
                "Estimated unit price",
                a.estimate
                  ? money(a.estimate, 2, a.estimateCurrency)
                  : "Use inventory price",
              ) +
              line("Upstream dependencies", route?.upstream) +
              line(
                "Largest supplier share after adding the plan quantity",
                route?.projectedShare != null
                  ? route.projectedShare + "%"
                  : null,
              ) +
              line("Submitted", stamp(a)) +
              line("Review", a.reviewed && stamp(a.reviewed)) +
              line("Retired", a.retired && stamp(a.retired)) +
              (can("Approver") && a.status === "Pending" && canReview(a.uid)
                ? action(
                    "Review alternate",
                    "reviewSource",
                    decision,
                    "Save decision",
                    extra,
                  )
                : "") +
              (can("Buyer", "Approver") && a.status === "Approved"
                ? action(
                    "Retire alternate",
                    "reviewSource",
                    notes,
                    "Retire source",
                    { ...extra, status: "Retired" },
                  )
                : "") +
              (manage && !active && status === "Ready" && r.state === "Approved"
                ? action(
                    "Activate recovery",
                    "activatePlan",
                    line("Recovery steps", plan.steps) + notes,
                    "Activate response",
                    extra,
                  )
                : "") +
              btn("Back", () => continuityFile(r)),
          ),
      );
    }),
  ]);
  const plans = f.plans
    .map(
      (p) =>
        "<details " +
        (p === plan ? "open" : "") +
        "><summary>" +
        p.id +
        " · " +
        esc(p.owner) +
        " · " +
        (p === plan ? r.state : p.status) +
        "</summary>" +
        line("Submitted", stamp(p)) +
        line("Primary", p.primary) +
        line(
          "Target",
          p.qty +
            " " +
            p.unit +
            " in " +
            p.days +
            " days · review by " +
            date(p.review),
        ) +
        line("Trigger", p.trigger) +
        line("Steps", p.steps) +
        line("Decision", p.reviewed && stamp(p.reviewed)) +
        p.drills.map((d) => line("Drill", stamp(d))).join("") +
        (p === plan &&
        p.status === "Pending" &&
        can("Approver") &&
        canReview(p.uid)
          ? action(
              "Review plan",
              "reviewContinuity",
              decision,
              "Save decision",
              { plan: p.id },
            )
          : "") +
        (p === plan && p.status === "Approved" && manage && !active
          ? action(
              "Log drill",
              "exercisePlan",
              field("Result", "result", "Pass", ["Pass", "Fail"]) + notes,
              "Record drill",
            )
          : "") +
        "</details>",
    )
    .join("");
  const response = f.responses
    .map(
      (a) =>
        line(a.id + " · " + a.plan, a.supplier + " · target " + date(a.deadline)) +
        line("Activated", stamp(a)) +
        line("Requisition", a.request) +
        line("Closed", a.closed && stamp(a.closed)),
    )
    .join("");
  const route = r.routes.find((s) => s.id === active?.route);
  const request =
    can("Buyer") &&
    !active?.request &&
    route &&
    !route.reason &&
    r.state === "Approved" &&
    day(route.lead) <= active.deadline
      ? btn(
          "Recovery requisition",
          () =>
            editor("PR", {
              recovery: { sku: x.id, response: active.id },
              supplier: route.supplier,
              category: "Materials",
              due: active.deadline,
              center: x.center,
              notes: x.id + " · " + active.plan + " · " + active.id,
              lines: [
                {
                  sku: x.id,
                  item: x.name,
                  qty: plan.qty,
                  unit: x.unit,
                  price: x.price,
                },
              ],
            }),
          "plus",
          "primary",
        )
      : "";
  show(
    x.id + " · " + x.name,
    badge(r.risk) +
      line("Primary", r.primary || "Unassigned") +
      line("Risk signals", r.signals.join(" · ") || "Clear") +
      line("Suggested mitigation", r.network?.advice) +
      line("Added shortage", r.network?.extra) +
      line("Delayed or declined orders", r.late.join(", ") || "None") +
      line(
        "External signals",
        r.outlook.kinds.join(", ") ||
          (r.outlook.sites
            ? r.outlook.degraded
              ? "Check feeds"
              : "None"
            : "Monitoring off"),
      ) +
      line("Peak shortage with a one-week delay", r.outlook.shock) +
      line("Projected minimum", r.minimum) +
      line("Suggested replenishment", r.need + " " + x.unit) +
      '<div class="tools">' +
      tools +
      "</div>" +
      (active
        ? "<h3>Active response · " +
          esc(active.supplier) +
          "</h3>" +
          line("Deadline", date(active.deadline)) +
          line("Current purchasing document", x.summary?.waiting) +
          (active.request
            ? btn("View " + active.request, () =>
                detail(db.requests.find((o) => o.id === active.request)),
              )
            : request ||
              (can("Buyer")
                ? "<p>Review alternate readiness and the remaining recovery window.</p>"
                : "")) +
          (manage
            ? action("End recovery", "recoverPlan", notes, "Close response")
            : "")
        : "") +
      (r.allocation.length
        ? "<h3>Supplier mix · last 365 days</h3>" +
          table([
            ["Supplier", "Ordered units", "Share"],
            r.allocation.map((a) => row([esc(a.name), a.qty, a.share + "%"])),
          ])
        : "") +
      "<h3>Disruptions</h3>" +
      incidents +
      "<h3>Alternate sources</h3><p>Select a source to review it or activate an approved plan. Only registered suppliers can be added.</p>" +
      routes +
      "<h3>Continuity plans</h3>" +
      (plans || "<p>No plan submitted.</p>") +
      (response ? "<h3>Response history</h3>" + response : ""),
  );
}
function developmentList() {
  const rows = db.suppliers.map(({ name }) => {
    const card = cardFor(name),
      d = card.development;
    return row(
      [
        esc(name),
        d.score ?? "—",
        d.delta == null ? "—" : (d.delta > 0 ? "+" : "") + d.delta,
        d.audits,
        d.plans,
        d.achieved + "/" + d.goals,
        d.overdue,
        when(d.next),
        card.risk,
      ],
      () => developmentFile(name),
    );
  });
  const report = [
    [
      "Supplier",
      "Score / 100",
      "Change",
      "Open audits",
      "Plans",
      "Goals met",
      "Overdue",
      "Next due",
      "Risk",
    ],
    rows,
  ];
  show(
    "Supplier development",
    '<div class="tools">' +
      btn(
        "Export progress",
        () => csv(...report, "Supplier-development"),
        "download",
      ) +
      "</div><p>Select a supplier to schedule audits, evaluate performance and review progress. Change compares the two latest evaluations.</p>" +
      table(report),
  );
}
function developmentFile(name) {
  const external = user.role === "Supplier";
  const records = external
    ? db.development
    : db.suppliers.find((s) => s.name === name).development?.records || [];
  const supplierFile = external
    ? null
    : db.suppliers.find((s) => s.name === name);
  const history =
    supplierFile?.compliance?.riskLog ||
    supplierFile?.development?.riskLog ||
    [];
  const latest = records.find((x) => x.kind === "Evaluation");
  const rows = records.map((x) => {
    const current = x.events.find((e) => e.value != null)?.value ?? x.baseline;
    const value =
      x.kind === "Goal"
        ? current + " → " + x.target + " " + x.metric
        : x.kind === "Evaluation"
          ? x.score + "/100"
          : x.severity || "—";
    const due =
      x.status === "Closed" || (x.kind === "Evaluation" && x !== latest)
        ? "—"
        : x.status === "Follow-up"
          ? "See plan"
          : dated(x.due);
    return row(
      [
        x.id,
        esc(x.title),
        esc(x.owner || x.by),
        badge(x.status),
        esc(value),
        /^20/.test(due) && due < day()
          ? '<span class="danger">' + due + "</span>"
          : due,
      ],
      () => developmentRecord(name, x),
    );
  });
  const report = [
    ["ID", "Work", "Owner", "Status", "Result / target", "Due"],
    rows,
  ];
  const card = external ? null : cardFor(name);
  show(
    name + " · " + (external ? "Improvement actions" : "Supplier development"),
    (external
      ? "<p>Open a plan to respond or a goal to record progress. Provide evidence for independent review.</p>"
      : chart.stats([
          ["On time", card.rate == null ? "—" : card.rate + "%"],
          ["Corrective actions", card.corrective],
          ["Overdue follow-ups", card.development.overdue],
        ])) +
      '<div class="tools">' +
      (!external
        ? btn("All suppliers", developmentList) +
          btn("Export work", () => csv(...report, "Supplier-work"), "download")
        : "") +
      (can("Buyer", "Quality") ? developmentButtons(name) : "") +
      "</div>" +
      table(report) +
      (history.length
        ? "<h3>Risk history</h3>" +
          table([
            ["Date", "Risk", "Signals"],
            history.map((e) =>
              row([
                dated(e.date),
                e.item.risk,
                esc(e.item.signals.join(" · ") || "Clear"),
              ]),
            ),
          ])
        : ""),
  );
}
function developmentButtons(name, x) {
  const submit = (type) => (data) =>
    change({ type, id: name, data: { ...data, record: x?.id } });
  const owner =
    field("Owner", "owner") + field("Due date", "due", day(30), "date");
  const shared =
    '<p class="wide">The plan or goal and subsequent updates are visible to this supplier. Audit notes and evaluations stay internal.</p>';
  const plan =
    shared +
    field("Finding and required outcome", "title") +
    field("Severity", "severity", "Major", ["Minor", "Major", "Critical"]) +
    owner;
  const note = field("Evidence and observations", "notes");
  const create = (label, type, body, save) =>
    btn(label, () => form(label + " · " + name, body, save, submit(type)));
  const goal = create(
    "New goal",
    "newGoal",
    shared +
      field("Development objective", "title") +
      owner +
      field("Metric and unit", "metric") +
      field("Baseline", "baseline", "", "number", 'required step="any"') +
      field("Target", "target", "", "number", 'required step="any"'),
    "Set goal",
  );
  const corrective = create("Corrective plan", "newPlan", plan, "Create plan");
  if (!x) {
    const card = cardFor(name);
    return (
      create(
        "Schedule audit",
        "scheduleAudit",
        field("Scope and location", "title") + owner,
        "Save audit",
      ) +
      create(
        "Evaluate supplier",
        "evaluateSupplier",
        '<p class="wide">Current delivery performance · ' +
          (card.rate == null ? "No measured orders" : card.rate + "% on time") +
          " · " +
          card.overdue +
          " overdue · " +
          card.corrective +
          " open corrective actions. Rate each area from 1 (poor) to 5 (excellent). Each contributes 25%.</p>" +
          field("Evaluation period", "title") +
          ["Quality", "Delivery", "Service", "Value"]
            .map((k) =>
              field(
                k,
                k.toLowerCase(),
                "",
                "number",
                'required min="1" max="5"',
              ),
            )
            .join("") +
          note +
          field("Next review", "due", day(90), "date"),
        "Save evaluation",
      ) +
      corrective +
      goal
    );
  }
  let tools = "";
  if (can("Quality") && x.status === "Scheduled") {
    tools += btn("Record audit", () => {
      form(
        "Audit result · " + x.id,
        field("Result", "outcome", "Pass", ["Pass", "Finding"]) +
          note +
          '<div id="finding" class="wide fields"></div>',
        "Save result",
        submit("auditResult"),
      );
      $("dialog [name=outcome]").onchange = (e) =>
        ($("#finding").innerHTML = e.target.value === "Finding" ? plan : "");
    });
  }
  if (can("Buyer", "Quality") && x.kind !== "Goal")
    tools +=
      (x.kind === "Evaluation" || (can("Quality") && x.status === "Follow-up")
        ? corrective
        : "") + goal;
  if (can("Buyer", "Quality", "Supplier")) {
    if (x.kind === "Plan" && ["Open", "Returned"].includes(x.status))
      tools += create(
        "Respond to plan",
        "planResponse",
        field("Root cause", "cause") +
          field("Corrective action taken", "action") +
          field("Prevention measures", "prevention") +
          note,
        "Submit response",
      );
    if (x.kind === "Goal" && ["Active", "Returned"].includes(x.status))
      tools += create(
        "Record progress",
        "goalProgress",
        field(esc(x.metric), "value", "", "number", 'required step="any"') +
          note,
        "Save progress",
      );
  }
  if (can("Quality") && x.status === "Verify" && canReview(x.events[0].uid))
    tools += create(
      "Verify effectiveness",
      "verifyImprovement",
      field("Decision", "status", "Closed", ["Closed", "Returned"]) +
        field("Verification evidence or required changes · shared", "notes"),
      "Save verification",
    );
  return tools;
}
function developmentRecord(name, x) {
  const line = (k, v) =>
    v == null ? "" : "<p><strong>" + k + "</strong> · " + esc(v) + "</p>";
  show(
    x.id + " · " + x.title,
    badge(x.status) +
      line("Owner", x.owner || x.by) +
      line("Created", x.time && made(x)) +
      line(x.kind === "Evaluation" ? "Next evaluation" : "Due", x.due) +
      line("Source", x.source) +
      line("Severity", x.severity) +
      (x.kind === "Goal"
        ? line(esc(x.metric), x.baseline + " → " + x.target)
        : "") +
      (x.ratings
        ? line("Score", x.score + "/100") +
          line(
            "Quality / delivery / service / value",
            [
              x.ratings.quality,
              x.ratings.delivery,
              x.ratings.service,
              x.ratings.value,
            ].join(" / "),
          ) +
          line("On time at review", x.rate == null ? "—" : x.rate + "%") +
          line("Overdue orders", x.overdue) +
          line("Open actions", x.corrective) +
          line("Observations", x.notes)
        : "") +
      '<div class="tools">' +
      btn("Back to work", () => developmentFile(name)) +
      developmentButtons(name, x) +
      "</div>" +
      x.events
        .map(
          (e) =>
            "<h3>" +
            esc(
              [made(e), e.by, e.status].filter(Boolean).join(" · "),
            ) +
            "</h3>" +
            line("Plan", e.plan) +
            line("Measurement", e.value) +
            line("Root cause", e.cause) +
            line("Corrective action", e.action) +
            line("Prevention", e.prevention) +
            line("Evidence", e.notes),
        )
        .join(""),
  );
}
function qualificationList() {
  const records = db.suppliers.map((s) => ({
    name: s.name,
    card: cardFor(s.name),
  }));
  const report = [
    [
      "Supplier",
      "Qualification",
      "New business",
      "Pending files",
      "Next renewal",
      "Risk",
    ],
    records.map(({ name, card }) => {
      const q = card.qualification;
      return row(
        [
          esc(name),
          esc(q.status),
          q.blocked ? "Hold" : "Allowed",
          q.checks.filter((c) => c.pending).length,
          when(q.next),
          esc(card.risk),
        ],
        () => qualificationFile(name),
      );
    }),
  ];
  show(
    "Supplier qualification",
    chart.stats([
      ["On hold", records.filter((r) => r.card.qualification.blocked).length],
      [
        "Due within 30 days",
        records.filter((r) => r.card.qualification.warning).length,
      ],
    ]) +
      "<p>Qualification required for " +
      (db.requireQualification ? "all" : "enrolled") +
      ' suppliers. Select a supplier to manage onboarding.</p><div class="tools">' +
      (can()
        ? btn("Qualification policy", () =>
            form(
              "Qualification policy",
              field(
                "Require approval for",
                "scope",
                db.requireQualification
                  ? "All suppliers"
                  : "Enrolled suppliers",
                ["Enrolled suppliers", "All suppliers"],
              ) +
                '<p class="wide">Applies to new awards, contract signatures, PO submissions, approvals and issue. Existing deliveries and payments continue.</p>',
              "Save policy",
              (v) =>
                change({
                  type: "requireQualification",
                  data: { enabled: v.scope === "All suppliers" },
                }),
            ),
          )
        : "") +
      btn(
        "Export status",
        () => csv(...report, "Supplier-qualification"),
        "download",
      ) +
      "</div>" +
      table(report),
  );
}
function qualificationFile(name) {
  const external = user.role === "Supplier";
  const file = external
    ? db.compliance
    : db.suppliers.find((s) => s.name === name)?.compliance;
  const q = external ? file.summary : cardFor(name).qualification;
  const submit = (type) => (data) => change({ type, id: name, data });
  const enroll = () =>
    form(
      "Start onboarding · " + name,
      '<label class="wide">Required certificates · one per line<textarea name="certificates" placeholder="Quality management certificate"></textarea></label>' +
        '<label class="wide">Other documents · one per line<textarea name="documents" placeholder="Business registration"></textarea></label>' +
        field("Insurance type", "insurance", "", "text", "") +
        amount("Minimum coverage · " + esc(db.currency), "minimum", 0) +
        '<p class="wide">Specify at least one requirement. Starting onboarding blocks new commitments until approval. Requirements are fixed for this file.</p>',
      "Start onboarding",
      submit("enrollSupplier"),
    );
  if (!file)
    return show(
      name,
      "<p>This supplier has no qualification file.</p>" +
        (can("Buyer", "Quality")
          ? btn("Start onboarding", enroll, "clipboard-list", "primary")
          : ""),
    );
  const profile = file.profile;
  const edit = () =>
    form(
      "Business profile",
      field("Legal business name", "legal", profile?.legal || name) +
        field("Registration reference", "registration", profile?.registration) +
        field("Business address", "address", profile?.address) +
        field("Primary contact", "contact", profile?.contact) +
        field("Business email", "email", profile?.email, "email"),
      "Submit profile",
      submit("supplierProfile"),
    );
  const upload = (req) =>
    form(
      "Upload · " + req.label,
      field(
        req.kind === "Insurance" ? "Insurer" : "Issuing organization",
        "issuer",
      ) +
        field(
          req.kind === "Insurance" ? "Policy number" : "Document reference",
          "reference",
        ) +
        field("Effective date", "start", day(), "date") +
        field(
          "Valid through",
          "expiry",
          "",
          "date",
          req.kind === "Document" ? "" : "required",
        ) +
        (req.kind === "Insurance"
          ? amount("Coverage · " + esc(db.currency), "limit", "", 0.01)
          : "") +
        '<label class="wide">PDF, PNG or JPEG · up to 3 MiB<input id="evidenceFile" type="file" accept=".pdf,.png,.jpg,.jpeg" required></label>',
      "Submit evidence",
      (v, f) => {
        const attachment = $("#evidenceFile").files[0];
        if (!attachment || attachment.size > 3145728)
          return toast("Choose a file up to 3 MiB.");
        const reader = new FileReader();
        reader.onload = () => {
          if (modal.open && f.isConnected)
            submit("supplierEvidence")({
              ...v,
              key: req.key,
              file: reader.result.split(",")[1],
            });
        };
        reader.onerror = () => toast("Cannot read attachment.");
        reader.readAsDataURL(attachment);
      },
    );
  const review = (d, req, state) =>
    form(
      state + " · " + req.label,
      field("Feedback shared with supplier", "feedback") +
        (state === "Verified" && req.kind === "Insurance"
          ? field("Confirmation date", "checked", day(), "date") +
            field(
              "Insurer or broker confirmation reference · internal",
              "confirmation",
            ) +
            '<p class="wide">Confirm policy status, insured legal name, coverage and dates directly with the insurer or broker before verifying.</p>'
          : ""),
      state === "Verified" ? "Confirm verification" : "Save review",
      (v) => submit("reviewEvidence")({ ...v, state, document: d.id }),
    );
  const decision = (status) =>
    form(
      status + " · " + name,
      field("Reason shared with supplier", "reason") +
        (status === "Qualified"
          ? field("Qualified through", "until", day(365), "date")
          : ""),
      "Record decision",
      (v) => submit("supplierDecision")({ ...v, status }),
    );
  const controls =
    (external || can("Buyer")) &&
    (!profile ||
      (file.decisions?.[0]?.status !== "Qualified" &&
        q.status !== "Qualified" &&
        q.status !== "Lapsed"))
      ? btn(profile ? "Edit profile" : "Complete profile", edit, "building-2")
      : "";
  show(
    name + " · " + q.status,
    "<p>" +
      esc(
        [
          q.blocked
            ? "New commitments on hold"
            : "Qualified through " + date(q.until),
          ...q.reasons,
          q.warning ? "Renewal due " + date(q.next) : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ) +
      "</p>" +
      (profile
        ? "<p>" +
          esc(
            [
              profile.legal,
              profile.registration,
              profile.address,
              profile.contact,
              profile.email,
            ].join(" · "),
          ) +
          "</p>"
        : "") +
      '<div class="tools">' +
      controls +
      (can("Approver")
        ? (q.ready
            ? btn(
                "Qualify supplier",
                () => decision("Qualified"),
                "check",
                "primary",
              )
            : "") +
          btn("Suspend", () => decision("Suspended")) +
          btn("Reject", () => decision("Rejected"))
        : "") +
      "</div>" +
      q.checks
        .map(
          (req) =>
            "<h3>" +
            esc(req.label) +
            " · " +
            esc(req.state) +
            "</h3><p>" +
            esc(req.kind) +
            (req.kind === "Insurance"
              ? " · Minimum " + valueAmount(req.minimum)
              : "") +
            (req.pending ? " · Awaiting review" : "") +
            "</p>" +
            (profile && !req.pending && (external || can("Buyer"))
              ? btn("Upload " + req.label, () => upload(req), "upload")
              : "") +
            file.documents
              .filter((d) => d.key === req.key)
              .map(
                (d) =>
                  '<div class="orderNote"><p><a download href="/api/evidence/' +
                  encodeURIComponent(d.id) +
                  '">' +
                  esc(d.filename) +
                  "</a> · " +
                  esc(
                    [
                      d.state,
                      d.issuer,
                      d.reference,
                      date(d.start),
                      d.expiry ? date(d.expiry) : "No expiry",
                      d.feedback,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ) +
                  (d.limit ? " · " + valueAmount(d.limit) : "") +
                  "</p>" +
                  (d.history || [])
                    .map(
                      (h) =>
                        "<p>" +
                        esc(
                          [
                            h.state,
                            h.by,
                            made(h),
                            h.checked,
                            h.confirmation,
                            h.feedback,
                          ]
                            .filter(Boolean)
                            .join(" · "),
                        ) +
                        "</p>",
                    )
                    .join("") +
                  (can("Quality") && canReview(d.uid)
                    ? d.state === "Submitted"
                      ? btn("Verify", () => review(d, req, "Verified")) +
                        btn("Return", () => review(d, req, "Returned"))
                      : d.state === "Verified"
                        ? btn("Revoke", () => review(d, req, "Revoked"))
                        : ""
                    : "") +
                  "</div>",
              )
              .join(""),
        )
        .join("") +
      (external
        ? "<h3>Updates</h3>" +
          file.notices
            .map(
              (n) => "<p>" + esc(made(n) + " · " + n.body) + "</p>",
            )
            .join("")
        : "<h3>Risk history</h3>" +
          table([
            ["Date", "Risk", "Qualification", "Signals"],
            (file.riskLog || []).map((h) =>
              row(
                [
                  date(h.date),
                  h.item.risk,
                  h.item.status,
                  h.item.signals.join(" · ") || "Clear",
                ].map(esc),
              ),
            ),
          ]) +
          "<h3>Qualification history</h3>" +
          table([
            ["Decision", "By", "Date", "Through", "Reason", "Evidence"],
            file.decisions.map((d) =>
              row(
                [
                  d.status,
                  d.by,
                  made(d),
                  d.until ? date(d.until) : "—",
                  d.reason,
                  d.evidence?.join(", ") || "—",
                ].map(esc),
              ),
            ),
          ])),
  );
}
function renderSupplier() {
  document.title = "Supplier portal · " + db.company;
  document.body.classList.add("supplierPortal");
  $("aside").innerHTML = "";
  $("header").innerHTML =
    logo +
    " Supplier portal · " +
    esc(db.company) +
    sampleTag() +
    '<span id="network">Live</span>' +
    btn("Help", supplierHelp, "circle-question-mark") +
    btn("Sign out", logout, "log-out");
  const billed = (o) => o.invoice || portalBill(o);
  const invoices = booksHere() || db.orders.some(billed);
  const views = {
    "All orders": () => true,
    "Awaiting response": (o) => open(o) && !o.portal?.ack,
    "In transit": (o) => transit(o).length,
    ...(invoices ? { Invoices: billed } : {}),
  };
  const orders = db.orders
    .filter(views[supplierFilter] || views["All orders"])
    .sort((a, b) => open(b) - open(a));
  const running = db.orders.filter(open);
  const next = running.map((o) => o.due).sort()[0];
  const messages = db.orders
    .flatMap((o) => (o.portal?.messages || []).map((m) => ({ o, m })))
    .sort((a, b) => b.m.time.localeCompare(a.m.time))
    .slice(0, 12);
  $("main").innerHTML =
    '<div class="heading"><div><h1>' +
    esc(db.supplier) +
    "</h1><p>" +
    esc(user.name) +
    " · " +
    esc(user.login) +
    "</p></div>" +
    btn("Change password", password, "key-round") +
    (db.development?.length
      ? btn(
          "Improvement actions",
          () => developmentFile(db.supplier),
          "trending-up",
        )
      : "") +
    (db.compliance
      ? '</div><section class="card settings"><div class="split"><h2>Onboarding · ' +
        esc(db.compliance.summary.status) +
        "</h2>" +
        btn(
          "Compliance documents",
          () => qualificationFile(db.supplier),
          "shield-check",
          "primary",
        ) +
        "</div><p>" +
        esc(db.compliance.notices[0]?.body) +
        "</p></section><div>"
      : "") +
    "</div>" +
    chart.stats([
      [
        "Waiting for your answer",
        running.filter(views["Awaiting response"]).length,
        "Confirm or suggest a date",
      ],
      [
        "Open orders",
        running.length,
        money(sum(running), 0, running[0]?.currency) + " in total",
      ],
      ["On the way", running.filter(views["In transit"]).length, "Announced"],
      ["Next delivery due", next ? soon(next) : "—", next && wait(next)[0]],
    ]) +
    '<div class="tools">' +
    Object.entries(views)
      .map(([label, select]) =>
        btn(
          label + " · " + db.orders.filter(select).length,
          () => {
            supplierFilter = label;
            render();
          },
          "",
          supplierFilter === label ? "primary" : "",
        ),
      )
      .join("") +
    '</div><section class="card table"><div class="split"><h2>Purchase orders</h2></div>' +
    shortlist(
      "portal",
      [
        [
          "Order",
          "Due",
          "Value",
          "Status",
          "Response",
          "Open shipments",
          ...(invoices ? ["Invoice"] : []),
        ],
        orders.map((o) =>
          row(
            [
              esc(o.id),
              date(o.due),
              money(total(o), 2, o.currency),
              badge(o.status),
              esc(
                o.portal?.ack?.status || (open(o) ? "Awaiting response" : "—"),
              ),
              transit(o).length,
              ...(invoices
                ? [esc(o.invoice?.status || portalBill(o)?.status || "—")]
                : []),
            ],
            () => exchange(o),
          ),
        ),
      ],
      15,
      render,
    ) +
    '</section><section class="card table"><div class="split"><h2>Latest messages</h2></div>' +
    table([
      ["Order", "Date", "From", "Message"],
      messages.map(({ o, m }) =>
        row(
          [esc(o.id), made(m), esc(m.from), esc(friendly(m.body))],
          () => exchange(o),
        ),
      ),
    ]) +
    "</section>";
  icons();
}
function supplierInbox() {
  const orders = db.orders
    .filter((o) => committed(o) || o.portal?.released)
    .sort((a, b) =>
      (b.portal?.messages[0]?.time || "").localeCompare(
        a.portal?.messages[0]?.time || "",
      ),
    );
  show(
    "Supplier activity",
    "<p>Review delivery changes, shipment notices and invoice submissions. Open an order to respond.</p>" +
      (db.notifications
        ? "<p>" +
          (db.notifications.enabled
            ? "Supplier webhook · " + db.notifications.pending + " pending"
            : "Portal messages only · external notifications off") +
          "</p>"
        : "") +
      shortlist(
        "inbox",
        [
          ["Order", "Supplier", "Response", "Shipments", "Invoice", "Latest"],
          orders.map((o) =>
            row(
              [
                esc(o.id),
                esc(o.supplier),
                esc(o.portal?.ack?.status || o.status),
                transit(o).length,
                esc(portalBill(o)?.status || "—"),
                esc(friendly(o.portal?.messages[0]?.body || "—")),
              ],
              () => exchange(o),
            ),
          ),
        ],
        30,
        supplierInbox,
      ),
  );
}
function exchange(o) {
  const external = user.role === "Supplier",
    p = o.portal,
    ack = p?.ack,
    bill = portalBill(o),
    currency = external ? o.currency : o.fx?.currency || db.currency;
  const send = (type) => (data) => change({ type, id: o.id, data });
  const reason = (label, type, data = {}) =>
    btn(label, () =>
      form(label, field("Reason", "reason"), "Send response", (v) =>
        send(type)({ ...v, ...data }),
      ),
    );
  const amounts = o.lines.map(
    (l, n) =>
      +(
        l.qty -
        l.received -
        transit(o).reduce((a, s) => a + s.remaining[n], 0)
      ).toFixed(3),
  );
  const invoice = () =>
    form(
      "Submit invoice · " + currency,
      field("Invoice number", "id") +
        field("Invoice date", "invoiceDate", day(), "date") +
        field("Due date", "due", day(30), "date") +
        amount("Tax included", "tax", 0) +
        amount("Total after credits including tax", "amount", o.base / 100) +
        '<p class="wide">Check every line before credits. One invoice covers the full order.</p>' +
        o.lines
          .map(
            (l, n) =>
              field(
                esc(l.item) + " · quantity",
                "qty" + n,
                l.qty,
                "number",
                'required min="0.001" step="0.001"',
              ) + amount("Unit price", "price" + n, l.price),
          )
          .join(""),
      "Send invoice",
      send("submitBill"),
    );
  const dispatch = () =>
    form(
      "Advance shipping notice",
      field("Carrier", "carrier") +
        field("Tracking number", "tracking") +
        field(
          "Expected arrival",
          "eta",
          ack.date < day() ? day() : ack.date,
          "date",
        ) +
        o.lines
          .map((l, n) =>
            field(
              esc(l.item + " · " + l.unit),
              "q" + n,
              amounts[n],
              "number",
              'required min="0" max="' +
                amounts[n] +
                '" step="' +
                (l.sku ? "1" : "0.001") +
                '"',
            ),
          )
          .join(""),
      "Send shipment notice",
      send("dispatch"),
    );
  const review = () =>
    form(
      "Review invoice · " + bill.id,
      field("Posting date", "postingDate", day(), "date") +
        field("Tax code", "taxCode", "None", [
          "None",
          ...(db.taxCodes || []).map((t) => t.code),
        ]) +
        '<p class="wide">Accept into accounts payable for three-way matching. Discrepancies will hold payment.</p>',
      "Accept for matching",
      (v) => send("reviewBill")({ ...v, accept: true }),
    );
  let tools = "";
  if (external && open(o) && !ack)
    tools +=
      btn(
        "Confirm order",
        () =>
          form(
            "Confirm " + o.id,
            "<p>Confirm all quantities and delivery by " + date(o.due) + ".</p>",
            "Confirm delivery",
            () => send("acknowledge")({ status: "Confirmed" }),
          ),
        "check",
        "primary",
      ) +
      btn("Request date change", () =>
        form(
          "Request delivery change",
          field("Proposed delivery", "date", day(7), "date") +
            field("Reason", "reason"),
          "Send proposal",
          (v) => send("acknowledge")({ ...v, status: "Change requested" }),
        ),
      ) +
      reason("Decline order", "acknowledge", { status: "Declined" });
  if (
    can("Buyer") &&
    open(o) &&
    ["Declined", "Change requested"].includes(ack?.status)
  )
    tools +=
      (ack.status === "Change requested"
        ? btn("Accept delivery date", () => send("reviewAck")({ accept: true }))
        : "") + reason("Request new response", "reviewAck");
  if (
    external &&
    open(o) &&
    ack?.status === "Confirmed" &&
    amounts.some((q) => q > 0)
  )
    tools += btn("Announce shipment", dispatch, "truck");
  if (external && db.demo && committed(o) && !o.invoice && bill?.status !== "Submitted")
    tools += btn("Submit invoice", invoice, "receipt-text");
  if (external || can("Buyer"))
    tools += btn(
      "Send message",
      () =>
        form(
          "Message · " + o.id,
          field("Message", "body"),
          "Post message",
          send("portalMessage"),
        ),
      "message-square",
    );
  if (!external) tools += btn("View order", () => detail(o));
  show(
    o.id + " · " + (external ? db.company : o.supplier),
    badge(o.status) +
      " · Due " +
      date(o.due) +
      " · " +
      esc(currency) +
      "<p>" +
      esc(
        ack
          ? [ack.status, ack.date && date(ack.date), ack.reason].filter(Boolean).join(" · ")
          : "",
      ) +
      '</p><div class="tools">' +
      tools +
      "</div>" +
      table([
        ["Item", "Ordered", "Unit price", "Received", "Unshipped"],
        o.lines.map((l, n) =>
          row([
            esc(l.item),
            esc(l.qty + " " + l.unit),
            money(
              external || !o.fx ? l.price : l.vendorCents / 100,
              2,
              currency,
            ),
            l.received,
            amounts[n],
          ]),
        ),
      ]) +
      (p?.shipments || [])
        .map(
          (s) =>
            "<h3>" +
            esc(s.id + " · " + s.status) +
            "</h3><p>" +
            esc(s.carrier + " · " + s.tracking + " · due " + date(s.eta)) +
            "</p>" +
            table([
              ["Item", "Shipped", "Outstanding"],
              s.qty.flatMap((q, n) =>
                q ? [row([esc(o.lines[n].item), q, s.remaining[n]])] : [],
              ),
            ]) +
            (external && s.status === "In transit" && !s.receipts
              ? reason("Withdraw " + s.id, "withdrawASN", { asn: s.id })
              : ""),
        )
        .join("") +
      (o.invoice
        ? "<h3>" +
          esc(
            o.invoice.id +
              " · " +
              o.invoice.status +
              (o.invoice.scheduled
                ? " · Scheduled " + o.invoice.scheduled
                : ""),
          ) +
          "</h3>"
        : "") +
      (p?.bills || [])
        .map(
          (b) =>
            "<h3>" +
            esc(b.id + " · " + b.status) +
            "</h3><p>" +
            esc(date(b.invoiceDate) + " · Due " + date(b.due)) +
            " · " +
            money(b.amount, 2, currency) +
            " · Tax " +
            money(b.tax / 100, 2, currency) +
            "</p>" +
            table([
              ["Item", "Billed", "Unit price"],
              b.lines.map((l, n) =>
                row([esc(o.lines[n].item), l.qty, money(l.price, 2, currency)]),
              ),
            ]) +
            (can("Finance") && b.status === "Submitted"
              ? '<div class="tools">' +
                (db.demo ? btn("Review invoice", review) : "") +
                reason("Return invoice", "reviewBill") +
                "</div>"
              : ""),
        )
        .join("") +
      "<h3>Order messages</h3>" +
      (p?.messages || [])
        .map(
          (m) =>
            '<p class="orderNote"><strong>' +
            esc(m.from + " · " + m.by) +
            "</strong> · " +
            moment(m.time) +
            "<br>" +
            esc(m.body) +
            "</p>",
        )
        .join(""),
  );
}
// With an arrival from the dock, the form starts with what was recorded there.
function receive(o, a = null) {
  const active = (o.portal?.shipments || []).filter(
    (s) => s.status === "In transit",
  );
  const others = a ? [] : (arrivals?.rows ?? []).filter((r) => r.po === o.id);
  const note = a
    ? [
        a.id + " arrived " + date(a.date),
        a.carrier,
        a.tracking,
        a.lines.some((l) => l.damaged) &&
          "Damaged units are left out. Add them only if you are keeping them" +
            (a.lines.some((l) => l.damaged && l.serials.length)
              ? ", and remove their serial numbers if not"
              : ""),
        a.over && "More arrived than the order has left. Check the quantities",
      ]
        .filter(Boolean)
        .join(" · ") + "."
    : others.length
      ? others.map((r) => r.id).join(", ") +
        " from the dock is waiting for this order. To post it, close this and choose it under Arrivals to post."
      : "";
  form(
    "Receive against " + o.id,
    (note ? '<p class="wide">' + esc(note) + "</p>" : "") +
      (a?.matches.length
        ? '<label class="wide tick receipt-choice"><input type="checkbox" required> This delivery is separate from ' +
          esc(a.matches.join(", ")) +
          ". Add these units to stock.</label>"
        : "") +
    (active.length
      ? field(
          "Shipment · blank allocates earliest ETA first",
          "asn",
          "",
          ["", ...active.map((s) => s.id)],
          "",
        )
      : "") +
      o.lines
        .map((l, i) => {
          const remain = +(l.qty - l.received).toFixed(3);
          const x = db.inventory.find((x) => x.id === l.sku);
          const from = a?.lines.find((v) => v.index === i);
          const good = from ? from.qty - from.damaged : 0;
          return (
            field(
              esc(l.item) + " (" + esc(l.unit) + ")",
              "q" + i,
              a ? Math.min(good, remain) : remain,
              "number",
              'required step="' +
                (l.sku ? "1" : "0.001") +
                '" min="0" max="' +
                remain +
                '"',
            ) +
            (l.sku && remain
              ? field(
                  esc(l.sku) + " · Quality",
                  "inspect" + i,
                  x.inspection ? "Inspect" : "Direct",
                  x.inspection ? ["Inspect"] : ["Direct", "Inspect"],
                )
              : "") +
            (l.sku ? chooseBin("Receive into", "bin" + i, l.bin) : "") +
            (l.sku && remain
              ? amount(
                  esc(l.sku) + " · Freight (" + esc(db.currency) + ")",
                  "landed" + i,
                  0,
                ) +
                amount(esc(l.sku) + " · Duty", "duty" + i, 0) +
                amount(esc(l.sku) + " · Other landed costs", "other" + i, 0)
              : "") +
            (tracked(x) && remain
              ? '<div class="wide fields"><strong class="wide">' +
                esc(x.id + " · " + x.tracking) +
                "</strong>" +
                traceFields(x, i) +
                "</div>"
              : "")
          );
        })
        .join(""),
    "Record receipt",
    (v) => {
      if (!Object.values(v).some(Number))
        return toast("Enter a received quantity.");
      change(
        {
          type: "receive",
          id: o.id,
          data: v,
          ...(a ? { arrival: a.id, reviewedReceipts: a.matches } : {}),
        },
        true,
      );
    },
  );
  if (active.length)
    $("dialog [name=asn]").onchange = (e) => {
      const s = active.find((a) => a.id === e.target.value);
      o.lines.forEach((l, n) => {
        $("dialog [name=q" + n + "]").value = s
          ? s.remaining[n]
          : +(l.qty - l.received).toFixed(3);
      });
    };
  for (const l of a?.lines ?? []) {
    const fill = (name, value) => {
      const input = modal.querySelector('[name="' + name + l.index + '"]');
      if (input && value) input.value = value;
    };
    fill("lot", l.lot);
    fill("serials", l.serials.join(", "));
  }
}
function vendorForm(s) {
  if (!can("Buyer"))
    return show(
      s.name,
      "<p>" +
        [s.category, s.email, s.terms, s.contact, s.notes]
          .map(esc)
          .join("<br>") +
        "</p>",
    );
  form(
    s ? "Supplier details" : "Add supplier",
    field("Name", "name", s?.name, "text", s ? "readonly" : "required") +
      field("Category", "category", s?.category || "General") +
      field("Email", "email", s?.email, "email", "") +
      field("Payment terms", "terms", s?.terms || "Net 30") +
      field("Contact / phone", "contact", s?.contact, "text", "") +
      field("Notes", "notes", s?.notes, "text", ""),
    "Save supplier",
    (v) => {
      change({ type: "vendor", id: s?.name, data: v });
    },
  );
  draftEditor = { kind: "supplier", id: s?.name };
}
const pendingContracts = () =>
  db.contracts.filter((c) => c.status === "Pending approval");
const contractChoices = (name, chosen = "") =>
  '<label>Contract<select name="contract"><option value="">No agreement</option>' +
  db.contracts
    .filter(
      (c) =>
        (!name || c.supplier === name) &&
        (["Active", "Expiring"].includes(c.summary.status) || chosen === c.id),
    )
    .map(
      (c) =>
        '<option value="' +
        esc(c.id) +
        '" ' +
        (chosen === c.id ? "selected" : "") +
        ">" +
        esc(
          c.id +
            " · " +
            c.supplier +
            " · " +
            c.name +
            " · " +
            valueAmount(c.summary.remaining) +
            " left",
        ) +
        "</option>",
    )
    .join("") +
  "</select></label>";
function contractDetail(c) {
  const buyer = can("Buyer"),
    id = c.id,
    summary = c.summary;
  const command = (type, data = {}) => change({ type, id, data });
  const reason = (type, label, prompt) =>
    form(label + " · " + id, field(prompt, "reason"), label, (v) =>
      command(type, v),
    );
  const review =
    can("Approver") &&
    c.status === "Pending approval" &&
    [c.submittedBy, ...c.authors].every(canReview);
  const signed = !c.status || c.status === "Signed";
  const linked = db.orders.filter((o) => o.contract === id);
  show(
    id + " · " + c.name,
    '<div class="split"><h3>' +
      esc(c.supplier) +
      "</h3>" +
      badge(summary.status) +
      "</div><p>" +
      (c.start ? date(c.start) : "Existing term") +
      " – " +
      date(c.due) +
      "<br>" +
      esc(c.notes || "No terms recorded") +
      "</p>" +
      chart.stats([
        ["Ceiling", money(c.value)],
        ["Committed", valueAmount(summary.used)],
        ["Reserved", valueAmount(summary.reserved)],
        ["Remaining", valueAmount(summary.remaining)],
      ]) +
      chart.key([["Committed"], ["Reserved", "coming"]]) +
      '<div class="wideLevel">' +
      chart.level({
        used: summary.used,
        coming: summary.reserved,
        top: Math.round(c.value * 100),
      }) +
      "</div>" +
      '<div class="tools">' +
      (buyer && c.status === "Draft"
        ? btn("Edit agreement", () => contractForm(c), "pencil") +
          btn(
            "Submit contract",
            () => command("submitContract"),
            "send",
            "primary",
          )
        : "") +
      (review
        ? btn("Return for revision", () =>
            reason("rejectContract", "Return to draft", "Reason"),
          ) +
          btn(
            "Approve contract",
            () => command("approveContract"),
            "check",
            "primary",
          )
        : "") +
      (buyer && c.status === "Approved"
        ? btn(
            "Record signature",
            () =>
              reason(
                "signContract",
                "Activate agreement",
                "Signed document reference",
              ),
            "file-signature",
            "primary",
          )
        : "") +
      (buyer && signed && !c.successor
        ? btn("Renew", () => contractForm(c, true), "refresh-cw")
        : "") +
      (buyer && signed && summary.status !== "Expired"
        ? btn("Terminate", () =>
            reason(
              "terminateContract",
              "Confirm termination",
              "Reason and authorization",
            ),
          )
        : "") +
      [c.renew, c.successor]
        .filter(Boolean)
        .map((key) =>
          btn(key, () =>
            contractDetail(db.contracts.find((a) => a.id === key)),
          ),
        )
        .join("") +
      "</div>" +
      "<h3>Linked orders</h3>" +
      table(orderRows(linked)) +
      "<h3>Contract history</h3>" +
      table([
        ["Date", "By", "Stage", "Reference / terms"],
        (c.history || []).map((h) =>
          row([
            esc(made(h)),
            esc(h.by),
            esc(h.status),
            esc(
              h.terms
                ? [
                    h.terms.name,
                    h.terms.supplier,
                    date(h.terms.start),
                    date(h.terms.due),
                    money(h.terms.value),
                    h.terms.notes,
                  ].join(" · ")
                : h.note,
            ),
          ]),
        ),
      ]),
  );
}
function contractForm(c, renew = false) {
  const start = renew
    ? c.due < day()
      ? day()
      : shift(c.due, 1)
    : c?.start || day();
  form(
    renew ? "Renew " + c.id : c ? c.id : "New contract",
    supplierInput(c?.supplier) +
      field("Agreement", "name", c?.name) +
      amount("Spending ceiling", "value", c?.value, 0.01) +
      field("Term begins", "start", start, "date") +
      field(
        "Expiry",
        "due",
        renew ? shift(start, 364) : c?.due || day(365),
        "date",
      ) +
      field("Terms / document reference", "notes", c?.notes, "text", ""),
    "Save contract",
    (v) =>
      change({
        type: "contract",
        id: renew ? undefined : c?.id,
        data: { ...v, renew: renew ? c.id : undefined },
      }),
  );
  draftEditor = { kind: "contract", id: c?.id };
}
function readyToClose(o) {
  const f = o.rfq;
  return (
    f?.status === "Open" &&
    (f.deadline <= day() ||
      f.suppliers.every((s) => f.bids.some((b) => b.supplier === s)))
  );
}
function sourcingOverview() {
  const events = db.requests.filter((o) => o.rfq);
  const awarded = events.filter((o) => o.rfq.status === "Awarded");
  const orders = db.orders.filter((o) => o.award && o.status !== "Cancelled");
  const estimate = sum(awarded);
  return (
    chart.stats([
      ["Open RFQs", events.filter((o) => o.rfq.status === "Open").length],
      ["Awaiting award", events.filter((o) => o.rfq.status === "Closed").length],
      ["Awarded", money(sum(orders))],
      ["Estimate less awards", money(estimate - sum(orders))],
    ]) +
    '<p>Award totals include draft orders and quoted freight. Choose an approved request to invite suppliers or compare offers.</p><div class="tools">' +
    btn(
      "Ready to close · " + events.filter(readyToClose).length,
      () => go("Sourcing", "Ready to close"),
      "calendar-clock",
    ) +
    btn("Awaiting award", () => go("Sourcing", "Closed"), "clipboard-check") +
    "</div>"
  );
}
function sourcingRows() {
  const list = db.requests.filter(
    (o) => o.rfq || ["Approved", "Sourcing"].includes(o.status),
  );
  return [
    [
      "Request",
      "Event",
      "Requirement",
      "Category",
      "Estimate",
      "Needed",
      "Closes",
      "Bids / invited",
      "Award",
      "Stage",
    ],
    list.map((o) => {
      const f = o.rfq,
        stage = f?.status || "Ready";
      return row(
        [
          esc(o.id),
          esc(f?.id || "—"),
          esc(o.lines[0].item),
          esc(o.category),
          money(total(o)),
          date(o.due),
          f ? date(f.deadline) : "—",
          f
            ? f.bids.filter((b) => !b.replaced).length +
              " / " +
              f.suppliers.length
            : "—",
          esc(o.link || "—"),
          badge(stage),
        ],
        () => detail(o),
        stage,
        [
          ...o.lines.map((l) => l.sku),
          ...(f?.suppliers || []),
          readyToClose(o) ? "Ready to close" : "",
        ].join(" "),
      );
    }),
  ];
}
function startRFQ(o) {
  const qtyBySku = new Map();
  for (const line of o.lines)
    qtyBySku.set(line.sku, (qtyBySku.get(line.sku) || 0) + line.qty);
  const options = db.suppliers
    .filter((s) =>
      [...qtyBySku].every(
        ([sku, qty]) =>
          sku &&
          db.exposure
            .find((r) => r.id === sku)
            ?.routes.some(
              (a) => a.supplier === s.name && !a.reason && a.capacity >= qty,
            ),
      ),
    )
    .map((s) => s.name);
  form(
    "Competitive RFQ · " + o.id,
    field("Bids due", "deadline", day(7), "date") +
      field("Scope and decision criteria", "scope", o.lines[0].item) +
      (options.length
        ? '<p class="wide">Ready alternates with capacity for every line · ' +
          esc(options.join(", ")) +
          ". Confirm lead times against the requested delivery date.</p>"
        : "") +
      '<label class="wide">Invited suppliers · one per line<textarea required name="suppliers" rows="5">' +
      esc(o.supplier || "") +
      '</textarea></label><div class="wide tools">' +
      db.suppliers
        .map((s) =>
          btn(s.name, () => {
            const input = $("dialog textarea");
            input.value = [
              ...new Set([...input.value.split("\n").filter(Boolean), s.name]),
            ].join("\n");
          }),
        )
        .join("") +
      '</div><p class="wide">Invite at least two suppliers. Download the RFQ for distribution after opening.</p>',
    "Open bidding",
    (data) => change({ type: "openRFQ", id: o.id, data }, true),
  );
}
function bidForm(o) {
  const f = o.rfq;
  form(
    "Record bid · " + f.id,
    field(
      "Supplier",
      "supplier",
      f.suppliers.find((name) => !f.bids.some((b) => b.supplier === name)),
      f.suppliers,
    ) +
      field("Quote reference", "reference") +
      whole("Lead days", "lead", 7, 0, 3650) +
      field("Valid through", "valid", shift(f.deadline, 30), "date") +
      field("Payment and delivery terms", "terms") +
      amount("Freight for the order", "freight", 0) +
      o.lines
        .map((l, i) =>
          amount(
            esc(l.item + " · " + l.qty + " " + l.unit + " · unit price"),
            "p" + i,
            "",
          ),
        )
        .join("") +
      '<p class="wide">A revised offer replaces the current bid from the same supplier. Earlier versions stay in the history.</p>',
    "Save bid",
    (data) => change({ type: "bid", id: o.id, data }, true),
  );
}
const bidTotal = (b) =>
  Math.round(total(b) * 100) + Math.round(b.freight * 100);
function awardForm(o, b) {
  const earliest = day(b.lead);
  form(
    "Award · " + b.supplier,
    '<p class="wide">' +
      esc(b.reference) +
      " · " +
      valueAmount(bidTotal(b)) +
      " including freight · " +
      esc(b.terms) +
      "</p>" +
      field(
        "Expected delivery",
        "due",
        earliest > o.due ? earliest : o.due,
        "date",
      ) +
      contractChoices(b.supplier) +
      field("Selection rationale", "reason") +
      '<p class="wide">Award creates a draft PO for the full bid. Freight becomes a separate service line. The PO still requires approval.</p>',
    "Create awarded draft",
    (v) =>
      change({ type: "awardRFQ", id: o.id, data: { ...v, bid: b.id } }, true),
  );
}
function bidPanel(o) {
  const f = o.rfq;
  if (!f) return "";
  const action = (type, data = {}) => change({ type, id: o.id, data }, true);
  const offers = f.bids
    .filter((b) => !b.replaced)
    .sort((a, b) => bidTotal(a) - bidTotal(b));
  const comparison = [
    [
      "Supplier",
      "Quote",
      "Goods",
      "Freight",
      "Total",
      "vs estimate",
      "Lead days",
      "Earliest",
      "Valid to",
      "On time",
      "Risk",
      "Terms",
      "Decision",
    ],
    offers.map((b) => {
      const card = cardFor(b.supplier),
        eligible = f.status === "Closed" && b.valid >= day() && can("Buyer");
      return row(
        [
          esc(b.supplier),
          esc(b.reference),
          money(total(b)),
          money(b.freight),
          valueAmount(bidTotal(b)),
          valueAmount(bidTotal(b) - Math.round(total(o) * 100)),
          b.lead,
          esc(day(b.lead)) + (day(b.lead) > o.due ? " · Late" : ""),
          esc(b.valid),
          card ? onTime(card) : "—",
          riskBadge(b.supplier),
          esc(b.terms),
          f.award?.bid === b.id
            ? "Awarded"
            : b.valid < day()
              ? "Expired"
              : eligible
                ? "Select"
                : "—",
        ],
        eligible ? () => awardForm(o, b) : null,
      );
    }),
  ];
  const lines = [
    ["Requirement", "Quantity", ...offers.map((b) => b.supplier)],
    o.lines.map((l, i) =>
      row([
        esc(l.item),
        esc(l.qty + " " + l.unit),
        ...offers.map((b) => money(b.lines[i].price)),
      ]),
    ),
  ];
  const canClose = f.deadline <= day() || offers.length === f.suppliers.length;
  return (
    '<section class="rfq"><h3>' +
    esc(f.id) +
    " · " +
    badge(f.status) +
    "</h3><p>" +
    esc(f.scope) +
    " · Bids due " +
    date(f.deadline) +
    "</p><p>Invited · " +
    f.suppliers.map(esc).join(", ") +
    '</p><div class="tools">' +
    btn("Download RFQ", () => exportRFQ(o), "download") +
    (can("Buyer") && f.status === "Open"
      ? (day() <= f.deadline
          ? btn("Record bid", () => bidForm(o), "plus", "primary")
          : "") +
        (canClose ? btn("Close bidding", () => action("closeRFQ"), "lock") : "")
      : "") +
    (can("Buyer") && ["Open", "Closed"].includes(f.status)
      ? btn("Cancel RFQ", () =>
          form(
            "Cancel RFQ",
            field("Reason", "reason"),
            "Confirm cancellation",
            (v) => action("cancelRFQ", v),
          ),
        )
      : "") +
    (offers.length
      ? btn(
          "Export comparison",
          () => csv(...comparison, f.id + "-comparison"),
          "download",
        )
      : "") +
    "</div>" +
    (f.status === "Open" && !canClose
      ? "<p>Bidding can close after every supplier responds or on the deadline.</p>"
      : "") +
    (offers.length
      ? "<h3>Current offers · lowest total first</h3>" +
        table(comparison) +
        "<h3>Unit prices</h3>" +
        table(lines)
      : "") +
    (f.award
      ? "<p>Award · " +
        esc(f.award.bid + " · " + f.award.by + " · " + f.award.reason) +
        "</p>"
      : "") +
    (f.cancelled ? "<p>Cancelled · " + esc(f.cancelled.reason) + "</p>" : "") +
    (f.bids.length
      ? "<details><summary>Bid history</summary>" +
        table([
          ["Bid", "Supplier", "Reference", "Received", "Total", "Replaced by"],
          f.bids.map((b) =>
            row([
              esc(b.id),
              esc(b.supplier),
              esc(b.reference),
              esc(made(b)),
              valueAmount(bidTotal(b)),
              esc(b.replaced || "—"),
            ]),
          ),
        ]) +
        "</details>"
      : "") +
    "</section>"
  );
}
function invoiceRows() {
  return [
    [
      "Invoice",
      "Supplier",
      "Order",
      "Amount",
      "Due",
      "Scheduled",
      "Discount by",
      "Status",
    ],
    db.invoices.map((i) => {
      const s = ledgerBill(i) && i.status !== "Paid" ? "In Ledger" : !i.lines ? invoiceStatus(db, i) :
        i.status === "Paid"
          ? "Paid"
          : held(i)
            ? "On hold"
            : i.scheduled
              ? "Scheduled"
              : "Matched";
      return row(
        [
          esc(i.id),
          supplier(i.supplier),
          esc(i.po),
          money(payable(i)) +
            (i.fx
              ? "<br>" + money(i.vendorAmount / 100, 2, i.fx.currency)
              : ""),
          date(i.due),
          i.scheduled && s !== "Paid" ? date(i.scheduled) : "—",
          i.discountBy ? date(i.discountBy) : "—",
          badge(s),
        ],
        () => invoiceForm(i),
        s,
        [
          unpaidHere(i) && i.due < day() ? "Overdue" : "",
          unpaidHere(i) && i.scheduled && i.scheduled <= day()
            ? "Payment due"
            : "",
          unpaidHere(i) && discountCents(i, day())
            ? "Discount available"
            : "",
        ].join(" "),
      );
    }),
  ];
}
function forecastRows() {
  return [
    [
      "Month",
      "Scheduled",
      "Matched",
      "Estimated",
      "Reserved",
      "On hold",
      "Paid",
      "Base needs",
      "Scenario needs",
      "Base outflow",
      "Scenario outflow",
    ],
    db.cash.months.map((m) => {
      const open = m.scheduled + m.ready + m.estimated + m.reserved;
      return row([
        m.month,
        ...[
          m.scheduled,
          m.ready,
          m.estimated,
          m.reserved,
          m.held,
          m.paid,
          m.base,
          m.scenario,
          open + m.base,
          open + m.scenario,
        ].map(valueAmount),
      ]);
    }),
  ];
}
function cashFlow() {
  const monthly = forecastRows();
  const items = [
    [
      "PO",
      "Invoice",
      "Supplier",
      "Center",
      "Cash date",
      "Stage",
      "Outflow",
      "Discount",
    ],
    db.cash.rows.map((e) =>
      row(
        [
          esc(e.po),
          esc(e.id || "—"),
          esc(e.supplier),
          esc(e.center || "—"),
          esc(e.date || "Unknown"),
          esc(e.stage),
          valueAmount(e.amount),
          valueAmount(e.discount),
        ],
        () => detail(db.orders.find((o) => o.id === e.po)),
      ),
    ),
  ];
  show(
    "Purchasing cash forecast",
    "<p>Projected outflows · " +
      esc(db.currency) +
      "</p><p>Scheduled and matched invoices, uninvoiced POs, reservations and remaining production needs. Paid and held amounts are shown separately. Past-due unpaid amounts roll into the current month.</p>" +
      table(monthly) +
      '<div class="tools">' +
      btn("Export months", () => csv(...monthly, "Cash-forecast"), "download") +
      btn(
        "Export payments",
        () => csv(...items, "Payment-details"),
        "download",
      ) +
      btn("Forecast assumptions", budgetForecast, "chart-column") +
      "</div>" +
      "<p>Uninvoiced POs use delivery plus supplier Net days, defaulting to 30. Reservations and production needs use 30 days after delivery. Only scheduled payments assume eligible discounts.</p><h3>Orders and invoices</h3>" +
      table(items),
  );
}
function paymentEstimate(i, date) {
  const full = i.vendorAmount ?? Math.round(i.amount * 100);
  const saved = discountCents(i, date, full);
  const rate = i.fx ? rateAt(db, i.fx.currency, day()).rate : 1000000;
  const amount = convertCents(full, rate);
  return { amount, discount: amount - convertCents(full - saved, rate) };
}
function schedulePreview() {
  const rows = db.cash.rows.filter(
    (e) => e.stage === "ready" && !ledgerBill(e),
  );
  if (!rows.length) return toast("No unscheduled matched invoices.");
  const list = rows.map((e) => {
    const i = db.invoices.find((i) => i.id === e.id);
    return { ...e, ...paymentEstimate(i, e.suggested) };
  });
  show(
    "Review payment schedule",
    "<p>Schedule every matched, unscheduled invoice at its discount deadline or due date. Overdue invoices use today. No funds move.</p>" +
      table([
        ["Invoice", "Supplier", "Proposed", "Savings", "Planned payment"],
        list.map((e) =>
          row([
            esc(e.id),
            esc(e.supplier),
            date(e.suggested),
            valueAmount(e.discount),
            valueAmount(e.amount - e.discount),
          ]),
        ),
      ]) +
      '<div class="controls">' +
      valueAmount(list.reduce((s, e) => s + e.amount - e.discount, 0)) +
      btn(
        "Save schedule",
        () => change({ type: "scheduleBatch" }),
        "calendar-check",
        "primary",
      ) +
      "</div>",
  );
}
const currencies = () => [
  db.currency,
  ...db.ledger.rates.map((r) => r.currency),
];
function ratesScreen() {
  form(
    "Exchange rates",
    field(
      "Currency code",
      "currency",
      "",
      "text",
      'required pattern="[A-Z]{3}" placeholder="EUR"',
    ) +
      field("Effective date", "date", day(), "date") +
      field(
        esc(db.currency) + " per supplier unit",
        "rate",
        "",
        "number",
        'required step="0.000001" min="0.000001"',
      ) +
      field("Rate source", "source") +
      '<p class="wide">One rate per currency per day. Draft saves lock the latest effective rate. Settlement uses the latest rate through the payment date.</p>',
    "Save rate",
    (data) => change({ type: "rate", data }),
    table([
      ["Currency", "Effective", "Rate", "Source", "By"],
      (db.rates || []).map((r) =>
        row([r.currency, r.date, r.rate / 1e6, r.source, r.by].map(esc)),
      ),
    ]),
  );
}
function statementsScreen() {
  const view = (s) => {
    const value = (n) => (n == null ? "" : (n / 100).toFixed(2));
    const report = [
      ["Invoice", "PO", "Statement", "Books", "Difference", "Result"],
      s.lines.map((l) =>
        row(
          [
            l.id,
            l.po,
            value(l.statement),
            value(l.book),
            value(l.variance),
            l.status,
          ].map(esc),
        ),
      ),
    ];
    const sum = (k) => value(s.lines.reduce((a, l) => a + (l[k] || 0), 0));
    show(
      s.ref + " · " + s.currency,
      "<p>" +
        esc(s.supplier + " · " + s.time + " · " + s.by) +
        "</p><p>Supplier " +
        sum("statement") +
        " · Books " +
        sum("book") +
        " · Difference " +
        sum("variance") +
        "</p>" +
        btn(
          "Export comparison",
          () => csv(...report, "Supplier-comparison"),
          "download",
        ) +
        table(report) +
        btn("All statements", statementsScreen),
    );
  };
  show(
    "Supplier statements",
    btn(
      "New comparison",
      () => {
        if (!db.suppliers.length) return toast("Add a supplier first.");
        form(
          "Reconcile open invoices",
          field(
            "Supplier",
            "supplier",
            "",
            db.suppliers.map((s) => s.name),
          ) +
            field("Currency", "currency", db.currency, currencies()) +
            field("Statement reference", "reference") +
            '<label class="wide">Outstanding invoices<textarea rows="7" name="rows" placeholder="INV-103,125.50"></textarea></label><p class="wide">Paste one invoice and outstanding amount per line, separated by a comma or tab. Leave empty for a zero balance. Compares against current open invoices, including holds. Saves a snapshot without changing bills.</p>',
          "Compare balances",
          (data) => change({ type: "statement", data }),
        );
      },
      "plus",
    ) +
      table([
        ["Reference", "Supplier", "Currency", "Compared", "Exceptions"],
        (db.statements || []).map((s) =>
          row(
            [
              s.ref,
              s.supplier,
              s.currency,
              made(s),
              s.exceptions,
            ].map(esc),
            () => view(s),
          ),
        ),
      ]),
  );
}
function reversalsScreen() {
  const available = db.invoices
    .flatMap((i) => [i.payment?.journal || i.journal])
    .filter(Boolean);
  const rows = (db.journals || []).filter((j) => available.includes(j.id));
  show(
    "Reverse a journal",
    "<p>Reverse a recorded payment before its invoice. A reversal posts opposite entries today and reopens the bill. It does not move funds. Receipt costs remain tied to inventory.</p>" +
      table([
        ["Journal", "Date", "Type", "Invoice", "Supplier"],
        rows.map((j) =>
          row([j.id, j.date, j.kind, j.source, j.supplier].map(esc), () =>
            form(
              "Reverse " + j.id,
              field("Reason", "reason") +
                '<p class="wide">' +
                esc(
                  j.kind +
                    " · " +
                    j.source +
                    " · " +
                    j.supplier +
                    " · " +
                    day(),
                ) +
                "</p>",
              "Confirm reversal",
              (data) => change({ type: "reverse", id: j.id, data }),
            ),
          ),
        ),
      ]),
  );
}
function connectorsScreen() {
  show(
    "Accounting connectors",
    "<p>Send up to 50 pending journals in posting order. Each includes account lines, supplier, PO and references. Only send to your configured accounting destination.</p>" +
      (db.connectors?.length
        ? db.connectors
            .map((s) => {
              const pending = (db.journals?.length || 0) - s.sent;
              return (
                "<h3>" +
                esc(
                  s.name +
                    " · " +
                    s.entity +
                    (s.native ? " · " + s.destination : ""),
                ) +
                "</h3><p>" +
                s.sent +
                " acknowledged · " +
                pending +
                " pending</p>" +
                (s.native && s.sent
                  ? btn("Delivery receipts", () =>
                      show(
                        "Confirmed · " + s.name,
                        table([
                          ["Journal", "Provider ID", "Confirmed by", "Time"],
                          db.deliveries[s.id].map((r) =>
                            row([r.id, r.remote, r.by, r.time].map(esc)),
                          ),
                        ]),
                      ),
                    )
                  : "") +
                (s.uncertain
                  ? btn("Resolve " + s.uncertain.journal, () =>
                      form(
                        "Check " + s.name,
                        '<p class="wide">Check the destination for ' +
                          esc(s.uncertain.journal) +
                          ". Record the remote journal ID if found. Only enter ABSENT after confirming no entry was created.</p>" +
                          field("Provider ID or ABSENT", "remote"),
                        "Record review",
                        (data) =>
                          change({ type: "resolveDelivery", id: s.id, data }),
                      ),
                    )
                  : pending
                    ? btn("Review " + s.name, () =>
                        form(
                          "Send to " +
                            s.name +
                            " · " +
                            s.entity +
                            (s.native ? " · " + s.destination : ""),
                          '<div class="wide">' +
                            (s.native
                              ? "<p>" +
                                (s.name === "QuickBooks"
                                  ? "Post this journal to QuickBooks Online."
                                  : "Create a draft manual journal in Xero.") +
                                " Review the destination and debit total before sending.</p>"
                              : "") +
                            table([
                              [
                                "Journal",
                                "Date",
                                "Type",
                                "Source",
                                "Debit total",
                              ],
                              db.journals
                                .slice(s.sent, s.sent + s.limit)
                                .map((j) =>
                                  row(
                                    [
                                      j.id,
                                      j.date,
                                      j.kind,
                                      j.source,
                                      valueAmount(
                                        j.lines.reduce(
                                          (sum, l) =>
                                            sum + Math.max(0, l.value),
                                          0,
                                        ),
                                      ),
                                    ].map(esc),
                                  ),
                                ),
                            ]) +
                            "</div>",
                          s.name === "Xero"
                            ? "Create draft"
                            : s.name === "QuickBooks"
                              ? "Post journal"
                              : "Send journals",
                          () => change({ type: "deliver", id: s.id }),
                        ),
                      )
                    : "")
              );
            })
            .join("")
        : "<p>No destination configured. The server settings for QuickBooks Online, Xero, SQLite and HTTPS are in Help, under Budgets and money in detail. Journal CSV is available in General ledger.</p>"),
  );
}
function ledgerScreen(period = "All months") {
  const { through, months, accounts } = db.ledger;
  const journals = (db.journals || [])
    .filter((j) => period === "All months" || j.date.startsWith(period))
    .reverse();
  const pending = db.invoices.filter(
    (i) => !i.journal && i.status === "Unpaid",
  );
  const decimal = (n) => (n / 100).toFixed(2);
  const balances = new Map();
  const gl = [
    [
      "Journal",
      "Posting date",
      "Invoice date",
      "Type",
      "Source",
      "PO",
      "Supplier",
      "Center",
      "Account",
      "Purpose",
      "Debit",
      "Credit",
      "Currency",
      "Reference",
      "Posted by",
      "Posted at",
      "Supplier currency",
      "Supplier amount",
      "Rate",
      "Rate date",
      "Reverses",
    ],
    journals.flatMap((j) =>
      j.lines.map((l) => {
        const b = balances.get(l.account) || {
          debit: 0,
          credit: 0,
          name: l.name,
        };
        b.debit += Math.max(l.value, 0);
        b.credit += Math.max(-l.value, 0);
        balances.set(l.account, b);
        return row(
          [
            j.id,
            j.date,
            j.invoiceDate || "",
            j.kind,
            j.source,
            j.po,
            j.supplier,
            j.center,
            l.account,
            l.name,
            decimal(Math.max(l.value, 0)),
            decimal(Math.max(-l.value, 0)),
            db.currency,
            j.reference || "",
            j.by,
            j.time,
            j.fx?.currency || "",
            j.fx ? decimal(j.vendorAmount) : "",
            j.fx ? j.fx.rate / 1e6 : "",
            j.fx?.date || "",
            j.reverses || "",
          ].map(esc),
        );
      }),
    ),
  ];
  const trial = [
    ["Account", "Purpose", "Debits", "Credits", "Net debit"],
    [...balances]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, b]) =>
        row([
          esc(k),
          esc(b.name),
          decimal(b.debit),
          decimal(b.credit),
          decimal(b.debit - b.credit),
        ]),
      ),
  ];
  const taxes = [
    [
      "Journal",
      "Invoice",
      "Date",
      "Supplier",
      "Code",
      "Rate %",
      "Treatment",
      "Base",
      "Tax",
      "Currency",
    ],
    journals
      .filter((j) => j.tax)
      .map((j) =>
        row(
          [
            j.id,
            j.source,
            j.date,
            j.supplier,
            j.tax.code,
            decimal(j.tax.rate),
            j.tax.recoverable ? "Recoverable" : "Expense",
            decimal(j.tax.base),
            decimal(j.tax.amount),
            db.currency,
          ].map(esc),
        ),
      ),
  ];
  const landed = [
    [
      "Journal",
      "Receipt",
      "Date",
      "PO",
      "Line",
      "SKU",
      "Units",
      "Freight",
      "Duty",
      "Other",
      "Total",
      "Currency",
    ],
    journals.flatMap((j) =>
      (j.charges || []).map((c) =>
        row(
          [
            j.id,
            j.source,
            j.date,
            j.po,
            c.line,
            c.sku,
            c.qty,
            ...[c.freight, c.duty, c.other, c.freight + c.duty + c.other].map(
              decimal,
            ),
            db.currency,
          ].map(esc),
        ),
      ),
    ),
  ];
  const report = (label, data) =>
    "<h3>" +
    label +
    "</h3>" +
    btn(
      "Export " + label,
      () => csv(...data, label + "-" + period),
      "download",
    ) +
    table(data);
  const accountFields = Object.entries(accounts)
    .map(([name, value]) => field(name, name, value))
    .join("");
  const save = (type) => (data) => change({ type, data });
  show(
    "General ledger · " + db.currency,
    "<p>" +
      (through ? "Closed through " + esc(through) : "All periods open") +
      ' · Posted purchasing activity only. Payments automatically post matched invoices.</p><div class="tools">' +
      btn("Exchange rates", ratesScreen) +
      btn("Automatic rates", feedScreen) +
      btn("Statements", statementsScreen) +
      btn("Reversals", reversalsScreen) +
      btn("Connectors", connectorsScreen) +
      btn("Accounts", () =>
        db.journals?.length
          ? show(
              "Account mapping",
              "<p>Locked after first posting</p>" +
                table([
                  ["Purpose", "Code"],
                  Object.entries(accounts).map((pair) => row(pair.map(esc))),
                ]),
            )
          : form(
              "Account mapping",
              accountFields,
              "Save accounts",
              save("accounts"),
            ),
      ) +
      btn("Tax codes", () =>
        form(
          "Purchase tax codes",
          field("New code", "code") +
            amount("Rate (%)", "rate", 0) +
            field("Treatment", "treatment", "Recoverable", [
              "Recoverable",
              "Expense",
            ]) +
            '<p class="wide">Applied to the whole order after credits. Use a new code for a new rate.</p>',
          "Add code",
          save("taxCode"),
          table([
            ["Code", "Rate", "Treatment"],
            (db.taxCodes || []).map((t) =>
              row([
                esc(t.code),
                decimal(t.rate) + "%",
                t.recoverable ? "Recoverable" : "Expense",
              ]),
            ),
          ]),
        ),
      ) +
      btn("Close period", () =>
        form(
          "Close through month",
          '<p class="wide">Permanently lock all purchasing journals through this month. Review clearing balances, missing bills and prior records before closing.</p>' +
            field("Completed month", "month", "", "month") +
            field("Reconciliation reference", "reason"),
          "Confirm close",
          save("closePeriod"),
        ),
      ) +
      "</div><h3>Awaiting posting · " +
      pending.length +
      "</h3>" +
      table([
        ["Invoice", "Date", "Supplier", "Match"],
        pending.map((i) =>
          row(
            [
              esc(i.id),
              esc(i.invoiceDate || "Review date"),
              esc(i.supplier),
              match(db, i) ? "Ready" : "On hold",
            ],
            () => invoiceForm(i),
          ),
        ),
      ]) +
      field("Report period", "ledgerPeriod", period, [
        "All months",
        ...months.map((m) => m.month),
      ]) +
      report("Account activity", trial) +
      report("Journals", gl) +
      report("Tax register", taxes) +
      report("Landed costs", landed) +
      "<h3>Close history · cumulative</h3>" +
      table([
        [
          "Through",
          "Journals",
          "Debits",
          "Credits",
          "Reference",
          "By",
          "Timestamp",
        ],
        (db.closes || []).map((c) =>
          row(
            [
              c.month,
              c.count,
              decimal(c.debit),
              decimal(c.credit),
              c.reason,
              c.by,
              c.time,
            ].map(esc),
          ),
        ),
      ]),
  );
  $("dialog [name=ledgerPeriod]").onchange = (e) =>
    ledgerScreen(e.target.value);
}
function feedScreen() {
  form(
    "Automatic rates",
    field(
      "Supplier currency codes",
      "codes",
      (db.feed || []).join(", "),
      "text",
      'placeholder="EUR, CAD, GBP"',
    ) +
      '<p class="wide">' +
      esc(db.feedStatus || "Disabled") +
      ". The server checks ECB reference rates hourly and preserves existing dates. Use these rates for estimates. Verify actual bank debits at settlement. Clear codes to disable.</p>",
    "Save feed",
    (data) => change({ type: "feed", data }),
  );
}
function runsScreen() {
  const create = () => {
    if (!db.banks?.length) return toast("Add an account under Treasury first.");
    const eligible = db.invoices.filter(
      (i) =>
        i.status === "Unpaid" &&
        i.journal &&
        !i.run &&
        i.scheduled >= day() &&
        !invoiceIssues(db, i).length,
    );
    if (!eligible.length)
      return toast("Post and schedule matched invoices first.");
    form(
      "Prepare payment run",
      field(
        "Pay from",
        "bank",
        "",
        db.banks.map((b) => b.id),
      ) +
        field("Scheduled date", "date", eligible[0].scheduled, [
          ...new Set(eligible.map((i) => i.scheduled)),
        ]) +
        '<div class="wide" id="runItems"></div>',
      "Submit run",
      (v, f) =>
        change({
          type: "createRun",
          data: {
            bank: v.bank,
            date: v.date,
            ids: [...f.querySelectorAll("input:checked")].map((e) => e.value),
          },
        }),
    );
    const input = $("dialog [name=date]");
    input.onchange = () => {
      $("#runItems").innerHTML = eligible
        .filter((i) => i.scheduled === input.value)
        .map((i) => {
          const n = i.vendorAmount ?? Math.round(i.amount * 100);
          return (
            '<label><input type="checkbox" value="' +
            esc(i.id) +
            '"> ' +
            esc(i.id + " · " + i.supplier) +
            " · " +
            money(
              (n - discountCents(i, input.value, n)) / 100,
              2,
              i.fx?.currency || db.currency,
            ) +
            "</label>"
          );
        })
        .join("");
    };
    input.onchange();
  };
  function view(r) {
    const id = r.id,
      approved = r.status === "Approved",
      finance = can("Finance");
    const report = [
      [
        "Run",
        "Date",
        "Bank",
        "Invoice",
        "Supplier",
        "Currency",
        "Amount",
        "Estimated " + db.currency,
      ],
      r.items.map((i) =>
        row(
          [
            id,
            r.date,
            r.bank,
            i.id,
            i.supplier,
            i.currency,
            (i.amount / 100).toFixed(2),
            (i.base / 100).toFixed(2),
          ].map(esc),
        ),
      ),
    ];
    show(
      id + " · " + r.status,
      "<p>" +
        esc(
          r.bank +
            " · " +
            r.date +
            " · Prepared by " +
            r.by +
            (r.approval ? " · Approved by " + r.approval.by : ""),
        ) +
        " · " +
        valueAmount(r.total) +
        "</p>" +
        table(report) +
        (r.status === "Pending" && canReview(r.uid)
          ? btn(
              "Approve run",
              () => change({ type: "approveRun", id }),
              "check",
            )
          : "") +
        (approved && finance
          ? btn(
              "Export payment instructions",
              () => csv(...report, id),
              "download",
            )
          : "") +
        (approved && finance && r.date <= day()
          ? btn("Record settlement", () =>
              form(
                "Confirm external settlement",
                '<p class="wide">Confirm all payments were made on ' +
                  esc(r.date) +
                  " and verify individual debits in " +
                  esc(db.currency) +
                  ". No money is sent.</p>" +
                  field("Bank batch reference", "reference") +
                  r.items
                    .map((i, n) =>
                      amount(
                        esc(i.id + " · " + i.supplier),
                        "actual" + n,
                        i.currency === db.currency ? i.amount / 100 : "",
                        0.01,
                      ),
                    )
                    .join(""),
                "Confirm settlement",
                (v) =>
                  change({
                    type: "settleRun",
                    id,
                    data: {
                      reference: v.reference,
                      actual: r.items.map((_, n) => v["actual" + n]),
                    },
                  }),
              ),
            )
          : "") +
        (finance && (approved || r.status === "Pending")
          ? btn("Cancel run", () =>
              form(
                "Release invoices",
                field("Reason", "reason"),
                "Confirm cancellation",
                (data) => change({ type: "cancelRun", id, data }),
              ),
            )
          : "") +
        (r.settlement
          ? "<p>" +
            esc(r.settlement.reference + " · " + r.settlement.by) +
            " · Actual " +
            valueAmount(r.settlement.actual.reduce((a, b) => a + b, 0)) +
            "</p>"
          : "") +
        (r.reversed
          ? "<p>Reversed journals · " + esc(r.reversed.join(", ")) + "</p>"
          : "") +
        (r.cancelled ? "<p>" + esc(r.cancelled.reason) + "</p>" : ""),
    );
  }
  show(
    "Supplier payment runs",
    "<p>Group posted invoices scheduled for the same date. A second person approves before export. Payments are made externally.</p>" +
      (can("Finance") ? btn("New run", create, "plus") : "") +
      table([
        ["Run", "Date", "Account", "Invoices", "Estimated", "Status"],
        (db.runs || []).map((r) =>
          row(
            [
              esc(r.id),
              esc(r.date),
              esc(r.bank),
              r.items.length,
              valueAmount(r.total),
              esc(r.status),
            ],
            () => view(r),
          ),
        ),
      ]),
  );
}
function treasuryScreen() {
  const t = db.treasury;
  const create = () =>
    form(
      "Add treasury account",
      field("Account label", "name") +
        field("Opening date · end of day", "date", day(-1), "date") +
        field(
          "Opening balance",
          "balance",
          0,
          "number",
          'required step="0.01"',
        ) +
        amount("Minimum reserve", "reserve", 0),
      "Save account",
      (data) => change({ type: "bank", data }),
    );
  const used = new Set(
    (db.banks || []).flatMap((b) =>
      b.rows.flatMap((r) => r.group || [r.journal]),
    ),
  );
  const pending = db.invoices.filter(
    (i) => i.payment?.journal && !used.has(i.payment.journal),
  );
  function view(b) {
    const save = (type) => (data) =>
      change({ type, data: { ...data, bank: b.id } });
    const upload = () =>
      form(
        "Import statement",
        field("End date", "through", day(), "date") +
          field(
            "Closing balance",
            "closing",
            "",
            "number",
            'required step="0.01"',
          ) +
          '<label class="wide">Transactions after ' +
          esc(b.through) +
          ' · date, unique ID, signed amount<textarea name="rows" rows="7" placeholder="2026-01-02,TX100,-125.50"></textarea></label><p class="wide">Paste comma or tab separated rows without headers. Debits are negative. Imported balances are permanent.</p>',
        "Import transactions",
        save("bankImport"),
      );
    function matchBank(r) {
      const submit = (type, data) => save(type)({ ...data, ref: r.ref });
      const choices = pending.filter(
        (i) =>
          (!i.payment.bank || i.payment.bank === b.id) &&
          i.payment.amount === -r.amount,
      );
      show(
        r.ref + " · " + valueAmount(r.amount),
        r.note || r.journal
          ? "<p>" +
              esc(r.note || r.journal) +
              "</p>" +
              btn("Reopen transaction", () => submit("bankUndo", {}))
          : "<p>Select an equal payment after checking its date and reference.</p>" +
              table([
                ["Payment", "Invoice", "Supplier", "Date", "Reference"],
                choices.map((i) =>
                  row(
                    [
                      i.payment.journal,
                      i.id,
                      i.supplier,
                      i.payment.date,
                      i.payment.reference,
                    ].map(esc),
                    () =>
                      form(
                        "Match " + i.payment.journal,
                        "<p>" +
                          esc(i.id + " · " + r.ref) +
                          " · " +
                          valueAmount(r.amount) +
                          "</p>",
                        "Confirm match",
                        () =>
                          submit("bankMatch", { journal: i.payment.journal }),
                      ),
                  ),
                ),
              ]) +
              (db.runs || [])
                .filter((batch) => {
                  const items = pending.filter(
                    (i) => i.payment.run === batch.id,
                  );
                  return (
                    batch.status === "Settled" &&
                    batch.bank === b.id &&
                    items.length > 1 &&
                    items.length === batch.items.length &&
                    items.reduce((s, i) => s + i.payment.amount, 0) ===
                      -r.amount
                  );
                })
                .map((batch) =>
                  btn("Match " + batch.id, () =>
                    form(
                      "Match batch debit",
                      "<p>" +
                        esc(
                          batch.id +
                            " · " +
                            batch.settlement.reference +
                            " · " +
                            r.ref,
                        ) +
                        " · " +
                        valueAmount(r.amount) +
                        "</p>",
                      "Confirm batch match",
                      () => submit("bankMatch", { batch: batch.id }),
                    ),
                  ),
                )
                .join("") +
              btn("Other bank activity", () =>
                form(
                  "Explain transaction",
                  field("Reconciliation note", "note"),
                  "Save note",
                  (data) => submit("bankMatch", data),
                ),
              ),
      );
    }
    show(
      b.id + " · " + valueAmount(b.balance),
      "<p>Through " +
        esc(b.through) +
        " · Reserve " +
        valueAmount(b.reserve) +
        "</p>" +
        btn("Import statement", upload) +
        btn("Edit reserve", () =>
          form(
            "Change reserve",
            amount("Minimum reserve", "reserve", b.reserve / 100),
            "Save reserve",
            save("reserve"),
          ),
        ) +
        table([
          ["Transaction", "Date", "Amount", "Matched to"],
          b.rows.map((r) =>
            row(
              [
                esc(r.ref),
                esc(r.date),
                valueAmount(r.amount),
                esc(r.journal || r.note || "Open"),
              ],
              () => matchBank(r),
            ),
          ),
        ]) +
        table([
          ["Through", "Opening", "Closing", "By"],
          b.statements.map((s) =>
            row([
              esc(s.through),
              valueAmount(s.opening),
              valueAmount(s.closing),
              esc(s.by),
            ]),
          ),
        ]),
    );
  }
  show(
    "Treasury · " + db.currency,
    "<p>Statement balances " +
      valueAmount(t.balance) +
      " · Reserves " +
      valueAmount(t.reserve) +
      " · Unmatched payments " +
      valueAmount(t.outstanding) +
      " · 30-day forecast " +
      valueAmount(t.scheduled) +
      "</p><h3>Projected headroom " +
      valueAmount(t.headroom) +
      "</h3><p>Subtracts reserves, unmatched payments and upcoming purchases. Reconcile posted payments already reflected in balances to avoid double counting. Excludes future deposits and held bills.</p>" +
      btn("Add account", create, "plus") +
      btn("Payment runs", runsScreen) +
      table([
        ["Account", "Through", "Balance", "Reserve", "Open transactions"],
        (db.banks || []).map((b) =>
          row(
            [
              esc(b.id),
              esc(b.through),
              valueAmount(b.balance),
              valueAmount(b.reserve),
              b.rows.filter((r) => !r.note && !r.journal).length,
            ],
            () => view(b),
          ),
        ),
      ]) +
      "<h3>Unmatched payments</h3>" +
      table([
        ["Journal", "Account", "Date", "Reference", "Amount"],
        pending.map((i) =>
          row([
            esc(i.payment.journal),
            esc(i.payment.bank || "Unassigned"),
            esc(i.payment.date),
            esc(i.payment.reference),
            valueAmount(i.payment.amount),
          ]),
        ),
      ]),
  );
}
// Ledger keeps the books. The demo shows this app's own finance screens, and so does a
// workspace that used them before, so its records stay readable.
const booksHere = () =>
  db.demo ||
  !!db.banks?.length ||
  !!db.runs?.length ||
  !!db.journals?.some((j) => j.kind !== "Landed");
function apOverview() {
  const bills = db.invoices.filter(unpaidHere),
    books = booksHere();
  // Orders in another currency still need a rate.
  const rates =
    !books && can("Finance")
      ? btn("Exchange rates", ratesScreen) +
        btn("Automatic rates", feedScreen)
      : "";
  if (!books && !bills.length)
    return rates && '<div class="tools">' + rates + "</div>";
  return (
    '<div class="tools">' +
    rates +
    (books ? btn("Cash forecast", cashFlow, "chart-column") : "") +
    (books && can("Finance", "Approver")
      ? btn("Payment runs", runsScreen, "list-checks")
      : "") +
    (books && can("Finance")
      ? btn("Treasury", treasuryScreen, "landmark")
      : "") +
    (books && can("Finance")
      ? btn("General ledger", () => ledgerScreen(), "book-open")
      : "") +
    (can("Finance")
      ? btn("Plan payments", schedulePreview, "calendar-clock")
      : "") +
    btn("Overdue · " + bills.filter((i) => i.due < day()).length, () =>
      go("Invoices", "Overdue"),
    ) +
    btn(
      "Payment due · " +
        bills.filter((i) => i.scheduled && i.scheduled <= day()).length,
      () => go("Invoices", "Payment due"),
    ) +
    btn(
      "Discount available · " +
        valueAmount(
          bills
            .filter((i) => !held(i))
            .reduce((s, i) => s + paymentEstimate(i, day()).discount, 0),
        ),
      () => go("Invoices", "Discount available"),
    ) +
    "</div><p>Open an invoice to review the three-way match. Scheduling records a plan only. Confirm payments after settlement outside the app.</p>"
  );
}
function scheduleOne(i) {
  const recommended = db.cash.rows.find((e) => e.id === i.id)?.suggested;
  form(
    "Schedule · " + i.id,
    field(
      "Planned payment date",
      "date",
      i.scheduled || recommended || day(),
      "date",
      'required min="' + day() + '"',
    ) + '<p id="planned" class="wide"></p>',
    "Save payment date",
    (data) => change({ type: "schedulePayment", id: i.id, data }),
  );
  const input = $("dialog [name=date]");
  input.oninput = () => {
    const estimate = paymentEstimate(i, input.value);
    $("#planned").textContent =
      valueAmount(estimate.amount - estimate.discount) +
      (input.value > i.due ? " · After due date" : "");
  };
  input.oninput();
}
function settle(i) {
  const full = i.vendorAmount ?? Math.round(i.amount * 100);
  form(
    "Record payment · " + i.id,
    field(
      "Payment date",
      "date",
      day(),
      "date",
      'required min="' +
        (i.postingDate || i.invoiceDate) +
        '" max="' +
        day() +
        '"',
    ) +
      amount(
        "Amount paid · " + esc(i.fx?.currency || db.currency),
        "amount",
        (full - discountCents(i, day(), full)) / 100,
      ) +
      (i.fx
        ? amount("Actual bank debit · " + esc(db.currency), "actual", "", 0.01)
        : "") +
      field("Payment reference", "reference") +
      '<p class="wide" id="settlement"></p>' +
      '<p class="wide">Confirm an external payment. Enter the full amount or the eligible discounted amount for the actual payment date.</p>',
    "Confirm payment",
    (data) => change({ type: "pay", id: i.id, data }),
  );
  if (i.fx) {
    const preview = () => {
      const r = rateAt(db, i.fx.currency, $("dialog [name=date]").value);
      const n = Math.round(Number($("dialog [name=amount]").value) * 100);
      $("#settlement").textContent =
        r && Number.isSafeInteger(n)
          ? "Payment rate " +
            r.rate / 1e6 +
            " from " +
            r.date +
            " · " +
            valueAmount(convertCents(n, r.rate))
          : "Check the amount and effective rate.";
    };
    $("dialog form").oninput = preview;
    preview();
  }
}
function invoiceForm(i, order) {
  const bill = i && ledgerBill(i);
  if (bill && i.status !== "Paid") return billDetail(bill, i);
  if (i && !i.lines) return legacyInvoice(i);
  const eligible = db.orders.filter(
    (o) => committed(o) && !db.invoices.some((a) => a.po === o.id && i !== a),
  );
  const o = order || eligible.find((o) => o.id === i?.po) || eligible[0];
  if (!o) return toast("Issue an order without an invoice first.");
  const paid = i?.status === "Paid";
  const readOnly = paid || !!i?.journal || !can("Finance");
  const info = (po) => {
    const net = payable(db, po);
    const unit = po.fx?.currency || db.currency;
    const receipts = db.receipts.filter((r) => r.po === po.id).map((r) => r.id);
    const issues = i && !paid ? invoiceIssues(db, i) : [];
    return (
      "<p>" +
      esc(po.supplier + " · " + po.id) +
      (po.fx
        ? " · Supplier invoice in " +
          esc(unit) +
          " @ " +
          po.fx.rate / 1e6 +
          (i ? " · " + money(i.vendorAmount / 100, 2, unit) : "")
        : "") +
      " · " +
      money(total(po)) +
      " · Credits " +
      money(net.credit) +
      " · Net " +
      money(net.amount) +
      "<br>Receipts · " +
      esc(receipts.join(", ") || "No receipt references") +
      (i?.tax
        ? "<br>Tax · " + esc(i.tax.code) + " · " + valueAmount(i.tax.amount)
        : "") +
      (i?.journal ? "<br>Posted · " + esc(i.journal) : "") +
      "</p>" +
      (issues.length
        ? '<p class="danger">' + issues.map(esc).join("<br>") + "</p>"
        : "") +
      table([
        [
          "Item",
          "Ordered",
          "Received",
          "PO price",
          "Billed qty",
          "Billed price",
        ],
        po.lines.map((l, n) => {
          const billed = i?.lines?.[n];
          return row([
            esc(l.item),
            l.qty,
            l.received,
            money(po.fx ? l.vendorCents / 100 : l.price, 2, unit),
            readOnly
              ? (billed?.qty ?? "—")
              : field(
                  "Qty " + (n + 1),
                  "qty" + n,
                  billed?.qty ?? l.qty,
                  "number",
                  'required min="0.001" step="0.001"',
                ),
            readOnly
              ? billed
                ? money(billed.price, 2, unit)
                : "—"
              : amount(
                  "Price " + (n + 1),
                  "price" + n,
                  billed?.price ?? (po.fx ? l.vendorCents / 100 : l.price),
                ),
          ]);
        }),
      ])
    );
  };
  const history = i?.history?.length
    ? "<h3>History</h3>" +
      table([
        ["Date", "By", "Action", "Reference"],
        i.history.map((h) =>
          row([
            esc(made(h)),
            esc(h.by),
            esc(h.event),
            esc(h.reference),
          ]),
        ),
      ])
    : "";
  const controls =
    i && !paid && can("Finance") && match(db, i) ? paymentControls(i) : "";
  if (readOnly)
    return show(
      i.id,
      info(o) +
        controls +
        badge(i.status) +
        " " +
        money(i.amount) +
        (i.payment
          ? "<p>Paid " +
            valueAmount(i.payment.amount) +
            (i.payment.fx
              ? " · " +
                money(i.payment.vendorAmount / 100, 2, i.fx.currency) +
                " @ " +
                i.payment.fx.rate / 1e6 +
                " · FX variance " +
                valueAmount(i.payment.variance)
              : "") +
            " · Discount " +
            valueAmount(i.payment.discount) +
            " · " +
            esc(
              i.payment.date +
                " · " +
                i.payment.reference +
                " · " +
                i.payment.by,
            ) +
            "</p>"
          : "") +
        history,
    );
  const discount = i?.discount || 0;
  form(
    i ? "Invoice · " + i.id : "Record invoice",
    field(
      "Purchase order",
      "po",
      o.id,
      i ? [o.id] : eligible.map((o) => o.id),
    ) +
      field("Invoice number", "id", i?.id) +
      field("Invoice date", "invoiceDate", i?.invoiceDate || day(), "date") +
      field(
        "Posting date (defaults to invoice date)",
        "postingDate",
        i?.postingDate || "",
        "date",
        "",
      ) +
      field("Payment due", "due", i?.due || day(30), "date") +
      amount(
        "Invoice total including tax after credits",
        "amount",
        i?.vendorAmount != null
          ? i.vendorAmount / 100
          : (i?.amount ?? vendorBase(db, o) / 100),
      ) +
      field("Purchase tax", "taxCode", i?.tax?.code || "None", [
        "None",
        ...(db.taxCodes || []).map((t) => t.code),
      ]) +
      '<p class="wide" id="taxPreview"></p>' +
      amount("Early discount (%)", "discount", discount / 100) +
      field(
        "Discount deadline",
        "discountBy",
        i?.discountBy || "",
        "date",
        "",
      ) +
      '<div class="wide" id="info">' +
      info(o) +
      '</div><p class="wide">Verify the quantities and prices against the supplier invoice before credits. Editing clears an existing schedule.</p>',
    "Save invoice",
    (v, f) => {
      const po = db.orders.find((o) => o.id === v.po);
      const lines = po.lines.map((l, n) => ({
        qty: v["qty" + n],
        price: v["price" + n],
      }));
      change({ type: "invoice", id: i?.id, data: { ...v, lines } });
    },
    controls + history,
  );
  const taxField = $("dialog [name=taxCode]");
  function preview(update) {
    const po = eligible.find((o) => o.id === $("dialog [name=po]").value);
    const rule = db.taxCodes?.find((t) => t.code === taxField.value);
    const base = vendorBase(db, po),
      unit = po.fx?.currency || db.currency;
    const tax = Number(
      (BigInt(base) * BigInt(rule?.rate || 0) + 5000n) / 10000n,
    );
    $("#taxPreview").textContent =
      (rule
        ? rule.rate / 100 +
          "% · " +
          (rule.recoverable ? "Recoverable" : "Expense") +
          " · "
        : "") +
      "Tax " +
      money(tax / 100, 2, unit) +
      " · Expected total " +
      money((base + tax) / 100, 2, unit);
    if (update) $("dialog [name=amount]").value = (base + tax) / 100;
  }
  preview(false);
  taxField.onchange = () => preview(true);
  $("dialog [name=po]").onchange = (e) => {
    const next = eligible.find((o) => o.id === e.target.value);
    $("#info").innerHTML = info(next);
    preview(true);
  };
  draftEditor = { kind: "invoice", id: i?.id };
}
// An invoice recorded here before Ledger took over. New ones are entered there.
function legacyInvoice(i) {
  const o = db.orders.find((o) => o.id === i.po);
  const info =
    '<p class="wide">' +
    esc(o.supplier) +
    " · " +
    money(total(o)) +
    " · " +
    esc(o.status) +
    "<br>Received so far " +
    money(delivered(o)) +
    " · On other invoices " +
    money(billed(db, o, i)) +
    "<br>An invoice can be paid once the items on it have been received. Shipping, tax and other charges are recorded but not checked against the order.</p>";
  const charges = () =>
    money(payable(i)) +
    (i.extras
      ? "<p>Items " +
        money(i.amount) +
        " · Shipping, tax and other charges " +
        money(i.extras) +
        "</p>"
      : "");
  if (!can("Finance")) return show(i.id, info + charges());
  if (i.status === "Paid")
    return show(i.id, info + badge("Paid") + " " + charges());
  form(
    "Invoice · " + i.id,
    field("Purchase order", "po", o.id, [o.id]) +
      field("Invoice number", "id", i.id) +
      amount("Items amount", "amount", i.amount) +
      amount("Shipping, tax and other charges", "extras", i.extras ?? 0) +
      field("Payment due", "due", i.due, "date") +
      info,
    "Save invoice",
    (v) => {
      change({ type: "invoice", id: i.id, data: v });
    },
    match(db, i)
      ? btn(
          "Mark paid",
          () => {
            change({ type: "pay", id: i.id });
          },
          "check",
        )
      : "",
  );
  draftEditor = { kind: "invoice", id: i?.id };
}
function paymentControls(i) {
  if (i.run) return "<p>Reserved by " + esc(i.run) + "</p>";
  return (
    '<div class="tools">' +
    (!i.journal && db.demo
      ? btn(
          "Post invoice",
          () =>
            form(
              "Post " + i.id,
              "<p class=wide>Lock this invoice and post " +
                money(i.amount) +
                " on " +
                esc(i.postingDate || i.invoiceDate) +
                ". This cannot be undone.</p>",
              "Confirm posting",
              () => change({ type: "postInvoice", id: i.id }),
            ),
          "book-open",
        )
      : "") +
    btn(
      i.scheduled ? "Reschedule" : "Schedule payment",
      () => scheduleOne(i),
      "calendar-clock",
    ) +
    (i.scheduled
      ? btn("Remove schedule", () => change({ type: "unschedule", id: i.id }))
      : "") +
    btn("Mark paid", () => settle(i), "check") +
    "</div>"
  );
}
function demandDetail(a) {
  show(
    a.name || a.id,
    "<p>" +
      esc(a.id) +
      " · " +
      esc(a.supplier) +
      "<br>" +
      esc(a.action) +
      " · " +
      esc(a.decision) +
      "<br>Release by " +
      date(a.release) +
      " for " +
      date(a.date) +
      "<br>Proposed quantity " +
      esc(a.proposed) +
      (a.revised
        ? " · Original request " +
          esc(a.original) +
          ". Review the linked request."
        : "") +
      "</p>" +
      (a.live && can("Planner", "Buyer") && !a.covered
        ? btn(
            "Update decision",
            () =>
              form(
                "Buyer decision",
                field("Decision", "choice", a.decision, [
                  "Open",
                  "Expedite",
                  "Resequence",
                  "Confirm inbound",
                  "Plan PO",
                  "Accept buffer risk",
                ]),
                "Save decision",
                (v) =>
                  change({ type: "decision", key: keyOf(a), value: v.choice }),
              ),
            "check",
          )
        : "") +
      (a.link
        ? btn("View " + a.link, () =>
            detail(db.requests.find((o) => o.id === a.link)),
          )
        : btn(
            "Create requisition",
            () =>
              editor("PR", {
                demand: a,
                supplier: a.supplier,
                due: a.date,
                category: "Materials",
                notes: "Demand Desk · " + a.id + " · release by " + a.release,
                lines: [
                  {
                    item: a.id,
                    sku: a.live ? a.id : "",
                    qty: a.proposed,
                    unit: "ea",
                    price: db.inventory.find((x) => x.id === a.id)?.price,
                  },
                ],
              }),
            "plus",
            "primary",
          )),
  );
}
function exportRFQ(o) {
  const text = [
    "REQUEST FOR QUOTATION · " + o.id,
    ...(o.rfq && o.rfq.status !== "Cancelled"
      ? [o.rfq.id, "Bids due " + o.rfq.deadline, o.rfq.scope]
      : []),
    db.company,
    "Buyer: " + db.buyer,
    "Required by: " + o.due,
    "",
    "Item / Service | Quantity | Unit | Unit price (" + db.currency + ")",
    ...o.lines.map((l) => [l.item, l.qty, l.unit, "________"].join(" | ")),
    "",
    "Please provide delivery lead time, freight, taxes, payment terms and quote validity.",
  ];
  download(
    (o.rfq?.id || "RFQ-" + o.id) + ".txt",
    text.join("\r\n"),
    "text/plain",
  );
}
function exportPlan() {
  try {
    const { plan, included, skipped } = db.sync;
    const portable = structuredClone(plan);
    const scheduled = portable.products.some((p) => p.scheduledBuild);
    for (const p of portable.products)
      if (p.scheduledBuild) {
        p.forecast = p.scheduledBuild;
        delete p.scheduledBuild;
      }
    show(
      "Scheduled receipts",
      (scheduled
        ? "<p>This portable file uses approved build quantities as the forecast for offline compatibility. Use the original input file to replace the shared plan.</p>"
        : "") +
        "<p>" +
        esc(plan.title) +
        " · Base plan, without scenario adjustments. Confirm these orders are not already in the receipt schedule. Load the downloaded JSON in Demand Desk.</p>" +
        table([
          ["Order", "Material", "Open units", "Due"],
          included.map((r) =>
            row([esc(r.id), esc(r.material), r.qty, date(r.date)]),
          ),
        ]) +
        (skipped.length
          ? "<p>Excluded linked orders outside the plan, already added or requiring manual review: " +
            esc(skipped.join(", ")) +
            "</p>"
          : "") +
        btn(
          "Download plan",
          () =>
            download(
              "scheduled-plan.json",
              JSON.stringify(portable, null, 2),
              "application/json",
            ),
          "download",
          "primary",
        ),
    );
  } catch (e) {
    show("Plan unavailable", "<p>" + esc(e.message) + "</p>");
  }
}
// Suppliers or items from a spreadsheet. Nothing is saved until Import is pressed.
function importList(kind) {
  const { title, page, columns } = lists[kind];
  show(
    "Import " + title,
    "<p>1. Download the template and open it in Excel, Google Sheets or similar.<br>2. Replace the example row with your own. Required: " +
      columns
        .filter((c) => c[2] === undefined)
        .map((c) => esc(c[0]))
        .join(", ") +
      ". Leave other columns blank or remove them.<br>3. Save it as CSV UTF-8 and choose it here.</p><p>Records already here are left unchanged" +
      (kind === "items" ? ". Items start with automatic requests off" : "") +
      ".</p>" +
      '<div class="controls">' +
      btn(
        "Download template",
        () => download(title.replace(" ", "-") + ".csv", template(kind)),
        "download",
      ) +
      btn("Choose file", () => $("#list").click(), "upload", "primary") +
      '</div><input hidden id="list" type="file" accept=".csv"><div id="found"></div>',
  );
  $("#list").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const box = $("#found");
    try {
      const csv = await file.text();
      const { add, known, problems, ignored } = readList(kind, csv, db);
      box.innerHTML =
        "<h3>" +
        esc(file.name) +
        "</h3><p>" +
        add.length +
        " to add" +
        (known ? " · " + known + " already here" : "") +
        (ignored.length
          ? "<br>Columns not used: " + esc(ignored.join(", "))
          : "") +
        "</p>" +
        (problems.length
          ? '<p class="danger">Fix ' +
            (problems.length === 1 ? "this row" : "these rows") +
            " in the file, then choose it again. Nothing has been saved.<br>" +
            problems.slice(0, 10).map(esc).join("<br>") +
            (problems.length > 10
              ? "<br>and " + (problems.length - 10) + " more"
              : "") +
            "</p>"
          : add.length
            ? '<div class="controls">' +
              btn(
                "Import " + title,
                async () => {
                  await change({ type: "importList", kind, csv });
                  if (!modal.open) go(page);
                },
                "check",
                "primary",
              ) +
              "</div>"
            : "");
      icons();
    } catch (err) {
      box.innerHTML = '<p class="danger">' + esc(err.message) + "</p>";
    }
    e.target.value = "";
  };
}
// The first steps in a workspace that holds nothing yet.
function firstSteps() {
  if (
    !can("Buyer") ||
    db.suppliers.length ||
    db.inventory.length ||
    db.orders.length ||
    db.requests.length
  )
    return "";
  return (
    '<section class="card start"><h2>Get started</h2><p>This workspace is empty. Set it up in this order, or start with an order right away.</p><div class="controls">' +
    (can() ? btn("Set company and currency", () => go("Settings")) : "") +
    btn("Import suppliers", () => importList("suppliers"), "upload") +
    btn("Import inventory", () => importList("items"), "upload") +
    "</div></section>"
  );
}
function review(list, demo, csv) {
  show(
    "Import buyer actions",
    "<p>" +
      (demo ? "Synthetic training data. " : "") +
      list.length +
      " actions. Matching material, supplier and need week will update existing demand. Linked requests stay unchanged.</p>" +
      btn(
        "Import actions",
        () => {
          change({ type: "csv", csv });
        },
        "download",
        "primary",
      ),
  );
}
function reports() {
  const list = spending(period),
    before = spending(period, 1);
  const spent = sum(list),
    orders = list.length;
  const group = (k) =>
    [...new Set(list.map((o) => o[k]))]
      .map((v) => {
        const entries = list.filter((o) => o[k] === v);
        return [v || "No " + k, entries.length, sum(entries)];
      })
      .sort((a, b) => b[2] - a[2]);
  const head = ["Group", "Orders", "Spend"];
  const average = (l) => (l.length ? sum(l) / l.length : 0);
  const [leader] = group("supplier");
  const card = (k) => {
    const groups = group(k),
      top = groups[0]?.[2] ?? 0;
    return (
      '<section class="card table"><div class="split"><h2>By ' +
      k +
      "</h2>" +
      btn(
        "Export",
        () =>
          csv(
            head,
            groups.map(([v, n, t]) => row([esc(v), n, money(t)])),
          ),
        "download",
      ) +
      "</div>" +
      table([
        ["Group", "Spend", "Share", "Orders", "Average order"],
        groups.map(([v, n, t]) =>
          row([
            esc(v),
            chart.bar(t, top) + money(t),
            chart.share(t, spent),
            n,
            money(t / n),
          ]),
        ),
      ]) +
      "</section>"
    );
  };
  $("main").innerHTML =
    '<div class="heading"><h1>Spend reports</h1><div class="tools">' +
    [7, 30, 90, 365]
      .map((n) =>
        btn(
          n + " days",
          () => {
            period = n;
            reports();
            icons();
          },
          "",
          period === n ? "primary" : "",
        ),
      )
      .join("") +
    "</div></div><p>Orders issued through received · " +
    date(day(1 - period)) +
    " – " +
    date(day()) +
    "</p>" +
    chart.stats([
      ["Committed spend", money(spent), versus(spent, sum(before))],
      ["Orders", orders, versus(orders, before.length)],
      [
        "Average order",
        orders ? money(average(list)) : "—",
        before.length ? money(average(before)) + " the period before" : "",
      ],
      [
        "Largest supplier",
        leader ? chart.share(leader[2], spent) : "—",
        leader?.[0],
      ],
    ]) +
    '<section class="card trend"><div class="split"><h2>Spend trend</h2></div>' +
    spendChart(period) +
    "</section>" +
    ["supplier", "category", "project"].map(card).join("");
}
function policyForm() {
  const opts = 'min="0.01" max="10000000000" step="0.01"';
  const own = "Admins can approve their own";
  form(
    "Approval rules",
    field("Who approves submissions?", "approver", db.policy?.solo ? own : "", [
      "Another person",
      own,
    ]) +
      field(
        "Second approval at or above (" + db.currency + ")",
        "second",
        db.policy?.second ?? "",
        "number",
        opts,
      ) +
      field(
        "Maximum per purchase order (" + db.currency + ")",
        "maximum",
        db.policy?.maximum ?? "",
        "number",
        opts,
      ) +
      '<p class="wide">Let Admins approve their own submissions if you work alone. Leave either amount blank to turn that rule off. The review count is set when a request or order is submitted. Two reviews require two eligible people besides the submitter. The order maximum also applies to pending approvals and orders awaiting issue.</p>',
    "Save rules",
    (v) =>
      change({
        type: "policy",
        data: {
          second: v.second ? Number(v.second) : null,
          maximum: v.maximum ? Number(v.maximum) : null,
          solo: v.approver === own,
        },
      }),
  );
}
// Which apps are open on this PC. Asked for again when Settings is shown.
let running = {},
  asked = 0;
async function askRunning() {
  if (Date.now() - asked < 5000) return;
  asked = Date.now();
  const found = await api("apps").catch(() => null);
  if (!found || JSON.stringify(found.open) === JSON.stringify(running)) return;
  running = found.open;
  const old = $("#otherApps");
  if (old) old.outerHTML = otherApps();
}
// The other apps of this site. Some only read this app's files.
function otherApps() {
  if (!apps) return "";
  askRunning();
  // The sample company has no real apps to ask.
  const told = Object.keys(running).length;
  // Open, or on another computer that can't be asked.
  const known = (app) => app in running && running[app] !== false;
  const state = (a) =>
    a.error
      ? '<span class="danger">' + esc(a.error) + "</span>"
      : !a.reads
        ? a.about
        : a.shared
          ? "Its shared files are read here"
          : "Has shared nothing yet";
  return (
    '<section class="card table" id="otherApps"><div class="split"><h2>Other apps</h2></div>' +
    table([
      ["App", "Shared files", ...(told ? ["On this PC"] : [])],
      // Not every PC has the front door, so it is only listed where it can be opened.
      apps.filter((a) => a.app !== "mainspring" || (a.url && known(a.app))).map((a) =>
        row([
          a.url
            ? '<a class="link" target="_blank" rel="noopener" href="' +
              esc(a.url) +
              '">' +
              esc(a.name) +
              "</a>"
            : esc(a.name),
          state(a),
          ...(told
            ? [running[a.app] == null ? "—" : running[a.app] ? "Open" : "Closed"]
            : []),
        ]),
      ),
    ]) +
    "</section>"
  );
}
function settingsBody() {
  const members = can()
    ? '<section class="card table"><div class="split"><h2>Team members</h2>' +
      btn("Add member", () => member(), "user-plus", "primary") +
      "</div>" +
      table([
        ["Name", "Login", "Role", "Access"],
        users.map((u) =>
          row(
            [
              esc(u.name),
              esc(u.login),
              esc(u.role + (u.supplier ? " · " + u.supplier : "")),
              badge(u.active ? "Active" : "Disabled"),
            ],
            u.id === user.id ? null : () => member(u),
          ),
        ),
      ]) +
      "</section><p>Supplier accounts see released orders for their organization. Staff can read purchasing records. " +
      (db.policy?.solo
        ? "An Admin can approve their own submissions."
        : "A separate Approver or Admin must review each submission.") +
      " Changing access signs that member out.</p>"
    : "";
  return (
    '<section class="card settings"><div class="split"><h2>' +
    esc(db.company) +
    "</h2>" +
    btn("Sign out", logout, "log-out") +
    "</div><p>" +
    esc(user.name) +
    " · " +
    esc(user.role) +
    " · " +
    esc(db.currency) +
    (db.demo ? " · Demo data" : "") +
    '</p><div class="tools">' +
    btn("Change password", password, "key-round") +
    (can() && !tour
      ? btn(
          recovery ? "New recovery code" : "Make a recovery code",
          recoveryForm,
          "life-buoy",
        )
      : "") +
    (can()
      ? btn("Edit workspace", workspace, "settings") +
        btn(
          "Export records",
          () =>
            download("purchasing.json", JSON.stringify(db), "application/json"),
          "download",
        )
      : "") +
    "</div>" +
    (can() && !tour
      ? "<p>" +
        (recovery
          ? "Recovery code made " + moment(recovery)
          : alone()
            ? "You are the only Admin and have no recovery code. If you forget your password, nobody can let you back in."
            : "No recovery code yet. It lets you back in if you forget your password.") +
        "</p>"
      : "") +
    (backup?.error
      ? '<p class="danger">Automatic backup failed: ' +
        esc(backup.error) +
        "</p>"
      : backup
        ? "<p>Last automatic backup " +
          moment(backup.time) +
          "<br><small>" +
          esc(backup.file) +
          "</small></p>"
        : "") +
    sharing() +
    '</section><section class="card table"><div class="split"><h2>Approval rules</h2>' +
    (can() ? btn("Edit rules", policyForm, "sliders-horizontal") : "") +
    '</div><div class="toolbar">' +
    (db.policy?.second
      ? "Two reviewers from " + money(db.policy.second)
      : db.policy?.solo
        ? "Admins can approve their own submissions"
        : "One independent reviewer") +
    " · " +
    (db.policy?.maximum
      ? "Maximum per order " + money(db.policy.maximum)
      : "No order maximum") +
    "</div></section>" +
    otherApps() +
    members
  );
}
function settings() {
  show(
    user.name,
    "<p>" +
      esc(user.login) +
      " · " +
      esc(user.role) +
      '</p><div class="tools">' +
      btn(
        can() ? "Team & settings" : "Settings",
        () => go("Settings"),
        "settings",
      ) +
      btn("Change password", password, "key-round") +
      btn("Sign out", logout, "log-out") +
      "</div>",
  );
}
async function logout() {
  try {
    await api("logout", {});
    location.reload();
  } catch (e) {
    toast(e.message);
  }
}
function member(u) {
  form(
    u ? "Edit " + u.login : "Add member",
    (u ? "" : field("Name", "name") + field("Login", "login")) +
      field(
        "Role",
        "role",
        u?.role || "Viewer",
        u
          ? u.role === "Supplier"
            ? ["Supplier"]
            : roles.filter((r) => r !== "Supplier")
          : roles,
      ) +
      (u?.supplier
        ? "<p>Supplier · " + esc(u.supplier) + "</p>"
        : !u
          ? '<div class="wide" id="supplierBinding" hidden>' +
            field(
              "Supplier organization",
              "supplier",
              "",
              ["", ...db.suppliers.map((s) => s.name)],
              "",
            ) +
            "</div>"
          : "") +
      (u
        ? field("Access", "active", u.active ? "Active" : "Disabled", [
            "Active",
            "Disabled",
          ])
        : "") +
      field(
        u ? "New password · optional" : "Initial password · 12+ characters",
        "password",
        "",
        "password",
        (u ? "" : "required ") + 'autocomplete="new-password" minlength="12"',
      ) +
      '<p class="wide">Requesters submit requests. Buyers manage sourcing, suppliers and orders. Approvers review submissions. Receivers record deliveries and returns. Quality inspects stock and verifies corrective actions. Finance manages invoices. Planners update demand. Viewers have read access. Admins manage the team and all workflows.</p>',
    u ? "Save access" : "Create account",
    (v) =>
      change({
        ...v,
        type: u ? "account" : "invite",
        id: u?.id,
        active: v.active === "Active",
      }),
  );
  if (!u)
    $("dialog [name=role]").onchange = (e) => {
      $("#supplierBinding").hidden = e.target.value !== "Supplier";
      $("dialog [name=supplier]").required = e.target.value === "Supplier";
    };
}
// Only a second Admin or a recovery code helps an Admin who forgets the password.
const alone = () =>
  user.role === "Admin" &&
  !tour &&
  !recovery &&
  users.filter((u) => u.active && u.role === "Admin").length === 1;
function recoveryForm() {
  form(
    "Recovery code",
    '<p class="wide">This code lets you choose a new password if you forget yours.' +
      (recovery
        ? " The new one replaces the code from " + moment(recovery) + "."
        : "") +
      "</p>" +
      field(
        "Your password",
        "current",
        "",
        "password",
        'required autocomplete="current-password"',
      ),
    "Make a code",
    async (v) => {
      try {
        const { code, state } = await api("recovery", v);
        dirty = false;
        accept(state);
        show(
          "Your recovery code",
          '<p class="code">' +
            esc(code) +
            "</p><p>Write it down with your login, <strong>" +
            esc(user.login) +
            "</strong>, and lock it away. Anyone who has both can open Purchasing Manager as you.</p><p>It works once and is not shown again. Don’t keep it on this computer.</p>",
        );
      } catch (e) {
        toast(e.message);
      }
    },
  );
}
function password() {
  form(
    "Change password",
    field("Current password", "current", "", "password") +
      field(
        "New password · 12+ characters",
        "password",
        "",
        "password",
        'required minlength="12" autocomplete="new-password"',
      ),
    "Update password",
    (v) => change({ type: "password", ...v }),
  );
}
function workspace() {
  form(
    "Edit workspace",
    field("Company", "company", db.company) +
      field("Currency · no conversion", "currency", db.currency, [
        "USD",
        "CAD",
        "EUR",
        "GBP",
        "INR",
        "AUD",
        "JPY",
        "MXN",
        "BRL",
        "ZAR",
        "CHF",
        "CNY",
        "AED",
        "NZD",
        "SGD",
      ]),
    "Save settings",
    (data) => change({ type: "settings", data }),
  );
}
start();
