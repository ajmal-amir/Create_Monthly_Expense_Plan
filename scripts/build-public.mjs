import { createHash } from "node:crypto";
import fs from "node:fs";
import assert from "node:assert/strict";
import { fresh } from "../budget.js";
const plan = fresh();
assert.equal(plan.salary, 0);
assert(plan.categories.every((c) => c.amount === 0));
assert.equal(plan.receipts.length, 0);
const files = [
  "index.html",
  "styles.css",
  "app.js",
  "budget.js",
  "defaults.js",
  "manifest.webmanifest",
  "sw.js",
  "assets/header-logo.png",
  "assets/icon-192.png",
  "assets/icon-512.png",
];
fs.rmSync("dist", { recursive: true, force: true });
fs.mkdirSync("dist/assets", { recursive: true });
for (const file of files) fs.copyFileSync(file, "dist/" + file);

// Change the worker's cache key whenever a shipped file changes.
const digest = createHash("sha256");
for (const file of files) digest.update(fs.readFileSync("dist/" + file));
const worker = fs.readFileSync("sw.js", "utf8");
assert(worker.includes('"-v3.12"'));
fs.writeFileSync(
  "dist/sw.js",
  worker.replace(
    '"-v3.12"',
    JSON.stringify("-v3.12-" + digest.digest("hex").slice(0, 16)),
  ),
);

console.log("Built zero-value planner in dist/");
