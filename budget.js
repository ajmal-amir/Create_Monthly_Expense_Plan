import { DEFAULTS, salary } from "./defaults.js";
export const GROUPS = [
  "Household and Food",
  "Fixed Payments",
  "Utilities",
  "Transportation",
  "Family and Savings",
];
// Resolve legacy categories at read time. Keep saved rows and receipt links intact.
export function expenseGroup(expense) {
  if (expense.group === "Groceries") return "Household and Food";
  if (expense.group === "Other") {
    return /^(Household Supplies|Medical and Dental|Miscellaneous expenses|Clothing (?:&|and) School Supplies)$/i.test(
      expense.name.trim(),
    )
      ? "Household and Food"
      : "Family and Savings";
  }
  return expense.group;
}
const isMaintenance = c => expenseGroup(c) === "Transportation" &&
  /^vehicle maintenance$/i.test(c.name.trim());

export function allocation(c) {
  if (expenseGroup(c) === "Household and Food") return "variable";
  if (c.allocation) return c.allocation;
  if (isMaintenance(c)) return "halfPayday";
  const group = expenseGroup(c);
  if (group === "Transportation") {
    if (/^fuel$/i.test(c.name.trim())) return "weekly";
    if (/^parking$/i.test(c.name.trim())) return "daily";
  }
  if (group === "Transportation" && /^fuel (?:and|&) parking$/i.test(c.name.trim()))
    return "variable";
  return "monthly";
}
// Apply the new savings schedule once, preserving earlier months and future edits.
export function applyMaintenanceSchedule(state, current) {
  if (state.maintenanceSchedule === 1) return;
  for (const [month, plan] of Object.entries(state.months)) {
    for (const c of plan.categories.filter(isMaintenance)) {
      if (month < current) c.allocation ??= "monthly";
      else c.allocation = "halfPayday";
    }
  }
  state.maintenanceSchedule = 1;
}

// Keep earlier months intact. Reuse the category link for fuel and give
// parking a consistent ID across months so crossing payday windows work.
export function splitTransportation(state, current) {
  const parkingIds = new Map();
  for (const [month, plan] of Object.entries(state.months)) {
    if (month < current) continue;
    const index = plan.categories.findIndex(c => expenseGroup(c) === "Transportation" &&
      /^fuel (?:and|&) parking$/i.test(c.name.trim()));
    if (index < 0) continue;
    const original = plan.categories[index];
    if (!parkingIds.has(original.id)) parkingIds.set(original.id, uid());
    const amount = Math.round(original.amount * 2 / 3);
    const fuel = { ...original, name: "Fuel", amount, allocation: "weekly", periodAmount: undefined };
    const parking = { id: parkingIds.get(original.id), name: "Parking", icon: "P",
      group: "Transportation", amount: original.amount - amount, allocation: "daily" };
    plan.categories.splice(index, 1, fuel, parking);
    for (const receipt of plan.receipts) {
      if (receipt.category !== original.id) continue;
      const category = /\bparking\b/i.test(receipt.name) ? parking : fuel;
      receipt.category = category.id;
      receipt.categoryName = category.name;
    }
  }
}

export const recurringLabel = c => {
  if (expenseGroup(c) === "Household and Food") return "Every payday";
  if (allocation(c) === "weekly") return "Weekly";
  if (allocation(c) === "daily") return "Daily";
  if (["halfPayday", "payday"].includes(allocation(c))) return "Every payday";
  if (allocation(c) === "variable") return "Variable";
};
export const needsDueDate = c => !c.dueDay && !recurringLabel(c);
export const COLORS = ["#8551ea", "#2588f8", "#56c62b", "#ffa300", "#f75c96"];
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ??
  Math.random().toString(36).slice(2) + Date.now();
export const cents = (value) => {
  if (
    !["number", "string"].includes(typeof value) ||
    !/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(String(value))
  )
    throw Error("Use dollars and up to two decimal places.");
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 10000000)
    throw Error("Enter a valid non-negative amount.");
  const [whole, fraction = ""] = String(value).split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
};
export const fresh = () => ({
  salary,
  categories: DEFAULTS.map(([name, value, group, icon]) => ({
    id: uid(),
    name,
    amount: cents(value),
    group: expenseGroup({ name, group }),
    icon,
  })),
  receipts: [],
});
export const half = (n) => Math.round(n / 2);
export const money = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n / 100,
  );
