import {
  GROUPS,
  COLORS,
  uid,
  cents,
  fresh,
  half,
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
const plan = () =>
  (state.months[month] ??= copyPlan(
    state.months[
      Object.keys(state.months)
        .filter((k) => k < month)
        .sort()
        .at(-1)
    ] ?? fresh(),
  ));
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
    t = totals(p, mode),
    total = sum(p),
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
  const groups = groupedExpenses(p);
  renderGroups(groups, total);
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
  form.append(l, input);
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

function moneyPair(amount) {
  return ["Monthly", "Biweekly"].map((label, i) => {
    const value = E("span", label, "group-value");
    value.append(E("b", money(i ? half(amount) : amount)));
    return value;
  });
}
function expenseTable({ group, rows }) {
  const table = E("table");
  table.setAttribute("aria-label", group + " expenses");
  const head = table.createTHead().insertRow();
  for (const title of ["Expense", "Monthly", "Biweekly", ""]) {
    const th = E("th", title);
    th.scope = "col";
    if (!title) th.append(E("span", "Actions", "sr-only"));
    head.append(th);
  }
  const body = table.createTBody();
  for (const c of rows) {
    const row = body.insertRow();
    const name = E("th", c.name);
    name.scope = "row";
    const actions = E("td");
    const trigger = button(
      "⋮",
      () => expenseActions(c),
      "expense-more",
      "Actions for " + c.name,
    );
    trigger.setAttribute("aria-haspopup", "dialog");
    actions.append(trigger);
    row.append(
      name,
      E("td", money(c.amount)),
      E("td", money(half(c.amount))),
      actions,
    );
  }
  return table;
}
function groupCard(entry) {
  const { group, amount, rows } = entry;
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
    E("small", rows.length + (rows.length === 1 ? " expense" : " expenses")),
  );
  const chevron = E("span", undefined, "group-chevron");
  chevron.append(categoryIcon("m5 9 7 7 7-7"));
  const values = E("span", undefined, "group-values");
  values.append(...moneyPair(amount));
  toggle.append(icon, label, values, chevron);
  heading.append(toggle);
  const panel = E("div", undefined, "group-panel");
  panel.id = id + "-rows";
  const inner = E("div");
  inner.append(rows.length ? expenseTable(entry) : E("p", "No expenses yet."));
  panel.append(inner);
  card.append(heading, panel);
  return card;
}
function renderGroups(groups, total) {
  const entries = new Map(groups.map((entry) => [entry.group, entry]));
  $("categories").replaceChildren(
    ...groupColumns.map((names) => {
      const column = E("div", undefined, "group-column");
      column.append(...names.map((name) => groupCard(entries.get(name))));
      return column;
    }),
  );
  updateExpansion();
  $("category-monthly").textContent = money(total);
  $("category-biweekly").textContent = money(half(total));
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
    c.group = target.value;
    revealGroup(c.group);
    commit();
    close();
  });
  target.focus();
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
    );
  if (mode === "biweekly")
    form.append(
      E(
        "p",
        "Enter the full monthly amount; the biweekly amount is calculated automatically.",
      ),
    );
  submit(form, "Save expense", () => {
    if (!name.value.trim()) throw Error("Enter a category name.");
    let updated = {
      id: c?.id ?? uid(),
      name: name.value.trim(),
      amount: cents(amount.value),
      group: group.value,
      icon: c?.icon ?? "▣",
    };
    if (c)
      plan().categories = plan().categories.map((x) =>
        x.id === c.id ? updated : x,
      );
    else plan().categories.push(updated);
    revealGroup(updated.group);
    commit();
    close();
  });
}
function removeCategory(c) {
  if (
    confirm(
      "Remove " +
        c.name +
        " from this month’s budget? Existing actual expense records will remain.",
    )
  ) {
    plan().categories = plan().categories.filter((x) => x.id !== c.id);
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
  form.append(
    E(
      "p",
      "Biweekly mode is a half-month allocation, not a 26-paycheck annual forecast. Amounts are rounded to cents for display. Individual rounded halves can differ by a few cents from the rounded total.",
    ),
  );
  submit(form, "Save settings", () => {
    plan().salary = cents(sal.value);
    commit();
    close();
  });
}
function reports() {
  let p = plan(),
    t = totals(p, mode),
    actual = p.receipts.reduce((s, r) => s + r.amount, 0);
  show("Budget Reports");
  for (const [k, v] of [
    ["Selected month", month],
    ["View", mode === "monthly" ? "Monthly" : "Biweekly allocation"],
    ["Planned income", money(t.income)],
    ["Planned expenses", money(t.expenses)],
    ["Planned remaining", money(t.remaining)],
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
function receiptDialog(existing) {
  let form = E("form");
  show(
    existing ? "Edit Receipt / Actual Expense" : "Record Actual Expense",
  ).append(form);
  const p = plan(),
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
    date = field(form, "Date", "date", existing?.date ?? month + "-01"),
    file = field(form, "Receipt (optional: photo, PDF, text)", "file", "", {
      accept:
        "image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain",
      required: false,
    });
  date.min = month + "-01";
  date.max =
    month +
    "-" +
    new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();
  submit(form, "Save record", async () => {
    if (!name.value.trim() || !date.value.startsWith(month + "-"))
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
    };
    if (existing) p.receipts = p.receipts.map((x) => (x.id === r.id ? r : x));
    else p.receipts.push(r);
    commit();
    receipts();
  });
}
function download(href, name) {
  let a = E("a");
  a.href = href;
  a.download = name;
  a.click();
}
function receipts() {
  show("Receipts & Actual Expenses");
  content.append(
    button("＋ Record actual expense", () => receiptDialog(), "green"),
  );
  if (!plan().receipts.length)
    content.append(E("p", "No actual expenses recorded for this month."));
  for (const r of [...plan().receipts].sort((a, b) =>
    b.date.localeCompare(a.date),
  )) {
    let row = E("div", undefined, "receipt-row");
    row.append(
      E("strong", r.name + " · " + money(r.amount)),
      E("small", r.date + " · " + r.categoryName),
      button("Edit", () => receiptDialog(r)),
      button("Delete", () => {
        if (confirm("Delete this actual expense and its receipt?")) {
          plan().receipts = plan().receipts.filter((x) => x.id !== r.id);
          commit();
          receipts();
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
            receipts();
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
    rows = [
      [
        "Type",
        "Category",
        "Monthly budget",
        "Biweekly budget",
        "Actual amount",
        "Date",
        "Description",
      ],
      ...p.categories.map((c) => [
        "Plan",
        c.name,
        (c.amount / 100).toFixed(2),
        (half(c.amount) / 100).toFixed(2),
        "",
        "",
        "",
      ]),
      ...p.receipts.map((r) => [
        "Actual",
        r.categoryName,
        "",
        "",
        (r.amount / 100).toFixed(2),
        r.date,
        r.name,
      ]),
    ];
  exportFile(
    rows.map((r) => r.map(q).join(",")).join("\n"),
    "household-" + month + ".csv",
    "text/csv",
  );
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
ready = true;
render();
save();
if ("serviceWorker" in navigator && location.protocol.startsWith("http"))
  navigator.serviceWorker.register("./sw.js").catch(() => {});
