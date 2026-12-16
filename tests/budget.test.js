import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fresh,
  totals,
  sum,
  half,
  groupTotals,
  copyPlan,
  validateBackup,
  nextMonth,
  cents,
} from "../budget.js";
test("group totals match whole plan", () => {
  let p = fresh();
  assert.equal(
    groupTotals(p).reduce((s, x) => s + x.amount, 0),
    sum(p),
  );
});
test("copy next month is independent and excludes receipts", () => {
  let a = fresh();
  a.categories[0].amount = 50000;
  a.receipts.push({ id: "1" });
  let b = copyPlan(a);
  b.categories[0].amount = 0;
  assert.equal(a.categories[0].amount, 50000);
  assert.deepEqual(b.receipts, []);
  assert.equal(nextMonth("2026-12"), "2027-01");
});
test("backup validation rejects malformed and negative budgets", () => {
  let p = fresh(),
    s = { version: 1, months: { "2026-12": p } };
  assert.equal(validateBackup(s), true);
  p.salary = -1;
  assert.equal(validateBackup(s), false);
  assert.throws(() => cents(-3));
});
test("public defaults use zero cents and no actuals", () => {
  const p = fresh();
  assert.equal(p.salary, 0);
  assert.equal(p.categories.length, 23);
  assert.equal(sum(p), 0);
  assert.deepEqual(p.receipts, []);
});
test("parse cents with no silent precision loss", () => {
  assert.equal(cents("0.29"), 29);
  assert.equal(cents(".5"), 50);
  for (const bad of ["", " ", null, "1e2", "0.001", NaN, 10000001])
    assert.throws(() => cents(bad));
});
test("round the aggregate once and subtract displayed halves", () => {
  const p = { salary: 101, categories: [{ amount: 1 }, { amount: 3 }] };
  assert.equal(half(3), 2);
  assert.equal(totals(p, "biweekly").remaining, 49);
  assert.equal(totals(p, "biweekly").expenses, 2);
  p.categories[0].amount = 107;
  assert.equal(totals(p, "monthly").remaining, -9);
  assert.equal(totals(p, "biweekly").remaining, -4);
});
test("empty plans and zero income", () => {
  assert.deepEqual(totals({ salary: 0, categories: [] }, "monthly"), {
    income: 0,
    expenses: 0,
    remaining: 0,
    ratio: 0,
  });
});
test("reject invalid dates, duplicate IDs and unsafe attachment data", () => {
  const p = fresh();
  const backup = { version: 1, months: { "2028-02": p } };
  const r = {
    id: "x",
    name: "test",
    amount: 123,
    category: "",
    categoryName: "Other",
    date: "2028-02-29",
    file: { name: "a.txt", data: "data:text/plain;base64,YQ==" },
  };
  p.receipts = [r];
  assert.ok(validateBackup(backup));
  for (const item of [
    {},
    null,
    { version: 1, months: {} },
    { version: 1, months: [] },
    { version: 1, months: { "2028-02": null } },
  ])
    assert.equal(validateBackup(item), false);
  for (const entry of [
    { date: "2028-02-30" },
    { amount: 0.5 },
    { file: { name: "a", data: "data:text/html;base64,YQ==" } },
    { file: { name: "a", data: "data:text/plain;base64,!" } },
  ]) {
    p.receipts = [{ ...r, ...entry }];
    assert.equal(validateBackup(backup), false);
  }
  p.receipts = [r, r];
  assert.equal(validateBackup(backup), false);
});
test("legacy rows are grouped exactly once without mutating the saved plan", () => {
  const p = fresh();
  const names = [
    "Groceries",
    "Household Supplies",
    "Medical and Dental",
    "Clothing & School Supplies",
    "Family Payments",
    "Emergency Savings",
  ];
  p.categories = names.map((name, i) => ({
    name,
    id: String(i),
    amount: 101,
    group: i ? "Other" : "Groceries",
    icon: "",
  }));
  const before = structuredClone(p);
  assert.ok(validateBackup({ version: 1, months: { "2026-11": p } }));
  const amounts = Object.fromEntries(
    groupTotals(p).map((x) => [x.group, x.amount]),
  );
  assert.equal(amounts["Household and Food"], 404);
  assert.equal(amounts["Family and Savings"], 202);
  assert.equal(amounts.Utilities, 0);
  assert.deepEqual(p, before);
  p.categories[0].group = "Utilities";
  assert.equal(groupTotals(p).find((g) => g.group === "Utilities").amount, 101);
  assert.equal(sum(p), 606);
});
