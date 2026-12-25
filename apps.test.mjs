// Links to the other apps, and what is said about the files each one shares.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:net";
import { once } from "node:events";
import { addresses, openNow, running, siblings } from "./apps.mjs";

test("apps open at their usual ports unless an address is set", () => {
  assert.deepEqual(addresses({}), {
    barta: "http://127.0.0.1:4300",
    sales: "http://127.0.0.1:4360",
    desk: "http://127.0.0.1:4387",
    shipping: "http://127.0.0.1:4340",
    ledger: "http://127.0.0.1:8766",
    operations: "http://127.0.0.1:4350",
    workflow: "http://127.0.0.1:4370",
    maintenance: "http://127.0.0.1:4388",
    safety: "http://127.0.0.1:4410",
    training: "http://127.0.0.1:4400",
    payroll: "http://127.0.0.1:4420",
    portal: "http://127.0.0.1:4430",
    support: "http://127.0.0.1:4440",
  });
  // Another device can't use an address on this computer.
  const PUBLIC_ORIGIN = "https://buy.example.internal";
  const PURCHASING_SALES_URL = "https://sales.example.internal";
  assert.deepEqual(addresses({ PUBLIC_ORIGIN, PURCHASING_SALES_URL }), {
    sales: PURCHASING_SALES_URL,
  });
  assert.equal(
    addresses({ PURCHASING_DESK_URL: "http://127.0.0.1:4500" }).desk,
    "http://127.0.0.1:4500",
  );
  // B.A.R.T.A's page used to be called Mainspring.
  const PURCHASING_MAINSPRING_URL = "http://127.0.0.1:4600";
  assert.equal(
    addresses({ PURCHASING_MAINSPRING_URL }).barta,
    PURCHASING_MAINSPRING_URL,
  );
  assert.equal(
    addresses({
      PURCHASING_MAINSPRING_URL,
      PURCHASING_BARTA_URL: "http://127.0.0.1:4700",
    }).barta,
    "http://127.0.0.1:4700",
  );
  for (const url of [
    "https://sales.example.internal/",
    "http://sales.example.internal",
    "http://127.0.0.1.example.com",
    "javascript:alert(1)",
    "sales",
  ])
    assert.throws(
      () => addresses({ PURCHASING_SALES_URL: url }),
      /PURCHASING_SALES_URL must be/,
      url,
    );
});

test("each app shows whether its files could be read", () => {
  const feed = (shared, error = null) => ({
    shared: () => shared,
    error: () => error,
  });
  const list = siblings(addresses({}), {
    desk: [feed(true), feed(true, "a file is missing")],
    shipping: [feed(false), feed(true)],
    ledger: [feed(false)],
  });
  assert.deepEqual(
    list
      .filter((a) => a.reads || a.about === "Reads what this app shares")
      .map((a) => [a.app, a.reads, a.shared, a.error]),
    [
      ["sales", false, false, null],
      ["desk", true, true, "a file is missing"],
      ["shipping", true, true, null],
      ["ledger", true, false, null],
      ["operations", false, false, null],
      ["workflow", false, false, null],
      ["support", false, false, null],
    ],
  );
  // Every app that isn't read here says what it does instead.
  assert.ok(list.every((a) => a.reads !== !!a.about));
});

test("an app on this computer is open or closed, and one elsewhere is unknown", async (t) => {
  const app = createServer().listen(0, "127.0.0.1");
  await once(app, "listening");
  const url = "http://127.0.0.1:" + app.address().port;
  t.after(() => app.close());
  assert.equal(await running(url), true);
  const found = await openNow({
    sales: url,
    desk: "https://desk.example.internal",
  });
  assert.equal(found.sales, true);
  assert.equal(found.desk, null);
  assert.equal(found.payroll, null);
  app.close();
  await once(app, "close");
  assert.equal(await running(url), false);
});
