import watchUpdates from "./suite-restart.cjs";
import requestStartupBackup from "./central-backup.cjs";
import { pathToFileURL } from "node:url";
import http from "node:http";
import https from "node:https";
import { readFileSync } from "node:fs";
import { api } from "./api.mjs";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
const types = {
  html: "text/html",
  svg: "image/svg+xml",
  css: "text/css",
  mjs: "text/javascript",
  js: "text/javascript",
  json: "application/json",
  woff2: "font/woff2",
  md: "text/markdown; charset=utf-8",
  png: "image/png",
};
const port = Number(process.env.PORT || 4320);
const url = "http://127.0.0.1:" + port;
const origin = process.env.PUBLIC_ORIGIN;
if (
  origin &&
  (!origin.startsWith("https://") || new URL(origin).origin !== origin)
)
  throw Error("PUBLIC_ORIGIN must be an HTTPS origin without a trailing slash");
async function serve(req, res) {
  let file = req.url.split("?")[0];
  const hosts = ["127.0.0.1:" + port, "localhost:" + port];
  if (process.env.PUBLIC_ORIGIN)
    hosts.push(new URL(process.env.PUBLIC_ORIGIN).host);
  if (!hosts.includes(req.headers.host)) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (file.startsWith("/api/")) return api(req, res, file);
  if (file === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (file === "/") file = "/index.html";
  if (file === "/desk/") file = "/desk/index.html";
  const type = types[file.split(".").pop()];
  try {
    if (
      !type ||
      !/^\/(desk\/[\w.-]+|assets\/[\w.-]+|docs\/(help|reference)\/[\w-]+\.md|docs\/images\/[\w-]+\.png|qwen[.](js|css)|app.mjs|model.mjs|intake.mjs|style.css|index.html)$/.test(
        file,
      )
    )
      throw Error();
    const body = await readFile(new URL("." + file, import.meta.url));
    res.writeHead(200, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
}
const main = Boolean(
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href,
);
const manage = main ? watchUpdates("Purchasing Manager") : (server) => server;
const show = (done = () => {}) => {
  if (!process.argv.includes("--open")) return done();
  execFile("rundll32.exe", ["url.dll,FileProtocolHandler", url], done);
};
export const server = manage(http.createServer(serve)).listen(port, "127.0.0.1", () => {
  if (main) requestStartupBackup();
  console.log(url);
  show();
});
// An automatic update starts the app again without its window. Whoever then opens it
// from the Start menu wants to see the page, not to read that the port is taken.
server.once("error", async (error) => {
  if (error.code !== "EADDRINUSE") throw error;
  const there = await fetch(url + "/api/session", {
    signal: AbortSignal.timeout(4000),
  })
    .then((reply) => reply.json())
    .catch(() => {});
  // The sample company must not stand in for the real app, or the other way round.
  const same = typeof there?.setup === "boolean" && !there.tour === main;
  const text = same
    ? "Already running at " + url
    : `Another program is using port ${port}. Close it, then start this again.`;
  process.stderr.write(text + "\n", () =>
    same ? show(() => process.exit()) : process.exit(1),
  );
});
if (process.env.TLS_KEY || process.env.TLS_CERT) {
  if (
    !origin ||
    !process.env.TLS_KEY ||
    !process.env.TLS_CERT ||
    !process.env.TEAM_IP
  )
    throw Error(
      "Set PUBLIC_ORIGIN, TLS_KEY, TLS_CERT and TEAM_IP to enable HTTPS.",
    );
  const team = manage(https
    .createServer(
      {
        key: readFileSync(process.env.TLS_KEY),
        cert: readFileSync(process.env.TLS_CERT),
      },
      serve,
    ));
  server.once("listening", () =>
    team.listen(Number(new URL(origin).port || 443), process.env.TEAM_IP, () =>
      console.log("Team access " + origin),
    ),
  );
}
