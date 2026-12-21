import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fresh,
  storeSpending,
  totals,
  sum,
  half,
  groupTotals,
  copyPlan,
  validateBackup,
  nextMonth,
  cents,
  periodStart,
  dueDate,
  dueInPeriod,
  periodBalances,
  applyMaintenanceSchedule,
  splitTransportation,
  needsDueDate,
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
  assert.equal(p.categories.length, 24);
  assert.equal(sum(p), 0);
  assert.deepEqual(p.receipts, []);
});
test("parse cents with no silent precision loss", () => {
  assert.equal(cents("0.29"), 29);
  assert.equal(cents(".5"), 50);
  for (const bad of ["", " ", null, "1e2", "0.001", NaN, 10000001])
    assert.throws(() => cents(bad));
});
test("unscheduled expenses never count toward biweekly totals", () => {
  const p = { salary: 101, categories: [{ amount: 1 }, { amount: 3 }] };
  assert.equal(half(3), 2);
  assert.equal(totals(p, "biweekly").remaining, 51);
  assert.equal(totals(p, "biweekly").expenses, 0);
  p.categories[0].amount = 107;
  assert.equal(totals(p, "monthly").remaining, -9);
  assert.equal(totals(p, "biweekly").remaining, 51);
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
test("pay periods run 14 days from any payday, before or after it", () => {
  assert.equal(periodStart("2026-12-15", "2026-12-04"), "2026-12-04");
  assert.equal(periodStart("2026-12-17", "2026-12-04"), "2026-12-04");
  assert.equal(periodStart("2026-12-18", "2026-12-04"), "2026-12-18");
  assert.equal(periodStart("2026-12-03", "2026-12-04"), "2026-11-20");
  // Spans both daylight saving changes.
  assert.equal(periodStart("2026-12-04", "2026-01-02"), "2026-12-04");
});
test("due days clamp to the last day of shorter months", () => {
  assert.equal(dueDate("2026-02", 31), "2026-02-28");
  assert.equal(dueDate("2028-02", 30), "2028-02-29");
  assert.equal(dueDate("2026-12", 5), "2026-12-05");
});
test("a pay period includes full amounts due on its days only", () => {
  const p = {
    salary: 1001,
    categories: [4, 3, 17, 18, undefined].map((dueDay, i) => ({
      id: String(i),
      amount: 10 ** i,
      dueDay,
    })),
  };
  const due = dueInPeriod("2026-12-04", () => p);
  assert.deepEqual(
    due.map((c) => c.due),
    ["2026-12-04", "2026-12-17"],
  );
  assert.deepEqual(totals(p, "biweekly", due), {
    income: 501,
    expenses: 101,
    remaining: 400,
    ratio: 101 / 501,
  });
});
test("a pay period crossing months reads each month's own plan", () => {
  const row = (amount, dueDay) => ({ id: "a" + dueDay, amount, dueDay });
  const plans = {
    "2026-12": { categories: [row(1, 31), row(2, 2)] },
    "2027-01": { categories: [row(4, 31), row(8, 2)] },
  };
  assert.deepEqual(
    dueInPeriod("2026-12-25", (key) => plans[key]).map((c) => [
      c.month,
      c.due,
      c.amount,
    ]),
    [
      ["2026-12", "2026-12-31", 1],
      ["2027-01", "2027-01-02", 8],
    ],
  );
});
test("backups accept old rows and reject invalid due days and paydays", () => {
  const p = fresh();
  const backup = { version: 1, months: { "2026-12": p } };
  assert.ok(validateBackup(backup));
  p.categories[0].dueDay = 31;
  backup.payday = "2026-12-04";
  assert.ok(validateBackup(backup));
  assert.equal(copyPlan(p).categories[0].dueDay, 31);
  for (const dueDay of [0, 32, 1.5, "5", null]) {
    p.categories[0].dueDay = dueDay;
    assert.equal(validateBackup(backup), false);
  }
  p.categories[0].dueDay = 1;
  for (const payday of ["2026-02-30", "", 5, null])
    assert.equal(validateBackup({ ...backup, payday }), false);
});
test("food and fuel count half in every pay period", () => {
  const row = (group, amount, dueDay) => ({
    id: group,
    name: group,
    group,
    amount,
    dueDay,
  });
  const p = {
    categories: [
      row("Groceries", 1001),
      { ...row("Transportation", 300), name: "Fuel and Parking" },
      row("Utilities", 70, 5),
    ],
  };
  const amounts = (start) =>
    dueInPeriod(start, () => p).map((c) => [c.name, c.amount]);
  const halves = [
    ["Groceries", 501],
    ["Fuel and Parking", 150],
  ];
  assert.deepEqual(amounts("2026-12-04"), [...halves, ["Utilities", 70]]);
  assert.deepEqual(amounts("2026-12-18"), halves);
  // Counted once when the period crosses months.
  assert.deepEqual(amounts("2026-12-25"), [...halves, ["Utilities", 70]]);
  assert.equal(p.categories[0].amount, 1001);
  assert.equal(needsDueDate(p.categories[0]), false);
  assert.equal(needsDueDate(row("Utilities", 1)), true);
});

test("store purchases use calendar month and inclusive 14-day window independently", () => {
  const months = {
    "2026-01": { receipts: [
      {store: "Aldi", date: "2026-01-24", amount: 101},
      {store: "Aldi", date: "2026-01-25", amount: 209},
      {date: "2026-01-25", amount: 700},
    ] },
    "2026-02": { receipts: [
      {store: "Costco", date: "2026-02-07", amount: 399},
      {store: "Walmart", date: "2026-02-08", amount: 100},
    ] },
  };
  const result = storeSpending(months, "2026-01", "2026-01-25");
  assert.equal(result.monthly, 310);
  assert.equal(result.byStore.Aldi, 310);
  assert.equal(result.periodByStore.Aldi, 209);
  assert.equal(result.periodByStore.Costco, 399);
  assert.equal(result.biweekly, 608);
});

test("custom stores survive backup validation and reject duplicate or missing stores", () => {
  const plan = fresh();
  plan.receipts.push({
    id: "order", store: "Example.shop", name: "Order", amount: 1995,
    date: "2026-01-03", category: "food", categoryName: "Groceries",
  });
  const backup = { version: 1, months: { "2026-01": plan }, stores: ["Example.shop"] };
  assert.ok(validateBackup(JSON.parse(JSON.stringify(backup))));
  for (const stores of [[], ["Example.shop", "ALDI"], ["Example.shop", "example.shop"], null])
    assert.equal(validateBackup({ ...backup, stores }), false);
});

test("transportation transactions, scheduled payments and payday contributions", () => {
  const categories = [
    { id: "fuel", name: "Fuel and Parking", group: "Transportation", amount: 30000 },
    { id: "car", name: "Vehicle Maintenance", group: "Transportation", amount: 12000, dueDay: 8 },
    { id: "wash", name: "Car Wash", group: "Transportation", amount: 2000 },
    { id: "save", name: "Savings", group: "Family and Savings", amount: 20000, allocation: "payday", periodAmount: 6500 },
    { id: "custom", name: "Bill", group: "Utilities", amount: 3000, allocation: "custom", periodAmount: 1700, dueDay: 15 },
  ];
  const receipts = [4000, 1000].map(amount => ({ amount, category: "fuel", date: "2026-12-14" }));
  const plan = { categories, receipts };
  const state = { months: { "2026-12": plan } };
  const period = (day = "01") => periodBalances(state, "2026-12-" + day, () => plan);
  assert.ok(needsDueDate(categories[2]));
  assert.equal(period().scheduled, 27500);
  assert.equal(period().remaining, 22500);
  assert.equal(period().rows.find(c => c.id === "fuel").remaining, 10000);
  state.payments = period().rows.filter(c => !c.variable).map(c => c.key);
  assert.equal(period().completed, 12500);
  assert.equal(period().remaining, 10000);
  assert.equal(period("15").remaining, 29200);
  receipts.push({ category: "fuel", amount: 11000, date: "2026-12-01" });
  assert.equal(period().over, 1000);
  assert.equal(period().remaining, 0);
  state.payments = [];
  assert.equal(period().remaining, 12500);
});

test("maintenance savings follow the monthly budget and each transfer is independent", () => {
  const row = { id: "m", name: "Vehicle Maintenance", group: "Transportation",
    allocation: "monthly", dueDay: 6, amount: 10000, icon: "" };
  const plan = { salary: 0, categories: [row], receipts: [] };
  const state = { version: 1, months: { "2026-11": copyPlan(plan), "2026-12": plan } };
  applyMaintenanceSchedule(state, "2026-12");
  assert.equal(state.months["2026-11"].categories[0].allocation, "monthly");
  assert.equal(row.dueDay, 6);
  const period = day => periodBalances(state, "2026-12-" + day, () => plan);
  assert.equal(period("01").scheduled, 5000);
  state.payments = [period("01").rows[0].key];
  assert.equal(period("01").remaining, 0);
  assert.equal(period("15").remaining, 5000);
  assert.equal(row.amount, 10000);
  assert.ok(validateBackup(state));
  state.payments = [];
  row.amount = 12000;
  assert.equal(period("01").remaining, 6000);
});

test("split transportation keeps receipts and allocates every cent by week and day", () => {
  const p = { salary: 0, categories: [{ id: "old", name: "Fuel and Parking", icon: "",
    group: "Transportation", amount: 30000 }], receipts: [
    { id: "1", name: "Fuel", category: "old", categoryName: "Fuel and Parking", date: "2026-12-09", amount: 4000 },
    { id: "2", name: "Parking", category: "old", categoryName: "Fuel and Parking", date: "2026-12-14", amount: 300 },
  ] };
  const state = { version: 1, months: { "2026-11": copyPlan(p), "2026-12": p } };
  splitTransportation(state, "2026-12");
  assert.ok(validateBackup(state));
  assert.equal(state.months["2026-11"].categories.length, 1);
  assert.equal(sum(p), 30000);
  const period = periodBalances(state, "2026-12-01", () => p);
  const [fuel, parking] = period.rows;
  assert.deepEqual(fuel.schedule.map(x => [x.amount, x.spent]), [[5000, 0], [5000, 4000]]);
  assert.equal(parking.schedule.length, 14);
  assert.equal(parking.schedule[13].spent, 300);
  assert.equal(parking.schedule.reduce((total, slot) => total + slot.amount, 0), 5000);
  assert.equal(fuel.remaining, 6000);
  assert.equal(parking.remaining, 4700);
  assert.equal(period.remaining, 10700);
});

test("dated edits update period totals once and preserve monthly plans and receipts", () => {
  const categories = ["Fuel", "Parking"].map(name => ({
    id: name, name, group: "Transportation", amount: 2800, icon: "",
  }));
  const plan = { salary: 0, categories, receipts: [
    { id: "receipt", name: "Gas", category: "Fuel", categoryName: "Fuel", date: "2026-12-01", amount: 500 },
  ] };
  const start = "2026-12-01";
  const state = { version: 1, months: { "2026-12": plan }, scheduleEdits: [
    { start, category: "Fuel", amounts: [1100, null] },
    { start, category: "Parking", amounts: [0, ...Array(13).fill(null)] },
  ] };
  assert.ok(validateBackup(JSON.parse(JSON.stringify(state))));
  const period = periodBalances(state, start, () => plan);
  assert.equal(period.scheduled, 3100);
  assert.equal(period.remaining, 2600);
  assert.equal(period.rows[0].schedule[0].spent, 500);
  assert.equal(periodBalances(state, "2026-12-15", () => plan).scheduled, 2800);
  assert.equal(sum(plan), 5600);
  state.scheduleEdits[0].amounts[0] = -1;
  assert.equal(validateBackup(state), false);
});

test("shared household budget counts store receipts once across monthly and payday boundaries", () => {
  const categories = ["Food", "Supplies", "Miscellaneous", "Clothes"].map((name, i) => ({
    name, id: String(i), group: "Household and Food", amount: [1000, 400, 400, 200][i],
  }));
  const purchase = (date, amount, category) => ({ store: "Custom", date, category, amount });
  const december = { categories, receipts: [purchase("2026-12-24", 100, "0"), purchase("2026-12-25", 700, "0")] };
  const january = { categories, receipts: [purchase("2027-01-07", 250, "1"), purchase("2027-01-08", 200, "2")] };
  const state = { stores: ["Custom"], months: { "2026-12": december, "2027-01": january } };
  const read = () => periodBalances(state, "2026-12-25", key => state.months[key]);
  const { household, spent, remaining, monthlyRemaining, rows } = read();
  assert.equal(household.monthly.planned, 2000);
  assert.equal(household.monthly.remaining, 1200);
  assert.equal(monthlyRemaining, 1200);
  assert.equal(household.monthly.status, "normal");
  assert.equal(household.biweekly.status, "near");
  assert.equal(household.biweekly.byStore.Custom, 950);
  assert.equal(household.biweekly.utilization, 95);
  assert.equal(spent, 950);
  assert.equal(remaining, 50);
  assert.deepEqual(rows.map(c => c.amount), [500, 200, 200, 100]);
  january.receipts[0].amount = 350;
  assert.equal(read().household.biweekly.status, "over");
  assert.equal(read().household.biweekly.remaining, -50);
  assert.equal(read().remaining, -50);
  assert.equal(read().over, 50);
  january.receipts.shift();
  assert.equal(read().remaining, 300);
  assert.equal(read().monthlyRemaining, 1200);
});
