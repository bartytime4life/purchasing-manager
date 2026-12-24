import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

test("another address reaches the planning data only when DESK_ORIGIN names it", async () => {
  process.env.CENTRAL_BACKUP_ON_START = "0";
  process.env.PURCHASING_DB = ":memory:";
  delete process.env.PUBLIC_ORIGIN;
  delete process.env.DESK_ORIGIN;
  const { api } = await import("./api.mjs");
  const server = createServer((req, res) =>
    api(req, res, new URL(req.url, "http://local").pathname),
  );
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = "http://127.0.0.1:" + server.address().port;
  const ask = (origin, path = "/api/desk/revision") =>
    fetch(base + path, { headers: origin ? { origin } : {} });
  const planner = "http://127.0.0.1:3000";
  try {
    const refused = await ask(planner);
    assert.equal(refused.status, 403);
    assert.equal(refused.headers.get("access-control-allow-origin"), null);
    const own = await ask();
    assert.equal(own.status, 401);
    assert.equal(own.headers.get("access-control-allow-origin"), null);
    process.env.DESK_ORIGIN = planner;
    const allowed = await ask(planner);
    assert.equal(allowed.status, 401);
    assert.equal(allowed.headers.get("access-control-allow-origin"), planner);
    assert.equal((await ask("http://127.0.0.1:3001")).status, 403);
    assert.equal((await ask(planner, "/api/revision")).status, 403);
  } finally {
    delete process.env.DESK_ORIGIN;
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
  }
});
