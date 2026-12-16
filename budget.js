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
    return /^(Household Supplies|Medical and Dental|Clothing (?:&|and) School Supplies)$/i.test(
      expense.name.trim(),
    )
      ? "Household and Food"
      : "Family and Savings";
  }
  return expense.group;
}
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
export function totals(plan, mode) {
  const total = sum(plan);
  const f = mode === "biweekly" ? half : (n) => n;
  const income = f(plan.salary),
    expenses = f(total);
  return {
    income,
    expenses,
    remaining: income - expenses,
    ratio: plan.salary ? total / plan.salary : 0,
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
    !data.months ||
    typeof data.months !== "object" ||
    Array.isArray(data.months)
  )
    return false;
  const entries = Object.entries(data.months);
  return (
    entries.length > 0 &&
    entries.every(
      ([month, p]) =>
        validMonth(month) &&
        validAmount(p?.salary) &&
        validRows(
          p.categories,
          (c) => GROUPS.includes(expenseGroup(c)) && typeof c.icon === "string",
        ) &&
        validRows(
          p.receipts,
          (r) =>
            typeof r.category === "string" &&
            typeof r.categoryName === "string" &&
            typeof r.date === "string" &&
            r.date.startsWith(month + "-") &&
            /^\d{4}-\d\d-\d\d$/.test(r.date) &&
            Number.isFinite(Date.parse(r.date)) &&
            new Date(r.date).toISOString().slice(0, 10) === r.date &&
            validFile(r.file),
        ),
    )
  );
}
