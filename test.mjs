import { chromium } from "playwright";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { freePort, setup as arrivalWorkspace } from "./arrival-test-server.mjs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { calculate, exportActions } from "./desk/planning.mjs";
import { parseCSV, blank, merge, day, invoiceStatus } from "./model.mjs";
import { guides } from "./assets/help.mjs";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const list = calculate(JSON.parse(readFileSync("desk/demo.json"))).actions;
const db = blank();
assert.equal(merge(db, parseCSV(exportActions(list))), list.length);
assert.equal(merge(db, list), 0);
const checkout = process.env.TEST_DESK;
process.env.PORT = checkout ? "4320" : "4397";
process.env.PURCHASING_DB = ":memory:";
process.env.ACCOUNTING_SQLITE = ":memory:";
process.env.ACCOUNTING_ENTITY = "TEST";
delete process.env.ACCOUNTING_URL;
delete process.env.QBO_REALM;
delete process.env.XERO_TENANT;
delete process.env.PUBLIC_ORIGIN;
delete process.env.TLS_CERT;
delete process.env.TLS_KEY;
const base = "http://127.0.0.1:" + process.env.PORT;
const { server } = await import("./server.mjs");
let other;
if (checkout) {
  process.env.DESK_ORIGIN = "http://127.0.0.1:3000";
  const { createServer } = await import(
    pathToFileURL(join(checkout, "server.mjs"))
  );
  other = createServer();
  await new Promise((ok) => other.listen(3000, "127.0.0.1", ok));
}
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-gpu"],
});
const errors = [];
function watch(p) {
  p.setDefaultTimeout(6500);
  p.on("pageerror", (e) => {
    console.log(e);
    errors.push(e);
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 160));
  });
  return p;
}
const click = (p, name) =>
  p.getByRole("button", { name, exact: true }).first().click();
const fill = (p, n, v) =>
  p
    .locator("[name=" + n + "]")
    .first()
    .fill(v);
const wait = (p, s) =>
  p.getByText(s, { exact: true }).filter({ visible: true }).first().waitFor();
