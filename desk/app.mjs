import { calculate, validate, exportActions } from "./planning.mjs";
const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("en-US");
const demo = async () => {
  const r = await fetch("./demo.json");
  if (!r.ok) throw Error("Demo unavailable");
  return validate(await r.json());
};
let plan, result;
const decisions = new Map();
const decisionKey = (a) => JSON.stringify([a.id, a.supplier, a.date]);
function buyerDecision(a) {
  const key = decisionKey(a),
    s = node("select");
  s.setAttribute("aria-label", "Decision for " + a.name + " due " + a.date);
  for (const value of [
    "Open",
    "Expedite",
    "Resequence",
    "Confirm inbound",
    "Plan PO",
    "Accept buffer risk",
  ]) {
    const option = node("option", value);
    option.value = value;
    s.append(option);
  }
  s.value = decisions.get(key) ?? "Open";
  s.disabled = !["Admin", "Buyer", "Planner"].includes(state.user.role);
  s.addEventListener("change", () =>
    commit({ type: "decision", key, value: s.value }),
  );
  return s;
}
function node(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function table(target, heads, rows, label) {
  let wrap = node("div", undefined, "scroll");
  wrap.tabIndex = 0;
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", label);
  const t = node("table"),
    hr = t.createTHead().insertRow();
  for (const h of heads) {
    let th = node("th", h);
    th.scope = "col";
    hr.append(th);
  }
  const body = t.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    row.forEach((v, i) => {
      const td = node(i ? "td" : "th");
      if (!i) td.scope = "row";
      td.append(v instanceof Node ? v : document.createTextNode(String(v)));
      tr.append(td);
    });
  }
  wrap.append(t);
  $(target).replaceChildren(wrap);
}
function render() {
  result =
    state.outlook ||
    calculate(plan, {
      uplift: +$("uplift").value,
      delay: +$("delay").value,
    });
  const { weeks, actions, materials, products } = result;
  const atRisk = materials.filter((m) =>
    m.buckets.some((b) => b.baseline < 0),
  ).length;
  const first =
    weeks.find((_, i) => materials.some((m) => m.buckets[i].baseline < 0)) ??
    "None";
  $("metrics").replaceChildren(
    ...[
      [atRisk, "Materials with projected stockouts"],
      [first, "First projected shortage week"],
      [
        actions.filter((a) => a.pastDue).length,
        "Actions inside supplier lead time",
      ],
    ].map(([v, k]) => {
      const d = node("div", undefined, "metric");
      d.append(node("strong", v), node("span", k));
      return d;
    }),
  );
  if (actions.length)
    table(
      "actions",
      [
        "Material",
        "Need week",
        "Release by",
        "Short",
        "Proposed",
        "Suggested action",
        "Buyer decision",
      ],
      actions.map((a) => {
        const m = node("span", a.name);
        m.append(node("small", a.supplier, "dim"));
        for (const rfq of state.sourcing || [])
          if (
            rfq.materials.includes(a.id) &&
            ["Open", "Closed"].includes(rfq.status)
          )
            m.append(node("small", rfq.id + " · " + rfq.status, "dim"));
        const risk = state.exposure?.find((r) => r.id === a.id);
        if (
          risk &&
          (risk.risk === "High" ||
            risk.active ||
            risk.incidents ||
            risk.outlook?.elevated)
        )
          m.append(
            node(
              "small",
              risk.risk +
                " · " +
                (risk.active
                  ? "Recovery via " + risk.active
                  : risk.ready + " ready alternates") +
                " · " +
                risk.signals.join(" · "),
              "risk",
            ),
          );
        if (risk?.network?.affected.length)
          m.append(node("small", risk.network.advice, "risk"));
        const vendor = state.suppliers?.find((s) => s.name === a.supplier);
        if (vendor && ["High", "Watch"].includes(vendor.risk))
          m.append(
            node(
              "small",
              vendor.risk +
                " risk · " +
                vendor.overdue +
                " overdue" +
                (vendor.blocked ? " · Qualification hold" : "") +
                (vendor.development?.critical
                  ? " · Critical corrective plan"
                  : vendor.development?.overdue
                    ? " · Supplier follow-up overdue"
                    : ""),
              "risk",
            ),
          );
        return [
          m,
          a.date,
          node("span", a.release, a.pastDue ? "risk" : ""),
          number.format(a.short),
          number.format(a.proposed),
          a.action,
          buyerDecision(a),
        ];
      }),
      "Buyer action queue",
    );
  else
    $("actions").replaceChildren(
      node(
        "p",
        "No shortages or safety-stock replenishments in this scenario.",
      ),
    );
  table(
    "outlook",
    ["Material", ...weeks],
    materials.map((m) => [
      m.name,
      ...m.buckets.map((b) => {
        const s = node(
          "span",
          number.format(b.baseline),
          b.baseline < 0 ? "risk" : "",
        );
        s.append(
          node(
            "small",
            "Need " +
              number.format(b.demand) +
              " · Due " +
              number.format(b.receipt) +
              (b.expired ? " · Expires " + number.format(b.expired) : ""),
            "dim",
          ),
        );
        return s;
      }),
    ]),
    "Material outlook by week",
  );
  table(
    "drivers",
    ["Product", ...weeks],
    products.map((p) => [
      p.name,
      ...p.build.map((b, i) => {
        const s = node("span", number.format(b));
        s.append(
          node(
            "small",
            "Forecast " + p.forecast[i] + " · Firm " + p.orders[i],
            "dim",
          ),
        );
        return s;
      }),
    ]),
    "Production demand by week",
  );
}
const base =
  document.querySelector('meta[name="purchasing"]')?.content || location.origin;
