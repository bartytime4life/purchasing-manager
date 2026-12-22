import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { hostname } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { day } from "./model.mjs";

export const database =
  process.env.PURCHASING_DB ||
  fileURLToPath(new URL("purchasing.sqlite", import.meta.url));
const keep = 14;
const hour = 3600000;

// Copy the database to a new file, remove sign-in sessions and check the copy.
export function snapshot(source, dest) {
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    db.prepare("VACUUM INTO ?").run(dest);
  } finally {
    db.close();
  }
  const copy = new DatabaseSync(dest);
  try {
    copy.exec("DELETE FROM sessions; VACUUM");
    if (copy.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
      throw Error("Backup check failed");
  } finally {
    copy.close();
  }
}
// Keep one copy per day for the newest 14 days, and refresh today's copy when it
// is over an hour old. Copies made with backup.mjs have different names and are
// never removed here.
export function dailyBackup(source, today = day()) {
  if (source === ":memory:") return null;
  const shared = process.env.PURCHASING_BACKUPS;
  const dir = shared || join(dirname(source), "backups");
  // Other installations may use the same chosen folder, so mark each copy with
  // the computer and database it came from.
  const name =
    basename(source) +
    (shared
      ? "." +
        createHash("sha256")
          .update(hostname() + "\n" + resolve(source))
          .digest("hex")
          .slice(0, 8)
      : "");
  const dest = join(dir, name + "." + today + ".sqlite");
  const saved = statSync(dest, { throwIfNoEntry: false })?.mtimeMs;
  const due = !saved || Date.now() - saved >= hour;
  if (due) {
    mkdirSync(dir, { recursive: true });
    const partial = dest + ".partial";
    rmSync(partial, { force: true });
    try {
      snapshot(source, partial);
      renameSync(partial, dest);
    } finally {
      rmSync(partial, { force: true });
    }
    const dated = readdirSync(dir)
      .filter(
        (f) =>
          f.startsWith(name + ".") &&
          /^\d{4}-\d\d-\d\d\.sqlite$/.test(f.slice(name.length + 1)),
      )
      .sort();
    for (const old of dated.slice(0, -keep)) rmSync(join(dir, old));
  }
  return { time: statSync(dest).mtimeMs, file: dest, fresh: due };
}
