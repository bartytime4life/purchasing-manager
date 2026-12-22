import {
  lineage,
  day,
  total,
  open,
  committed,
  parseCSV,
  match,
  invoiceStatus,
  payable,
  delivered,
  billed,
  requiredReviews,
  selfReview,
  exceedsLimit,
} from "./model.mjs";
import { shift } from "./desk/planning.mjs";
const $ = (s) => document.querySelector(s),
  modal = $("dialog"),
  key = "purchasing-v1";
let backup = null,
  db = null,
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
const sum = (a) => a.reduce((s, o) => s + total(o), 0);
const icon = (n) => '<i data-lucide="' + n + '"></i>',
  icons = () => lucide.createIcons();
let actions = [],
  page;
function act(fn) {
  return 'data-click="' + (actions.push(fn) - 1) + '"';
}
function btn(label, fn, ic = "", cls = "") {
  if (
    (["New purchase order", "Add supplier", "New contract"].includes(label) &&
      !can("Buyer")) ||
    (["New requisition", "Create requisition"].includes(label) &&
      !can("Buyer", "Requester")) ||
    (label === "Record invoice" && !can("Finance")) ||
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
  if (discard()) modal.close();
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
  ({ user, revision, users, roles, db, backup } = state);
  stale = false;
  document.body.classList.remove("locked");
  render();
}
// The records a command edits, without calculated stock figures.
function edited(command, { db, users }) {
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
    .filter((x) => ids.includes(x.id ?? x.name))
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
      ({ user, revision, users, roles, db, backup } = latest);
      behind = true;
    }
  }
}
const keep = (e) => Object.assign(e, { keep: true });
async function change(command, follow = false) {
  if (busy) return;
  busy = true;
  try {
    const state = await save(command);
    modal.close();
    accept(state);
    toast(state.message);
    if (follow)
      detail(
        [...db.orders, ...db.requests].find(
          (o) => o.id === (state.result || command.order || command.id),
        ),
      );
  } catch (e) {
    if (e.status === 409 && !e.keep) {
      modal.close();
      accept(await api("state"));
    }
    toast(e.message);
  } finally {
    busy = false;
  }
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
    } else if (
      r.backup &&
      !busy &&
      !modal.open &&
      (r.backup.time !== backup?.time || r.backup.error !== backup?.error)
    ) {
      // Backups finish or fail without changing any records.
      backup = r.backup;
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
    icon("layers") +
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
    '</button><div id="error" role="alert"></div></form></section>';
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
async function start() {
  try {
    const status = await api("session");
    if (status.user) accept(await api("state"));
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
  dirty = false;
  if (behind) render();
});
modal.addEventListener("cancel", (e) => {
  if (e.target === modal && !discard()) e.preventDefault();
});
function show(title, body) {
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
  Demand: "layers",
  Requisitions: "clipboard-list",
  Sourcing: "git-compare-arrows",
  "Purchase orders": "shopping-cart",
  Approvals: "circle-check-big",
  Suppliers: "building-2",
  Contracts: "file-signature",
  Receiving: "package-check",
  Inventory: "boxes",
  Traceability: "scan-barcode",
  Counts: "clipboard-list",
  Warehouses: "warehouse",
  Invoices: "receipt-text",
  Reports: "chart-column",
  Activity: "history",
  Settings: "settings",
};
const labels = {
  Demand: "Demand Desk",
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
const pending = () => [
  ...db.requests.filter((o) => o.status === "Requested"),
  ...db.orders.filter((o) => o.status === "Pending approval"),
];
const late = (o) => open(o) && o.due < day();
const expiring = (o) => o.due <= day(30);
const held = (i) => invoiceStatus(db, i) === "On hold";
function alerts() {
  return [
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
    [
      "file-warning",
      "Invoice discrepancies",
      db.invoices.filter(held).length,
      "Invoices",
      "On hold",
      "purple",
    ],
    [
      "calendar-clock",
      "Contracts expiring",
      db.contracts.filter(expiring).length,
      "Contracts",
      "Due within 30 days",
      "blue",
    ],
  ];
}
function attention() {
  return alerts()
    .map(
      ([ic, s, n, p, f, c]) =>
        '<button class="alert" ' +
        act(() => go(p, f)) +
        '><span class="tile ' +
        c +
        '">' +
        icon(ic) +
        "</span>" +
        s +
        '<b class="' +
        c +
        '">' +
        n +
        "</b>" +
        icon("chevron-right") +
        "</button>",
    )
    .join("");
}
function render() {
  if (!user) return;
  behind = false;
  actions = [];
  let p = decodeURIComponent(location.hash.slice(1));
  page = Object.hasOwn(nav, p) ? p : "Overview";
  const title = labels[page] || page;
  document.title = title + " · Purchasing Manager";
  $("aside").innerHTML =
    `<div class="brand"><svg width="36" height="39" viewBox="0 0 36 39"><path fill="#36d6bc" d="M1 10 18 1l17 9-17 9z"/><path fill="#14ad9d" d="M1 14l17 9 17-9v6l-17 9-17-9z"/><path fill="#83f1d6" d="M1 24l17 9 17-9v5l-17 9-17-9z"/></svg><strong>Purchasing<small>MANAGER</small></strong></div><nav>` +
    Object.entries(nav)
      .map(
        ([k, ic]) =>
          (({
            Overview: "<h6>Workspace</h6>",
            Requisitions: "<h6>Procurement</h6>",
            Receiving: "<h6>Operations</h6>",
            Reports: "<h6>Insights</h6>",
            Settings: '</nav><div class="foot">',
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
    (db.demo ? "Demo workspace" : esc(user.role)) +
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
    '<button class="search" ' +
    act(search) +
    ">" +
    icon("search") +
    '<span>Search anything...</span><kbd>Ctrl K</kbd></button><div class="bell">' +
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
    $("main").innerHTML = "<h1>Settings</h1>" + settingsBody();
  else if (page === "Overview") dashboard();
  else if (page === "Reports") reports();
  else listing();
  icons();
}
function curve(vals, w, h, max) {
  let prev = 0;
  return vals
    .map((v, i) => {
      const x = (w * i) / (vals.length - 1),
        y = h - (h * v) / max,
        mid = x - w / (vals.length - 1) / 2;
      const d = i
        ? " C" + mid + " " + prev + " " + mid + " " + y + " " + x + " " + y
        : "M0 " + y;
      prev = y;
      return d;
    })
    .join("");
}
function series(vals, c, id, w, h, max, prev) {
  const d = curve(vals, w, h, max);
  return `<svg class="series" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${c}" stop-opacity=".2"/><stop offset="1" stop-color="${c}" stop-opacity=".01"/></linearGradient></defs><path d="${d} L${w} ${h} H0Z" fill="url(#${id})"/>${prev ? '<path d="' + curve(prev, w, h, max) + '" fill="none" stroke="#a3b2c6" stroke-dasharray="5 5" stroke-width="2"/>' : ""}<path d="${d}" fill="none" stroke="${c}" stroke-width="${prev ? 2.8 : 2}" stroke-linecap="round"/></svg>`;
}
function dashboard() {
  const orders = db.orders.filter(committed);
  const buckets = Array.from({ length: period * 2 }, (_, i) =>
    orders.filter((o) => o.date === day(i - period * 2 + 1)),
  );
  const curr = buckets.slice(period).flat(),
    past = buckets.slice(0, period).flat();
  const group = period >= 90 ? 5 : period === 30 ? 2 : 1;
  function amounts(start) {
    return Array.from({ length: period / group }, (_, i) =>
      sum(buckets.slice(start + i * group, start + (i + 1) * group).flat()),
    );
  }
  const vals = amounts(period),
    prev = amounts(0),
    raw = Math.max(1, ...vals, ...prev);
  const unit = 10 ** Math.floor(Math.log10(raw / 4)),
    max = Math.ceil(raw / 4 / unit) * unit * 4;
  const change =
    past.length && sum(past) ? (sum(curr) / sum(past) - 1) * 100 : null;
  const metrics = [
    [
      "wallet",
      "Total spend",
      money(sum(curr), 0),
      "teal",
      change === null
        ? "No previous spend"
        : (change >= 0 ? "↗ +" : "↘ ") +
          change.toFixed(1) +
          "% vs prior period",
      "Reports",
      "",
    ],
    [
      "shopping-cart",
      "Open orders",
      db.orders.filter(open).length,
      "blue",
      db.orders.filter((o) => open(o) && o.due >= day() && o.due <= day(7))
        .length + " due in 7 days",
      "Purchase orders",
      "Open",
    ],
    [
      "clipboard-check",
      "Pending approvals",
      pendingTotal(),
      "orange",
      money(sum(pending()), 0) + " awaiting review",
      "Approvals",
      "",
    ],
    [
      "truck",
      "Overdue deliveries",
      db.orders.filter(late).length,
      "red",
      db.orders.filter(late).length ? "Requires follow-up" : "All on schedule",
      "Receiving",
      "Overdue",
    ],
  ];
  $("main").innerHTML =
    `<div class="heading"><h1>Purchasing overview</h1><div class="tools"><label class="picker">${icon("calendar-days")}<select id="period">${[7, 30, 90, 365].map((n) => '<option value="' + n + '" ' + (period === n ? "selected" : "") + ">Last " + n + " days</option>").join("")}</select>${icon("chevron-down")}</label>${btn("New purchase order", () => editor("PO"), "plus", "primary")}</div></div>
 <div class="metrics">${metrics.map(([ic, label, n, c, note, p, f]) => `<button class="card metric" ${act(() => go(p, f))}><div><span class="tile ${c}">${icon(ic)}</span>${label}</div><strong>${n}</strong><small>${esc(note)}</small></button>`).join("")}</div>
 <div class="charts"><section class="card"><div class="split"><h2>Spend trend</h2>${btn("View report", () => go("Reports"), "arrow-up-right", "link")}</div><div class="legend"><span>Current period</span><span>Previous period</span></div>
 <div class="plot">${Array.from({ length: 5 }, (_, i) => '<div class="gridline" style="top:' + 25 * i + '%"><small>' + new Intl.NumberFormat("en-US", { notation: "compact", currency: db.currency, style: "currency", maximumFractionDigits: 2 }).format((max * (4 - i)) / 4) + "</small></div>").join("")}
 ${series(vals, "#079987", "area", 600, 165, max, prev)}
 <div class="axis">${Array.from({ length: 6 }, (_, i) => "<small>" + date(day(1 - period + Math.round((i * (period - 1)) / 5))).split(",")[0] + "</small>").join("")}</div>
 <div id="tip"></div></div></section>
 <section class="card attention"><h2>Needs attention</h2>${attention()}</section></div>
 <section class="card table"><div class="split"><h2>Recent purchase orders</h2>${btn("View all", () => go("Purchase orders"), "arrow-right", "link")}</div>${table(orderRows(db.orders.slice(0, 6)))}</section>`;
  $("#period").onchange = (e) => {
    period = +e.target.value;
    render();
  };
  $(".plot").onmousemove = (e) => {
    const i = Math.max(
      0,
      Math.min(
        vals.length - 1,
        Math.round(
          ((e.clientX - e.currentTarget.getBoundingClientRect().left) /
            e.currentTarget.clientWidth) *
            (vals.length - 1),
        ),
      ),
    );
    $("#tip").style.left = Math.min(65, (i * 100) / (vals.length - 1)) + "%";
    $("#tip").textContent =
      date(day(1 - period + i * group)).split(",")[0] +
      (group > 1
        ? " – " + date(day(-period + (i + 1) * group)).split(",")[0]
        : "") +
      " · " +
      money(vals[i], 0) +
      " / " +
      money(prev[i], 0);
  };
}
function badge(s) {
  const c = [
    "Received",
    "Paid",
    "Matched",
    "Active",
    "Approved",
    "Converted",
  ].includes(s)
    ? "green"
    : ["In transit", "Sourcing"].includes(s)
      ? "blue"
      : ["Issued", "Requested"].includes(s)
        ? "purple"
        : ["Overdue", "On hold", "Expired", "Rejected", "Revised"].includes(s)
          ? "red"
          : ["Draft", "Cancelled", "Withdrawn"].includes(s)
            ? "gray"
            : "orange";
  return '<span class="badge ' + c + '">' + esc(s) + "</span>";
}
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
    '<div class="scroll"><table><thead><tr>' +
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
  [l.id, l.lot, l.serial, l.expiry].filter(Boolean).join(" · ");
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
        esc(new Date(m.time).toLocaleString()),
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
      (can("Receiver") && bins.length
        ? btn(
            "Record movement",
            () => movement(x, bins[0][0], l.id),
            "clipboard-list",
          )
        : "") +
      (can("Receiver") && bins.length && binList().length > 1
        ? btn(
            "Transfer",
            () => transferForm(x, bins[0][0], l.id),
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
  const sources = binList().filter((b) => x.balances[b.path] > 0);
  const source = from || sources[0]?.path;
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
            () => stockDetail(x, b.path),
          ),
        ),
      ]) +
      (can("Receiver") && db.inventory.length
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
      "Stock value",
      money(items.reduce((sum, x) => sum + x.price * x.onHand, 0)),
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
    "</div><p>Choose an item to record a movement or set replenishment rules. Suggestions use the base production plan. Stock value uses the current unit cost.</p>"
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
      '<p class="wide">Automatic mode submits a requisition for approval when stock reaches the reorder point or the base forecast predicts a shortage. Existing requests and orders block repeats.</p>',
    "Save item",
    (v) => {
      const data = {
        ...v,
        site: v.site === "All warehouses" ? "" : v.site,
        auto: v.mode === "Automatic",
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
        esc(new Date(m.time).toLocaleString()),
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
      "</div><p>On hand " +
      x.onHand +
      " " +
      esc(x.unit) +
      "<br>Available for production " +
      x.available +
      " · " +
      esc(x.site || "All warehouses") +
      " · Elsewhere " +
      x.elsewhere +
      " · On hold " +
      (x.held + x.blocked) +
      (tracked(x)
        ? " · Expired " +
          x.expired +
          " · Unidentified " +
          x.pending +
          "<br>" +
          esc(x.tracking) +
          " · " +
          esc(x.rotation)
        : "") +
      " · On order " +
      s.incoming +
      " · Other scheduled receipts " +
      s.external +
      "<br>Inventory position " +
      s.position +
      " · Reorder at " +
      x.point +
      " · Target " +
      x.target +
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
      (can("Buyer", "Planner")
        ? btn("Edit rules", () => stockForm(x), "settings") +
          (unused(x) ? btn("Remove item", () => removeForm(x)) : "")
        : "") +
      (can("Receiver")
        ? btn("Record movement", () => movement(x, path), "clipboard-list") +
          (x.onHand && binList().length > 1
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
      "</div><h3>Bin balances</h3>" +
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
            esc(l.expiry || "—"),
            Object.values(l.bins).reduce((s, n) => s + n, 0),
            badge(l.status),
            esc(
              [l.source.supplier, l.source.po, l.source.receipt]
                .filter(Boolean)
                .join(" · ") || l.source.kind,
            ),
            esc([...new Set(jobs.get(l.id))].join(", ")),
          ],
          () => traceDetail(x, l),
          l.status,
          [x.name, l.barcode, x.barcode, ...Object.keys(l.bins)].join(" "),
        ),
      ),
  ];
}
const counts = () => db.counts || [];
const pendingCounts = () =>
  counts().filter((a) => a.status === "Pending approval");
const pendingTotal = () => pending().length + pendingCounts().length;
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
          date(a.owner.time.slice(0, 10)),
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
          '</p><div class="count-summary"><strong>Shortage ' +
          countMoney(
            a,
            variance(a, (l) => l.delta < 0),
          ) +
          "</strong><strong>Overage " +
          countMoney(
            a,
            variance(a, (l) => l.delta > 0),
          ) +
          "</strong><strong>Net " +
          countMoney(a, variance(a)) +
          "</strong></div>"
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
function records(p) {
  switch (p) {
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
              x.onHand + " " + esc(x.unit),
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
      return reqRows(
        db.requests.filter((o) => ["Approved", "Sourcing"].includes(o.status)),
      );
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
    case "Suppliers":
      return [
        ["Supplier", "Category", "Contact", "Terms", "Committed spend"],
        db.suppliers.map((s) =>
          row(
            [
              supplier(s.name),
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
        ["Contract", "Supplier", "Agreement", "Value", "Expires", "Status"],
        db.contracts.map((c) => {
          let s =
            c.due < day() ? "Expired" : expiring(c) ? "Expiring" : "Active";
          return row(
            [
              esc(c.id),
              supplier(c.supplier),
              esc(c.name),
              money(c.value),
              date(c.due),
              badge(s),
            ],
            () => contractForm(c),
            s,
            expiring(c) ? "Due within 30 days" : "",
          );
        }),
      ];
    case "Invoices":
      return [
        ["Invoice", "Supplier", "Order", "Amount", "Due", "Status"],
        db.invoices.map((i) => {
          const s = invoiceStatus(db, i);
          return row(
            [
              esc(i.id),
              supplier(i.supplier),
              esc(i.po),
              money(payable(i)),
              date(i.due),
              badge(s),
            ],
            () => invoiceForm(i),
            s,
          );
        }),
      ];
    case "Activity":
      return [
        ["Event", "Buyer", "Recorded"],
        db.history.map((a) => row([esc(a.event), esc(a.by), esc(a.time)])),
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
    Invoices: ["Record invoice", () => invoiceForm()],
    Demand: ["Open Demand Desk", () => (location.href = "/desk/")],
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
    (["Inventory", "Traceability", "Receiving"].includes(page)
      ? btn("Scan barcode", () => scanner(), "scan-barcode", "primary")
      : "") +
    (page === "Warehouses" && can("Planner")
      ? btn("Add bin", () => locationForm(true), "plus")
      : "") +
    (page === "Inventory"
      ? btn("View warehouses", () => go("Warehouses"), "warehouse")
      : "") +
    (page === "Demand"
      ? (db.plan
          ? btn("Export plan", exportPlan, "download") +
            (can("Planner") ? btn("Remove plan", removePlan) : "")
          : "") +
        btn("Import CSV", () => $("#file").click(), "upload") +
        '<input hidden id="file" type="file" accept=".csv">'
      : "") +
    (action
      ? btn(...action, page === "Demand" ? "arrow-up-right" : "plus", "primary")
      : "") +
    "</div></div>" +
    (page === "Counts" ? countOverview() : "") +
    (page === "Inventory" ? stockOverview() : "") +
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
          : "Open Demand Desk to load a shared plan.") +
        "<br>Demand updates automatically. Select a material to review it or create a requisition.</p>"
      : "") +
    '<section class="card table"><div class="toolbar"><input id="q" placeholder="Search ' +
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
  function refresh() {
    actions.length = offset;
    $("#rows").innerHTML = table([head, filtered()]);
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
  ].flatMap((p) => records(p)[1].map((r) => ({ ...r, p })));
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
  update();
}
document.addEventListener("keydown", (e) => {
  if (user && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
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
function form(title, body, label, submit, other = "") {
  show(
    title,
    '<form><div class="fields">' +
      body +
      '</div><div class="controls"><button class="primary" type="submit">' +
      label +
      "</button></div></form>" +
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
    submit(values, e.target);
  };
}
function editor(kind, source = {}, edit = false) {
  const po = kind === "PO",
    lines = source.lines || [{ qty: 1, unit: "ea" }];
  const line = (l) =>
    '<div class="line">' +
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
    amount("Unit cost", "price", l.price) +
    '<button type="button" class="bare remove" aria-label="Remove line">' +
    icon("x") +
    "</button></div>";
  form(
    (edit ? "Edit " : "New ") + (po ? "purchase order" : "requisition"),
    supplierInput(source.supplier, po) +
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
      field("Cost center / project", "project", source.project, "text", "") +
      field("Notes / terms", "notes", source.notes, "text", "") +
      '<div class="wide" id="lines">' +
      lines.map(line).join("") +
      '</div><div class="wide split"><button type="button" id="add">+ Add line</button><strong id="total"></strong></div>',
    po ? "Save draft" : "Submit request",
    (v, f) => {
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
          bin: div.querySelector("[name=destination]")?.value,
        };
      });
      const o = {
        date: edit ? source.date : day(),
        status: po ? "Draft" : "Requested",
        supplier: v.supplier,
        category: v.category,
        due: v.due,
        requester: v.requester,
        project: v.project,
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
          demand: source.demand ? keyOf(source.demand) : null,
          data: o,
        },
        true,
      );
    },
  );
  function update() {
    $("#total").textContent = money(
      [...modal.querySelectorAll(".line")].reduce(
        (s, r) =>
          s +
          Number(r.querySelector("[name=qty]").value) *
            Number(r.querySelector("[name=price]").value),
        0,
      ),
    );
  }
  $("#add").onclick = () => {
    $("#lines").insertAdjacentHTML("beforeend", line({ qty: 1, unit: "ea" }));
    dirty = true;
    icons();
    update();
  };
  $("#lines").onclick = (e) => {
    if (e.target.closest(".remove") && $("#lines").children.length > 1) {
      e.target.closest(".line").remove();
      dirty = true;
      update();
    }
  };
  $("#lines").onchange = (e) => {
    if (e.target.name !== "sku") return;
    const x = db.inventory.find((a) => a.id === e.target.value);
    const r = e.target.closest(".line");
    r.querySelector(".destination").hidden = !x;
    if (!x) return;
    r.querySelector("[name=destination]").value = x.defaultBin;
    for (const [name, value] of Object.entries({
      item: x.name,
      unit: x.unit,
      price: x.price,
    }))
      r.querySelector("[name=" + name + "]").value = value;
    if (!$("dialog [name=supplier]").value)
      $("dialog [name=supplier]").value = x.supplier;
    update();
  };
  $("dialog form").oninput = update;
  update();
}
function detail(o) {
  const po = o.id.startsWith("PO-"),
    s = o.status;
  const blocked =
    po &&
    ["Draft", "Pending approval", "Approved"].includes(s) &&
    exceedsLimit(db, o);
  const reviews = o.reviews || [];
  const transition = (label, status, primary = false) =>
    btn(
      label,
      () => {
        change({ type: "transition", id: o.id, status }, true);
      },
      "",
      primary ? "primary" : "",
    );
  let tools = "";
  if (
    ["Draft", "Rejected"].includes(s) &&
    (can("Buyer") || (!po && can("Requester") && o.author === user.id))
  )
    tools +=
      btn("Edit", () => editor(po ? "PO" : "PR", o, true), "pencil") +
      (po && s === "Draft" && !blocked
        ? transition("Submit for approval", "Pending approval", true)
        : "");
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
      (blocked ? "" : transition("Approve", "Approved", true));
  if (!po && can("Buyer") && ["Approved", "Sourcing"].includes(s))
    tools +=
      btn("RFQ", () => exportRFQ(o), "download") +
      btn("Record quote", () => quote(o), "plus") +
      btn(
        "Create purchase order",
        () => editor("PO", { ...o, requester: db.company }),
        "shopping-cart",
        "primary",
      );
  if (po && !blocked && can("Buyer") && s === "Approved")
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
  if (po && committed(o)) {
    for (const i of db.invoices.filter((i) => i.po === o.id))
      tools += btn(i.id, () => invoiceForm(i), "receipt-text");
    if (can("Finance"))
      tools += btn("Invoice", () => invoiceForm(null, o), "receipt-text");
  }
  if (o.link)
    tools += btn(o.link, () => detail(db.orders.find((x) => x.id === o.link)));
  if (
    po &&
    can("Buyer") &&
    ["Draft", "Approved", "Pending approval", "Issued", "In transit"].includes(
      s,
    ) &&
    !db.invoices.some((i) => i.po === o.id)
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
      "</h3>" +
      badge(s) +
      "</div><p>" +
      esc(db.company) +
      " · " +
      esc(o.category) +
      " · " +
      date(o.date) +
      "<br>Due " +
      date(o.due) +
      " · " +
      esc(o.requester) +
      " " +
      esc(o.project) +
      "<br>" +
      esc(o.notes) +
      "</p>" +
      table([
        ["Item", "Qty", "Unit", "Cost", "Received", "Total"],
        o.lines.map((l) =>
          row([
            esc((l.sku ? l.sku + " · " : "") + l.item) +
              (l.bin ? "<br><small>" + esc(l.bin) + "</small>" : ""),
            esc(l.qty) +
              (l.ordered ? "<br><small>of " + esc(l.ordered) + "</small>" : ""),
            esc(l.unit),
            money(l.price),
            esc(l.received),
            money(l.price * l.qty),
          ]),
        ),
      ]) +
      "<h3>Total " +
      money(total(o)) +
      "</h3>" +
      (o.quotes?.length
        ? "<h3>Supplier quotes</h3>" +
          table([
            ["Supplier", "Lead days", "Total", "Award"],
            o.quotes.map((q) =>
              row(
                [esc(q.supplier), esc(q.lead), money(total(q)), "Select"],
                o.link || !can("Buyer")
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
            esc(new Date(r.time).toLocaleString()) +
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
          esc(new Date(o.closedShort.time).toLocaleString()) +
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
function undoReceipt(r) {
  form(
    "Undo " + r.id,
    '<p class="wide">' +
      esc(r.items) +
      '</p><p class="wide">Use this for a delivery recorded by mistake. The units leave stock and the order goes back to waiting for them. Undoing is refused if the stock was used or a paid invoice covers it.</p>' +
      field("Reason", "reason", "", "text", 'required maxlength="250"'),
    "Undo receipt",
    (data) =>
      change({ type: "undoReceipt", id: r.id, order: r.po, data }, true),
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
function receive(o) {
  form(
    "Receive against " + o.id,
    o.lines
      .map((l, i) => {
        const remain = +(l.qty - l.received).toFixed(3);
        const x = db.inventory.find((x) => x.id === l.sku);
        return (
          field(
            esc(l.item) + " (" + esc(l.unit) + ")",
            "q" + i,
            remain,
            "number",
            'required step="' +
              (l.sku ? "1" : "0.001") +
              '" min="0" max="' +
              remain +
              '"',
          ) +
          (l.sku ? chooseBin("Receive into", "bin" + i, l.bin) : "") +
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
      change({ type: "receive", id: o.id, data: v }, true);
    },
  );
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
}
function contractForm(c) {
  if (!can("Buyer"))
    return show(
      c.name,
      "<p>" +
        [c.supplier, c.due, money(c.value), c.notes].map(esc).join("<br>") +
        "</p>",
    );
  form(
    c ? c.id : "New contract",
    supplierInput(c?.supplier) +
      field("Agreement", "name", c?.name) +
      amount("Contract value", "value", c?.value) +
      field("Expiry", "due", c?.due, "date") +
      field("Terms / reference", "notes", c?.notes, "text", ""),
    "Save contract",
    (v) => {
      change({ type: "contract", id: c?.id, data: v });
    },
  );
}
function invoiceForm(i, order) {
  // Fully invoiced orders come last. They can still take extra charges.
  const covered = (o) => billed(db, o) >= total(o);
  const eligible = db.orders
    .filter(committed)
    .sort((a, b) => covered(a) - covered(b));
  const o = i ? db.orders.find((o) => o.id === i.po) : order || eligible[0];
  if (!o) return toast("There are no issued orders left to invoice.");
  const info = (o) =>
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
  const suggest = (o) => {
    const rest = (n) => Math.round((n - billed(db, o)) * 100) / 100;
    return rest(delivered(o)) > 0
      ? rest(delivered(o))
      : Math.max(0, rest(total(o)));
  };
  const charges = () =>
    money(payable(i)) +
    (i.extras
      ? "<p>Items " +
        money(i.amount) +
        " · Shipping, tax and other charges " +
        money(i.extras) +
        "</p>"
      : "");
  if (!can("Finance")) return show(i.id, info(o) + charges());
  if (i?.status === "Paid")
    return show(i.id, info(o) + badge("Paid") + " " + charges());
  form(
    i ? "Invoice · " + i.id : "Record invoice",
    field(
      "Purchase order",
      "po",
      o.id,
      i ? [o.id] : eligible.map((o) => o.id),
    ) +
      field("Invoice number", "id", i?.id) +
      amount("Items amount", "amount", i?.amount ?? suggest(o)) +
      amount("Shipping, tax and other charges", "extras", i?.extras ?? 0) +
      field("Payment due", "due", i?.due || day(30), "date") +
      '<div class="wide" id="info">' +
      info(o) +
      "</div>",
    "Save invoice",
    (v) => {
      change({ type: "invoice", id: i?.id, data: v });
    },
    i && match(db, i)
      ? btn(
          "Mark paid",
          () => {
            change({ type: "pay", id: i.id });
          },
          "check",
        )
      : "",
  );
  $("dialog [name=po]").onchange = (e) => {
    const next = eligible.find((o) => o.id === e.target.value);
    $("#info").innerHTML = info(next);
    $("dialog [name=amount]").value = suggest(next);
  };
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
    db.company,
    "Buyer: " + db.buyer,
    "Required by: " + o.due,
    "",
    "Item / Service | Quantity | Unit | Unit price (" + db.currency + ")",
    ...o.lines.map((l) => [l.item, l.qty, l.unit, "________"].join(" | ")),
    "",
    "Please provide delivery lead time, freight, taxes, payment terms and quote validity.",
  ];
  download("RFQ-" + o.id + ".txt", text.join("\r\n"), "text/plain");
}
function exportPlan() {
  try {
    const { plan, included, skipped } = db.sync;
    show(
      "Scheduled receipts",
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
              JSON.stringify(plan, null, 2),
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
  const list = db.orders.filter(
    (o) => committed(o) && o.date >= day(1 - period) && o.date <= day(),
  );
  const group = (k) =>
    [...new Set(list.map((o) => o[k]))]
      .map((v) => {
        const entries = list.filter((o) => o[k] === v);
        return [v, entries.length, sum(entries)];
      })
      .sort((a, b) => b[2] - a[2]);
  const head = ["Group", "Orders", "Spend"],
    rows = (k) => group(k).map(([v, n, t]) => row([esc(v), n, money(t)]));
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
    "</div></div><p>Issued through received · " +
    date(day(1 - period)) +
    " – " +
    date(day()) +
    "</p><h2>" +
    money(sum(list)) +
    " committed</h2>" +
    ["supplier", "category", "project"]
      .map(
        (k) =>
          '<section class="card table"><div class="split"><h2>By ' +
          k +
          "</h2>" +
          btn("Export", () => csv(head, rows(k)), "download") +
          "</div>" +
          table([head, rows(k)]) +
          "</section>",
      )
      .join("");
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
              esc(u.role),
              badge(u.active ? "Active" : "Disabled"),
            ],
            u.id === user.id ? null : () => member(u),
          ),
        ),
      ]) +
      "</section><p>All members can read purchasing records. " +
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
    (backup?.error
      ? '<p class="danger">Automatic backup failed: ' +
        esc(backup.error) +
        "</p>"
      : backup
        ? "<p>Last automatic backup " +
          esc(new Date(backup.time).toLocaleString()) +
          "<br><small>" +
          esc(backup.file) +
          "</small></p>"
        : "") +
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
      field("Role", "role", u?.role || "Viewer", roles) +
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
      '<p class="wide">Requesters submit requests. Buyers manage sourcing, suppliers and orders. Approvers review submissions. Receivers record deliveries. Finance manages invoices. Planners update demand. Viewers have read access. Admins manage the team and all workflows.</p>',
    u ? "Save access" : "Create account",
    (v) =>
      change({
        ...v,
        type: u ? "account" : "invite",
        id: u?.id,
        active: v.active === "Active",
      }),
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