let state,
  busy = false;
const transfer = $("transfer") || node("button", "Purchasing Manager");
if (!transfer.parentNode) $("download").before(transfer);
transfer.onclick = () => (location.href = base + "/#Demand");
async function api(path, command) {
  const r = await fetch(base + "/api/desk/" + path, {
    credentials: "include",
    ...(command
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...command,
            uid: state.user.id,
            revision: state.revision,
          }),
        }
      : {}),
  });
  if (r.status === 401) {
    location.replace(base + "/#Demand");
    throw Error("Sign in to Purchasing Manager");
  }
  const result = await r.json();
  if (!r.ok) throw Error(result.error);
  return result;
}
function disruptionDialog(r, plant = false) {
  const dlg = node("dialog"),
    form = node("form"),
    message = node("p");
  dlg.append(form);
  form.append(
    node(
      "h3",
      plant
        ? "Facility outage · " + r.name
        : "Report disruption · " + r.id + " · " + r.primary,
    ),
  );
  for (const [label, name, type] of [
    ["What happened?", "title", "text"],
    plant
      ? ["Lost capacity %", "percent", "number"]
      : ["Severity", "severity", "select"],
    ["Expected recovery", "due", "date"],
  ]) {
    const field = node("label", label + " "),
      input = node(type === "select" ? "select" : "input");
    input.name = name;
    input.required = true;
    if (type === "select")
      for (const level of ["Moderate", "Major", "Critical"])
        input.append(node("option", level));
    else input.type = type;
    if (type === "number") {
      input.min = 1;
      input.max = 100;
      input.value = 100;
    }
    field.append(input);
    form.append(field, node("br"));
  }
  const cancel = node("button", "Cancel"),
    send = node("button", "Report disruption");
  cancel.type = "button";
  cancel.onclick = () => dlg.close();
  form.append(message, cancel, send);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    send.disabled = true;
    try {
      display(
        await api("change", {
          type: plant ? "plantLoss" : "reportDisruption",
          id: r.id,
          data: {
            ...(plant
              ? { reason: form.elements.title.value }
              : { supplier: r.primary }),
            ...Object.fromEntries(new FormData(form)),
          },
        }),
      );
      dlg.close();
    } catch (err) {
      message.textContent = err.message;
    } finally {
      busy = false;
      send.disabled = false;
    }
  };
  dlg.onclose = () => dlg.remove();
  document.body.append(dlg);
  dlg.showModal();
}
function continuityPanel(inventory, data, expanded) {
  const risks = data.exposure || [];
  const panel = node("details"),
    target = node("div");
  panel.id = "continuityPanel";
  panel.open = expanded;
  target.id = "continuityRows";
  panel.append(
    node(
      "summary",
      "Supply continuity · " +
        risks.filter((r) => r.risk === "High").length +
        " high risk",
    ),
    target,
  );
  inventory.append(panel);
  table(
    target.id,
    [
      "Material",
      "Primary",
      "Risk",
      "Drivers",
      "Largest share · 365d",
      "Ready alternates",
      "Incidents",
      "Expected recovery",
      "Active response",
      "Target",
      "Report",
      "Risk feeds",
      "New alerts",
      "Late estimate",
      "Peak shortage · 7d delay",
      "First short week",
      "Weighted extra units",
      "Tiers",
      "Exposed sites",
      "Products",
      "Added deficit",
      "Suggested mitigation",
    ],
    risks.map((r) => {
      const button = node("button", "Report · " + r.id);
      button.disabled =
        !r.primary ||
        !["Admin", "Buyer", "Planner", "Quality"].includes(data.user.role);
      button.onclick = () => disruptionDialog(r);
      return [
        r.id,
        r.primary || "—",
        r.risk,
        r.signals.join(" · ") || "—",
        r.largest ? r.largest + " " + r.share + "%" : "—",
        r.routes
          .filter((a) => !a.reason)
          .map((a) => a.supplier + " · " + a.lead + "d")
          .join(", ") || "—",
        r.incidents,
        r.next || "—",
        r.active || "—",
        r.deadline || "—",
        button,
        !r.outlook?.sites
          ? "Off"
          : r.outlook.degraded
            ? "Check feeds"
            : "Current",
        r.outlook?.alerts ?? 0,
        r.outlook?.rate == null
          ? "—"
          : r.outlook.rate + "% · n=" + r.outlook.sample,
        r.outlook?.shock ?? "—",
        r.outlook?.first || "—",
        r.outlook?.weighted ?? "—",
        r.network?.depth || "—",
        r.network?.affected.join(", ") || "—",
        r.network?.products.join(", ") || "—",
        r.network?.extra ?? "—",
        r.network?.advice || "—",
      ];
    }),
    "Supply continuity",
  );
  if (data.networkSites?.length) {
    const target = node("div");
    target.id = "networkRows";
    panel.append(node("h3", "Facility dependencies"), target);
    table(
      target.id,
      [
        "Facility",
        "Region",
        "Deepest tier",
        "Materials",
        "Capacity loss",
        "Status",
      ],
      data.networkSites.map((s) => {
        const button = node("button", "Outage · " + s.name);
        button.onclick = () => disruptionDialog(s, true);
        return [
          s.name,
          s.region,
          s.tier || "—",
          s.materials.join(", ") || "—",
          s.loss + "%",
          s.incident
            ? "Open outage"
            : ["Admin", "Buyer", "Quality", "Planner"].includes(data.user.role)
              ? button
              : "—",
        ];
      }),
      "Facility dependencies",
    );
  }
}
function displayForecast(data, edit) {
  const t = data.projection;
  let panel = $("forecastPanel");
  if (!t) {
    panel?.remove();
    return;
  }
  if (!panel) {
    panel = node("details", undefined, "card");
    panel.id = "forecastPanel";
    $("metrics").after(panel);
  }
  const products = node("div"),
    materials = node("div");
  products.id = "sensedProducts";
  materials.id = "supplyPreview";
  panel.replaceChildren(
    node(
      "summary",
      "Demand intelligence · " +
        (t.live ? t.live + " live" : "Original plan") +
        (t.pending ? " · " + t.pending + " pending" : ""),
    ),
    node(
      "p",
      "Preview uses completed demand, firm orders and eligible supply. Scenario sliders are excluded. Review and publish in Purchasing Manager.",
    ),
    products,
    node("h3", "Proposed supply plan"),
    materials,
  );
  table(
    products.id,
    ["Product", "Model", "Recent shift", ...t.dates],
    t.products.map((p) => [
      p.id,
      p.reason || p.model,
      p.signal == null ? "—" : p.signal + "%",
      ...p.forecast,
    ]),
    "Sensed demand",
  );
  table(
    materials.id,
    [
      "Material",
      "Safety",
      "Total proposed",
      "First release",
      "First need",
      "Recommendation",
    ],
    t.materials.map((m) => [
      m.id,
      m.safety,
      m.qty,
      m.release || "—",
      m.due || "—",
      m.advice,
    ]),
    "Supply preview",
  );
  const open = node("button", "Open demand intelligence");
  for (const [label, cap] of [
    ["Proposed", t.capacity],
    ["Published", t.publishedCapacity],
  ]) {
    if (!cap) continue;
    const target = node("div");
    target.id = "capacity" + label;
    panel.append(
      node("h3", label + " production capacity"),
      node(
        "p",
        cap.over +
          " min over capacity · " +
          cap.extra +
          " min overtime · " +
          (cap.unmapped.length
            ? "Unrouted: " + cap.unmapped.join(", ")
            : "All products routed"),
      ),
      target,
    );
    table(
      target.id,
      ["Work center · used / available min", ...t.dates],
      cap.resources.map((r) => [
        r.name,
        ...r.weeks.map(
          (w) => w.used + " / " + w.limit + (w.over ? " · Over " + w.over : ""),
        ),
      ]),
      label + " capacity",
    );
    const builds = node("div");
    builds.id = "builds" + label;
    panel.append(builds);
    table(
      builds.id,
      ["Scheduled units", ...t.dates],
      cap.schedule.map((s) => [s.id, ...s.build]),
      label + " production",
    );
  }
  open.onclick = () => (location.href = base + "/#Forecast");
  panel.append(open);
  if (edit) {
    const file = node("input");
    file.type = "file";
    file.accept = ".csv";
    file.hidden = true;
    const upload = node("button", "Import weekly actuals");
    upload.onclick = () => file.click();
    file.onchange = async () => {
      const f = file.files[0];
      if (
        f &&
        confirm(
          "Import completed product weeks? Matching product and week values will be replaced.",
        )
      )
        await commit({ type: "actualDemand", data: { csv: await f.text() } });
    };
    panel.append(
      node(
        "p",
        "CSV columns · Product,Week,Actual. Monday dates, whole units, one row per completed week.",
      ),
      file,
      upload,
    );
    if (
      !t.capacity?.over &&
      (t.capacity || t.publishedCapacity || t.products.some((p) => !p.reason))
    ) {
      const send = node("button", "Submit supply plan");
      send.onclick = () => {
        if (
          confirm(
            "Submit this preview for independent approval? This replaces any pending submission.",
          )
        )
          commit({ type: "submitForecast" });
      };
      panel.append(send);
    }
  }
}
function displayTower(data) {
  let panel = $("towerPanel");
  if (!data.tower) {
    panel?.remove();
    return;
  }
  if (!panel) {
    panel = node("details", undefined, "card");
    panel.id = "towerPanel";
    $("metrics").after(panel);
  }
  const { stats, cases } = data.tower;
  const target = node("div");
  target.id = "towerQueue";
  panel.replaceChildren(
    node(
      "summary",
      "Control tower · " +
        stats.active +
        " active · " +
        stats.critical +
        " critical · " +
        stats.escalated +
        " escalated",
    ),
    node(
      "p",
      stats.late +
        " overdue orders · " +
        stats.short +
        " materials short · " +
        stats.products +
        " products exposed. Live plan only.",
    ),
    target,
  );
  table(
    target.id,
    [
      "Exception",
      "Source",
      "Impact",
      "Response",
      "Owner / team",
      "Due",
      "Status",
    ],
    cases.map((c) => {
      const button = node("button", "Claim " + c.id);
      button.onclick = () => commit({ type: "claimException", id: c.id });
      return [
        c.id + " · " + c.severity,
        c.kind + " · " + c.ref,
        c.detail,
        c.next,
        c.owner?.name || c.team,
        c.due,
        c.status === "New" &&
        ["Admin", "Buyer", "Planner", "Quality"].includes(data.user.role)
          ? button
          : c.status,
      ];
    }),
    "Live exceptions",
  );
}
function displayTwin(inventory, data, expanded) {
  const t = data.twin;
  if (!t) return;
  const panel = node("details"),
    actions = node("div"),
    saved = node("div");
  panel.id = "twinPanel";
  panel.open = expanded;
  actions.id = "twinActions";
  saved.id = "twinSaved";
  panel.append(
    node(
      "summary",
      "Digital twin · resilience " +
        t.stress.score +
        "/100 · with recovery " +
        t.metrics.score +
        "/100",
    ),
    node(
      "p",
      "Demand +" +
        data.scenario.uplift +
        "% · receipts delayed " +
        data.scenario.delay +
        " weeks. Peak deficits summed across materials: " +
        t.stress.peak +
        " → " +
        t.metrics.peak +
        " units. Estimated recovery " +
        data.currency +
        " " +
        (t.spent / 100).toFixed(2) +
        (t.unpriced ? " plus " + t.unpriced + " unpriced units" : "") +
        ".",
    ),
  );
  if (["Admin", "Planner", "Buyer"].includes(data.user.role)) {
    const button = node("button", "Save contingency scenario");
    button.onclick = () => commit({ type: "captureTwin" });
    panel.append(button);
  }
  panel.append(
    node("h3", "Proposed response"),
    actions,
    node("h3", "Shared scenarios"),
    saved,
  );
  inventory.append(panel);
  table(
    actions.id,
    ["Material", "By", "Proposed action"],
    t.tasks.map((x) => [x.sku, x.due, x.action]),
    "Proposed response",
  );
  table(
    saved.id,
    ["Scenario", "Name", "Recovery score", "Status", "Open tasks"],
    t.plans.map((p) => [p.id, p.name, p.score, p.status, p.remaining]),
    "Scenario status",
  );
}
const moved =
  "Production is planned in the separate Production Demand Desk now, so no new plan can be loaded here.";
