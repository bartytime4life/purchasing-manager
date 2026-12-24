// Vendor bills and payments are kept in Ledger. This reads the bills Ledger shares for
// this app's orders and its budgets, as described in docs/alignment/outbox.md, and only
// shows them.
import { readFileSync } from "node:fs";
import { date, need, object, reader, watch, whole } from "./needs.mjs";
import { paidFor } from "./model.mjs";
import { check } from "./workflow.mjs";

const spec = (name) =>
  JSON.parse(
    readFileSync(
      new URL("./docs/alignment/" + name + ".json", import.meta.url),
      "utf8",
    ),
  );
const { common, records: required } = spec("records");
const statuses = spec("statuses").records.vendor_invoice;
const { supported_now: currencies } = spec("conventions").money;
const accounts = RegExp(spec("ids").other_formats.account.pattern);
const text = (v) => typeof v === "string" && v.length <= 500;

function valid(r) {
  need(
    [...common, ...required.vendor_invoice].every((f) => Object.hasOwn(r, f)),
    "a required field is missing",
  );
  need(statuses.includes(r.status), "its status is not one of the shared ones");
  need(text(r.vendor_number), "the vendor's bill number is not valid");
  need(
    r.vendor === null || /^VEN-\d{4,9}$/.test(r.vendor),
    "the vendor's number is not valid",
  );
  need(date(r.invoice_date) && date(r.due_date), "a date is not valid");
  need(
    [r.total, r.paid ?? 0, r.credited ?? 0].every(whole),
    "an amount is not in whole cents",
  );
  need(currencies.includes(r.currency), "its currency is not supported");
  need(Array.isArray(r.lines) && r.lines.length, "it has no lines");
  for (const l of r.lines) {
    need(
      object(l) &&
        required.vendor_invoice_line.every((f) => Object.hasOwn(l, f)),
      "a line is missing a field",
    );
    need(
      whole(l.qty) && whole(l.price) && text(l.description),
      "a line is not valid",
    );
    need(
      l.purchase_order === null || /^PO-\d{4,9}$/.test(l.purchase_order),
      "an order number is not valid",
    );
    need(
      l.po_line === null || whole(l.po_line),
      "an order's line number is not valid",
    );
  }
}

export const billReader = (dir, site) =>
  reader(dir, site, {
    module: "ledger",
    type: "vendor_invoice",
    id: /^VI-\d{4,9}$/,
    valid,
  });

// The shared rules list no statuses for budgets. Ledger uses active and inactive.
function validBudget(r) {
  need(
    [...common, ...required.budget].every((f) => Object.hasOwn(r, f)),
    "a required field is missing",
  );
  need(text(r.status), "its status is not valid");
  need(
    typeof r.account === "string" && accounts.test(r.account),
    "its account is not valid",
  );
  need((r.name ?? null) === null || text(r.name), "its name is not valid");
  need(
    date(r.period_start) &&
      date(r.period_end) &&
      r.period_start <= r.period_end,
    "a date is not valid",
  );
  need(whole(r.amount), "its amount is not in whole cents");
  need(currencies.includes(r.currency), "its currency is not supported");
}

export const budgetReader = (dir, site) =>
  reader(dir, site, {
    module: "ledger",
    type: "budget",
    id: /^BUD-\d{4,9}$/,
    valid: validBudget,
  });

// The budgets Ledger still shares, by account and then period.
export const budgeted = (budgets) =>
  budgets
    .filter((b) => b.status === "active")
    .map((b) => ({
      id: b.id,
      account: b.account,
      name: b.name ?? "",
      start: b.period_start,
      end: b.period_end,
      amount: b.amount / 100,
      currency: b.currency,
    }))
    .sort(
      (a, b) =>
        a.account.localeCompare(b.account) ||
        a.start.localeCompare(b.start) ||
        a.id.localeCompare(b.id),
    );

const words = {
  draft: "Draft",
  awaiting_delivery: "Awaiting delivery",
  on_hold: "On hold",
  matched: "To pay",
  approved: "To pay",
  partially_paid: "Partly paid",
  paid: "Paid",
  void: "Void",
};