export const sum = (plan) => plan.categories.reduce((a, c) => a + c.amount, 0);
// Pass the expenses due in a pay period to total those in full instead of half the plan.
export function totals(plan, mode, due) {
  const total = sum(plan);
  const f = mode === "biweekly" ? half : (n) => n;
  const income = f(plan.salary),
    expenses = mode === "biweekly" ? sum({ categories: due ?? [] }) : total;
  return {
    income,
    expenses,
    remaining: income - expenses,
    ratio: income ? expenses / income : 0,
  };
}
export function groupedExpenses(plan) {
  const groups = new Map(
    GROUPS.map((group) => [group, { group, amount: 0, rows: [] }]),
  );
  for (const expense of plan.categories) {
    const entry = groups.get(expenseGroup(expense));
    entry.rows.push(expense);
    entry.amount += expense.amount;
  }
  return [...groups.values()];
}
export const groupTotals = (plan) =>
  groupedExpenses(plan).map(({ group, amount }) => ({ group, amount }));
export function localMonth(date = new Date()) {
  return (
    date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0")
  );
}
export function nextMonth(key) {
  const [y, m] = key.split("-").map(Number);
  return localMonth(new Date(y, m, 1));
}
const DAY = 86_400_000;
export const PERIOD_DAYS = 14;
// Calendar dates are handled as UTC days so daylight saving cannot shift them.
export const addDays = (date, days) =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
export function periodStart(date, payday) {
  const days = (Date.parse(date) - Date.parse(payday)) / DAY;
  const offset = ((days % PERIOD_DAYS) + PERIOD_DAYS) % PERIOD_DAYS;
  return addDays(date, -offset);
}
// Day 31 means the last day in shorter months.
export function dueDate(month, day) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return month + "-" + String(Math.min(day, last)).padStart(2, "0");
}
export const periodMonths = (start) => [
  ...new Set(
    [start, addDays(start, PERIOD_DAYS - 1)].map((d) => d.slice(0, 7)),
  ),
];
// A pay period can span two months, so each row records the month that owns it.
export function dueInPeriod(start, planFor, selected = start.slice(0, 7)) {
  const end = addDays(start, PERIOD_DAYS - 1);
  const recurring = planFor(selected).categories.filter(recurringLabel)
    .map(c => ({ ...c, month: selected, amount: expenseGroup(c) === "Household and Food" || allocation(c) === "halfPayday"
      ? half(c.amount) : (c.periodAmount ?? half(c.amount)) }));
  const dated = periodMonths(start).flatMap(month =>
    planFor(month).categories.filter(c => c.dueDay && !recurringLabel(c))
      .map(c => ({ ...c, month, due: dueDate(month, c.dueDay),
        amount: allocation(c) === "custom" ? c.periodAmount : c.amount })))
    .filter(c => c.due >= start && c.due <= end)
    .sort((a, b) => a.due.localeCompare(b.due));
  return [...recurring, ...dated];
}

// Round cumulative shares so every cent is assigned exactly once.
export function allocationSchedule(c, start) {
  const days = allocation(c) === "weekly" ? 7 : allocation(c) === "daily" ? 1 : 0;
  if (!days) return [];
  const count = PERIOD_DAYS / days;
  const through = i => Math.round(c.amount * i / count);
  return Array.from({ length: count }, (_, i) => ({
    start: addDays(start, i * days),
    end: addDays(start, (i + 1) * days - 1),
    amount: through(i + 1) - through(i),
    spent: 0,
  }));
}

function poolBalance(planned, spent, byStore) {
  const remaining = planned - spent;
  const utilization = planned ? 100 * spent / planned : spent ? null : 0;
  const status = remaining < 0 ? "over" : utilization >= 90 ? "near" : "normal";
  return { planned, spent, remaining, byStore, utilization, status };
}

