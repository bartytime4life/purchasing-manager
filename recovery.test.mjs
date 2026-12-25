import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

const password = "a long test password";
const next = "a new test password";

test("a recovery code lets the only Admin back in, once, and nobody without it", async (t) => {
  process.env.CENTRAL_BACKUP_ON_START = "0";
  process.env.PURCHASING_DB = ":memory:";
  delete process.env.PUBLIC_ORIGIN;
  const { api } = await import("./api.mjs");
  const server = createServer((req, res) =>
    api(req, res, new URL(req.url, "http://local").pathname),
  );
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  const browser = () => {
    let cookie = "";
    return async (path, body, status = 200) => {
      const res = await fetch(origin + "/api/" + path, {
        method: body ? "POST" : "GET",
        headers: { cookie, origin, "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
      const data = await res.json();
      assert.equal(res.status, status, path + ": " + data.error);
      cookie = res.headers.get("set-cookie")?.split(";")[0] ?? cookie;
      return data;
    };
  };
  const [pat, bo, desk, stranger] = Array.from({ length: 4 }, browser);
  const change = async (who, command) => {
    const { revision, user } = await who("state");
    return who("change", { ...command, revision, uid: user.id });
  };
  await pat("setup", { login: "pat", name: "Pat", mode: "blank", password });
  await change(pat, {
    ...{ type: "invite", name: "Bo", login: "bo", role: "Buyer" },
    password,
  });
  await bo("login", { login: "bo", password });
  await bo("recovery", { current: password }, 403);
  await stranger("recovery", { current: password }, 401);
  // A screen left open is not enough to make a code.
  await pat("recovery", { current: "wrong" }, 400);
  assert.equal((await pat("state")).recovery, null);
  const { code: first } = await pat("recovery", { current: password });
  const { code, state } = await pat("recovery", { current: password });
  assert.match(code, /^([0-9a-f]{4}-){4}[0-9a-f]{4}$/);
  assert.ok(Date.parse(state.recovery));
  assert.ok(!JSON.stringify(state).includes(code));
  assert.equal((await bo("state")).recovery, null);
  const recover = (who, status, more) =>
    who("recover", { login: "pat", code, password: next, ...more }, status);
  for (const more of [{ code: first }, { code: "" }, { login: "bo" }, { login: "nobody" }])
    await recover(stranger, 401, more);
  await recover(stranger, 400, { password: "short" });
  await stranger("state", undefined, 401);
  const back = await recover(desk, 200, {
    ...{ login: "PAT", code: " " + code.toUpperCase() },
  });
  assert.equal(back.user.role, "Admin");
  assert.equal(back.user.hash, undefined);
  assert.equal(back.recovery, null);
  await pat("state", undefined, 401);
  await recover(stranger, 401);
  await stranger("login", { login: "pat", password }, 401);
  await stranger("login", { login: "pat", password: next });

  // Another Admin who resets or disables the account also cancels its code.
  await change(desk, {
    ...{ type: "invite", name: "Lee", login: "lee", role: "Admin" },
    password,
  });
  const lee = browser();
  await lee("login", { login: "lee", password });
  const { code: other } = await lee("recovery", { current: password });
  const { id } = (await desk("state")).users.find((u) => u.login === "lee");
  await change(desk, {
    ...{ type: "account", id, role: "Admin", active: true },
    password: next,
  });
  await recover(stranger, 401, { login: "lee", code: other });
});
