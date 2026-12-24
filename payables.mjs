import {
  day,
  rateAt,
  convertCents,
  vendorBase,
  committed,
  payable,
  invoiceIssues,
  discountCents,
} from "./model.mjs";
import { invoiceTax, openPeriod, postPayment } from "./ledger.mjs";
import { shift } from "./desk/planning.mjs";
import { cents } from "./costing.mjs";

function check(ok, message) {
  if (!ok) throw Object.assign(Error(message), { status: 400 });
}
function date(s) {
  check(
    typeof s === "string" && /^20\d\d-\d\d-\d\d$/.test(s) && shift(s, 0) === s,
    "Check the payment dates.",
  );
  return s;
}
function label(s) {
  check(
    typeof s === "string" && s.trim() && s.length <= 120,
    "Enter a reference of up to 120 characters.",
  );
  return s.trim();
}
const stamp = (user) => ({
  by: user.name,
  uid: user.id,
  time: new Date().toISOString(),
});
const suggested = (i, today) =>
  discountCents(i, today) ? i.discountBy : i.due < today ? today : i.due;
function ready(db, i) {
  check(i?.status === "Unpaid", "Select an unpaid invoice.");
  const issues = invoiceIssues(db, i);
  check(!issues.length, "Payment on hold · " + issues.join(" · "));
}
function schedule(db, user, i, when) {
  ready(db, i);
  check(date(when) >= day(), "Select today or a later payment date.");
  i.scheduled = when;
  (i.history ??= []).unshift({
    ...stamp(user),
    event: "Scheduled",
    reference: when,
  });
}
export function payableAction(db, user, c, runId) {
  const v = c.data || {},
    i = db.invoices.find((a) => a.id === c.id),
    today = day();
  check(
    !i?.run || i.run === runId,
    "Cancel or complete the payment run first.",
  );
  if (c.type === "invoice") {
    const o = db.orders.find((o) => o.id === v.po),
      id = label(v.id);
    check(
      o && committed(o) && (!c.id || (i?.po === o.id && i.status !== "Paid")),
      "Choose a committed PO and an unpaid invoice.",
    );
    check(
      !db.invoices.some(
        (j) =>
          j !== i && (j.po === o.id || j.id.toLowerCase() === id.toLowerCase()),
      ),
      "Duplicate invoice number or PO.",
    );
    const invoiceDate = date(v.invoiceDate),
      due = date(v.due);
    check(
      invoiceDate <= today && due >= invoiceDate,
      "Check invoice and due dates.",
    );
    check(!i?.journal, "Posted invoices cannot be revised.");
    const postingDate = v.postingDate ? date(v.postingDate) : invoiceDate;
    check(
      postingDate >= (i?.repostFloor || "") &&
        postingDate >= invoiceDate &&
        postingDate <= today,
      "Choose a posting date from the invoice date through today.",
    );
    openPeriod(db, postingDate);
    if (i?.invoiceDate) openPeriod(db, i.postingDate || i.invoiceDate);
    const discount = cents(v.discount || 0),
      discountBy = discount ? date(v.discountBy) : "";
    check(
      discount < 10000 &&
        (!discount || (discountBy >= invoiceDate && discountBy <= due)),
      "Check the discount percent and deadline.",
    );
    check(
      Array.isArray(v.lines) && v.lines.length === o.lines.length,
      "Enter each invoice line.",
    );
    const lines = v.lines.map((l) => {
      const qty = Number(l.qty);
      check(
        qty > 0 && qty <= 1e10 && +qty.toFixed(3) === qty,
        "Check billed quantities.",
      );
      return { qty, price: cents(l.price) / 100 };
    });
    const tax = invoiceTax(db, o, v.taxCode),
      entered = cents(v.amount);
    const data = {
      id,
      po: o.id,
      supplier: o.supplier,
      invoiceDate,
      postingDate,
      due,
      lines,
      amount: o.fx
        ? (Math.round(payable(db, o).amount * 100) + (tax?.amount || 0)) / 100
        : entered / 100,
      fx: o.fx,
      vendorAmount: o.fx ? entered : undefined,
      tax,
      discount,
      discountBy,
      scheduled: "",
      status: "Unpaid",
      history: [
        {
          ...stamp(user),
          event: i ? "Revised · schedule cleared" : "Recorded",
          reference: i?.id || id,
        },
        ...(i?.history || []),
      ],
    };
    if (i) Object.assign(i, data);
    else db.invoices.unshift(data);
    return id + (invoiceIssues(db, data).length ? " on hold" : " matched");
  }
  if (c.type === "scheduleBatch") {
    const selected = db.invoices.filter(
      (a) =>
        a.status === "Unpaid" &&
        !a.scheduled &&
        !c.elsewhere?.includes(a.id) &&
        !invoiceIssues(db, a).length,
    );
    check(selected.length, "No unscheduled matched invoices.");
    for (const a of selected) schedule(db, user, a, suggested(a, today));
    return selected.length + " matched invoices scheduled";
  }
  check(i?.status === "Unpaid", "Select an unpaid invoice.");
  if (c.type === "schedulePayment") {
    schedule(db, user, i, v.date);
    return i.id + " · Scheduled " + i.scheduled;
  }
  if (c.type === "unschedule") {
    check(i.scheduled, "No scheduled payment.");
    (i.history ??= []).unshift({
      ...stamp(user),
      event: "Schedule removed",
      reference: i.scheduled,
    });
    i.scheduled = "";
    return i.id + " · Schedule removed";
  }
  check(c.type === "pay", "Unknown payment action.");
  ready(db, i);
  const paid = date(v.date),
    reference = label(v.reference),
    amount = cents(v.amount);
  check(
    paid >= (i.paymentFloor || "") &&
      paid >= (i.postingDate || i.invoiceDate) &&
      paid <= today,
    "Use the actual payment date, no earlier than the posting date and no later than today.",
  );
  const full = i.vendorAmount ?? Math.round(i.amount * 100),
    discount = discountCents(i, paid, full);
  check(
    amount === full || amount === full - discount,
    "Enter the exact net amount or the eligible discounted amount.",
  );
  const fx = i.fx ? rateAt(db, i.fx.currency, paid) : null;
  check(!i.fx || fx, "Record a rate effective on the payment date.");
  const cash = fx
    ? v.actual !== undefined && v.actual !== ""
      ? cents(v.actual)
      : convertCents(amount, fx.rate)
    : amount;
  check(
    !fx ||
      fx.source !== "ECB reference" ||
      (v.actual !== undefined && v.actual !== ""),
    "Confirm the actual bank debit for an ECB estimate.",
  );
  check(
    Number.isSafeInteger(cash) && (!amount || cash > 0),
    "Check settlement rate and amount.",
  );
  const saved = amount === full ? 0 : discountCents(i, paid);
  const payment = {
    ...stamp(user),
    date: paid,
    reference,
    amount: cash,
    discount: saved,
    fx,
    vendorAmount: fx ? amount : undefined,
    variance: cash + saved - Math.round(i.amount * 100),
  };
  postPayment(db, user, i, payment);
  i.payment = payment;
  i.status = "Paid";
  return i.id + " marked paid";
}

