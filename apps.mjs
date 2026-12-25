// The other apps of B.A.R.T.A: where each one opens, whether it is open now, and whether
// the files it shares could be read. Each address is a link only. Nothing is sent there.
import { connect } from "node:net";

const reads = "Reads what this app shares";
const known = [
  ["barta", "B.A.R.T.A", 4300, "Starts and opens every app"],
  ["sales", "Sales", 4360, reads],
  ["desk", "Production Demand Desk", 4387],
  ["shipping", "Shipping & Receiving", 4340],
  ["ledger", "Ledger", 8766],
  ["operations", "Operations", 4350, reads],
  ["workflow", "Workflow", 4370, reads],
  [
    "maintenance",
    "Maintenance",
    4388,
    "Asks the buyer for spare parts in Workflow",
  ],
  ["safety", "Compliance & Safety", 4410, "Keeps its own records"],
  [
    "training",
    "Continuing Education & Training",
    4400,
    "Keeps its own records",
  ],
  ["payroll", "Payroll", 4420, "Keeps its own records"],
  ["portal", "Employee Portal", 4430, "Keeps its own records"],
  ["support", "Product Support", 4440, reads],
];
const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

// PURCHASING_SALES_URL and so on. Without one, an app is expected at its usual port on
// this computer. Those addresses mean nothing on another device, so they are
// left out when people connect through PUBLIC_ORIGIN.
export function addresses(env) {
  const found = {};
  for (const [app, , port] of known) {
    let name = "PURCHASING_" + app.toUpperCase() + "_URL";
    // B.A.R.T.A used to be called Mainspring. An address set then still works.
    if (app === "barta" && !env[name]) name = "PURCHASING_MAINSPRING_URL";
    const value = env[name];
    if (value) {
      if (
        !URL.canParse(value) ||
        new URL(value).origin !== value ||
        !(value.startsWith("https://") || local.test(value))
      )
        throw Error(
          name +
            " must be an HTTPS address, or one on this computer, without a trailing slash",
        );
      found[app] = value;
    } else if (!env.PUBLIC_ORIGIN) found[app] = "http://127.0.0.1:" + port;
  }
  return found;
}

// `feeds` holds what is read from each app that shares files with this one.
export const siblings = (links, feeds) =>
  known.map(([app, name, , about]) => ({
    app,
    name,
    about: about ?? null,
    url: links[app] ?? null,
    reads: Object.hasOwn(feeds, app),
    shared: !!feeds[app]?.some((f) => f.shared()),
    error: feeds[app]?.map((f) => f.error()).find(Boolean) ?? null,
  }));

// Only this computer is asked. null means the app is somewhere else, so nobody can tell.
export function running(url, wait = 600) {
  if (!url || !local.test(url)) return Promise.resolve(null);
  const { hostname, port } = new URL(url);
  return new Promise((done) => {
    const socket = connect({ host: hostname, port: +port || 80 });
    const finish = (answer) => {
      socket.destroy();
      done(answer);
    };
    socket.setTimeout(wait, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}
export const openNow = async (links) =>
  Object.fromEntries(
    await Promise.all(
      known.map(async ([app]) => [app, await running(links[app])]),
    ),
  );