function display(data) {
  if (state && data.revision < state.revision) return;
  // The plan was removed, so clear every panel built from it.
  if (state?.plan && !data.plan) return location.reload();
  state = data;
  const edit = ["Admin", "Planner"].includes(data.user.role);
  // Set once the separate Production Demand Desk plans for this site.
  for (const id of ["file", "reset"]) $(id).disabled = !edit || data.closed;
  for (const id of ["uplift", "delay"]) $(id).disabled = !edit || !data.plan;
  $("badge").textContent = "LIVE · " + data.user.name + " · " + data.user.role;
  $("uplift").value = data.scenario.uplift;
  $("delay").value = data.scenario.delay;
  displayTower(data);
  displayForecast(data, edit);
  plan = data.plan;
  decisions.clear();
  for (const [k, v] of Object.entries(data.decisions)) decisions.set(k, v);
  if (!plan) {
    $("status").textContent = data.closed
      ? moved
      : "No shared plan. An administrator or planner can load a plan or demo.";
    return;
  }
  $("status").textContent =
    plan.title +
    " · " +
    data.included.length +
    " linked orders" +
    (data.skipped.length ? " · Check " + data.skipped.join(", ") : "") +
    (data.closed ? " · " + moved : "");
  render();
  let inventory = $("inventory");
  if (!inventory) {
    inventory = node("section", undefined, "card");
    inventory.id = "inventory";
    $("metrics").after(inventory);
  }
  const ledger = node("div");
  const wasOpen = $("inventoryBins")?.open || false;
  const qualityOpen = $("qualityPanel")?.open || false;
  const ledgerOpen = $("ledgerPanel")?.open || false;
  const activityOpen = $("supplierActivity")?.open || false;
  const cashOpen = $("cashPanel")?.open || false;
  const fundingOpen = $("fundingPanel")?.open || false;
  const sourcingOpen = $("sourcingPanel")?.open || false;
  const twinOpen = $("twinPanel")?.open || false;
  const continuityOpen = $("continuityPanel")?.open || false;
  const supplierOpen = $("supplierPanel")?.open || false;
  const valueOpen = $("valuePanel")?.open || false;
  const traceOpen = $("tracePanel")?.open || false;
  ledger.id = "balances";
  inventory.replaceChildren(
    node("h2", "Live inventory"),
    node(
      "p",
      "Pending counts leave planning stock unchanged. Replenishment follows the base forecast. Simulated demand and delays only change the action queue.",
    ),
    ledger,
  );
  table(
    "balances",
    [
      "SKU",
      "On hand",
      "Production supply",
      "Available",
      "Held",
      "Expired",
      "Expiring ≤30d",
      "Unidentified",
      "On order",
      "Reorder at",
      "Suggested",
      "Mode",
      "Stock counts",
      "Follow-up",
    ],
    (data.inventory || []).map((x) => [
      x.id,
      x.onHand,
      x.site || "All warehouses",
      x.available,
      x.held + (x.blocked || 0),
      x.expired || 0,
      x.expiring || 0,
      x.pending || 0,
      x.summary.incoming,
      x.point,
      x.summary.qty,
      x.auto ? "Automatic" : "Manual",
      (data.counts || [])
        .filter((a) => a.skus.includes(x.id))
        .map((a) => a.id + " " + a.status)
        .join(", ") || "—",
      x.summary.waiting || x.summary.hold || x.summary.reason,
    ]),
    "Current inventory",
  );
  if (data.budget) {
    const panel = node("details");
    panel.open = fundingOpen;
    panel.id = "fundingPanel";
    const totals = node("div"),
      needs = node("div");
    totals.id = "budgetTotals";
    needs.id = "budgetNeeds";
    const fmt = (n) => (n / 100).toFixed(2);
    panel.append(
      node("summary", "Procurement budget · " + data.currency),
      node(
        "p",
        "Additional production needs after existing reservations. Negative projected balances indicate funding gaps.",
      ),
      totals,
      needs,
    );
    inventory.append(panel);
    table(
      "budgetTotals",
      [
        "Department / center",
        "Period",
        "Ceiling",
        "Reserved",
        "Committed",
        "Paid",
        "Available",
        "Base needs",
        "Scenario needs",
        "Projected balance",
      ],
      data.budget.balances.flatMap((b) =>
        [b, ...b.allocations].map((a) => [
          a.code || b.department,
          b.start + " — " + b.end,
          ...[
            a.limit,
            a.reserved,
            a.committed,
            a.paid,
            a.free,
            a.base,
            a.scenario,
            a.free - a.scenario,
          ].map(fmt),
        ]),
      ),
      "Approved purchasing budgets",
    );
    table(
      "budgetNeeds",
      [
        "Need date",
        "SKU",
        "Center",
        "Budget",
        "Scenario units",
        "Estimated cost",
      ],
      data.budget.forecast
        .filter((e) => e.mode === "scenario")
        .map((e) => [
          e.due,
          e.sku,
          e.center || "Unassigned",
          e.budget || "Unfunded",
          e.qty,
          e.price ? fmt(e.amount) : "Missing price",
        ]),
      "Production spending forecast",
    );
  }
  if (data.cash) {
    const panel = node("details"),
      target = node("div");
    panel.id = "cashPanel";
    panel.open = cashOpen;
    target.id = "cashMonths";
    panel.append(
      node("summary", "Purchasing cash outflows · " + data.currency),
      node(
        "p",
        "Projected totals include reservations, expected invoices and additional production needs. Paid and held invoices are separate.",
      ),
      target,
    );
    inventory.append(panel);
    table(
      "cashMonths",
      [
        "Month",
        "Scheduled",
        "Ready",
        "Estimated",
        "Reserved",
        "On hold",
        "Paid",
        "Base projection",
        "Scenario projection",
      ],
      data.cash.map((m) => {
        const open = m.scheduled + m.ready + m.estimated + m.reserved;
        return [
          m.month,
          ...[
            m.scheduled,
            m.ready,
            m.estimated,
            m.reserved,
            m.held,
            m.paid,
            open + m.base,
            open + m.scenario,
          ].map((n) => (n / 100).toFixed(2)),
        ];
      }),
      "Projected purchasing cash outflows",
    );
  }
  if (data.ledger) {
    const panel = node("details"),
      target = node("div");
    panel.id = "ledgerPanel";
    const t = data.ledger.treasury;
    if (t) {
      const info = node(
        "p",
        "Treasury · " +
          t.accounts +
          " accounts · " +
          t.pending +
          " runs awaiting approval · approved " +
          (t.approved / 100).toFixed(2) +
          " · " +
          t.unmatched +
          " unmatched payments · " +
          t.exceptions +
          " open bank transactions" +
          (t.accounts
            ? " · 30-day headroom " + (t.headroom / 100).toFixed(2)
            : "") +
          " · " +
          (data.ledger.feedStatus || "Manual rates"),
      );
      info.id = "treasurySummary";
      panel.append(info);
    }
    panel.open = ledgerOpen;
    target.id = "ledgerMonths";
    panel.append(
      node(
        "summary",
        "Purchasing ledger · " +
          data.currency +
          " · " +
          (data.ledger.through
            ? "Closed through " + data.ledger.through
            : "Open"),
      ),
      node(
        "p",
        "Posted transactions only. AP change is new liabilities less settlements. Positive FX is a loss. Latest statement exceptions: " +
          (data.ledger.statementExceptions || 0) +
          ". " +
          (data.ledger.pending || [])
            .map((s) => s.name + " pending " + s.count)
            .join(" · ") +
          " " +
          (data.ledger.rates || [])
            .map(
              (r) =>
                r.currency +
                " = " +
                r.rate / 1e6 +
                " " +
                data.currency +
                " (" +
                r.date +
                ")",
            )
            .join(" · "),
      ),
      target,
    );
    $("cashPanel").after(panel);
    table(
      "ledgerMonths",
      [
        "Month",
        "Status",
        "Purchases",
        "Tax",
        "Landed",
        "Paid",
        "AP change",
        "FX variance",
        "Reversals",
      ],
      data.ledger.months.map((m) => [
        m.month,
        m.closed ? "Closed" : "Open",
        ...[m.purchases, m.tax, m.landed, m.paid, m.ap, m.fx || 0].map((n) =>
          (n / 100).toFixed(2),
        ),
        m.reversals || 0,
      ]),
      "Posted purchasing activity",
    );
  }
  const qc = data.quality || [];
  if (qc.length) {
    const quality = node("details");
    quality.id = "qualityPanel";
    quality.open = qualityOpen;
    const rows = node("div");
    rows.id = "qualityRows";
    quality.append(node("summary", "Quality exceptions · " + qc.length), rows);
    inventory.append(quality);
    table(
      "qualityRows",
      [
        "Inspection",
        "SKU",
        "Order",
        "Supplier",
        "Quarantined",
        "Status",
        "Corrective action",
      ],
      qc.map((q) => [
        q.id,
        q.sku,
        q.po,
        q.supplier,
        q.held,
        q.status,
        q.scar || "—",
      ]),
      "Quality exceptions",
    );
  }
  const sourcing = node("details");
  sourcing.id = "sourcingPanel";
  sourcing.open = sourcingOpen;
  const requests = node("div"),
    agreements = node("div");
  requests.id = "rfqRows";
  agreements.id = "agreementRows";
  sourcing.append(
    node("summary", "Sourcing and contracts"),
    requests,
    agreements,
  );
  inventory.append(sourcing);
  table(
    "rfqRows",
    ["RFQ", "Materials", "Closes", "Bids", "Status", "Awarded supplier", "PO"],
    (data.sourcing || []).map((r) => [
      r.id,
      r.materials.join(", "),
      r.deadline,
      r.bids,
      r.status,
      r.supplier || "—",
      r.po || "—",
    ]),
    "Material sourcing",
  );
  table(
    "agreementRows",
    ["Contract", "Supplier", "Expires", "Status", "Remaining " + data.currency],
    (data.contracts || []).map((c) => [
      c.id,
      c.supplier,
      c.due,
      c.status,
      (c.remaining / 100).toFixed(2),
    ]),
    "Supplier agreements",
  );
  displayTwin(inventory, data, twinOpen);
  continuityPanel(inventory, data, continuityOpen);
  const vendors = node("details");
  vendors.id = "supplierPanel";
  vendors.open = supplierOpen;
  const supplierTable = node("div");
  supplierTable.id = "supplierRows";
  vendors.append(
    node("summary", "Supplier performance and risk"),
    supplierTable,
  );
  inventory.append(vendors);
  table(
    "supplierRows",
    [
      "Supplier",
      "Materials",
      "On time",
      "Overdue",
      "Open orders",
      "Risk",
      "Review",
      "Qualification",
      "Next renewal",
      "New commitments",
      "Evaluation / 100",
      "Open audits",
      "Action plans",
      "Goals met",
      "Follow-up overdue",
      "Next due",
    ],
    (data.suppliers || []).map((s) => [
      s.name,
      s.materials.join(", ") || "—",
      s.rate == null ? "—" : s.rate + "%",
      s.overdue,
      s.open.join(", ") || "—",
      s.risk,
      s.reviewDue ? "Due" : "—",
      s.qualification || "—",
      s.renewal || "—",
      s.blocked ? "On hold" : "Allowed",
      s.development?.score ?? "—",
      s.development?.audits ?? 0,
      s.development?.plans ?? 0,
      s.development ? s.development.achieved + "/" + s.development.goals : "—",
      s.development?.overdue ?? 0,
      s.development?.next || "—",
    ]),
    "Supplier delivery performance",
  );
  const values = node("details");
  values.id = "valuePanel";
  values.open = valueOpen;
  const valueTable = node("div");
  valueTable.id = "valueRows";
  values.append(
    node("summary", "Inventory valuation · all warehouses"),
    valueTable,
  );
  inventory.append(values);
  const money = (n) =>
    Number.isFinite(n)
      ? (n / 100).toLocaleString("en-US", {
          style: "currency",
          currency: data.currency,
        })
      : "—";
  table(
    "valueRows",
    [
      "SKU",
      "On hand",
      "Weighted average",
      "FIFO",
      "FIFO less average",
      "Review",
    ],
    data.inventory.map((x) => [
      x.id,
      x.onHand,
      money(x.averageValue),
      money(x.fifoValue),
      money(x.fifoValue - x.averageValue),
      x.costReview || "—",
    ]),
    "All stock including held and expired units",
  );
  const locations = (data.warehouses || []).flatMap((w) =>
    w.bins.map((b) => ({
      path: w.code + "/" + b.code,
      site: w.code,
      available: b.available,
    })),
  );
  const expand = node("details");
  expand.open = wasOpen;
  expand.id = "inventoryBins";
  const target = node("div");
  target.id = "binStock";
  expand.append(node("summary", "Warehouse and bin balances"), target);
  inventory.append(expand);
  const trace = node("details");
  const traceTable = node("div");
  traceTable.id = "lotRows";
  trace.id = "tracePanel";
  trace.open = traceOpen;
  trace.append(node("summary", "Lot and serial availability"), traceTable);
  inventory.append(trace);
  table(
    "lotRows",
    ["SKU", "Trace", "Lot", "Serial", "Expires", "Bin", "Qty", "Status"],
    data.inventory.flatMap((x) =>
      (x.lots || []).flatMap((l) =>
        Object.entries(l.bins)
          .filter(([, n]) => n)
          .map(([path, n]) => {
            const b = locations.find((b) => b.path === path);
            return [
              x.id,
              l.id,
              l.lot || "—",
              l.serial || "—",
              l.expiry || "—",
              path,
              n,
              ["Expired", "On hold"].includes(l.status)
                ? l.status
                : !b?.available
                  ? "Hold bin"
                  : x.site && x.site !== b.site
                    ? "Other warehouse"
                    : l.status,
            ];
          }),
      ),
    ),
    "Traceable production stock",
  );
  table(
    "binStock",
    ["SKU", "Bin", "On hand", "Incoming", "Planning"],
    (data.inventory || []).flatMap((x) =>
      locations
        .filter((b) => x.balances[b.path] != null || x.summary.byBin[b.path])
        .map((b) => [
          x.id,
          b.path,
          x.balances[b.path] || 0,
          x.summary.byBin[b.path] || 0,
          !b.available
            ? "Hold"
            : x.site && x.site !== b.site
              ? "Other warehouse"
              : "Available",
        ]),
    ),
    "Warehouse balances",
  );
  let summary = $("purchases");
  if (!summary) {
    summary = node("section", undefined, "card");
    summary.id = "purchases";
    $("metrics").after(summary);
  }
  summary.replaceChildren(node("h2", "Linked purchase orders"));
  if (data.supplierOrders?.length) {
    const panel = node("details"),
      target = node("div");
    panel.id = "supplierActivity";
    panel.open = activityOpen;
    target.id = "supplierOrders";
    panel.append(
      node(
        "summary",
        "Supplier responses and shipments · " + data.supplierOrders.length,
      ),
      node(
        "p",
        "Confirmed dates and open shipment quantities replace scheduled supply. Receiving controls on-hand inventory.",
      ),
      target,
    );
    summary.append(panel);
    table(
      "supplierOrders",
      [
        "PO",
        "Supplier",
        "Materials",
        "Response",
        "Promised",
        "Open shipments",
        "Invoice",
      ],
      data.supplierOrders.map((o) => [
        o.po,
        o.supplier,
        o.materials.join(", "),
        o.response,
        o.promised || o.due,
        o.shipments
          .map(
            (s) =>
              s.id +
              " · " +
              s.eta +
              " · " +
              s.lines.map((l) => l.sku + " × " + l.qty).join(", "),
          )
          .join(" / ") || "—",
        o.invoice || "—",
      ]),
      "Supplier updates",
    );
  }
  if (data.included.length) {
    const target = node("div");
    target.id = "schedule";
    summary.append(target);
    table(
      "schedule",
      ["Order", "Material", "Due", "Scheduled", "Received", "Planned bin"],
      data.included.map((o) => [
        o.id,
        o.material,
        o.date,
        o.qty,
        o.received,
        o.bin,
      ]),
      "Linked purchase orders",
    );
  } else
    summary.append(
      node("p", "Issued purchase orders linked to this plan will appear here."),
    );
}
async function commit(command) {
  if (busy) return;
  busy = true;
  try {
    display(await api("change", command));
  } catch (e) {
    try {
      display(await api("state"));
    } catch {}
    $("status").textContent = e.message;
  } finally {
    busy = false;
  }
}
async function load(p) {
  if (
    state.plan &&
    !confirm(
      "Replace the shared base plan, retire any published forecast and reset scenario controls? A different title or start date begins a new plan.",
    )
  )
    return;
  await commit({ type: "plan", plan: p });
}
$("reset").onclick = async () => {
  const sample = await demo();
  if (
    !state.plan &&
    !confirm(
      "Load the sample plan? It adds " +
        sample.materials.length +
        " sample materials with opening stock to your live inventory. You can remove the plan and any unused materials later in Purchasing Manager.",
    )
  )
    return;
  await load(sample);
};
for (const id of ["uplift", "delay"])
  $(id).onchange = () =>
    commit({
      type: "scenario",
      uplift: +$("uplift").value,
      delay: +$("delay").value,
    });
$("file").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    if (f.size > 256 * 1024) throw Error("Plan exceeds 256 KiB");
    let parsed;
    try {
      parsed = JSON.parse(await f.text());
    } catch {
      throw Error("This file is not valid JSON. Choose a plan file.");
    }
    await load(validate(parsed));
  } catch (err) {
    $("status").textContent = err.message;
  }
  e.target.value = "";
};
$("download").onclick = () => {
  if (!result) return;
  const url = URL.createObjectURL(
    new Blob(
      [
        exportActions(
          result.actions.map((a) => ({
            ...a,
            decision: decisions.get(decisionKey(a)) ?? "Open",
          })),
        ),
      ],
      { type: "text/csv;charset=utf-8" },
    ),
  );
  const a = node("a");
  a.href = url;
  a.download = "buyer-actions.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
async function poll() {
  if (busy) return;
  try {
    const r = await api("revision");
    if (state && r.uid !== state.user.id) return location.reload();
    if (
      !busy &&
      (!state ||
        r.revision !== state.revision ||
        $("badge").textContent === "RECONNECTING")
    ) {
      const s = await api("state");
      if (!busy) display(s);
    }
  } catch {
    $("badge").textContent = "RECONNECTING";
  }
}
await poll();
setInterval(poll, 1300);
