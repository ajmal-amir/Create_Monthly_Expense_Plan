import * as defaults from "./defaults.js";
import {
  GROUPS,
  allStores, cleanStoreName, storeKey,
  COLORS,
  uid,
  cents,
  fresh,
  allocation,
  applyMaintenanceSchedule,
  half,
  splitTransportation,
  money,
  sum,
  totals,
  groupedExpenses,
  expenseGroup,
  localMonth,
  nextMonth,
  copyPlan,
  validMonth,
  validateBackup,
  PERIOD_DAYS,
  addDays,
  periodStart,
  periodMonths,
  dueDate,
  periodBalances,
  recurringLabel,
  needsDueDate,
} from "./budget.js";
const $ = (id) => document.getElementById(id),
  E = (tag, text, cls) => {
    let e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
let state = { version: 1, months: {} },
  month = localMonth(),
  mode = "monthly",
  db,
  ready = false;
// Read a month without saving it: its own plan, else the nearest earlier or later one.
function peekPlan(key) {
  const saved = Object.keys(state.months).sort();
  return (
    state.months[key] ??
    state.months[saved.filter((k) => k < key).at(-1) ?? saved[0]] ??
    fresh()
  );
}
const plan = (key = month) => (state.months[key] ??= copyPlan(peekPlan(key)));

const today = () =>
  localMonth() + "-" + String(new Date().getDate()).padStart(2, "0");
// Any date inside the selected pay period.
let periodDay = today();
function currentPeriod() {
  const payday = state.payday ?? localMonth() + "-01";
  let start = periodStart(periodDay, payday);
  if (!periodMonths(start).includes(month)) {
    periodDay = today().startsWith(month) ? today() : month + "-01";
    start = periodStart(periodDay, payday);
  }
  return start;
}
function stepPeriod(direction) {
  const start = addDays(currentPeriod(), direction * PERIOD_DAYS);
  const months = periodMonths(start);
  const target = months.includes(month)
    ? month
    : months.at(direction > 0 ? 0 : -1);
  if (!validMonth(target)) return;
  periodDay = start;
  month = target;
  commit();
}
const formatDate = (date, options = { month: "short", day: "numeric" }) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(
    new Date(date),
  );
const periodLabel = (start) =>
  formatDate(start) +
  " – " +
  formatDate(addDays(start, PERIOD_DAYS - 1), {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const balances = () => periodBalances(state, currentPeriod(), peekPlan, month);
const outstanding = rows => rows.reduce((n, c) => n + c.remaining, 0);
function undatedExpenses() {
  const rows = periodMonths(currentPeriod()).flatMap((key) =>
    peekPlan(key).categories.filter(needsDueDate),
  );
  return [...new Map(rows.map((c) => [c.id, c])).values()];
}
function openDB() {
  return new Promise((resolve, reject) => {
    const scope = new URL(".", import.meta.url).pathname;
    const database = "household-expense-planner" + (scope === "/" ? "" : scope);
    const r = indexedDB.open(database, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("app");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function readDB() {
  return new Promise((resolve, reject) => {
    const r = db.transaction("app").objectStore("app").get("state");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function save() {
  if (!db) {
    $("status").textContent = "Storage unavailable — backup before closing";
    return;
  }
  try {
    $("status").textContent = "Saving…";
    const t = db.transaction("app", "readwrite");
    t.objectStore("app").put(state, "state");
    t.commit?.();
    t.oncomplete = () => {
      $("status").textContent = "✓ Saved on this device";
    };
    t.onerror = t.onabort = () => {
      $("status").textContent = "Save failed — export a backup now";
    };
  } catch {
    $("status").textContent = "Save failed — export a backup now";
  }
}
const percent = (x) => (x * 100).toFixed(1) + "%";
function render() {
  const p = plan(),
    period = balances(),
    due = mode === "biweekly" ? period.rows : undefined,
    t = totals(p, mode, due),
    total = due ? t.expenses : sum(p),
    ratio = t.ratio,
    used = p.salary ? Math.min(1, ratio) : total ? 1 : 0,
    remaining = 1 - used;
  for (const [id, value] of [
    ["income", t.income],
    ["expenses", t.expenses],
    ["remaining", t.remaining],
    ["overview-income", t.income],
    ["overview-expenses", t.expenses],
    ["overview-remaining", t.remaining],
    ["chart-total", t.expenses],
  ]) {
    $(id).textContent = money(value);
    $(id).classList.toggle("negative", value < 0);
  }
  const allocation = p.salary ? percent(ratio) : "—";
  const available = p.salary ? percent(1 - ratio) : "—";
  $("allocated").textContent = allocation;
  $("allocation-ring").title = p.salary
    ? "Percentage of income allocated"
    : "Set income to calculate percentages";
  $("unallocated").textContent = available;
  $("allocation-ring").style.background =
    "conic-gradient(#00dca1 0%,#008d68 " +
    used * 100 +
    "%,#dfe9f2 " +
    used * 100 +
    "%)";
  $("legend-expenses").textContent = allocation;
  $("legend-remaining").textContent = available;
  $("bar-expenses").style.width = used * 100 + "%";
  $("bar-expenses").textContent = used > 0.1 ? allocation : "";
  $("bar-remaining").style.width = remaining * 100 + "%";
  $("bar-remaining").textContent = remaining > 0.08 ? available : "";
  document.querySelectorAll("[data-mode]").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === mode);
    b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
  });
  $("month").value = month;
  renderPeriod(period);
  const groups = groupedExpenses(due ? { categories: due } : p);
  renderGroups(groups, p, due, period);
  const legend = $("legend");
  legend.replaceChildren();
  let accum = 0,
    stops = [];
  groups.forEach(({ group, amount }, i) => {
    const fraction = total ? amount / total : 0,
      start = accum;
    accum += fraction * 100;
    stops.push(COLORS[i] + " " + start + "% " + accum + "%");
    let row = E("div", undefined, "legend-item"),
      dot = E("i");
    dot.style.background = COLORS[i];
    row.append(dot, E("span", group), E("b", percent(fraction)));
    legend.append(row);
  });
  $("spending-chart").style.background = total
    ? "conic-gradient(" + stops.join(",") + ")"
    : "#dce6f2";
}
function renderPeriod(period) {
  $("period").hidden = mode !== "biweekly";
  if (mode !== "biweekly") return;
  $("period-summary").textContent = [
    "Scheduled " + money(period.scheduled), "Completed " + money(period.completed),
    "Spent " + money(period.spent), "Remaining due " + money(period.remaining),
    ...(period.over ? ["Overspent " + money(period.over)] : []),
  ].join(" · ");
  $("period-range").textContent = periodLabel(currentPeriod());
  $("set-payday").hidden = Boolean(state.payday);
  const missing = undatedExpenses().length;
  $("undated").hidden = !missing;
  $("undated-text").textContent =
    missing === 1
      ? "1 expense is unscheduled and is not included."
      : missing + " expenses are unscheduled and are not included.";
}
function button(text, fn, cls = "", label = "") {
  let b = E("button", text, cls);
  b.type = "button";
  b.onclick = fn;
  if (label) b.setAttribute("aria-label", label);
  return b;
}
const dialog = $("dialog"),
  content = $("dialog-content");
function show(title) {
  $("dialog-title").textContent = title;
  content.replaceChildren();
  dialog.scrollTop = 0;
  if (!dialog.open) dialog.showModal();
  return content;
}
function close() {
  dialog.close();
}
$("close-dialog").onclick = close;
function field(form, label, type, value = "", opts = {}) {
  let l = E("label", label),
    input = E(type === "select" ? "select" : "input");
  input.id = "field-" + uid();
  l.htmlFor = input.id;
  if (type === "select") {
    for (const v of opts.options) {
      let o = E("option", typeof v === "string" ? v : v.label);
      o.value = typeof v === "string" ? v : v.value;
      input.append(o);
    }
  } else {
    input.type = type;
    if (type === "number") {
      input.min = "0";
      input.max = "10000000";
      input.inputMode = "decimal";
      input.step = ".01";
    }
    if (opts.accept) input.accept = opts.accept;
  }
  if (type !== "file") input.value = value;
  input.required = opts.required !== false;
  if (type === "number" || type === "text") {
    const wrapper = E("div", undefined, "clearable-field");
    const clear = button("×", () => {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    }, "clear-field", "Clear " + label);
    clear.title = "Clear " + label;
    const updateClear = () => {
      clear.hidden = !input.value && !input.validity.badInput;
    };
    input.addEventListener("input", updateClear);
    updateClear();
    wrapper.append(input, clear);
    form.append(l, wrapper);
  } else {
    form.append(l, input);
  }
  return input;
}
function submit(form, label, fn) {
  let controls = E("div", undefined, "controls"),
    b = E("button", label, "green");
  b.type = "submit";
  controls.append(b, button("Cancel", close));
  form.append(controls);
  form.onsubmit = async (e) => {
    e.preventDefault();
    b.disabled = true;
    try {
      await fn();
    } catch (err) {
      alert(err.message || "Could not complete action.");
    } finally {
      b.disabled = false;
    }
  };
}
function commit() {
  save();
  render();
}
// Accordion preferences belong to this installation, independently of budget data.
const preferenceKey =
  "expense-groups:" + new URL(".", import.meta.url).pathname;
function loadOpenGroups() {
  try {
    const stored = JSON.parse(localStorage.getItem(preferenceKey));
    if (Array.isArray(stored))
      return new Set(stored.filter((group) => GROUPS.includes(group)));
  } catch {
    /* Storage may be disabled. */
  }
  return new Set(["Fixed Payments", "Utilities"]);
}
const openGroups = loadOpenGroups();
function saveOpenGroups() {
  try {
    localStorage.setItem(preferenceKey, JSON.stringify([...openGroups]));
  } catch {
    /* Keep in-memory preferences. */
  }
}
function revealGroup(group) {
  openGroups.add(group);
  saveOpenGroups();
}
const groupColumns = [
  ["Fixed Payments", "Household and Food"],
  ["Utilities", "Transportation", "Family and Savings"],
];
const groupIcons = {
  "Fixed Payments":
    "M6 10h12a2 2 0 0 1 2 2v9H4v-9a2 2 0 0 1 2-2ZM7 10V7a5 5 0 0 1 10 0v3M12 14v3",
  Utilities: "M14 2 4 14h7l-1 8 10-12h-7z",
  Transportation:
    "M4 10l2-6h12l2 6M4 10h16a2 2 0 0 1 2 2v6H2v-6a2 2 0 0 1 2-2ZM5 18v3h2v-3m10 0v3h2v-3M6 14h1m10 0h1",
  "Household and Food":
    "M2 3h3l3 13h11l3-10H6M10 20a1 1 0 1 0 0 .1M18 20a1 1 0 1 0 0 .1",
  "Family and Savings":
    "M7 7Q12 3 17 7l4-2-1 5q2 5-2 7l-1 4h-3l-1-2H9l-1 2H5l-1-5H2v-5h2l3-4ZM9 9h4M6 12h.2M21 13q3 0 2-3M10 5a3 3 0 1 1 6 1",
};
function categoryIcon(d) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "symbol");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}
function updateExpansion() {
  for (const header of document.querySelectorAll(".group-toggle")) {
    const expanded = openGroups.has(header.dataset.group);
    header.setAttribute("aria-expanded", String(expanded));
    const panel = $(header.getAttribute("aria-controls"));
    panel.inert = !expanded;
    panel.setAttribute("aria-hidden", String(!expanded));
  }
  $("expand-all").setAttribute(
    "aria-disabled",
    String(openGroups.size === GROUPS.length),
  );
  $("collapse-all").setAttribute("aria-disabled", String(!openGroups.size));
}
function changeExpansion(groups, expand) {
  for (const group of groups)
    if (expand) openGroups.add(group);
    else openGroups.delete(group);
  saveOpenGroups();
  updateExpansion();
}
$("expand-all").onclick = () => changeExpansion(GROUPS, true);
$("collapse-all").onclick = () => changeExpansion(GROUPS, false);

function moneyPair(pairs) {
  return pairs.map(([label, amount]) => {
    const value = E("span", label, "group-value");
    value.append(E("b", money(amount)));
    return value;
  });
}
const storeMarks = [
  '<circle cx="20" cy="20" r="20" fill="#002f60"/><text x="5" y="27" transform="rotate(-12 20 20)" font-size="20" font-weight="900" fill="#fff4ce">R<tspan fill="#ffd500">D</tspan></text>',
  '<path d="M20 4v7m0 18v7M6 12l6 3.5m16 9 6 3.5M6 28l6-3.5m16-9 6-3.5" stroke="#ffb900" stroke-linecap="round" stroke-width="5"/>',
  '<path fill="#e40024" d="M35 6C16-2 3 11 3 24s15 15 25 11l3-11c-12 6-18-2-11-8 4-3 8-2 12 1Z"/>',
  '<rect x="3" y="2" width="34" height="36" rx="5" stroke="#ffbf00" stroke-width="3" fill="#e31c24"/><rect x="6" y="5" width="28" height="30" rx="2" fill="#002868"/><path d="M10 22l6-14m-3 14 6-14m-3 14 6-14m-3 14 6-14m-2 9h5l2 5m-8-2h5" stroke="#00c9fa" stroke-width="1.6" fill="none"/><text x="8" y="32" font-size="10" font-weight="900" fill="white">ALDI</text>',
];

function removeStore(store) {
  if (!confirm("Remove " + store + " from all months? Past purchases will still count toward your balances and remain in Receipts. You can restore the store under Add store or website.")) return;
  (state.removedStores ??= []).push(store);
  commit();
}

function showStore(store) {
  state.removedStores = (state.removedStores ?? []).filter(name => name !== store);
  close();
  commit();
  Array.from(document.querySelectorAll(".store")).find(card =>
    card.dataset.store === store
  )?.focus();
}

function addStore() {
  const form = E("form");
  show("Add store or website").append(form);
  const input = field(form, "Store name or website", "text");
  input.maxLength = 100;
  input.placeholder = "e.g. Target or Amazon.com";
  form.append(E("small", "This store will be available in every month."));
  submit(form, "Add store", () => {
    const name = cleanStoreName(input.value);
    if (!name) throw Error("Enter a store name or website.");
    const existing = allStores(state).find(store => storeKey(store) === storeKey(name));
    if (existing && !state.removedStores?.includes(existing))
      throw Error("This store is already in your tracker.");
    if (!existing) (state.stores ??= []).push(name);
    showStore(existing ?? name);
  });
  if (state.removedStores?.length) {
    content.append(E("h3", "Removed stores"));
    for (const store of state.removedStores) {
      const row = E("div", undefined, "receipt-row");
      row.append(E("strong", store), button("Restore", () => showStore(store)));
      content.append(row);
    }
  }
  input.focus();
}

function addPurchase(store, categories, start) {
  const form = E("form");
  show("Add purchase · " + store).append(form);
  const amount = field(form, "Purchase amount ($)", "number");
  amount.min = "0.01";
  const first = month + "-01";
  const date = field(form, "Purchase date", "date");
  date.min = mode === "biweekly" ? start : first;
  date.max = mode === "biweekly" ? addDays(start, PERIOD_DAYS - 1) : addDays(nextMonth(month) + "-01", -1);
  date.value = today().startsWith(month) && periodStart(today(), state.payday ?? localMonth() + "-01") === start
    ? today() : start > first ? start : first;
  const description = field(form, "Purchase description (optional)", "text", "", { required: false });
  const category = field(form, "Purchase category", "select", categories[0].id, {
    options: categories.map(c => ({ label: c.name, value: c.id })),
  });
  form.append(E("small", "This purchase uses the shared Household and Food budget. The category labels your receipt."));
  submit(form, "Add purchase", () => {
    plan(date.value.slice(0, 7)).receipts.push({
      id: uid(), store, name: description.value.trim() || store, amount: cents(amount.value),
      category: category.value, categoryName: category.selectedOptions[0].textContent, date: date.value,
    });
    close();
    commit();
  });
  amount.focus();
}

let trackerOpen = true;
function storeTracker(categories, pool, start) {
  const tracker = E("details", undefined, "store-tracker");
  tracker.dataset.status = pool.status;
  tracker.open = trackerOpen;
  tracker.ontoggle = () => { trackerOpen = tracker.open; };
  const header = E("summary");
  const title = E("strong", "Store Expense Tracker");
  const stores = allStores(state);
  const visible = stores.filter(store => !state.removedStores?.includes(store));
  const purchased = new Set(storeRecords().map(r => r.store));
  title.append(E("small", visible.length > 4 ? visible.length + " stores and websites" : visible.join(", ")));
  header.append(categoryIcon("M3 10h18l-2 10H5ZM6 10l4-7m8 7-4-7M2 10h20"),
    title, E("b", money(pool.spent) + " / " + money(pool.planned)));
  const grid = E("div", undefined, "store-grid");
  stores.forEach((store, i) => {
    if (!visible.includes(store)) return;
    const item = E("div", undefined, "store-card");
    const card = button("", () => addPurchase(store, categories, start), "store", "Add purchase at " + store);
    card.dataset.store = store;
    const brand = E("span", undefined, "store-brand");
    // Static local artwork only.
    if (storeMarks[i]) brand.innerHTML = '<svg aria-hidden="true" viewBox="0 0 40 40">' + storeMarks[i] + '</svg>';
    else brand.append(categoryIcon("M3 10v11h18V10M2 10l2-7h16l2 7M2 10q2 5 5 0 2 5 5 0 2 5 5 0 3 5 5 0M9 21v-6h6v6"));
    brand.append(E("strong", store));
    card.append(brand, E("b", money(pool.byStore[store])));
    const tools = E("div", undefined, "store-tools");
    const edit = button("", () => receipts(store), "manage-purchases", "Edit or delete purchases at " + store);
    edit.disabled = !purchased.has(store);
    edit.title = edit.disabled ? "No purchases in this view" : "Edit or delete purchases";
    edit.append(categoryIcon("M15 5l4 4M4 16l13-13a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2L8 20l-5 1Z"));
    const remove = button("", () => removeStore(store), "remove-store", "Remove store " + store);
    remove.title = "Remove store";
    remove.append(categoryIcon("M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"));
    tools.append(edit, remove);
    item.append(tools, card);
    grid.append(item);
  });
  const footer = E("div", "Total Store Purchases", "store-total");
  const bar = E("progress");
  bar.max = pool.planned || 1;
  bar.value = pool.spent;
  bar.setAttribute("aria-label", "Household and Food budget used");
  const percent = pool.utilization === null ? "Over budget" : pool.utilization.toFixed(2) + "%";
  footer.append(E("b", money(pool.spent)), bar, E("strong", percent));
  const range = mode === "monthly" ? formatDate(month + "-01", { month: "long", year: "numeric" }) : periodLabel(start);
  tracker.append(header, grid, button("＋ Add store or website", addStore, "add-store"), footer, E("small", range));
  if (state.removedStores?.some(store => purchased.has(store)))
    tracker.append(button("View purchases from removed stores", () => receipts(null), "add-store"));
  return tracker;
}

const slotDates = slot => formatDate(slot.start) +
  (slot.start === slot.end ? "" : " – " + formatDate(slot.end));

function editAllocations(c) {
  const start = c.schedule[0].start;
  const form = E("form");
  show("Edit " + c.name + " allocations").append(form);
  const total = E("strong");
  total.setAttribute("aria-live", "polite");
  form.append(E("p", periodLabel(start) + ". Changes apply only to this pay period. Your monthly budget and purchases stay the same."), total);
  const grid = E("div", undefined, "schedule-fields");
  form.append(grid);
  const fields = c.schedule.map(slot => {
    const cell = E("div");
    grid.append(cell);
    return field(cell, slotDates(slot) + " ($)", "number", (slot.amount / 100).toFixed(2));
  });
  const refresh = () => {
    try {
      total.textContent = "Period total " + money(fields.reduce((n, input) => n + cents(input.value), 0));
    } catch {
      total.textContent = "Enter a valid amount for each date.";
    }
  };
  form.oninput = refresh;
  refresh();
  form.append(button("Restore default amounts", () => {
    fields.forEach((input, i) => {
      input.value = (c.schedule[i].defaultAmount / 100).toFixed(2);
      input.dispatchEvent(new Event("input"));
    });
    refresh();
  }, "edit-allocations"));
  submit(form, "Save allocations", () => {
    const amounts = fields.map((input, i) => {
      const value = cents(input.value);
      return value === c.schedule[i].defaultAmount ? null : value;
    });
    const edits = (state.scheduleEdits ?? []).filter(e => e.start !== start ||
      e.category !== c.id || e.amounts.length !== amounts.length);
    if (amounts.some(n => n !== null)) edits.push({ start, category: c.id, amounts });
    state.scheduleEdits = edits;
    close();
    commit();
    const details = [...document.querySelectorAll("details[data-schedule]")].find(el => el.dataset.schedule === c.id);
    if (details) {
      details.open = true;
      details.querySelector("button").focus({ preventScroll: true });
    }
  });
}

function expenseTable({ group, rows }, due, assigned, updateDue) {
  const household = group === "Household and Food";
  const table = E("table");
  table.setAttribute("aria-label", group + " expenses");
  const head = table.createTHead().insertRow();
  for (const title of [
    "Expense",
    ...(due ? ["Due", household ? "Planned" : "Balance"] : ["Monthly", "Biweekly"]),
    "",
  ]) {
    const th = E("th", title);
    th.scope = "col";
    if (!title) th.append(E("span", "Actions", "sr-only"));
    head.append(th);
  }
  const body = table.createTBody();
  for (const c of rows) {
    const recurring = recurringLabel(c);
    const row = body.insertRow();
    const name = E("th", c.name);
    name.scope = "row";
    if (!due)
      name.append(
        E(
          "small",
          recurring
            ? "Due " + recurring.toLowerCase()
            : c.dueDay
              ? "Due " + formatDate(dueDate(month, c.dueDay))
              : "Unscheduled",
          "due",
        ),
      );
    const monthly = c.amount;
    const biweekly = household
      ? (due ? c.amount : half(c.amount))
      : due ? c.remaining : outstanding(assigned.filter(x => x.id === c.id && x.month === month));
    if (due && c.schedule.length) {
      const details = E("details", undefined, "due");
      details.dataset.schedule = c.id;
      details.append(E("summary", "Allocation details"),
        button("Edit allocations", () => editAllocations(c), "edit-allocations", "Edit " + c.name + " allocations"));
      for (const slot of c.schedule) {
        const dates = slotDates(slot);
        details.append(E("div", dates + " · " + money(slot.amount) +
          (slot.spent ? " · Spent " + money(slot.spent) : "")));
      }
      name.append(details);
    }
    if (due && !c.variable) {
      const check = E("input", undefined, "payment-check");
      check.type = "checkbox";
      check.checked = c.completed;
      check.setAttribute("aria-label", "Paid " + c.name);
      const paidLabel = E("small", "Paid " + money(c.amount), "due");
      const showPayment = payment => {
        row.classList.toggle("paid", payment.completed);
        if (payment.completed) name.append(paidLabel);
        else paidLabel.remove();
      };
      name.prepend(check);
      showPayment(c);
      check.onchange = () => {
        const top = check.getBoundingClientRect().top;
        const payments = new Set(state.payments ?? []);
        if (check.checked) payments.add(c.key);
        else payments.delete(c.key);
        state.payments = [...payments];
        // Keep the active checkbox and expanded panels mounted while totals change.
        save();
        const period = balances();
        const payment = period.rows.find(item => item.key === c.key);
        showPayment(payment);
        row.cells[2].textContent = money(payment.remaining);
        renderPeriod(period);
        $("category-biweekly").textContent = money(period.remaining);
        updateDue(outstanding(period.rows.filter(item => expenseGroup(item) === group)));
        const shift = check.getBoundingClientRect().top - top;
        if (shift) window.scrollBy(0, shift);
      };
    }
    if (!household && due && c.spent)
      name.append(E("small", c.over ? "Over by " + money(c.over) : "Spent " + money(c.spent), "due"));
    const actions = E("td");
    const trigger = button(
      "⋮",
      () => {
        // Edit the saved budget independently of the displayed balance.
        const key = c.month ?? month;
        const saved = peekPlan(key).categories.find((x) => x.id === c.id);
        expenseActions({ ...saved, month: key });
      },
      "expense-more",
      "Actions for " + c.name,
    );
    trigger.setAttribute("aria-haspopup", "dialog");
    actions.append(trigger);
    row.append(
      name,
      E("td", due ? (recurring ?? formatDate(c.due)) : money(monthly)),
      E("td", money(biweekly)),
      actions,
    );
  }
  return table;
}
function groupCard(entry, monthly, due, assigned, pools) {
  const { group, amount, rows } = entry;
  const household = group === "Household and Food";
  const id = "group-" + group.toLowerCase().replaceAll(" ", "-");
  const card = E("article", undefined, "expense-group");
  card.id = id;
  const heading = E("h3");
  const toggle = button(
    "",
    () => changeExpansion([group], !openGroups.has(group)),
    "group-toggle",
  );
  toggle.dataset.group = group;
  toggle.setAttribute("aria-controls", id + "-rows");
  const icon = E("span", undefined, "group-icon");
  icon.append(categoryIcon(groupIcons[group]));
  const label = E("span", group, "group-label");
  label.append(
    E(
      "small",
      rows.length +
        (due ? " due" : rows.length === 1 ? " expense" : " expenses"),
    ),
  );
  const chevron = E("span", undefined, "group-chevron");
  chevron.append(categoryIcon("m5 9 7 7 7-7"));
  const values = E("span", undefined, "group-values");
  if (household) {
    for (const key of ["monthly", "biweekly"]) {
      const pool = pools[key];
      const [value] = moneyPair([[key === "monthly" ? "Monthly plan" : "Biweekly plan", pool.planned]]);
      const left = E("small", money(pool.remaining) + (pool.remaining < 0 ? " overspent" : " left"), "pool-left");
      left.dataset.status = pool.status;
      value.append(left);
      values.append(value);
    }
  } else {
    values.append(...moneyPair([["Monthly", monthly], [due ? "Due" : "Biweekly", outstanding(assigned)]]));
  }
  toggle.append(icon, label, values, chevron);
  heading.append(toggle);
  const panel = E("div", undefined, "group-panel");
  panel.id = id + "-rows";
  const inner = E("div");
  const updateDue = remaining => {
    if (!household) values.lastElementChild.querySelector("b").textContent = money(remaining);
  };
  inner.append(
    rows.length
      ? expenseTable(entry, due, assigned, updateDue)
      : E("p", due ? "Nothing due in this pay period." : "No expenses yet."),
  );
  if (household && rows.length) {
    inner.append(storeTracker(rows, pools[mode], currentPeriod()));
  }
  panel.append(inner);
  card.append(heading, panel);
  return card;
}
function renderGroups(groups, p, due, period) {
  const monthly = new Map(groupedExpenses(p).map((g) => [g.group, g.amount]));
  const entries = new Map(groups.map((entry) => [entry.group, entry]));
  $("categories").replaceChildren(
    ...groupColumns.map((names) => {
      const column = E("div", undefined, "group-column");
      column.append(
        ...names.map((name) =>
          groupCard(entries.get(name), monthly.get(name), due, period.rows.filter(c => expenseGroup(c) === name), period.household),
        ),
      );
      return column;
    }),
  );
  updateExpansion();
  const total = sum(p);
  $("category-monthly").textContent = money(total);
  $("monthly-left").textContent = money(period.monthlyRemaining) + " left after receipts";
  $("category-biweekly-label").textContent = due
    ? "Due this period"
    : "Biweekly";
  $("category-biweekly").textContent = money(
    period.remaining,
  );
}
function expenseActions(c) {
  show(c.name);
  const actions = E("div", undefined, "expense-options");
  const edit = button("Edit expense", () => {
    expenseDialog(c);
    content.querySelector("input").focus();
  });
  actions.append(
    edit,
    button("Move expense", () => moveExpense(c)),
    button("Delete expense", () => {
      close();
      removeCategory(c);
    }),
  );
  content.append(actions);
  edit.focus();
}
function moveExpense(c) {
  const form = E("form");
  show("Move expense").append(form);
  form.append(E("p", c.name));
  const choices = GROUPS.filter((group) => group !== expenseGroup(c));
  const target = field(form, "Move to", "select", choices[0], {
    options: choices,
  });
  submit(form, "Move expense", () => {
    plan(c.month).categories.find((x) => x.id === c.id).group = target.value;
    revealGroup(target.value);
    commit();
    close();
  });
  target.focus();
}

const dueDayOptions = () => [
  { label: "Choose a day", value: "" },
  ...Array.from({ length: 31 }, (_, i) => ({
    label: i === 30 ? "31 (or last day)" : String(i + 1),
    value: String(i + 1),
  })),
];
function dueDatesDialog() {
  const form = E("form");
  show("Set Due Dates").append(form);
  form.append(
    E(
      "p",
      "Choose the day of the month each expense is due. Saved months where the same expense is unscheduled are filled in too.",
    ),
  );
  const inputs = undatedExpenses().map((c) => [
    c.id,
    field(form, c.name, "select", "", {
      options: dueDayOptions(),
      required: false,
    }),
  ]);
  submit(form, "Save due dates", () => {
    for (const [id, input] of inputs) {
      if (!input.value) continue;
      for (const saved of Object.values(state.months))
        for (const c of saved.categories)
          if (c.id === id && needsDueDate(c)) c.dueDay = Number(input.value);
    }
    commit();
    close();
  });
}
function expenseDialog(c) {
  let form = E("form");
  show(c ? "Edit Expense" : "Add Expense").append(form);
  let name = field(form, "Category name", "text", c?.name ?? ""),
    group = field(
      form,
      "Spending group",
      "select",
      c ? expenseGroup(c) : GROUPS[0],
      {
        options: GROUPS,
      },
    ),
    amount = field(
      form,
      "Monthly budget ($)",
      "number",
      c ? (c.amount / 100).toFixed(2) : "",
    ),
    dueDay = field(
      form,
      "Due date (day of the month)",
      "select",
      c?.dueDay ?? "",
      { options: dueDayOptions() },
    );
  const defaultMethod = () => allocation({ group: group.value, name: name.value });
  const method = field(form, "Allocation", "select", c ? allocation(c) : defaultMethod(), {
    options: [
      { value: "monthly", label: "Monthly scheduled payment" },
      { value: "halfPayday", label: "Every payday · half the monthly budget" },
      { value: "payday", label: "Every payday" },
      { value: "weekly", label: "Weekly variable budget" },
      { value: "daily", label: "Daily variable budget" },
      { value: "variable", label: "Variable budget" },
      { value: "custom", label: "Custom payment on due day" },
    ],
  });
  const payment = field(form, "Amount per payment ($)", "number",
    c?.periodAmount == null ? "" : (c.periodAmount / 100).toFixed(2));
  const hint = E("p");
  form.append(hint);
  const updateFields = () => {
    const household = group.value === "Household and Food";
    method.hidden = method.previousElementSibling.hidden = household;
    const dated = !household && ["monthly", "custom"].includes(method.value);
    dueDay.required = dated;
    dueDay.hidden = dueDay.previousElementSibling.hidden = !dated;
    payment.required = !household && ["payday", "custom"].includes(method.value);
    payment.disabled = household || ["monthly", "halfPayday", "weekly", "daily"].includes(method.value);
    payment.parentElement.hidden = payment.parentElement.previousElementSibling.hidden = payment.disabled;
    hint.textContent = household
      ? "Enter the full monthly amount. Half of it counts in every pay period, so no due date is needed."
      : {
      monthly: "The full monthly amount is due in the period containing the due date.",
      weekly: "Half the monthly budget is split across two weeks starting on payday.",
      daily: "Half the monthly budget is split across the 14 days starting on payday.",
      variable: "Leave the payment amount blank for half the monthly budget each payday, or enter a per-period budget. Record purchases in Receipts.",
      halfPayday: "Half the monthly budget is due every payday. Check off each transfer separately.",
      payday: "Enter the amount due every payday.",
      custom: "Enter the payment amount for the selected day of the month. The monthly budget stays separate.",
    }[method.value];
  };
  let manual = !!c;
  method.onchange = () => { manual = true; updateFields(); };
  group.onchange = name.oninput = () => {
    if (!manual) method.value = defaultMethod();
    updateFields();
  };
  updateFields();
  submit(form, "Save expense", () => {
    if (!name.value.trim()) throw Error("Enter a category name.");
    let updated = {
      id: c?.id ?? uid(),
      name: name.value.trim(),
      amount: cents(amount.value),
      group: group.value,
      icon: c?.icon ?? "▣",
      dueDay: Number(dueDay.value) || undefined,
      allocation: group.value === "Household and Food" ? undefined : method.value,
      periodAmount: !payment.disabled && payment.value ? cents(payment.value) : undefined,
    };
    if (c) {
      const owner = plan(c.month);
      owner.categories = owner.categories.map((x) =>
        x.id === c.id ? updated : x,
      );
    } else plan().categories.push(updated);
    revealGroup(updated.group);
    commit();
    close();
  });
}
function removeCategory(c) {
  const key = c.month ?? month;
  if (
    confirm(
      "Remove " +
        c.name +
        " from the " +
        formatDate(key + "-01", { month: "long", year: "numeric" }) +
        " budget? Existing actual expense records will remain.",
    )
  ) {
    const owner = plan(key);
    owner.categories = owner.categories.filter((x) => x.id !== c.id);
    commit();
    if (dialog.open) categoryManager();
  }
}
function categoryManager() {
  show("Edit Categories");
  content.append(button("＋ Add Expense", () => expenseDialog(), "green"));
  for (const c of plan().categories) {
    let r = E("div", undefined, "receipt-row");
    r.append(
      E("strong", c.name + " · " + money(c.amount)),
      button("Edit", () => expenseDialog(c)),
      button("Remove", () => removeCategory(c)),
    );
    content.append(r);
  }
}
function settings() {
  let form = E("form");
  show("Settings").append(form);
  let sal = field(
    form,
    "Monthly salary ($)",
    "number",
    (plan().salary / 100).toFixed(2),
  );
  let payday = field(form, "Any payday", "date", state.payday ?? "", {
    required: false,
  });
  form.append(
    E(
      "p",
      "Pay periods run for 14 days from your payday. The Biweekly plan compares half of your monthly salary with the full amount of every expense due in the pay period, plus configured payday and variable allocations.",
    ),
  );
  submit(form, "Save settings", () => {
    plan().salary = cents(sal.value);
    if (payday.value) state.payday = payday.value;
    else delete state.payday;
    commit();
    close();
  });
}
function reports() {
  let p = plan(),
    period = balances(),
    t = totals(p, mode, mode === "biweekly" ? period.rows : undefined),
    actual = p.receipts.reduce((s, r) => s + r.amount, 0);
  show("Budget Reports");
  for (const [k, v] of [
    ["Selected month", month],
    [
      "View",
      mode === "monthly"
        ? "Monthly"
        : "Pay period " + periodLabel(currentPeriod()),
    ],
    ["Planned income", money(t.income)],
    ["Planned expenses", money(t.expenses)],
    ["Planned remaining", money(t.remaining)],
    ...(mode === "biweekly" ? [
      ["Completed payments", money(period.completed)],
      ["Variable spending", money(period.spent)],
      ["Overspent", money(period.over)],
      ["Remaining due", money(period.remaining)],
    ] : []),
    ["Actual spending recorded (full month)", money(actual)],
    ["Actual salary remaining (full month)", money(p.salary - actual)],
  ]) {
    let r = E("div", undefined, "receipt-row");
    r.append(E("strong", k), E("span", v));
    content.append(r);
  }
  content.append(
    E(
      "p",
      "Actual spending is recorded separately from the planned budget. Attach or record an expense in Receipts.",
    ),
    button("Export CSV", exportCSV, "blue"),
    E("h3", "Monthly history"),
    ...Object.entries(state.months)
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([key, budget]) => {
        const row = E("div", undefined, "receipt-row");
        row.append(
          button(
            key,
            () => {
              month = key;
              render();
              reports();
            },
            "blue",
          ),
          E(
            "span",
            "Planned " +
              money(sum(budget)) +
              " · Actual " +
              money(budget.receipts.reduce((n, r) => n + r.amount, 0)),
          ),
        );
        return row;
      }),
  );
}
function receiptDialog(existing, filter) {
  const owner = existing?.date.slice(0, 7) ?? month;
  let form = E("form");
  show(
    existing ? "Edit Receipt / Actual Expense" : "Record Actual Expense",
  ).append(form);
  const p = plan(owner),
    opts = p.categories.map((c) => ({ label: c.name, value: c.id }));
  opts.push({ label: "Other / uncategorized", value: "" });
  if (existing && !opts.some((x) => x.value === existing.category))
    opts.push({
      label: existing.categoryName ?? "Removed category",
      value: existing.category,
    });
  let name = field(form, "Description", "text", existing?.name ?? ""),
    cat = field(
      form,
      "Category",
      "select",
      existing?.category ?? opts[0].value,
      { options: opts, required: false },
    ),
    amt = field(
      form,
      "Actual amount ($)",
      "number",
      existing ? (existing.amount / 100).toFixed(2) : "",
    ),
    date = field(form, "Date", "date", existing?.date ?? (mode === "biweekly" && currentPeriod().startsWith(month) ? currentPeriod() : month + "-01")),
    file = field(form, "Receipt (optional: photo, PDF, text)", "file", "", {
      accept:
        "image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain",
      required: false,
    });
  date.min = owner + "-01";
  date.max =
    owner +
    "-" +
    new Date(Number(owner.slice(0, 4)), Number(owner.slice(5)), 0).getDate();
  submit(form, "Save record", async () => {
    if (!name.value.trim() || !date.value.startsWith(owner + "-"))
      throw Error("Enter a description and a date in the selected month.");
    let f = file.files[0],
      attachment = existing?.file;
    if (f) {
      if (
        f.size > 10 * 1024 * 1024 ||
        ![
          "image/png",
          "image/jpeg",
          "image/webp",
          "image/gif",
          "application/pdf",
          "text/plain",
        ].includes(f.type)
      )
        throw Error("Choose a supported file under 10 MB.");
      if (attachment && !confirm("Replace the attached receipt?")) return;
      attachment = {
        name: f.name,
        data: await new Promise((res, rej) => {
          let r = new FileReader();
          r.onload = () => res(r.result);
          r.onerror = () => rej(Error("Cannot read file"));
          r.readAsDataURL(f);
        }),
      };
    }
    if (!form.isConnected || !dialog.open) return;
    let r = {
      id: existing?.id ?? uid(),
      name: name.value.trim(),
      amount: cents(amt.value),
      category: cat.value,
      categoryName:
        p.categories.find((c) => c.id === cat.value)?.name ?? "Other",
      date: date.value,
      file: attachment,
      store: existing?.store,
    };
    if (existing) p.receipts = p.receipts.map((x) => (x.id === r.id ? r : x));
    else p.receipts.push(r);
    commit();
    receipts(filter);
  });
}
function download(href, name) {
  let a = E("a");
  a.href = href;
  a.download = name;
  a.click();
}
function receiptDescription(r) {
  return r.store && r.store !== r.name ? r.store + " · " + r.name : r.name;
}
function storeRecords() {
  if (mode === "monthly") return plan().receipts.filter(r => r.store);
  const start = currentPeriod();
  const end = addDays(start, PERIOD_DAYS - 1);
  return periodMonths(start).flatMap(key => state.months[key]?.receipts ?? [])
    .filter(r => r.store && r.date >= start && r.date <= end);
}
function receipts(filter) {
  const removed = filter === null;
  const records = (filter === undefined ? plan().receipts : storeRecords()).filter(r => removed
    ? state.removedStores?.includes(r.store)
    : filter === undefined || r.store === filter);
  show(removed ? "Removed store purchases" : filter ? filter + " purchases" : "Receipts & Actual Expenses");
  if (filter === undefined)
    content.append(button("＋ Record actual expense", () => receiptDialog(), "green"));
  if (!records.length)
    content.append(E("p", "No actual expenses recorded for this month."));
  for (const r of records.sort((a, b) =>
    b.date.localeCompare(a.date),
  )) {
    let row = E("div", undefined, "receipt-row");
    const summary = E("strong", undefined, "purchase-summary");
    summary.append(E("span", receiptDescription(r)), E("span", money(r.amount)));
    row.append(
      summary,
      E("small", r.date + " · " + r.categoryName, "purchase-details"),
      button("Edit", () => receiptDialog(r, filter)),
      button("Delete", () => {
        if (confirm("Delete this actual expense and its receipt?")) {
          const owner = plan(r.date.slice(0, 7));
          owner.receipts = owner.receipts.filter((x) => x.id !== r.id);
          commit();
          receipts(filter);
        }
      }),
    );
    if (r.file)
      row.append(
        button("Download receipt", () => download(r.file.data, r.file.name)),
        button("Remove file", () => {
          if (confirm("Remove attachment only?")) {
            delete r.file;
            commit();
            receipts(filter);
          }
        }),
      );
    content.append(row);
  }
}
function exportFile(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  download(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportCSV() {
  const q = (x) =>
    '"' +
    String(x)
      .replace(/^([=+@\-])/, "'$1")
      .replaceAll('"', '""') +
    '"';
  const p = plan(),
    assigned = balances().rows,
    rows = [
      [
        "Type",
        "Category",
        "Monthly budget",
        "Biweekly budget",
        "Actual amount",
        "Date",
        "Description",
        "Due date",
      ],
      ...p.categories.map((c) => [
        "Plan",
        c.name,
        (c.amount / 100).toFixed(2),
        ((assigned.find(x => x.month === month && x.id === c.id)?.amount ?? 0) / 100).toFixed(2),
        "",
        "",
        "",
        recurringLabel(c) ??
          (c.dueDay ? dueDate(month, c.dueDay) : ""),
      ]),
      ...p.receipts.map((r) => [
        "Actual",
        r.categoryName,
        "",
        "",
        (r.amount / 100).toFixed(2),
        r.date,
        receiptDescription(r),
        "",
      ]),
    ];
  exportFile(
    rows.map((r) => r.map(q).join(",")).join("\n"),
    "household-" + month + ".csv",
    "text/csv",
  );
}
function initializeSchedules() {
  // Only local defaults can supply a one-time correction for a matching plan.
  if (defaults.correctHousehold && !state.householdPoolVersion) {
    defaults.correctHousehold(plan(localMonth()));
    state.householdPoolVersion = 1;
  }
  if (state.maintenanceSchedule === 1 && state.transportSplit === 1) return;
  plan(localMonth());
  applyMaintenanceSchedule(state, localMonth());
  if (state.transportSplit !== 1) {
    splitTransportation(state, localMonth());
    state.transportSplit = 1;
  }
}
function backup() {
  show("Backup / Export");
  content.append(
    E(
      "p",
      "Backups contain private financial data and receipt files. Keep them secure. Restoring replaces all current records.",
    ),
  );
  let actions = E("div", undefined, "controls");
  let input = E("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.hidden = true;
  input.onchange = async () => {
    try {
      let file = input.files[0];
      if (!file) return;
      let data = JSON.parse(await file.text());
      if (!input.isConnected || !dialog.open) return;
      if (!validateBackup(data)) throw Error("Invalid or unsupported backup.");
      if (confirm("Replace all saved months with this backup?")) {
        state = data;
        if (!state.months[month])
          month = Object.keys(state.months).sort().at(-1);
        initializeSchedules();
        commit();
        close();
      }
    } catch (e) {
      alert(e.message);
    } finally {
      input.value = "";
    }
  };
  actions.append(
    button(
      "Export full backup",
      () =>
        exportFile(
          JSON.stringify(state),
          "household-backup.json",
          "application/json",
        ),
      "green",
    ),
    button("Export CSV", exportCSV),
    button("Restore backup", () => input.click()),
  );
  content.append(actions, input);
}
function copy() {
  if (month === "9999-12") return alert("Choose an earlier month.");
  let next = nextMonth(month);
  if (
    state.months[next] &&
    !confirm(
      "Replace the next month’s budget? Its actual expenses will be preserved.",
    )
  )
    return;
  let receipts = state.months[next]?.receipts ?? [];
  state.months[next] = { ...copyPlan(plan()), receipts };
  month = next;
  commit();
}
const actions = {
  add: () => expenseDialog(),
  categories: categoryManager,
  settings,
  reports,
  receipts,
  backup,
  copy,
};
document.querySelectorAll("[data-action]").forEach(
  (b) =>
    (b.onclick = () => {
      if (ready) actions[b.dataset.action]();
    }),
);
document.querySelectorAll("[data-mode]").forEach(
  (b) =>
    (b.onclick = () => {
      if (ready) {
        mode = b.dataset.mode;
        render();
      }
    }),
);
for (const [id, fn] of [
  ["period-prev", () => stepPeriod(-1)],
  ["period-next", () => stepPeriod(1)],
  ["set-payday", settings],
  ["set-due-dates", dueDatesDialog],
])
  $(id).onclick = () => {
    if (ready) fn();
  };
$("month").onchange = () => {
  if (ready && validMonth($("month").value)) {
    month = $("month").value;
    commit();
  } else $("month").value = month;
};
try {
  db = await openDB();
  let old = await readDB();
  if (old && validateBackup(old)) state = old;
  else if (old) {
    db.close();
    db = null;
    alert("Existing data could not be validated. Storage was not overwritten.");
  }
} catch {
  db = null;
  $("status").textContent = "Storage unavailable — backup before closing";
}
initializeSchedules();
ready = true;
render();
save();
if ("serviceWorker" in navigator && location.protocol.startsWith("http"))
  navigator.serviceWorker.register("./sw.js").catch(() => {});