// The steps at the top of a request or order always name every stage, so "Approved" is
// there before the decision is. The button goes away once it has been saved.
async function approve(p) {
  await click(p, "Approve");
  await p
    .getByRole("button", { name: "Approve", exact: true })
    .first()
    .waitFor({ state: "hidden" });
}
async function post(p, x) {
  const status = await p.evaluate(
    async (body) =>
      (
        await fetch("/api/change", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
      ).status,
    x,
  );
  return { status: () => status };
}
const state = (p) => p.evaluate(async () => (await fetch("/api/state")).json());
// The texts on the screen with less contrast than the accessibility guideline WCAG asks
// for at level AA. That is 4.5 to 1, or 3 to 1 for large text.
const faint = (p) =>
  p.evaluate(() => {
    const rgba = (color) => {
      const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);
      return [r, g, b, a];
    };
    const over = (color, under) =>
      under.map((v, i) => color[i] * color[3] + v * (1 - color[3]));
    const light = (color) => {
      const [r, g, b] = color.map((v) =>
        v <= 10.31475 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const found = new Set();
    const texts = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    while (texts.nextNode()) {
      const text = texts.currentNode.data.trim(),
        e = texts.currentNode.parentElement;
      const seen = { opacityProperty: true, visibilityProperty: true };
      if (!text || !e.checkVisibility(seen) || e.closest("svg, :disabled"))
        continue;
      const layers = [];
      let picture = false;
      for (let n = e; n; n = n.parentElement) {
        const { backgroundColor, backgroundImage } = getComputedStyle(n);
        picture ||= backgroundImage !== "none";
        layers.unshift(rgba(backgroundColor));
        if (layers[0][3] === 1) break;
      }
      // What lies behind a text on a gradient can't be told from its styles.
      if (picture) continue;
      const back = layers.reduce((under, c) => over(c, under), [255, 255, 255]);
      const { color, fontSize, fontWeight } = getComputedStyle(e);
      const [low, high] = [light(back), light(over(rgba(color), back))].sort(
        (a, b) => a - b,
      );
      const large = parseFloat(fontSize) >= (fontWeight >= 700 ? 18.66 : 24);
      if ((high + 0.05) / (low + 0.05) < (large ? 3 : 4.5))
        found.add(`${text}: ${color} on ${back.map(Math.round)}`);
    }
    return [...found];
  });
const pass = randomUUID();
try {
  await test("review a dock arrival and correct a link on mobile", async (t) => {
    const { base, po, change, password } = await arrivalWorkspace(t);
    const first = await change({
      type: "receive",
      id: po,
      data: { q0: 2, lot0: "L1", serials0: "S1, S2" },
    });
    const receipt = first.db.receipts[0].id;
    const p = watch(await browser.newPage());
    t.after(() => p.close());
    await p.goto(base + "/#Receiving");
    await fill(p, "login", "pat");
    await fill(p, "password", password);
    await click(p, "Sign in");
    await wait(p, "Review receipts");
    await click(p, "AV-0001");
    await p.getByText(/3 arrived · 1 damaged · 2 to receive/).waitFor();
    await click(p, "Receive a separate delivery");
    const confirm = p.getByRole("checkbox");
    assert.ok(await confirm.evaluate((x) => x.validity.valueMissing));
    await click(p, "Record receipt");
    assert.equal((await state(p)).revision, first.revision);
    await p.locator("dialog").getByRole("button", { name: "Close" }).click();
    await p.setViewportSize({ width: 390, height: 844 });
    await click(p, "AV-0001");
    const choice = p.getByRole("radio", { name: new RegExp(receipt) });
    assert.equal(await choice.isChecked(), false);
    assert.ok(
      await p.locator("dialog").evaluate((d) => d.scrollWidth <= d.clientWidth),
    );
    await choice.check();
    await click(p, "Link receipt");
    await click(p, "Unlink AV-0001");
    await fill(p, "reason", "Wrong match");
    await click(p, "Remove link");
    await wait(p, "Review receipts");
    const current = await state(p);
    assert.equal(current.revision, first.revision + 2);
    assert.deepEqual(current.db.receipts, first.db.receipts);
    assert.deepEqual(current.db.inventory, first.db.inventory);
  });
  await test("show a first month with nothing before it", async (t) => {
    const { base, password } = await arrivalWorkspace(t);
    const p = watch(await browser.newPage());
    t.after(() => p.close());
    // The day the workspace above is set to.
    await p.clock.setFixedTime("2026-12-23T12:00Z");
    await p.goto(base);
    await fill(p, "login", "pat");
    await fill(p, "password", password);
    await click(p, "Sign in");
    await p
      .getByRole("group", { name: "Spend over the last 30 days" })
      .waitFor();
    await wait(p, "Nothing in the period before");
    assert.equal(
      await p.getByText("Period before", { exact: true }).count(),
      0,
    );
  });
  await test("leave a window closed that was closed while it was saving", async (t) => {
    const { base, change, password } = await arrivalWorkspace(t);
    const line = { sku: "", item: "Bench", unit: "ea", qty: 1, price: 90 };
    const { db } = await change({
      ...{ type: "document", kind: "PO" },
      data: {
        ...{ supplier: "Example Rim Co.", category: "Parts", requester: "Pat" },
        ...{ due: "2027-01-10", lines: [line] },
      },
    });
    const { id } = db.orders[0];
    const p = watch(await browser.newPage());
    t.after(() => p.close());
    await p.goto(base + "/#Purchase%20orders");
    await fill(p, "login", "pat");
    await fill(p, "password", password);
    await click(p, "Sign in");
    await click(p, id);
    const asked = p.waitForRequest("**/api/change");
    let answer;
    const held = new Promise((ok) => (answer = ok));
    await p.route("**/api/change", async (route) => {
      await held;
      await route.continue();
    });
    await click(p, "Place order");
    await asked;
    await p.keyboard.press("Escape");
    answer();
    await p
      .locator("main tbody tr", { hasText: id })
      .getByText("Issued", { exact: true })
      .waitFor();
    assert.equal(await p.locator("dialog").evaluate((d) => d.open), false);
  });
  await test("mark an order that production does not use", async (t) => {
    const { base, po, password } = await arrivalWorkspace(t);
    const p = watch(await browser.newPage());
    t.after(() => p.close());
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(base + "/#Purchase%20orders");
    await fill(p, "login", "pat");
    await fill(p, "password", password);
    await click(p, "Sign in");
    await click(p, po);
    const current = await state(p);
    const refused = await post(p, {
      type: "invoice",
      data: { id: "TEST-01", po, amount: 1, due: "2099-01-01" },
      revision: current.revision,
      uid: current.user.id,
    });
    assert.equal(refused.status(), 400);
    assert.equal(await p.getByRole("button", { name: "Invoice", exact: true }).count(), 0);
    await click(p, "Production use");
    await p.getByRole("checkbox", { name: "26 inch wheel" }).check();
    await click(p, "Save");
    const mark = p.getByText("Not for production", { exact: true });
    await mark.waitFor();
    assert.equal((await state(p)).db.orders[0].lines[0].nonProduction, true);
    // Vendors get a printed copy, so it leaves internal notes out.
    await p.emulateMedia({ media: "print" });
    assert.equal(await mark.isVisible(), false);
    await p.emulateMedia({ media: "screen" });
    await p.goto(base + "/#Settings");
    await wait(p, "Other apps");
    const sales = p.getByRole("link", { name: "Sales", exact: true });
    assert.equal(await sales.getAttribute("href"), "http://127.0.0.1:4360");
    const payroll = p.locator("#otherApps tbody tr", { hasText: "Payroll" });
    await payroll.getByText(/^(Open|Closed)$/).waitFor();
  });
  await test("verify a shipment before settling a linked return on mobile", async (t) => {
    const { base, po, change, password, dir } = await arrivalWorkspace(t, 10, {
      returns: true,
    });
    const received = await change({
      type: "receive", id: po, arrival: "AV-0001", data: { q0: 10 },
    });
    const file = join(dir, "shipping.shipment.000001.jsonl");
    const original = readFileSync(file);
    appendFileSync(file, "x");
    const command = { type: "vendorReturn", id: "SH-0001", lines: [] };
    await change(command, 409);
    const p = watch(await browser.newPage());
    t.after(() => p.close());
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(base + "/#Receiving");
    await fill(p, "login", "pat");
    await fill(p, "password", password);
    await click(p, "Sign in");
    await click(p, "SH-0001");
    await p.getByText(/Stock changes are paused/).waitFor();
    const debit = p.getByRole("button", { name: "Take out of stock" });
    assert.equal(await debit.count(), 0);
    assert.equal((await state(p)).revision, received.revision);

    writeFileSync(file, original);
    await change(command, 400); // Valid feed again, still missing the quantities.
    await p.reload();
    await click(p, "SH-0001");
    await p.getByText("AV-0001 · Receipt " + received.db.receipts[0].id).waitFor();
    await fill(p, "q1", "1");
    await debit.click();
    await p.locator("dialog").waitFor({ state: "hidden" });
    const settled = await state(p);
    assert.equal(settled.db.inventory[0].onHand, 9);
    assert.deepEqual(settled.db.receipts, received.db.receipts);
  });
  await test("find a guide and read it, even when one is slow or missing", async (t) => {
    const { base, change, password } = await arrivalWorkspace(t);
    await change({
      ...{ type: "invite", role: "Supplier", supplier: "Example Rim Co." },
      ...{ name: "Rim desk", login: "rims", password },
    });
    const p = watch(await browser.newPage());
    t.after(() => p.close());
    await p.setViewportSize({ width: 1600, height: 800 });
    await p.goto(base + "/#Receiving");
    await fill(p, "login", "pat");
    await fill(p, "password", password);
    await click(p, "Sign in");
    const heading = (name) => p.getByRole("heading", { name, exact: true });
    // Waits until a heading of the guide is on the screen, or has left it.
    const seen = (name, there = true) =>
      p.waitForFunction(
        ([name, there]) => {
          const all = [...document.querySelectorAll(".guide :is(h1, h2, h3)")];
          const h = all.find((h) => h.textContent === name);
          const top = h?.getBoundingClientRect().top;
          return h && (top >= 0 && top < innerHeight) === there;
        },
        [name, there],
      );
    const open = (id) => p.evaluate((id) => (location.hash = "Help/" + id), id);

    // A page leads to the part of a guide that explains it.
    await click(p, "Help with this page");
    await seen("Book in a delivery");
    // The same link works again after scrolling away.
    const part = p
      .getByRole("navigation", { name: "On this page" })
      .getByRole("link", { name: "Inspect goods", exact: true });
    for (let n = 0; n < 2; n++) {
      await part.click();
      await seen("Inspect goods");
      await p.evaluate(() => scrollTo(0, 0));
      await seen("Inspect goods", false);
    }

    // A slow guide does not replace the one that was asked for after it.
    let send;
    const held = new Promise((ok) => (send = ok));
    await p.route("**/docs/help/install.md", async (route) => {
      await held;
      await route.continue();
    });
    await open("uninstall");
    await heading("Uninstall").waitFor();
    const slow = p.waitForRequest("**/docs/help/install.md");
    await open("install");
    await slow;
    await open("uninstall");
    const arrived = p.waitForResponse("**/docs/help/install.md");
    send();
    await (await arrived).finished();
    await p.waitForTimeout(200);
    assert.ok(await heading("Uninstall").isVisible());

    // Search says what is wrong, and works again once every guide can be read.
    let missing = true;
    await p.route("**/docs/help/glossary.md", (route) =>
      missing ? route.abort() : route.continue(),
    );
    const search = p.getByRole("searchbox", { name: "Search the guides" });
    await search.fill("restore");
    await p.getByText(/The guides could not be read/).waitFor();
    await open("glossary");
    const back = p.getByRole("link", { name: "All guides", exact: true });
    await back.waitFor();
    missing = false;
    await back.click();
    await search.fill("restore a backup");
    const best = p.locator(".found").first();
    const name = await best.locator("strong").innerText();
    await best.click();
    await seen(name);

    // No guide is wider than a phone.
    await p.setViewportSize({ width: 390, height: 844 });
    for (const guide of guides) {
      await open(guide.id);
      await p.locator("article h1", { hasText: guide.title }).waitFor();
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        guide.title + " is wider than a phone",
      );
    }

    // A supplier gets one short guide, without ways into the others.
    await p.context().clearCookies();
    await p.goto(base);
    await p.reload();
    await fill(p, "login", "rims");
    await fill(p, "password", password);
    await click(p, "Sign in");
    await click(p, "Help");
    await heading("Help for suppliers").waitFor();
    assert.equal(await p.locator("dialog .guide a").count(), 0);
  });
  await test("show every page in colors that are easy to read", async (t) => {
    // The sample company has something on every page, in every state.
    const port = await freePort();
    const base = "http://127.0.0.1:" + port;
    const sample = spawn(process.execPath, ["demo.mjs"], {
      env: { ...process.env, DEMO_PORT: port },
      stdio: "ignore",
    });
    t.after(() => sample.kill());
    for (let n = 0; !(await fetch(base).catch(() => {})); n++) {
      assert.ok(n < 300, "the sample company did not open");
      await new Promise((ok) => setTimeout(ok, 100));
    }
    for (const login of ["avery", "riley"]) {
      const p = watch(await browser.newPage());
      t.after(() => p.close());
      await p.goto(base);
      await p.locator("main h1").waitFor();
      assert.deepEqual(await faint(p), [], "the first page");
      await p.evaluate(
        (login) =>
          fetch("/api/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ login, password: "sample-company" }),
          }),
        login,
      );
      await p.reload();
      await p.locator("#network").waitFor();
      assert.deepEqual(await faint(p), [], login);
      const pages = await p
        .locator("aside button[title]")
        .evaluateAll((all) => all.map((b) => b.title));
      // A supplier has one page and no menu.
      assert.ok(login === "avery" || pages.length > 20);
      for (const page of pages) {
        await p.evaluate((page) => (location.hash = page), page);
        await p.locator(`aside .active[title="${page}"]`).waitFor();
        if (page === "Help") await p.locator(".guideCards").first().waitFor();
        assert.deepEqual(await faint(p), [], page);
      }
    }
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  const p = watch(await context.newPage());
  await p.goto(base);
  await fill(p, "name", "Test Admin");
  await fill(p, "company", "Atlas Industries");
  await fill(p, "login", "admin");
  await fill(p, "password", pass);
  await p.selectOption("[name=mode]", "Demo workspace");
  await click(p, "Create workspace");
  await wait(p, "Purchasing overview");
  await p.screenshot({ path: "desktop.png" });
  await click(p, "Settings");
  await click(p, "Add member");
  await fill(p, "name", "Second Reviewer");
  await fill(p, "login", "reviewer");
  await fill(p, "password", pass);
  await p.selectOption("[name=role]", "Approver");
  await click(p, "Create account");
  await wait(p, "Second Reviewer");
  const r = watch(await browser.newPage());
  await r.goto(base);
  await fill(r, "login", "reviewer");
  await fill(r, "password", pass);
  await click(r, "Sign in");
  await wait(r, "Purchasing overview");
  await r.locator("aside [title=Approvals]").click();
  await click(p, "Demand Desk");
  const desk = watch(await p.context().newPage());
  await desk.goto(checkout ? "http://127.0.0.1:3000/" : base + "/desk/");
  await desk.waitForSelector("#actions select");
  {
    const demoPlan = (await state(p)).db.plan;
    const replacePlan = async (plan) => {
      const snapshot = await state(p);
      assert.equal(
        (
          await post(p, {
            type: "plan",
            plan,
            uid: snapshot.user.id,
            revision: snapshot.revision,
          })
        ).status(),
        200,
      );
      await p.reload();
    };
    // Keep this exercise in the forecast horizon even as the fixed demo ages.
    const original = {
      ...demoPlan,
      start: day(7 - ((new Date(day() + "T00:00:00Z").getUTCDay() + 6) % 7)),
    };
    await replacePlan(original);
    const anchor = Math.min(Date.parse(original.start), Date.parse(day()));
    const monday = anchor - ((new Date(anchor).getUTCDay() + 6) % 7) * 86400000;
    const actuals = [
      "Product,Week,Actual",
      ...["FRAME", "DECK"].flatMap((id, k) =>
        Array.from({ length: 32 }, (_, i) =>
          [
            id,
            new Date(monday - (32 - i) * 604800000).toISOString().slice(0, 10),
            k
              ? 12 + Math.floor(i * 0.7) + [2, 8, 6, 3, 1][i % 5]
              : 30 + i + [0, 7, 11, 4][i % 4],
          ].join(","),
        ),
      ),
    ].join("\n");
    await click(p, "Demand intelligence");
    await click(p, "Import weekly actuals");
    await fill(p, "csv", actuals);
    await click(p, "Import actuals");
    await wait(p, "64 actuals imported");
    await click(p, "Demand signal");
    await fill(p, "delta", "20");
    await fill(p, "notes", "Extra production run");
    await click(p, "Update signal");
    await wait(p, "Demand signals");
    const projected = (await state(p)).db.projection;
    const last = projected.products[0].forecast[3];
    assert.ok(last > projected.products[0].orders[3] + 2);
    await click(p, "Add work center");
    await fill(p, "name", "Final assembly");
    await fill(p, "rate0", "10");
    await fill(p, "regular0", "1200");
    await click(p, "Copy first week to all");
    await fill(p, "regular3", String((last - 2) * 10));
    await click(p, "Save capacity");
    await wait(p, "Final assembly · Capacity saved");
    await desk.locator("#buildsProposed").waitFor({ state: "attached" });
    assert.equal((await state(p)).db.projection.capacity.moves[0].qty, 2);

    await desk.locator("#forecastPanel summary").click();
    await desk
      .locator("#sensedProducts")
      .getByText(/adjustment/)
      .first()
      .waitFor();
    await desk
      .getByRole("button", { name: "Submit supply plan", exact: true })
      .waitFor();
    desk.once("dialog", (d) => d.accept());
    await click(desk, "Submit supply plan");
    await desk
      .locator("#forecastPanel summary")
      .filter({ hasText: "FC-1 pending" })
      .waitFor();
    await r.reload();
    await click(r, "Demand intelligence");
    await click(r, "FC-1");
    await click(r, "Review supply plan");
    await fill(r, "notes", "Weekly requirements checked");
    await click(r, "Record forecast review");
    await wait(r, "FC-1 · Published");
    await desk
      .locator("#forecastPanel summary")
      .filter({ hasText: "FC-1 live" })
      .waitFor();
    await desk.locator("#buildsPublished").waitFor({ state: "attached" });
    const live = (await state(p)).db;
    assert.equal(live.sync.plan.products[0].scheduledBuild[3], last - 2);
    assert.equal(live.sync.plan.products[0].forecast[3], last);
    assert.equal(live.prediction.live.capacity.moves.length, 1);
    const driver = await desk
      .locator("#drivers tbody tr")
      .first()
      .locator("td")
      .last()
      .textContent();
    assert.ok(
      driver.startsWith(String(last - 2)) &&
        driver.includes("Forecast " + last),
    );
    await p.reload();
    await click(p, "Demand Desk");
    await click(p, "Export plan");
    const pendingDownload = p.waitForEvent("download");
    await click(p, "Download plan");
    const portable = JSON.parse(
      readFileSync(await (await pendingDownload).path(), "utf8"),
    );
    assert.equal(portable.products[0].scheduledBuild, undefined);
    assert.deepEqual(
      calculate(portable).products[0].build,
      live.sync.plan.products[0].scheduledBuild,
    );
    assert.deepEqual(live.plan, original);
    assert.notDeepEqual(
      live.sync.plan.products[0].forecast,
      original.products[0].forecast,
    );
    await p.reload();
    await click(p, "Demand intelligence");
    p.once("dialog", (d) => d.accept());
    await click(p, "Restore original");
    await wait(p, "Original forecast restored");
    assert.deepEqual((await state(p)).db.sync.plan.products, original.products);
    await desk
      .locator("#forecastPanel summary")
      .filter({ hasText: "Original plan" })
      .waitFor();
    await desk.locator("#forecastPanel summary").click();
    await replacePlan(demoPlan);
    await r.locator("aside [title=Approvals]").click();
    await p.reload();
  }
  const firstCase = (await state(p)).db.tower.cases.find((c) => !c.closed);
  assert.ok(firstCase);
  await click(p, "Control tower");
  await desk.locator("#towerPanel summary").click();
  await click(desk, "Claim " + firstCase.id);
  await p
    .locator(".towerList tr")
    .filter({ hasText: firstCase.id })
    .filter({ hasText: "Working" })
    .first()
    .waitFor();
  await click(p, firstCase.id);
  await click(p, "Submit response");
  await fill(p, "notes", "Confirmed arrival and revised sequencing");
  await click(p, "Record decision");
  await wait(p, firstCase.id + " · Review");
  await r.reload();
  await click(r, "Control tower");
  await click(r, firstCase.id);
  await click(r, "Review response");
  await fill(r, "notes", "Confirmed with planning");
  await click(r, "Record decision");
  await wait(r, firstCase.id + " · Monitoring");
  await desk
    .locator("#towerQueue tr")
    .filter({ hasText: firstCase.id })
    .filter({ hasText: "Monitoring" })
    .first()
    .waitFor();
  const sharedTower = await p.evaluate(
    async () => (await (await fetch("/api/desk/state")).json()).tower,
  );
  assert.equal(
    sharedTower.cases.find((c) => c.id === firstCase.id).status,
    "Monitoring",
  );
  assert.ok(sharedTower.cases.every((c) => !c.log));
  assert.equal(sharedTower.rules, undefined);
  await click(p, "Executive dashboard");
  await wait(p, "Supplier exposure");
  await click(p, "30 days");
  await wait(p, "Daily operations");
  await click(p, "Operations");
  await wait(p, "Exception queue");
  await click(p, "Response rules");
  await p
    .locator("dialog")
    .getByRole("button", { name: "Inbound", exact: true })
    .click();
  await fill(p, "critical", "0");
  await click(p, "Save rule");
  await wait(p, "Inbound routed to Buyer · Critical 0d · High 3d");
  assert.equal(
    (await state(p)).db.tower.rules.find((rule) => rule.kind === "Inbound")
      .critical,
    0,
  );
  await desk.locator("#towerPanel summary").click();
  await r.locator("aside [title=Approvals]").click();
  await p.reload();
  const openContinuity = async (page) => {
    await page.reload();
    await click(page, "Scorecards");
    await click(page, "Continuity");
    await page
      .locator("dialog")
      .getByRole("button", { name: "STEEL", exact: true })
      .click();
  };
  const openIntelligence = async () => {
    await p.reload();
    await click(p, "Scorecards");
    await click(p, "Continuity");
    await click(p, "Risk intelligence");
  };
  await openIntelligence();
  await click(p, "Monitor location");
  await fill(p, "place", "Panama");
  await fill(p, "lat", "9");
  await fill(p, "lon", "-79");
  await fill(p, "skus", "STEEL");
  await click(p, "Start monitoring");
  await wait(p, "Monitoring Panama");
  const { pollRisk } = await import("./api.mjs");
  const timestamp = Date.now();
  const sendRisk = async (url) =>
    Response.json(
      url.hostname === "www.gov.uk"
        ? { results: [] }
        : url.hostname.includes("meteo")
          ? {
              daily: {
                time: Array.from({ length: 7 }, (_, i) =>
                  new Date(timestamp + i * 86400000).toISOString().slice(0, 10),
                ),
                precipitation_sum: [55, 0, 0, 0, 0, 0, 0],
                wind_gusts_10m_max: Array(7).fill(20),
              },
            }
          : {
              articles: [
                {
                  title: "Panama port strike",
                  seendate: new Date(timestamp).toISOString(),
                  url: "https://example.org/article",
                },
              ],
            },
    );
  await pollRisk(timestamp, { RISK_WEATHER_MODE: "noncommercial" }, sendRisk);
  await desk.waitForFunction(() =>
    [...document.querySelectorAll("#continuityRows tbody tr")].some(
      (tr) =>
        tr.cells[0].textContent === "STEEL" && tr.cells[12].textContent === "2",
    ),
  );
  await openIntelligence();
  await p
    .locator("dialog tr")
    .filter({ hasText: "Panama port strike" })
    .click();
  await click(p, "Review signal");
  await p.selectOption("dialog [name=status]", "Dismissed");
  await fill(p, "notes", "Not our route");
  await click(p, "Save review");
  await wait(p, "Panama · News Dismissed");
  await desk.waitForFunction(() =>
    [...document.querySelectorAll("#continuityRows tbody tr")].some(
      (tr) =>
        tr.cells[0].textContent === "STEEL" && tr.cells[12].textContent === "1",
    ),
  );
  await openIntelligence();
  await p.locator("dialog table").first().getByText("Panama").click();
  await click(p, "Stop monitoring");
  await click(p, "Stop watch");
  await wait(p, "Stopped monitoring Panama");
  await desk.waitForFunction(() =>
    [...document.querySelectorAll("#continuityRows tbody tr")].some(
      (tr) =>
        tr.cells[0].textContent === "STEEL" &&
        tr.cells[11].textContent === "Off",
    ),
  );
  const network = async () => {
    await p.reload();
    await click(p, "Scorecards");
    await click(p, "Continuity");
    await click(p, "Supplier network");
  };
  const addFacility = async (name, supplier, lon) => {
    await network();
    await click(p, "Add facility");
    for (const [k, v] of Object.entries({
      name,
      supplier,
      lon,
      lat: "39",
      region: "Central",
    }))
      await fill(p, k, v);
    await click(p, "Save facility");
    await wait(p, name + " · Facility saved");
  };
  await addFacility("Rolling mill", "Prairie Metals", "-96");
  await addFacility("Ore depot", "Ore supply", "-112");
  await network();
  await click(p, "Locate Rolling mill");
  await click(p, "Map material");
  await click(p, "Save mapping");
  await wait(p, "STEEL · Mapped to Rolling mill");
  await network();
  await click(p, "Locate Rolling mill");
  await click(p, "Add upstream");
  await click(p, "Link facility");
  await wait(p, "Ore depot → Rolling mill linked");
  const openTwin = async (page) => {
    await page.reload();
    await click(page, "Scorecards");
    await click(page, "Digital twin");
  };
  await openTwin(p);
  await click(p, "Sensitivity grid");
  assert.equal(await p.locator("dialog .twinCase").count(), 20);
  await p.locator(".twinCase button").last().click();
  await wait(p, "Supply chain digital twin");
  await click(p, "What-if scenario");
  await fill(p, "uplift", "30");
  await fill(p, "delay", "2");
  await p.selectOption("dialog [name=site]", "Ore depot");
  await click(p, "Run what-if");
  await click(p, "Save scenario");
  await fill(p, "name", "Mill delay");
  await click(p, "Submit scenario");
  await wait(p, "TWIN-1 · Scenario saved");
  assert.equal((await state(p)).db.scenario.uplift, 0);
  await openTwin(r);
  await click(r, "TWIN-1");
  await click(r, "Review contingency");
  await fill(r, "notes", "Recovery reviewed");
  await click(r, "Record review");
  await wait(r, "TWIN-1 · Approved");
  await desk.waitForFunction(() =>
    document.querySelector("#twinSaved")?.textContent.includes("Approved"),
  );
  await desk.locator("#twinPanel summary").click();
  await click(desk, "Save contingency scenario");
  await desk.waitForFunction(() =>
    document.querySelector("#twinSaved")?.textContent.includes("TWIN-2"),
  );
  await openTwin(p);
  await click(p, "TWIN-1");
  await click(p, "Complete");
  await fill(p, "notes", "Responses checked");
  await click(p, "Record completion");
  await wait(p, "TWIN-1 · Approved");
  assert.equal(
    (await state(p)).db.twinPlans.find((x) => x.id === "TWIN-1").done.length,
    1,
  );
  await network();
  await click(p, "Locate Ore depot");
  await click(p, "Simulate outage");
  await fill(p, "days", "56");
  await click(p, "Run simulation");
  await wait(p, "Outage simulation");
  await p
    .locator("dialog .stats > div")
    .filter({ hasText: "Linked products" })
    .getByText("2", { exact: true })
    .waitFor();
  assert.equal((await state(p)).db.network.events.length, 0);
  await p.keyboard.press("Escape");
  await desk.waitForFunction(() =>
    document.querySelector("#networkRows")?.textContent.includes("STEEL"),
  );
  await desk.locator("#continuityPanel summary").click();
  await click(desk, "Outage · Ore depot");
  await desk.fill("dialog [name=title]", "Upstream flood");
  await desk.fill("dialog [name=due]", day(60));
  await click(desk, "Report disruption");
  await desk.waitForSelector("dialog", { state: "hidden" });
  await desk.waitForFunction(() =>
    document
      .querySelector("#continuityRows")
      ?.textContent.includes("Ore depot"),
  );
  await network();
  await click(p, "Locate Ore depot");
  await click(p, "Restore facility");
  await fill(p, "notes", "Resumed");
  await click(p, "Confirm restoration");
  await wait(p, "Ore depot · Restored");
  await desk.waitForFunction(
    () =>
      !document
        .querySelector("#continuityRows")
        ?.textContent.includes("Ore depot"),
  );

  await click(desk, "Report · STEEL");
  await desk.fill("dialog [name=title]", "Mill outage");
  await desk.fill("dialog [name=due]", day(5));
  await click(desk, "Report disruption");
  await desk.waitForSelector("dialog", { state: "hidden" });
  await openContinuity(p);
  await wait(p, "Mill outage");
  await click(p, "Add alternate");
  await p.selectOption("dialog [name=supplier]", "Apex Industrial");
  await fill(p, "region", "South");
  await click(p, "Submit alternate");
  await wait(p, "STEEL · Alternate submitted");
  await openContinuity(p);
  await click(p, "Create plan");
  await fill(p, "owner", "Buyer");
  await fill(p, "trigger", "Supplier outage");
  await fill(p, "steps", "Verify stock");
  await click(p, "Submit plan");
  await wait(p, "STEEL · Plan submitted");
  await openContinuity(r);
  await click(r, "ALT-1");
  await click(r, "Review alternate");
  await fill(r, "notes", "Capacity checked");
  await click(r, "Save decision");
  await wait(r, "STEEL · ALT-1 Approved");
  await openContinuity(r);
  await click(r, "Review plan");
  await fill(r, "notes", "Plan checked");
  await click(r, "Save decision");
  await wait(r, "STEEL · BCP-1 Approved");
  await openContinuity(p);
  await click(p, "ALT-1");
  await click(p, "Activate recovery");
  await fill(p, "notes", "Bridge supply");
  await click(p, "Activate response");
  await wait(p, "STEEL · Recovery activated");
  await desk.waitForFunction(() =>
    [...document.querySelectorAll("#continuityRows tbody tr")].some(
      (tr) =>
        tr.cells[0].textContent === "STEEL" &&
        tr.cells[8].textContent === "Apex Industrial",
    ),
  );
  await openContinuity(p);
  await click(p, "Simulate delay");
  await p.selectOption("dialog [name=backup]", { index: 1 });
  await click(p, "Compare balances");
  await wait(p, "Delay impact · STEEL");
  const balances = await p
    .locator("dialog tbody tr")
    .nth(1)
    .locator("td")
    .allTextContents();
  assert.equal(Number(balances[4]) - Number(balances[3]), 25);
  await click(p, "Back to material");
  await click(p, "Recovery requisition");
  assert.equal(await p.inputValue("dialog [name=supplier]"), "Apex Industrial");
  await p.keyboard.press("Escape");
  await openContinuity(p);
  await click(p, "INC-1");
  await click(p, "Update incident");
  await p.selectOption("dialog [name=status]", "Resolved");
  await fill(p, "notes", "Mill reopened");
  await click(p, "Save update");
  await wait(p, "STEEL · INC-1 Resolved");
  await openContinuity(p);
  await click(p, "End recovery");
  await fill(p, "notes", "Returned to normal");
  await click(p, "Close response");
  await wait(p, "STEEL · Recovery closed");
  await r.locator("aside [title=Approvals]").click();
  await click(p, "Budgets");
  await click(p, "New cost center");
  await fill(p, "code", "FAB");
  await fill(p, "department", "Operations");
  await fill(p, "name", "Fabrication");
  await click(p, "Save center");
  await click(p, "New budget");
  await fill(p, "start", "2025-01-01");
  await fill(p, "end", "2032-12-31");
  await fill(p, "limit", "1000000");
  await fill(p, "limit_FAB", "950000");
  await fill(p, "reason", "Annual purchases");
  await click(p, "Submit budget");
  await p.waitForSelector("dialog", { state: "hidden" });
  const budget = (await state(p)).db.budgets[0];
  await click(r, budget.id);
  await click(r, "Approve budget");
  await fill(r, "reason", "Reviewed limits");
  await click(r, "Confirm approval");
  await desk.waitForFunction(() =>
    document.querySelector("#budgetTotals")?.textContent.includes("FAB"),
  );
  await p.reload();
  await click(p, budget.id);
  await wait(p, "Funding ledger");
  await p.keyboard.press("Escape");
  await click(p, "Financial forecast");
  await wait(p, "Additional production needs");
  await p.keyboard.press("Escape");
  await click(p, "Demand Desk");
  await desk.selectOption("#uplift", "10");
  await desk.waitForFunction(
    () => document.querySelector("#uplift").value === "10",
  );
  await p.waitForTimeout(1800);
  assert.equal((await state(p)).db.scenario.uplift, 10);
  await desk.locator("#actions select").first().selectOption("Plan PO");
  await wait(p, "Plan PO");
  await p.locator("tbody tr").first().click();
  await click(p, "Update decision");
  await p.selectOption("[name=choice]", "Expedite");
  await click(p, "Save decision");
  await desk.waitForFunction(
    () => document.querySelector("#actions select").value === "Expedite",
  );
  await p.locator("tbody tr").first().click();
  await click(p, "Create requisition");
  await fill(p, "price", "12");
  await p.selectOption("dialog [name=center]", "FAB");
  await click(p, "Submit request");
  await wait(p, "Requires an independent approver.");
  assert.equal(
    await p.getByRole("button", { name: "Approve", exact: true }).count(),
    0,
  );
  let s = await state(p);
  const req = s.db.requests[0].id;
  const self = {
    revision: s.revision,
    uid: s.user.id,
    type: "transition",
    id: req,
    status: "Approved",
  };
  assert.equal((await post(p, self)).status(), 403);
  const reviewer = await state(r);
  assert.equal(
    (
      await post(r, {
        ...self,
        uid: reviewer.user.id,
        type: "settings",
        data: { company: "X", currency: "USD" },
      })
    ).status(),
    403,
  );
  await click(r, req);
  await approve(r);
  await r.keyboard.press("Escape");
  assert.equal((await post(p, self)).status(), 409);
  await p.keyboard.press("Escape");
  await click(p, "Contracts");
  await click(p, "New contract");
  await fill(p, "supplier", "Vendor Test");
  await fill(p, "name", "Supply terms");
  await fill(p, "value", "1000000");
  await click(p, "Save contract");
  await wait(p, "Supply terms");
  const ct = (await state(p)).db.contracts[0].id;
  await click(p, ct);
  await click(p, "Submit contract");
  await click(r, ct);
  await click(r, "Approve contract");
  await r.waitForSelector("dialog", { state: "hidden" });
  await p.reload();
  await click(p, ct);
  await click(p, "Record signature");
  await fill(p, "reason", "Signed A");
  await click(p, "Activate agreement");
  await desk.waitForFunction(
    (id) => document.querySelector("#agreementRows")?.textContent.includes(id),
    ct,
  );
  await click(p, "Requisitions");
  await p.waitForFunction(() =>
    document.querySelector("tbody tr").innerText.includes("Approved"),
  );
  await click(p, req);
  await click(p, "Record quote");
  await fill(p, "supplier", "Vendor Test");
  await click(p, "Add quote");
  await click(p, "Start RFQ");
  await fill(p, "suppliers", "Vendor Test\nOther supplier");
  await click(p, "Open bidding");
  for (const [vendor, price] of [
    ["Vendor Test", "12"],
    ["Other supplier", "13"],
  ]) {
    await click(p, "Record bid");
    await p.selectOption("dialog [name=supplier]", vendor);
    await fill(p, "reference", vendor + " quote");
    await fill(p, "terms", "Net 30");
    await fill(p, "p0", price);
    await click(p, "Save bid");
  }
  await click(p, "Close bidding");
  await p
    .locator("dialog .rfq tr")
    .filter({ hasText: "Vendor Test quote" })
    .getByText("Select", { exact: true })
    .click();
  await p.selectOption("dialog [name=contract]", ct);
  await fill(p, "reason", "Lowest delivered price");
  await click(p, "Create awarded draft");
  await desk.waitForFunction(() =>
    document.querySelector("#rfqRows")?.textContent.includes("Awarded"),
  );
  await click(p, "Submit for approval");
  await wait(p, "Requires an independent approver.");
  s = await state(p);
  const id = s.db.orders[0].id;
  assert.equal(s.db.orders[0].center, "FAB");
  assert.equal(
    s.db.budgetReport.balances[0].reserved,
    s.db.orders[0].lines[0].qty * 1200,
  );
  await click(r, id);
  await approve(r);
  await r.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await click(p, "Purchase orders");
  await p.waitForFunction(() =>
    document.querySelector("tbody tr").innerText.includes("Approved"),
  );
  await click(p, id);
  await click(p, "Mark issued");
  await wait(desk, id);
  const n = (await state(p)).db.sync.included[0].qty;
  const issued = await state(p);
  assert.equal(
    (
      await post(p, {
        revision: issued.revision,
        uid: issued.user.id,
        type: "invite",
        role: "Supplier",
        supplier: "Vendor Test",
        name: "Vendor Shipping",
        login: "shipping",
        password: pass,
      })
    ).status(),
    200,
  );
  const vendor = watch(await browser.newPage());
  await vendor.goto(base);
  await fill(vendor, "login", "shipping");
  await fill(vendor, "password", pass);
  await click(vendor, "Sign in");
  await wait(vendor, "Latest messages");
  const scoped = await state(vendor);
  assert.equal(scoped.db.tower, undefined);
  assert.deepEqual(
    scoped.db.orders.map((o) => o.id),
    [id],
  );
  assert.ok(
    !scoped.db.inventory && !scoped.db.budgets && !scoped.db.orders[0].center,
  );
  assert.equal(
    await vendor.evaluate(async () => (await fetch("/api/desk/state")).status),
    403,
  );
  await click(vendor, id);
  await click(vendor, "Confirm order");
  await click(vendor, "Confirm delivery");
  await wait(vendor, id + " · Confirmed");
  await desk.waitForFunction(() =>
    document
      .querySelector("#supplierOrders")
      ?.textContent.includes("Confirmed"),
  );
  await p.reload();
  await click(p, id);
  await click(p, "Receive items");
  await fill(p, "q0", "1");
  await fill(p, "landed0", "3.25");
  await p.selectOption("dialog [name=inspect0]", "Inspect");
  await click(p, "Record receipt");
  await wait(p, "Partial");
  const receiptEvent = (await state(p)).db.movements[0];
  assert.equal(receiptEvent.cost.fifo, 1525);
  assert.equal(receiptEvent.landed, 325);
  await desk.waitForFunction(
    (sku) =>
      [...document.querySelectorAll("#valueRows tbody tr")].some(
        (tr) =>
          tr.cells[0].textContent === sku &&
          tr.cells[2].textContent.includes("15.25") &&
          tr.cells[3].textContent.includes("15.25"),
      ),
    receiptEvent.sku,
  );
  await desk.waitForFunction(
    (n) =>
      document.querySelector("#schedule tbody td:nth-child(4)")?.textContent ===
      String(n - 1),
    n,
  );
  await click(p, "Receive items");
  await click(p, "Record receipt");
  await desk.waitForFunction(
    () =>
      document.querySelector("#schedule tbody td:nth-child(4)")?.textContent ===
      "0",
  );
  await desk.waitForSelector("#qualityRows", { state: "attached" });
  const qc = (await state(p)).db.quality[0];
  assert.equal(qc.status, "Pending inspection");
  await p.keyboard.press("Escape");
  await click(p, "Quality");
  await click(p, qc.id);
  await click(p, "Record inspection");
  await fill(p, "accepted", "1");
  await fill(p, "findings", "Checked dimensions");
  await click(p, "Record inspection");
  await wait(p, "Accepted");
  await desk.waitForSelector("#qualityRows", { state: "detached" });
  await vendor.reload();
  await wait(vendor, "Latest messages");
  await click(vendor, id);
  await click(vendor, "Submit invoice");
  await fill(vendor, "id", "TEST-01");
  await click(vendor, "Send invoice");
  await wait(vendor, "TEST-01 submitted");
  await desk.waitForFunction(() =>
    document
      .querySelector("#supplierOrders")
      ?.textContent.includes("Submitted"),
  );
  await p.reload();
  await click(p, qc.id);
  await click(p, "View order");
  await p
    .locator("dialog")
    .getByRole("button", { name: "Supplier activity", exact: true })
    .click();
  await click(p, "Review invoice");
  await click(p, "Accept for matching");
  await wait(p, "TEST-01 · Accepted");
  await click(p, qc.id);
  await click(p, "View order");
  await click(p, "Invoice");
  await fill(p, "id", "TEST-01");
  await fill(p, "discount", "2");
  await fill(p, "discountBy", await p.inputValue("dialog [name=invoiceDate]"));
  await click(p, "Save invoice");
  await wait(p, "TEST-01 matched");
  await click(p, "Invoices");
  await click(p, "TEST-01");
  await click(p, "Post invoice");
  await click(p, "Confirm posting");
  await wait(p, "TEST-01 posted · GL-2");
  await click(p, "TEST-01");
  await click(p, "Schedule payment");
  await click(p, "Save payment date");
  await wait(p, "Scheduled");
  await desk.waitForFunction(() =>
    [...document.querySelectorAll("#cashMonths tbody tr")].some(
      (tr) => Number(tr.cells[1].textContent) > 0,
    ),
  );
  await click(p, "Cash forecast");
  await wait(p, "Orders and invoices");
  await p.keyboard.press("Escape");
  await click(p, "TEST-01");
  await click(p, "Mark paid");
  await fill(p, "reference", "Settlement-01");
  await click(p, "Confirm payment");
  await wait(p, "TEST-01 marked paid");
  await p.reload();
  await wait(p, "TEST-01");
  s = await state(p);
  assert.equal(s.db.invoices[0].status, "Paid");
  assert.equal(s.db.journals.length, 3);
  await desk.waitForFunction(() =>
    [...document.querySelectorAll("#ledgerMonths tbody tr")].some(
      (tr) =>
        Number(tr.cells[4].textContent) === 3.25 &&
        Number(tr.cells[5].textContent) > 0,
    ),
  );
  await click(p, "Treasury");
  await click(p, "Add account");
  await fill(p, "name", "Operating");
  await fill(p, "balance", "250000");
  await click(p, "Save account");
  await wait(p, "Added account Operating");
  await desk.waitForFunction(() =>
    document
      .querySelector("#treasurySummary")
      ?.textContent.includes("1 accounts"),
  );
  await click(p, "General ledger");
  const journalDownload = p.waitForEvent("download");
  await click(p, "Export Journals");
  assert.equal(
    (await journalDownload).suggestedFilename(),
    "Journals-All months.csv",
  );
  await click(p, "Connectors");
  await click(p, "Review SQLite");
  await click(p, "Send journals");
  await wait(p, "Delivered 3 journals");
  await click(p, "General ledger");
  await click(p, "Exchange rates");
  await fill(p, "currency", "EUR");
  await fill(p, "rate", "1.2");
  await fill(p, "source", "Test");
  await click(p, "Save rate");
  await wait(p, "EUR exchange rate saved");
  await click(p, "General ledger");
  await click(p, "Statements");
  await click(p, "New comparison");
  await p.selectOption("dialog [name=supplier]", "Vendor Test");
  await fill(p, "reference", "Stmt-1");
  await fill(p, "rows", "TEST-01,1.00");
  await click(p, "Compare balances");
  await wait(p, "Stmt-1 reconciled · 1 exceptions");
  await desk.waitForFunction(() =>
    ["EUR = 1.2", "exceptions: 1", "SQLite pending 0"].every((t) =>
      document.querySelector("#ledgerPanel").textContent.includes(t),
    ),
  );
  assert.equal(
    s.db.budgetReport.balances[0].paid,
    s.db.invoices[0].payment.amount,
  );
  assert.equal(s.db.budgetReport.balances[0].committed, 0);
  assert.equal(s.db.orders[0].reviewedBy, reviewer.user.id);
  assert.ok(s.db.history.some((e) => e.by.includes("reviewer")));
  await click(p, "Scorecards");
  await click(p, "Vendor Test");
  await wait(p, "Delivery history");
  const report = p.waitForEvent("download");
  await click(p, "Export PPV");
  assert.equal((await report).suggestedFilename(), "PPV-Vendor Test.csv");
  await click(p, "Review risk");
  await p.selectOption("dialog [name=level]", "High");
  await fill(p, "reason", "Check capacity");
  await click(p, "Save review");
  await p.waitForSelector("dialog", { state: "hidden" });
  await desk.waitForFunction(() =>
    [...document.querySelectorAll("#supplierRows tbody tr")].some(
      (tr) =>
        tr.cells[0].textContent === "Vendor Test" &&
        tr.cells[5].textContent === "High",
    ),
  );
  const openQualification = async () => {
    await click(p, "Qualification");
    await p
      .locator("dialog")
      .getByRole("button", { name: "Vendor Test", exact: true })
      .click();
  };
  await openQualification();
  await click(p, "Start onboarding");
  await fill(p, "insurance", "Liability");
  await fill(p, "minimum", "1000");
  await click(p, "Start onboarding");
  await wait(p, "Vendor Test · Onboarding started");
  await desk.waitForFunction(() =>
    document.querySelector("#supplierRows").textContent.includes("On hold"),
  );
  await vendor.reload();
  await click(vendor, "Compliance documents");
  await click(vendor, "Complete profile");
  await fill(vendor, "contact", "Shipping");
  await fill(vendor, "registration", "REG-001");
  await fill(vendor, "address", "Test address");
  await fill(vendor, "email", "test@example.invalid");
  await click(vendor, "Submit profile");
  await wait(vendor, "Vendor Test · Profile submitted");
  await click(vendor, "Compliance documents");
  await click(vendor, "Upload Liability");
  await fill(vendor, "issuer", "Example Insurance");
  await fill(vendor, "reference", "POL-1");
  await fill(vendor, "expiry", day(25));
  await fill(vendor, "limit", "2000");
  const bytes = readFileSync("desktop.png");
  await vendor.setInputFiles("#evidenceFile", {
    name: "test.png",
    mimeType: "image/png",
    buffer: bytes,
  });
  await click(vendor, "Submit evidence");
  await vendor.waitForSelector("dialog", { state: "hidden" });
  const doc = (await state(vendor)).db.compliance.documents[0];
  await p.reload();
  await openQualification();
  const dl = p.waitForEvent("download");
  await p.locator("dialog a[download]").first().click();
  assert.deepEqual(readFileSync(await (await dl).path()), bytes);
  await click(p, "Verify");
  await fill(p, "confirmation", "Private verification reference");
  await fill(p, "feedback", "Confirmed");
  await click(p, "Confirm verification");
  await wait(p, "Vendor Test · " + doc.id + " Verified");
  assert.ok(
    !JSON.stringify(await state(vendor)).includes(
      "Private verification reference",
    ),
  );
  await openQualification();
  await click(p, "Qualify supplier");
  await fill(p, "reason", "Approved scope");
  await click(p, "Record decision");
  await wait(p, "Vendor Test · Qualified");
  await desk.waitForFunction(() =>
    [...document.querySelectorAll("#supplierRows tbody tr")].some(
      (tr) =>
        tr.cells[0].textContent === "Vendor Test" &&
        tr.cells[7].textContent === "Qualified" &&
        tr.cells[9].textContent === "Allowed",
    ),
  );
  const openDevelopment = async () => {
    await click(p, "Development");
    await p
      .locator("dialog")
      .getByRole("button", { name: "Vendor Test", exact: true })
      .click();
  };
  await openDevelopment();
  await click(p, "Schedule audit");
  await fill(p, "title", "Shipping process");
  await fill(p, "owner", "Quality lead");
  await click(p, "Save audit");
  await wait(p, "Vendor Test · AUD-1 Scheduled");
  await openDevelopment();
  await click(p, "AUD-1");
  await click(p, "Record audit");
  await p.selectOption("dialog [name=outcome]", "Finding");
  await fill(p, "notes", "Internal audit test");
  await fill(p, "title", "Improve labeling");
  await fill(p, "owner", "Shipping");
  await click(p, "Save result");
  await wait(p, "Vendor Test · AUD-1 Follow-up");
  await vendor.reload();
  assert.ok(
    !JSON.stringify(await state(vendor)).includes("Internal audit test"),
  );
  await click(vendor, "Improvement actions");
  await click(vendor, "PLA-2");
  await click(vendor, "Respond to plan");
  for (const n of ["cause", "action", "prevention", "notes"])
    await fill(vendor, n, "Test " + n);
  await click(vendor, "Submit response");
  await wait(vendor, "Vendor Test · PLA-2 Verify");
  await p.reload();
  await openDevelopment();
  await click(p, "PLA-2");
  await click(p, "Verify effectiveness");
  await fill(p, "notes", "Validated");
  await click(p, "Save verification");
  await wait(p, "Vendor Test · PLA-2 Closed");
  await openDevelopment();
  await click(p, "Evaluate supplier");
  await fill(p, "title", "Q4");
  for (const n of ["quality", "delivery", "service", "value"])
    await fill(p, n, "4");
  await fill(p, "notes", "Internal report");
  await click(p, "Save evaluation");
  await wait(p, "Vendor Test · EVA-3 Recorded");
  await openDevelopment();
  await click(p, "EVA-3");
  await click(p, "New goal");
  await fill(p, "title", "Delivery coaching");
  await fill(p, "owner", "Dispatch");
  await fill(p, "metric", "On time %");
  await fill(p, "baseline", "80");
  await fill(p, "target", "95");
  await click(p, "Set goal");
  await wait(p, "Vendor Test · GOA-4 Active");
  await vendor.reload();
  assert.ok(!JSON.stringify(await state(vendor)).includes("Internal report"));
  await click(vendor, "Improvement actions");
  await click(vendor, "GOA-4");
  await click(vendor, "Record progress");
  await fill(vendor, "value", "97.5");
  await fill(vendor, "notes", "Weekly score");
  await click(vendor, "Save progress");
  await wait(vendor, "Vendor Test · GOA-4 Verify");
  await p.reload();
  await openDevelopment();
  await click(p, "GOA-4");
  await click(p, "Verify effectiveness");
  await fill(p, "notes", "Reviewed delivery log");
  await click(p, "Save verification");
  await wait(p, "Vendor Test · GOA-4 Closed");
  assert.equal(
    (await state(p)).db.scorecards.find((x) => x.name === "Vendor Test")
      .development.achieved,
    1,
  );

  await desk.waitForFunction(() =>
    [...document.querySelectorAll("#supplierRows tbody tr")].some(
      (tr) =>
        tr.cells[0].textContent === "Vendor Test" &&
        tr.cells[10].textContent === "80" &&
        tr.cells[11].textContent === "0" &&
        tr.cells[12].textContent === "0" &&
        tr.cells[13].textContent === "1/1",
    ),
  );
  await click(p, "Valuation");
  await click(p, "STEEL");
  await wait(p, "Remaining FIFO layers");
  await p.keyboard.press("Escape");
  await click(p, "Counts");
  await click(p, "New count");
  await p.selectOption("dialog [name=kind]", "Physical audit");
  await click(p, "Start count");
  await p.waitForSelector("dialog", { state: "hidden" });
  const sheet = (await state(p)).db.counts[0];
  await click(p, sheet.id);
  await fill(p, "n0", String(sheet.lines[0].expected));
  await click(p, "Save progress");
  await p.waitForSelector("dialog", { state: "hidden" });
  await click(p, sheet.id);
  assert.equal(
    await p.inputValue("[name=n0]"),
    String(sheet.lines[0].expected),
  );
  for (const [i, line] of sheet.lines.entries())
    await fill(p, "n" + i, String(line.expected));
  await fill(p, "reason", "All verified");
  await click(p, "Submit count");
  await wait(p, "Matched");
  await click(p, sheet.id);
  const exported = p.waitForEvent("download");
  await click(p, "Export variances");
  assert.equal(
    (await exported).suggestedFilename(),
    sheet.id + "-variances.csv",
  );
  await p.keyboard.press("Escape");
  await click(p, "Inventory");
  await click(p, "STEEL");
  await click(p, "Record movement");
  await p.selectOption("dialog [name=kind]", "Count");
  await fill(p, "qty", "13");
  await fill(p, "reason", "Cycle count");
  await click(p, "Post movement");
  await p.waitForSelector("dialog", { state: "hidden" });
  const adjustment = (await state(p)).db.counts[0];
  assert.equal(adjustment.status, "Pending approval");
  await desk.waitForFunction(
    (id) => document.querySelector("#balances").textContent.includes(id),
    adjustment.id,
  );
  await r.locator("aside [title=Approvals]").click();
  await click(r, adjustment.id);
  await click(r, "Approve adjustment");
  await fill(r, "reason", "Verified count");
  await click(r, "Confirm adjustment");
  await desk.waitForFunction(
    () =>
      document.querySelector("#balances tbody td:nth-child(2)")?.textContent ===
      "13",
  );
  await p.reload();
  await click(p, "STEEL");
  await click(p, "Edit rules");
  await fill(p, "price", "2");
  await p.selectOption("dialog [name=mode]", "Automatic");
  await click(p, "Save item");
  await desk.waitForFunction(() =>
    document
      .querySelector("#balances tbody td:last-child")
      ?.textContent.startsWith("PR-"),
  );
  await p.reload();
  await wait(p, "In progress");
  const stocked = (await state(p)).db;
  assert.equal(stocked.requests.filter((x) => x.automatic).length, 1);
  assert.equal(stocked.requests[0].status, "Requested");
  assert.equal(stocked.inventory.find((x) => x.id === "STEEL").onHand, 13);
  await click(p, "View warehouses");
  await click(p, "Add warehouse");
  await fill(p, "code", "WEST");
  await fill(p, "name", "West dock");
  await click(p, "Save warehouse");
  await wait(p, "WEST · West dock");
  await click(p, "Add bin");
  await p.selectOption("dialog [name=site]", "WEST");
  await fill(p, "code", "QA");
  await p.selectOption("dialog [name=availability]", "Hold");
  await click(p, "Save bin");
  await wait(p, "QA");
  await click(p, "Inventory");
  await click(p, "STEEL");
  await click(p, "Transfer");
  await p.selectOption("dialog [name=to]", "WEST/QA");
  await fill(p, "qty", "4");
  await fill(p, "reason", "Inspection");
  await click(p, "Post transfer");
  await desk.waitForFunction(
    () =>
      document.querySelector("#balances tbody td:nth-child(4)")?.textContent ===
      "9",
  );
  await desk.locator("#inventoryBins summary").click();
  await wait(desk, "WEST/QA");
  const moved = (await state(p)).db;
  const steel = moved.inventory.find((x) => x.id === "STEEL");
  assert.deepEqual(steel.balances, { "MAIN/GENERAL": 9, "WEST/QA": 4 });
  assert.equal(steel.onHand, 13);
  assert.equal(moved.requests.filter((x) => x.automatic).length, 1);
  assert.equal(moved.movements[0].reference, moved.movements[1].reference);
  await click(p, "STEEL");
  await click(p, "Edit rules");
  await p.selectOption("[name=tracking]", "Lot + serial");
  await p.selectOption("[name=rotation]", "FEFO");
  await click(p, "Save item");
  await desk.waitForFunction(
    () =>
      document.querySelector("#balances tbody td:nth-child(4)")?.textContent ===
      "0",
  );
  await click(p, "STEEL");
  await click(p, "Record movement");
  await fill(p, "qty", "2");
  await fill(p, "reason", "Opening inventory");
  await fill(p, "lot", "B-100");
  await fill(p, "serials", "UNIT001,UNIT002");
  await fill(p, "expiry", "2099-12-31");
  await click(p, "Post movement");
  await desk.waitForFunction(
    () =>
      document.querySelector("#balances tbody td:nth-child(4)")?.textContent ===
      "2",
  );
  await desk.locator("#tracePanel summary").click();
  await wait(desk, "UNIT002");
  await click(p, "Traceability");
  await click(p, "Scan barcode");
  const png = await p.evaluate(() => {
    const matrix = new ZXing.QRCodeWriter().encode(
      "UNIT001",
      ZXing.BarcodeFormat.QR_CODE,
      240,
      240,
      new Map(),
    );
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 240;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 240, 240);
    ctx.fillStyle = "black";
    for (let y = 0; y < 240; y++)
      for (let x = 0; x < 240; x++)
        if (matrix.get(x, y)) ctx.fillRect(x, y, 1, 1);
    return canvas.toDataURL().split(",")[1];
  });
  await p.locator("#scanFile").setInputFiles({
    name: "unit.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await p.locator("dialog[open] h2").filter({ hasText: "UNIT001" }).waitFor();
  await click(p, "Place hold");
  await fill(p, "reason", "Quality review");
  await click(p, "Confirm");
  await desk.waitForFunction(
    () =>
      document.querySelector("#balances tbody td:nth-child(4)")?.textContent ===
      "0",
  );
  await click(p, "Scan barcode");
  await p.locator("#scanCode").fill("UNIT002");
  await p.locator("#scanCode").press("Enter");
  await click(p, "Release hold");
  await fill(p, "reason", "Inspected");
  await click(p, "Confirm");
  await desk.waitForFunction(
    () =>
      document.querySelector("#balances tbody td:nth-child(4)")?.textContent ===
      "2",
  );
  await click(p, "Invoices");
  await p.getByRole("heading", { name: "Bills in Ledger" }).waitFor();
  const sample = (await state(p)).db;
  const old = sample.invoices.find((i) => !i.lines && invoiceStatus(sample, i) === "Matched");
  assert.ok(old);
  await click(p, old.id);
  await fill(p, "extras", "8.50");
  await click(p, "Save invoice");
  await wait(p, old.id + " matched");
  await click(p, old.id);
  await click(p, "Mark paid");
  await wait(p, old.id + " marked paid");
  const settled = (await state(p)).db.invoices.find(i => i.id === old.id);
  assert.equal(settled.status, "Paid");
  assert.equal(settled.extras, 8.5);
  await click(p, old.id);
  await p.getByText(/other charges \$8\.50/).waitFor();
  await p.keyboard.press("Escape");
  const command = async (page, x) => {
    const now = await state(page);
    const body = { ...x, revision: now.revision, uid: now.user.id };
    assert.equal((await post(page, body)).status(), 200);
    return (await state(page)).db;
  };
  const line = { item: "Cable", qty: 10, unit: "ea", price: 5 };
  const paper = {
    supplier: "Example",
    category: "General",
    due: "2099-01-01",
    requester: "Test Admin",
    lines: [line],
  };
  const pr = (await command(p, { type: "document", kind: "PR", data: paper }))
    .requests[0].id;
  const review = (id, status) => command(r, { type: "transition", id, status });
  await review(pr, "Approved");
  const draft = async () =>
    (
      await command(p, {
        type: "document",
        kind: "PO",
        data: paper,
        request: pr,
      })
    ).orders[0].id;
  const doomed = await draft();
  const send = (id, status) => command(p, { type: "transition", id, status });
  await send(doomed, "Cancelled");
  await p.reload();
  await click(p, "Requisitions");
  await click(p, pr);
  await click(p, "Reopen request");
  await wait(p, "Create purchase order");
  const partial = await draft();
  await send(partial, "Pending approval");
  await review(partial, "Rejected");
  await p.reload();
  await click(p, "Purchase orders");
  await click(p, partial);
  await wait(p, "Edit");
  assert.equal(
    await p.getByRole("button", { name: "Submit for approval" }).count(),
    0,
  );
  await click(p, "Edit");
  await click(p, "Save draft");
  await click(p, "Submit for approval");
  await wait(p, "Requires an independent approver.");
  await review(partial, "Approved");
  await send(partial, "Issued");
  await command(p, { type: "receive", id: partial, data: { q0: 8 } });
  await p.reload();
  await click(p, partial);
  await click(p, "Close short");
  await fill(p, "reason", "Supplier discontinued it");
  await click(p, "Close order");
  await wait(p, "Total $40.00");
  await wait(p, "of 10");
  await p.keyboard.press("Escape");
  const extra = { ...line, item: "Second item", qty: 1 };
  const oops = (
    await command(p, {
      type: "document",
      kind: "PO",
      data: { ...paper, lines: [line, extra] },
    })
  ).orders[0].id;
  await send(oops, "Pending approval");
  await review(oops, "Approved");
  await send(oops, "Issued");
  await command(p, { type: "receive", id: oops, data: { q0: 10, q1: 0 } });
  await p.reload();
  await click(p, oops);
  await p.getByRole("button", { name: /^Undo GR-/ }).click();
  await fill(p, "reason", "Counted the wrong box");
  await click(p, "Undo receipt");
  await p.getByText(/^GR-.*Undone/).waitFor();
  await wait(p, "Issued");
  await p.keyboard.press("Escape");
  const unwanted = (
    await command(p, {
      type: "document",
      kind: "PR",
      data: { ...paper, lines: [line, extra] },
    })
  ).requests[0].id;
  await p.reload();
  await click(p, "Requisitions");
  await p.locator("#q").fill("second item");
  await click(p, unwanted);
  await click(p, "Withdraw request");
  await fill(p, "reason", "Changed my mind");
  await click(p, "Withdraw");
  await wait(p, "Withdrawn");
  await p.keyboard.press("Escape");
  await click(p, "Settings");
  await click(p, "Edit rules");
  await fill(p, "second", "100");
  await fill(p, "maximum", "500");
  await click(p, "Save rules");
  await p.getByText(/Two reviewers from/).waitFor();
  await click(p, "Purchase orders");
  await click(p, "New purchase order");
  await fill(p, "supplier", "Example");
  await fill(p, "item", "Service");
  await fill(p, "price", "501");
  await click(p, "Save draft");
  await p.getByText(/Above the current order limit/).waitFor();
  assert.equal(
    await p.getByRole("button", { name: "Submit for approval" }).count(),
    0,
  );
  await click(p, "Edit");
  await fill(p, "price", "100");
  await click(p, "Save draft");
  await click(p, "Submit for approval");
  await wait(p, "0 of 2 approvals · Two independent reviewers required.");
  await p.keyboard.press("Escape");
  const elsewhere = async (x) => {
    const now = await state(p);
    const body = { ...x, revision: now.revision, uid: now.user.id };
    assert.equal((await post(p, body)).status(), 200);
  };
  const vendorEdit = (name, terms, id) => ({
    type: "vendor",
    id,
    data: { name, category: "Parts", terms, email: "", contact: "", notes: "" },
  });
  await elsewhere(vendorEdit("Shared Vendor", "Net 30"));
  await p.reload();
  await click(p, "Suppliers");
  await click(p, "Import list");
  const choose = (text) =>
    p.setInputFiles("#list", {
      name: "suppliers.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(text),
    });
  await choose("Name,Category\nListed Vendor,Parts\n,Tools\n");
  await p.getByText(/Row 3: Name is empty/).waitFor();
  await choose("Name,Category\nListed Vendor,Parts\nShared Vendor,Tools\n");
  await wait(p, "1 to add · 1 already here");
  await click(p, "Import suppliers");
  await wait(p, "Listed Vendor");
  const openVendor = () =>
    p.locator("tbody tr").filter({ hasText: "Shared Vendor" }).click();
  await openVendor();
  await fill(p, "notes", "Typed notes");
  await elsewhere(vendorEdit("Unrelated Vendor", "Net 30"));
  await click(p, "Save supplier");
  await wait(p, "Shared Vendor saved");
  const shared = async () =>
    (await state(p)).db.suppliers.find((v) => v.name === "Shared Vendor");
  assert.equal((await shared()).notes, "Typed notes");
  await openVendor();
  await fill(p, "notes", "Second edit");
  await elsewhere(vendorEdit("Shared Vendor", "Net 60", "Shared Vendor"));
  for (let i = 0; i < 2; i++) {
    await click(p, "Save supplier");
    await p.getByText(/Someone else changed this record/).waitFor();
    assert.equal(await p.inputValue("dialog [name=notes]"), "Second edit");
    assert.equal((await shared()).terms, "Net 60");
  }
  p.once("dialog", (d) => d.accept());
  await click(p, "Close");
  await p.waitForSelector("dialog", { state: "hidden" });
  // An unrelated record with the same ID as this invoice must not block it.
  const now = (await state(p)).db;
  const target = now.invoices.find((i) => i.status === "Unpaid");
  const twin = now.orders.find((o) => o.status === "Draft").id;
  await elsewhere({
    type: "invoice",
    id: target.id,
    data: { ...target, id: twin },
  });
  await p.reload();
  await click(p, "Invoices");
  await click(p, twin);
  await fill(p, "extras", "2");
  await elsewhere({ type: "transition", id: twin, status: "Cancelled" });
  await click(p, "Save invoice");
  await p
    .getByText(new RegExp("^" + twin + " (awaiting|matched|on hold)"))
    .waitFor();
  await click(p, "Purchase orders");
  await click(p, "New purchase order");
  await click(p, "+ Add line");
  let warned = false;
  p.once("dialog", (d) => {
    warned = true;
    return d.accept();
  });
  await p.keyboard.press("Escape");
  await p.waitForSelector("dialog", { state: "hidden" });
  assert.ok(warned);
  await click(p, "Suppliers");
  await openVendor();
  await fill(p, "notes", "Second edit");
  let asked = 0;
  const answer = (accept) =>
    p.once("dialog", (d) => {
      asked++;
      return accept ? d.accept() : d.dismiss();
    });
  for (let i = 0; i < 3; i++) {
    answer(false);
    await p.keyboard.press("Escape");
    assert.equal(await p.inputValue("dialog [name=notes]"), "Second edit");
  }
  answer(true);
  await click(p, "Close");
  await p.waitForSelector("dialog", { state: "hidden" });
  assert.equal(asked, 4);
  await openVendor();
  assert.equal(await p.inputValue("dialog [name=terms]"), "Net 60");
  await p.keyboard.press("Escape");
  await p.waitForSelector("dialog", { state: "hidden" });
  assert.equal(asked, 4);
  await click(p, "Settings");
  await click(p, "Second Reviewer");
  await p.selectOption("[name=active]", "Disabled");
  await click(p, "Save access");
  await wait(p, "Disabled");
  await wait(r, "Sign in");
  assert.equal(
    await r.evaluate(async () => (await fetch("/api/state")).status),
    401,
  );
  await click(p, "Edit rules");
  await p.selectOption("[name=approver]", "Admins can approve their own");
  await fill(p, "second", "");
  await click(p, "Save rules");
  await p.getByText(/Admins can approve their own submissions/).waitFor();
  await click(p, "Requisitions");
  await click(p, "New requisition");
  await fill(p, "item", "Own request");
  await fill(p, "price", "5");
  await click(p, "Submit request");
  await click(p, "Approve");
  await click(p, "Create purchase order");
  await fill(p, "supplier", "Own Supplier");
  await click(p, "Place order");
  await wait(p, "Issued");
  await click(p, "Receive items");
  await click(p, "Record receipt");
  await wait(p, "Received");
  assert.deepEqual(
    (await state(p)).db.history
      .slice(1, 6)
      .map((h) => h.event.replace(/^PO-\d+/, "PO")),
    [
      "PO · Order placed",
      "PO · Issued",
      "PO · Approved",
      "PO · Pending approval",
      "PO draft saved",
    ],
  );
  await p.keyboard.press("Escape");
  await click(p, "Invoices");
  await click(p, "Demand Desk");
  await click(p, "Remove plan");
  await click(p, "Remove");
  await p.getByText(/^Open Demand Desk to load a shared plan/).waitFor();
  await desk.getByText(/^No shared plan/).waitFor();
  assert.ok(await desk.locator("#uplift").isDisabled());
  await click(p, "Inventory");
  await click(p, "Add item");
  for (const [k, v] of Object.entries({
    id: "TYPO",
    name: "Mistyped",
    supplier: "Test",
  }))
    await fill(p, k, v);
  await click(p, "Save item");
  await click(p, "TYPO");
  await click(p, "Remove item");
  await click(p, "Remove");
  await wait(p, "TYPO · Item removed · 0 ea");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(base + "/#Overview");
  await wait(p, "Purchasing overview");
  await p.screenshot({ path: "mobile.png", fullPage: true });
  assert.deepEqual(errors, []);
  console.log(
    "Passed across admin, approver and supplier sessions and " +
      (checkout ? "separate" : "bundled") +
      " Demand Desk",
  );
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
  other?.close();
  other?.closeAllConnections();
}