// Bills for orders in this workspace, unpaid and earliest due first.
export function billed(db, bills) {
  const orders = new Map(db.orders.map((o) => [o.id, o]));
  const names = new Map(db.suppliers.map((s) => [s.id, s.name]));
  const settled = (r) => ["Paid", "Credited", "Void"].includes(r.status);
  return bills
    .map((b) => {
      const list = [
        ...new Set(b.lines.map((l) => l.purchase_order).filter(Boolean)),
      ].filter((id) => orders.has(id));
      const paid = b.paid ?? 0,
        credited = b.credited ?? 0;
      return {
        id: b.id,
        number: b.vendor_number,
        supplier: names.get(b.vendor) ?? orders.get(list[0])?.supplier ?? "",
        orders: list,
        date: b.invoice_date,
        due: b.due_date,
        total: b.total / 100,
        paid: paid / 100,
        credited: credited / 100,
        status:
          b.status === "paid" && b.total && credited >= b.total
            ? "Credited"
            : words[b.status],
        lines: b.lines.map((l) => ({
          item: l.description,
          order: l.purchase_order,
          line: l.po_line,
          qty: l.qty,
          price: l.price / 100,
        })),
      };
    })
    .filter((b) => b.orders.length)
    .sort(
      (a, b) =>
        settled(a) - settled(b) ||
        a.due.localeCompare(b.due) ||
        a.id.localeCompare(b.id),
    );
}

// Invoices recorded here before bills moved to Ledger, and the bill that has taken each one
// over: the same number for the same order. A void bill gives the invoice back.
export function takenOver(db, bills) {
  const same = (s) => s.trim().toLowerCase();
  const found = new Map();
  for (const i of db.invoices ?? []) {
    const bill = bills.find(
      (b) =>
        b.status !== "void" &&
        same(b.vendor_number) === same(i.id) &&
        b.lines.some((l) => l.purchase_order === i.po),
    );
    if (bill) found.set(i.id, bill);
  }
  return found;
}

// Accounts, tax codes, bank accounts, payment runs and period closes are kept in Ledger.
// Undoing an entry made here before that is still allowed.
const bookkeeping = [
  "accounts",
  "taxCode",
  "postInvoice",
  "closePeriod",
  "bank",
  "reserve",
  "bankImport",
  "bankMatch",
  "createRun",
  "approveRun",
  "settleRun",
  "statement",
  "deliver",
];
export function checkBooks(command) {
  check(
    !bookkeeping.includes(command.type),
    "The books are kept in Ledger now. Record this there.",
  );
}

// New bills belong in Ledger, and an order it has a bill for can't be cancelled here.
// Invoices recorded here before that can still be corrected and paid, until Ledger has them.
// Undoing a delivery that Ledger has paid for needs those bills listed in the command.
export function checkBills(db, command, bills) {
  check(
    command.type !== "invoice" || command.id,
    "Vendor bills are recorded in Ledger now.",
  );
  if (["invoice", "pay", "schedulePayment"].includes(command.type)) {
    const bill = takenOver(db, bills).get(command.id);
    return check(
      !bill,
      "This invoice is in Ledger now, as " +
        bill?.id +
        ". Correct and pay it there.",
      409,
    );
  }
  // Always set here, so a browser can't choose what is left out.
  if (command.type === "scheduleBatch")
    command.elsewhere = [...takenOver(db, bills).keys()];
  if (command.type === "undoReceipt") {
    const receipt = db.receipts.find((r) => r.id === command.id);
    const order = db.orders.find((o) => o.id === receipt?.po);
    if (!order || receipt.undone) return;
    const seen = Array.isArray(command.paid) ? command.paid : [];
    const missed = paidFor(order, receipt, billed(db, bills)).filter(
      (b) => !seen.includes(b.id),
    );
    return check(
      !missed.length,
      "Ledger has already paid for these goods on bill " +
        missed.map((b) => b.number).join(", ") +
        ". Close this and choose Undo again to confirm.",
      409,
    );
  }
  if (command.type !== "transition" || command.status !== "Cancelled") return;
  const bill = billed(db, bills).find(
    (b) => b.status !== "Void" && b.orders.includes(command.id),
  );
  check(
    !bill,
    "Ledger has bill " + bill?.number + " for this order. Void it there first.",
    409,
  );
}

export function watchBills(dir, site) {
  const feed = watch(billReader(dir, site), "Ledger");
  return {
    ...feed,
    view: (db) =>
      feed.shared()
        ? {
            error: feed.error(),
            rows: billed(db, feed.records()),
            taken: Object.fromEntries(
              [...takenOver(db, feed.records())].map(([id, b]) => [id, b.id]),
            ),
          }
        : null,
  };
}

export function watchBudgets(dir, site) {
  const feed = watch(budgetReader(dir, site), "Ledger budgets");
  return {
    ...feed,
    view: () =>
      feed.shared()
        ? { error: feed.error(), rows: budgeted(feed.records()) }
        : null,
  };
}