export function cashReport(db, budget, today = day()) {
  const rows = [],
    months = new Map();
  function add(date, key, amount) {
    const month = date.slice(0, 7);
    if (!months.has(month))
      months.set(month, {
        month,
        reserved: 0,
        scheduled: 0,
        ready: 0,
        held: 0,
        estimated: 0,
        paid: 0,
        base: 0,
        scenario: 0,
      });
    months.get(month)[key] += amount;
  }
  for (const o of db.orders.filter(committed)) {
    const i = db.invoices.find((i) => i.po === o.id);
    let stage,
      date,
      amount,
      discount = 0;
    const issues = i ? invoiceIssues(db, i) : [];
    if (!i) {
      const terms =
        db.suppliers.find((s) => s.name === o.supplier)?.terms || "";
      const days = Number(/^net\s+(\d{1,3})$/i.exec(terms)?.[1] ?? 30);
      stage = "estimated";
      date = shift(o.due, days);
      amount = Math.round(payable(db, o).amount * 100);
    } else if (i.status === "Paid") {
      stage = "paid";
      date = i.payment?.date;
      amount = i.payment?.amount ?? Math.round(i.amount * 100);
      discount = i.payment?.discount || 0;
    } else {
      stage = issues.length ? "held" : i.scheduled ? "scheduled" : "ready";
      date = stage === "scheduled" ? i.scheduled : i.due;
      if (stage === "scheduled")
        discount = discountCents(i, date < today ? today : date);
      amount = Math.round(i.amount * 100) - discount;
    }
    if (o.fx && stage !== "paid") {
      const fx = rateAt(db, o.fx.currency, today) || o.fx;
      const native = i?.vendorAmount ?? vendorBase(db, o);
      const reduction =
        stage === "scheduled"
          ? discountCents(i, date < today ? today : date, native)
          : 0;
      amount = convertCents(native - reduction, fx.rate);
      discount = convertCents(native, fx.rate) - amount;
    }
    if (date && stage !== "paid" && date < today) date = today;
    if (date) add(date, stage, amount);
    rows.push({
      po: o.id,
      id: i?.id,
      supplier: o.supplier,
      center: o.center,
      stage,
      date,
      amount,
      discount,
      issues,
      suggested: i && stage === "ready" ? suggested(i, today) : null,
    });
  }
  // Scenario needs already exclude eligible quantities reserved by existing documents.
  for (const e of budget.entries.filter((e) => e.stage === "reserved")) {
    const when = shift(e.due, 30);
    add(when < today ? today : when, "reserved", e.amount);
  }
  for (const e of budget.forecast) {
    const when = shift(e.due, 30);
    add(when < today ? today : when, e.mode, e.amount);
  }
  return {
    rows,
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}