export function householdBalances(state, month, start, plan) {
  const stores = storeSpending(state.months, month, start, allStores(state));
  const rows = plan.categories.filter(c => expenseGroup(c) === "Household and Food");
  const monthly = rows.reduce((n, c) => n + c.amount, 0);
  const biweekly = rows.reduce((n, c) => n + half(c.amount), 0);
  return {
    monthly: poolBalance(monthly, stores.monthly, stores.byStore),
    biweekly: poolBalance(biweekly, stores.biweekly, stores.periodByStore),
  };
}

export function periodBalances(state, start, planFor, selected = start.slice(0, 7)) {
  const end = addDays(start, PERIOD_DAYS - 1);
  const spending = new Map();
  for (const month of periodMonths(start))
    for (const r of state.months[month]?.receipts ?? [])
      if (r.store === undefined && r.date >= start && r.date <= end) {
        if (!spending.has(r.category)) spending.set(r.category, []);
        spending.get(r.category).push(r);
      }
  const paid = new Set(state.payments ?? []);
  const plan = planFor(selected);
  const household = householdBalances(state, selected, start, plan);
  const pool = household.biweekly;
  // Store purchases belong to the pool once, regardless of their receipt label.
  const result = {
    household, scheduled: 0, completed: 0, spent: pool.spent,
    over: Math.max(0, -pool.remaining), remaining: -pool.spent,
    monthlyRemaining: sum(plan) - (plan.receipts ?? []).reduce((n, r) => n + r.amount, 0),
  };
  result.rows = dueInPeriod(start, planFor, selected).map(c => {
    const variable = ["variable", "weekly", "daily"].includes(allocation(c));
    const schedule = allocationSchedule(c, start);
    if (schedule.length) {
      const edit = state.scheduleEdits?.find(e => e.start === start &&
        e.category === c.id && e.amounts.length === schedule.length);
      schedule.forEach((slot, index) => {
        slot.defaultAmount = slot.amount;
        slot.amount = edit?.amounts[index] ?? slot.defaultAmount;
      });
      c.amount = sum({ categories: schedule });
    }
    const key = JSON.stringify([start, c.id, c.due ?? "payday"]);
    const completed = !variable && paid.has(key);
    let spent = 0;
    if (variable) for (const r of spending.get(c.id) ?? []) {
      spent += r.amount;
      const slot = schedule.find(s => r.date >= s.start && r.date <= s.end);
      if (slot) slot.spent += r.amount;
    }
    const over = Math.max(0, spent - c.amount);
    const remaining = completed ? 0 : Math.max(0, c.amount - spent);
    result.scheduled += c.amount;
    result.completed += completed ? c.amount : 0;
    result.spent += spent;
    result.over += over;
    result.remaining += remaining;
    return { ...c, schedule, variable, key, completed, spent, over, remaining };
  });
  return result;
}

export function copyPlan(plan) {
  return {
    salary: plan.salary,
    categories: structuredClone(plan.categories),
    receipts: [],
  };
}
export const validMonth = (key) => /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(key);
const validAmount = (n) =>
  Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000_000;
export const validDate = (date) =>
  typeof date === "string" &&
  /^\d{4}-\d\d-\d\d$/.test(date) &&
  Number.isFinite(Date.parse(date)) &&
  new Date(date).toISOString().slice(0, 10) === date;
const validDueDay = (day) =>
  day === undefined || (Number.isInteger(day) && day >= 1 && day <= 31);
const label = (value) => typeof value === "string" && Boolean(value.trim());
function validFile(file) {
  if (file == null) return true;
  if (!label(file.name) || typeof file.data !== "string") return false;
  const prefix =
    /^data:(image\/(png|jpeg|webp|gif)|application\/pdf|text\/plain);base64,/.exec(
      file.data,
    );
  if (!prefix) return false;
  const data = file.data.slice(prefix[0].length);
  const bytes =
    (data.length / 4) * 3 -
    (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
  return (
    bytes <= 10 * 1024 * 1024 &&
    data.length % 4 === 0 &&
    /^[A-Za-z0-9+/]*={0,2}$/.test(data)
  );
}
function validRows(rows, check) {
  return (
    Array.isArray(rows) &&
    rows.every(
      (row) =>
        label(row?.id) &&
        label(row.name) &&
        validAmount(row.amount) &&
        check(row),
    ) &&
    new Set(rows.map((row) => row.id)).size === rows.length &&
    Number.isSafeInteger(rows.reduce((n, row) => n + row.amount, 0))
  );
}
export function validateBackup(data) {
  if (
    data?.version !== 1 ||
    (data.scheduleEdits !== undefined && (!Array.isArray(data.scheduleEdits) ||
      !data.scheduleEdits.every(e => validDate(e?.start) && label(e.category) &&
        Array.isArray(e.amounts) && [2, PERIOD_DAYS].includes(e.amounts.length) &&
        e.amounts.every(n => n === null || validAmount(n))))) ||
    (data.payments !== undefined && (!Array.isArray(data.payments) ||
      !data.payments.every(label))) ||
    !data.months ||
    typeof data.months !== "object" ||
    Array.isArray(data.months) ||
    (data.payday !== undefined && !validDate(data.payday))
  )
    return false;
  const custom = data.stores === undefined ? [] : data.stores;
  if (!Array.isArray(custom) || !custom.every(name =>
    label(name) && name.length <= 100 && name === cleanStoreName(name)
  )) return false;
  const stores = new Set([...STORES, ...custom]);
  if (new Set(Array.from(stores, storeKey)).size !== STORES.length + custom.length)
    return false;
  const removed = data.removedStores ?? [];
  if (!Array.isArray(removed) || removed.some(name => !stores.has(name)) ||
      new Set(removed).size !== removed.length) return false;
  const entries = Object.entries(data.months);
  return (
    entries.length > 0 &&
    entries.every(
      ([month, p]) =>
        validMonth(month) &&
        validAmount(p?.salary) &&
        validRows(
          p.categories,
          (c) =>
            GROUPS.includes(expenseGroup(c)) &&
            typeof c.icon === "string" &&
            validDueDay(c.dueDay) &&
            (c.allocation === undefined || ["monthly", "custom", "variable", "weekly", "daily", "payday", "halfPayday"].includes(c.allocation)) &&
            (c.periodAmount === undefined || validAmount(c.periodAmount)) &&
            (!["custom", "payday"].includes(c.allocation) || validAmount(c.periodAmount)) &&
            (c.allocation !== "custom" || !!c.dueDay),
        ) &&
        validRows(
          p.receipts,
          (r) =>
            typeof r.category === "string" &&
            typeof r.categoryName === "string" &&
            (r.store === undefined || stores.has(r.store)) &&
            validDate(r.date) &&
            r.date.startsWith(month + "-") &&
            validFile(r.file),
        ),
    )
  );
}

export const STORES = ["Restaurant Depot", "Walmart", "Costco", "Aldi"];

export const cleanStoreName = name => name.trim().replace(/\s+/g, " ");
export const storeKey = name => cleanStoreName(name).toLowerCase();
export const allStores = state => [...STORES, ...(state.stores ?? [])];

export function storeSpending(months, month, start, stores = STORES) {
  const end = addDays(start, PERIOD_DAYS - 1);
  const byStore = Object.fromEntries(stores.map(name => [name, 0]));
  const periodByStore = { ...byStore };
  const byCategory = new Map();
  let monthly = 0, biweekly = 0;
  for (const key of new Set([month, ...periodMonths(start)])) {
    for (const r of months[key]?.receipts ?? []) {
      if (typeof r.store !== "string" || !Object.hasOwn(byStore, r.store)) continue;
      const category = byCategory.get(r.category) ?? { monthly: 0, biweekly: 0 };
      byCategory.set(r.category, category);
      if (key === month) {
        category.monthly += r.amount;
        monthly += r.amount;
        byStore[r.store] += r.amount;
      }
      if (r.date >= start && r.date <= end) {
        periodByStore[r.store] += r.amount;
        category.biweekly += r.amount;
        biweekly += r.amount;
      }
    }
  }
  return { byStore, periodByStore, byCategory, monthly, biweekly };
}
