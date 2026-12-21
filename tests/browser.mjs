import { chromium } from "playwright-core";
import { serve } from "../scripts/server.mjs";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const browser = await chromium.launch();
const server = await serve();
try {
  const base = "http://127.0.0.1:" + server.address().port;
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base);
  await page.waitForSelector("#categories tr");
  await fs.mkdir("private", { recursive: true });
  for (const width of [1500, 1189, 1024, 820, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: width === 1189 ? 1323 : 844 });
    await page.screenshot({
      path:
        (process.env.PUBLIC_ONLY ? "private/public-" : "private/qa-") +
        width +
        ".png",
      fullPage: true,
    });
    const [bodyWidth, height, ...overflows] = await page.evaluate(() => [
      document.body.scrollWidth,
      document.body.scrollHeight,
      ...Array.from(
        document.querySelectorAll(
          ".store,.store-tracker,.category-card,.group-toggle,.group-panel table,.group-panel td,.allocation,.kpi,.legend-item,.action-buttons",
        ),
        (e) => e.scrollWidth - e.clientWidth,
      ),
    ]);
    assert.equal(bodyWidth, width);
    assert.ok(overflows.every((v) => v <= 1));
    console.log(width, height, "layout passed");
  }
  const $ = (s) => page.locator(s);
  const click = (s) => $(s).first().click();
  const act = (name) => click('[data-action="' + name + '"]');
  const button = (name) =>
    page
      .getByRole("dialog")
      .getByRole("button", { name, exact: true })
      .first()
      .click();
  const close = () => click("#close-dialog");
  const fill = (label, value) =>
    page.getByLabel(label, { exact: true }).fill(value);
  const download = async (name) => {
    const pending = page.waitForEvent("download");
    await button(name);
    return fs.readFile(await (await pending).path(), "utf8");
  };
  let accept = true;
  const messages = [];
  page.on("dialog", async (d) => {
    messages.push(d.message());
    await (accept ? d.accept() : d.dismiss());
  });
  const initial = await $("#month").inputValue();

  const opened = () => $(".group-toggle[aria-expanded=true]").count();
  const total = await $("#category-monthly").textContent();
  assert.equal(total, await $("#expenses").textContent());
  assert.equal(await opened(), 2);
  assert.deepEqual(await $(".group-label small").allTextContents(), [
    "9 expenses",
    "4 expenses",
    "5 expenses",
    "4 expenses",
    "2 expenses",
  ]);
  await click("#expand-all");
  assert.equal(await opened(), 5);
  assert.equal(await $("#expand-all").getAttribute("aria-disabled"), "true");
  for (const width of [1500, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await $(".store-tracker").screenshot({ path: "private/tracker-" + width + ".png", animations: "disabled" });
  }
  const groceryCells = $("#group-household-and-food tbody tr").filter({ hasText: "Groceries" }).locator("td");
  const balances = async () => (await groceryCells.allTextContents()).slice(0, 2)
    .map(value => Math.round(Number(value.replace(/[$,]/g, "")) * 100));
  const groceryBefore = await balances();
  const householdTotals = () => $("#group-household-and-food .group-value b").allTextContents();
  const plannedHousehold = await householdTotals();
  const sectionBudget = plannedHousehold[1];
  assert.equal(await $(".store").count(), 4);
  assert.equal(await $(".manage-purchases:disabled").count(), 4);
  assert.equal(await $(".remove-store svg").count(), 4);
  await click(".store");
  await fill("Purchase amount ($)", "12.39");
  await button("Add purchase");
  assert.deepEqual(await balances(), groceryBefore);
  assert.match(await $("#group-household-and-food tbody tr").filter({ hasText: "Groceries" }).innerText(), /this month/);
  assert.equal(await $(".store-total b").textContent(), "$12.39");
  const sectionDue = () => $("#group-household-and-food .group-value b").last().textContent();
  const trackerText = () => $(".store-tracker summary b").textContent();
  const checkHouseholdDue = async spent => {
    const budget = Math.round(Number(sectionBudget.replace(/[$,]/g, "")) * 100);
    const remaining = Math.max(0, budget - spent) / 100;
    assert.deepEqual(await householdTotals(), [plannedHousehold[0],
      remaining.toLocaleString("en-US", { style: "currency", currency: "USD" })]);
  };
  await checkHouseholdDue(1239);
  assert.equal(await trackerText(), "$12.39 / " + sectionBudget);
  await click(".tabs [data-mode=biweekly]");
  await checkHouseholdDue(1239);
  assert.equal(await trackerText(), "$12.39 / " + sectionBudget);
  await click("#period-next");
  await checkHouseholdDue(0);
  assert.equal(await trackerText(), "$0.00 / " + sectionBudget);
  await click("#period-prev");
  await checkHouseholdDue(1239);
  assert.equal(await trackerText(), "$12.39 / " + sectionBudget);
  await click(".tabs [data-mode=monthly]");
  await act("receipts");
  await button("Delete");
  await close();
  assert.deepEqual(await balances(), groceryBefore);
  await checkHouseholdDue(0);
  await click(".add-store");
  await fill("Store name or website", "  Example.shop  ");
  await button("Add store");
  assert.equal(await $(".store").count(), 5);
  await click(".store-card:last-child .store");
  await fill("Purchase amount ($)", "19.95");
  await fill("Purchase description (optional)", "Online order");
  await button("Add purchase");
  assert.deepEqual(await balances(), groceryBefore);
  await page.waitForFunction(() => document.querySelector("#status").textContent.includes("Saved"));
  await page.reload();
  await page.waitForSelector(".store-card:last-child .store");
  assert.equal(await $(".store-card:last-child .store b").textContent(), "$19.95");
  await checkHouseholdDue(1995);
  assert.match(await $(".store-card:last-child .store").innerText(), /Example\.shop/);
  await click(".store-card:last-child .manage-purchases");
  assert.match(await $(".receipt-row").innerText(), /Example\.shop · Online order/);
  await button("Edit");
  await fill("Actual amount ($)", "8.43");
  await button("Save record");
  assert.deepEqual(await balances(), groceryBefore);
  await close();
  await checkHouseholdDue(843);
  await click(".store-card:last-child .remove-store");
  assert.equal(await $(".store").count(), 4);
  assert.deepEqual(await balances(), groceryBefore);
  await click(".add-store");
  await button("Restore");
  assert.equal(await $(".store-card:last-child .store b").textContent(), "$8.43");
  await click(".store-card:last-child .manage-purchases");
  await button("Delete");
  await close();
  assert.deepEqual(await balances(), groceryBefore);
  await click('[aria-label="Add purchase at Walmart"]');
  await fill("Purchase amount ($)", "3.49");
  await page.getByLabel("Purchase category", { exact: true }).selectOption({ label: "Household Supplies" });
  await button("Add purchase");
  assert.deepEqual(await balances(), groceryBefore);
  assert.equal(await $(".store-total b").textContent(), "$3.49");
  await checkHouseholdDue(349);
  assert.equal(await trackerText(), "$3.49 / " + sectionBudget);
  assert.equal(await $(".store-total progress").evaluate(bar => bar.getAttribute("value")), "349");
  await click('[aria-label="Edit or delete purchases at Walmart"]');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await $("#dialog").screenshot({ path: "private/purchase-" + width + ".png" });
    assert.ok(await $(".purchase-summary").evaluate(summary => {
      const [name, amount] = summary.children;
      return name.offsetTop === amount.offsetTop &&
        name.offsetHeight === amount.offsetHeight &&
        summary.scrollWidth <= summary.clientWidth;
    }));
  }
  await button("Delete");
  await close();
  await click("#collapse-all");
  assert.equal(await opened(), 0);
  assert.equal(await $("#category-monthly").textContent(), total);
  assert.equal(await $(".group-panel[inert]").count(), 5);
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("Saved"),
  );
  await page.reload();
  await page.waitForSelector(".group-toggle");
  assert.equal(await opened(), 0);
  await $(".group-toggle").first().press("Enter");
  await $(".group-toggle").last().press("Space");
  assert.equal(await opened(), 2);
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("Saved"),
  );
  await page.reload();
  await page.waitForSelector(".group-toggle");
  assert.equal(await opened(), 2);
  assert.equal(
    await $(".group-toggle").last().getAttribute("aria-expanded"),
    "true",
  );
  await $(".expense-more").first().press("Enter");
  await page.keyboard.press("Escape");
  assert.ok(
    await $(".expense-more")
      .first()
      .evaluate((e) => e === document.activeElement),
  );
  for (const selector of [
    ".kpi",
    ".allocation",
    ".action-buttons [data-action=add]",
    "nav [data-action=settings]",
    "[data-action=categories]",
  ]) {
    for (const item of await $(selector).all()) {
      await item.click();
      await close();
    }
  }
  const dueLabel = "Due date (day of the month)";
  assert.ok(await $("#period").isHidden());
  await click(".tabs [data-mode=biweekly]");
  assert.ok(await $("#period").isVisible());
  // Without due dates food, parking, fuel and vehicle maintenance count, at half.
  assert.equal(await $("#categories tbody tr").count(), 7);
  assert.match(await $("#undated-text").innerText(), /^17 expenses/);
  const transportToggle = $("#group-transportation .group-toggle");
  if (await transportToggle.getAttribute("aria-expanded") === "false") await transportToggle.click();
  for (const [category, count] of [["Fuel", 2], ["Parking", 14]]) {
    const row = $("#group-transportation tbody tr").filter({ hasText: category });
    assert.equal(await row.locator("details div").count(), count);
    assert.equal(await row.locator("input[type=checkbox]").count(), 0);
    await row.locator("summary").click();
    await row.locator(".edit-allocations").click();
    const fields = $(".schedule-fields input");
    assert.equal(await fields.count(), count);
    const original = await fields.first().inputValue();
    await fields.first().fill("12.34");
    await button("Save allocations");
    assert.match(await row.locator("details div").first().innerText(), /12\.34/);
    assert.equal(await $("#category-monthly").textContent(), total);
    await page.waitForFunction(() => document.querySelector("#status").textContent.includes("Saved"));
    await page.reload();
    await page.waitForSelector("#categories tr");
    await click(".tabs [data-mode=biweekly]");
    await row.locator("summary").click();
    await row.locator(".edit-allocations").click();
    assert.equal(await fields.first().inputValue(), "12.34");
    await button("Restore default amounts");
    assert.equal(await fields.first().inputValue(), original);
    await button("Save allocations");
  }
  const groupHalves = () =>
    $(
      "#group-household-and-food .group-value b, #group-transportation .group-value b",
    ).allInnerTexts();
  const halves = await groupHalves();
  assert.equal(await $("[aria-pressed=true][data-mode=biweekly]").count(), 2);
  await click("#period-next");
  assert.deepEqual(await groupHalves(), halves);
  await click("#period-prev");
  await click(".tabs [data-mode=monthly]");
  assert.deepEqual(await groupHalves(), halves);
  await click(".expense-more");
  await button("Edit expense");
  const budgetField = page.getByLabel("Monthly budget ($)", { exact: true });
  const savedBudget = await budgetField.inputValue();
  await button("Clear Monthly budget ($)");
  assert.equal(await budgetField.inputValue(), "");
  assert.ok(await budgetField.evaluate(input => document.activeElement === input));
  await button("Cancel");
  await click(".expense-more");
  await button("Edit expense");
  assert.equal(await budgetField.inputValue(), savedBudget);
  await button("Clear Monthly budget ($)");
  await fill("Monthly budget ($)", "600");
  await button("Save expense");
  assert.ok(await $("form:invalid").count(), "due date is required");
  await page.getByLabel(dueLabel).selectOption("1");
  await button("Save expense");
  assert.equal(
    await $(
      "#group-fixed-payments tbody tr:first-child td:nth-child(3)",
    ).innerText(),
    new Date().getDate() <= 14 ? "$600.00" : "$0.00",
  );
  assert.match(
    await $("#group-fixed-payments tbody tr:first-child th").innerText(),
    /Due \w+ 1$/,
  );
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("Saved"),
  );
  await page.reload();
  await page.waitForSelector("#categories tr");
  assert.equal(
    await $(
      "#group-fixed-payments tbody tr:first-child td:nth-child(2)",
    ).innerText(),
    "$600.00",
  );
  await click(".mini-tabs [data-mode=biweekly]");
  await click(".tabs [data-mode=monthly]");
  await act("settings");
  await fill("Monthly salary ($)", "0");
  await button("Save settings");
  assert.equal(await $("#allocated").innerText(), "—");
  assert.match(await $("#remaining").innerText(), /^-/);
  await act("settings");
  await fill("Monthly salary ($)", "9000.01");
  await button("Save settings");
  const before = await $("#legend").innerText();
  await act("add");
  await fill("Category name", "Test");
  await page.getByLabel("Spending group").selectOption("Household and Food");
  assert.ok(await page.getByLabel(dueLabel).isHidden());
  await fill("Monthly budget ($)", "-1");
  await button("Save expense");
  assert.ok(await $("form:invalid").count());
  await fill("Monthly budget ($)", "900.01");
  await button("Save expense");
  assert.notEqual(before, await $("#legend").innerText());
  const readPlan = async () => {
    await act("backup");
    const data = JSON.parse(await download("Export full backup"));
    await close();
    return data.months[initial];
  };
  const originalTest = (await readPlan()).categories.find(
    (c) => c.name === "Test",
  );
  const afterAdd = await $("#category-monthly").textContent();
  const chartBeforeMove = await $("#legend").innerText();
  await click('[aria-label="Actions for Test"]');
  await button("Move expense");
  await page.getByLabel("Move to").selectOption("Transportation");
  await button("Move expense");
  assert.equal(
    await $("#group-transportation .group-label small").innerText(),
    "5 expenses",
  );
  assert.equal(
    await $("#group-household-and-food .group-label small").innerText(),
    "4 expenses",
  );
  assert.equal(await $("#category-monthly").textContent(), afterAdd);
  assert.notEqual(await $("#legend").innerText(), chartBeforeMove);
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("Saved"),
  );
  await page.reload();
  await page.waitForSelector(
    '#group-transportation [aria-label="Actions for Test"]',
  );
  assert.deepEqual(
    (await readPlan()).categories.find((c) => c.name === "Test"),
    { ...originalTest, group: "Transportation" },
  );
  accept = false;
  await click('[aria-label="Actions for Test"]');
  await button("Delete expense");
  accept = true;
  assert.equal(await $("#categories tbody tr").count(), 25);
  await click('[aria-label="Actions for Test"]');
  await button("Delete expense");
  assert.equal(await $("#legend").innerText(), before);
  await act("categories");
  await button("＋ Add Expense");
  await button("Cancel");
  await act("categories");
  await button("Edit");
  await button("Cancel");
  await act("categories");
  await button("Remove");
  await close();
  await act("receipts");
  await button("＋ Record actual expense");
  await fill("Description", "Check");
  await fill("Actual amount ($)", "21.35");
  await fill("Date", initial + "-02");
  await page.getByLabel("Category", { exact: true }).selectOption("");
  const file = $("form input[type=file]");
  for (const [name, mimeType, buffer] of [
    ["bad.html", "text/html", Buffer.from("bad")],
    ["big.txt", "text/plain", Buffer.alloc(10485761)],
  ]) {
    await file.setInputFiles({ name, mimeType, buffer });
    await button("Save record");
    await page.waitForFunction(
      () => !document.querySelector("form button").disabled,
    );
    assert.match(messages.at(-1), /supported file/);
  }
  await file.setInputFiles({
    name: "test.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("sample"),
  });
  await button("Save record");
  await button("Edit");
  await fill("Actual amount ($)", "25.11");
  await button("Save record");
  await close();
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("Saved"),
  );
  await page.reload();
  await page.waitForSelector("#categories tr");
  await act("receipts");
  assert.equal(await download("Download receipt"), "sample");
  await close();
  await act("reports");
  assert.match(await $("#dialog").innerText(), /25\.11/);
  assert.match(await download("Export CSV"), /25\.11/);
  await close();
  await act("backup");
  const json = await download("Export full backup");
  assert.match(await download("Export CSV"), /Check/);
  await close();
  await act("receipts");
  await button("Remove file");
  await button("Delete");
  await close();
  await act("backup");
  async function restore(data) {
    const pending = page.waitForEvent("filechooser");
    await button("Restore backup");
    const count = messages.length;
    await (
      await pending
    ).setFiles({
      name: "backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(data),
    });
    await page.waitForFunction(
      () =>
        !document.querySelector("#dialog").open ||
        document.querySelector("#dialog input").value === "",
    );
    assert.equal(messages.length, count + 1);
  }
  await restore("{}");
  assert.match(messages.at(-1), /Invalid/);
  await restore(json);
  await act("receipts");
  assert.equal(await download("Download receipt"), "sample");
  await close();
  await act("copy");
  const next = await $("#month").inputValue();
  assert.notEqual(next, initial);
  await act("receipts");
  assert.match(await $("#dialog").innerText(), /No actual/);
  await button("＋ Record actual expense");
  await fill("Description", "Keep");
  await fill("Actual amount ($)", "11");
  await button("Save record");
  await close();
  await $("#month").fill(initial);
  await act("copy");
  await act("receipts");
  assert.match(await $("#dialog").innerText(), /Keep/);
  await close();
  await act("reports");
  await button(initial);
  await close();
  assert.equal(await $("#month").inputValue(), initial);
  // Restore an old-format plan with its linked attachment and empty groups.
  const legacy = JSON.parse(json);
  const old = legacy.months[initial];
  old.categories = [
    {
      ...old.categories[0],
      name: "Household Supplies",
      group: "Other",
      amount: 111,
    },
    { ...old.categories[1], name: "Food", group: "Groceries", amount: 103 },
  ];
  old.receipts[0].category = old.categories[0].id;
  old.receipts[0].categoryName = old.categories[0].name;
  await act("backup");
  await restore(JSON.stringify(legacy));
  await click("#expand-all");
  assert.equal(await $(".group-panel p").count(), 4);
  assert.deepEqual(
    await $("#group-household-and-food .group-value b").allTextContents(),
    ["$2.14", "$1.08"],
  );
  assert.deepEqual(await readPlan(), old);
  await click('[aria-label="Actions for Household Supplies"]');
  await button("Move expense");
  await page.getByLabel("Move to").selectOption("Utilities");
  await button("Move expense");
  old.categories[0].group = "Utilities";
  assert.deepEqual(await readPlan(), old);
  assert.equal(await $("#category-biweekly").innerText(), "$0.52");
  // Fixed dates: 14-day periods from Dec 4, including one that crosses the year.
  const rows = (dates) =>
    dates.map(([name, amount, dueDay], i) => ({
      id: "due-" + i,
      name,
      amount,
      dueDay,
      group: "Utilities",
      icon: "",
    }));
  await act("backup");
  await restore(
    JSON.stringify({
      version: 1,
      months: {
        "2026-12": {
          salary: 200000,
          categories: rows([
            ["First", 10000, 4],
            ["Last", 2000, 17],
            ["After", 300, 18],
            ["New year", 40, 2],
            ["Unset", 5, undefined],
          ]),
          receipts: [],
        },
      },
    }),
  );
  await $("#month").fill("2026-12");
  await click(".tabs [data-mode=biweekly]");
  await click("#set-payday");
  await fill("Any payday", "2026-12-04");
  await button("Save settings");
  assert.ok(await $("#set-payday").isHidden());
  const names = () =>
    $("#categories tbody tr").evaluateAll((items) =>
      items.map((row) => [...row.cells].slice(0, 3).map((c) => c.querySelector("details") ? c.firstChild.textContent : c.textContent)),
    );
  // The starting period depends on today's date, so step to the one under test.
  const goTo = async (label) => {
    for (let i = 0; i < 4; i++) {
      const current = await $("#period-range").innerText();
      if (current === label) return;
      await click(
        Date.parse(current.split(" – ")[1]) < Date.parse(label.split(" – ")[1])
          ? "#period-next"
          : "#period-prev",
      );
    }
    assert.equal(await $("#period-range").innerText(), label);
  };
  await goTo("Dec 4 – Dec 17, 2026");
  assert.deepEqual(await names(), [
    ["First", "Dec 4", "$100.00"],
    ["Last", "Dec 17", "$20.00"],
  ]);
  for (const id of ["#expenses", "#overview-expenses", "#chart-total"])
    assert.equal(await $(id).innerText(), "$120.00");
  assert.equal(await $("#category-biweekly").innerText(), "$120.00");
  assert.equal(await $("#income").innerText(), "$1,000.00");
  assert.equal(await $("#remaining").innerText(), "$880.00");
  await act("reports");
  assert.match(await $("#dialog").innerText(), /Dec 4 – Dec 17, 2026/);
  assert.match(await download("Export CSV"), /"2026-12-17"/);
  await close();
  for (const width of [1189, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.body.scrollWidth), width);
    await page.screenshot({
      path: "private/biweekly-" + width + ".png",
      fullPage: true,
    });
  }
  await click("#set-due-dates");
  await page.getByLabel("Unset", { exact: true }).selectOption("10");
  await button("Save due dates");
  assert.ok(await $("#undated").isHidden());
  assert.equal(await $("#expenses").innerText(), "$120.05");
  await click("#period-next");
  assert.deepEqual(await names(), [["After", "Dec 18", "$3.00"]]);
  await click("#period-next");
  assert.equal(await $("#month").inputValue(), "2027-01");
  assert.deepEqual(await names(), [
    ["New year", "Jan 2", "$0.40"],
    ["First", "Jan 4", "$100.00"],
    ["Unset", "Jan 10", "$0.05"],
  ]);
  // With another payday the period crosses months; edits stay in the owning month.
  await $("#month").fill("2026-12");
  await act("settings");
  await fill("Any payday", "2026-12-25");
  await button("Save settings");
  await goTo("Dec 25 – Jan 7, 2027");
  assert.equal(await $("#month").inputValue(), "2026-12");
  await click('[aria-label="Actions for New year"]');
  await button("Edit expense");
  await fill("Monthly budget ($)", "7");
  await button("Save expense");
  // Editing a halved row starts from, and saves, the full monthly amount.
  await act("add");
  await fill("Category name", "Fuel");
  await page.getByLabel("Spending group").selectOption("Transportation");
  await fill("Monthly budget ($)", "300");
  await button("Save expense");
  assert.deepEqual((await names()).at(-1), ["Fuel", "Weekly", "$150.00"]);
  await click('[aria-label="Actions for Fuel"]');
  await button("Edit expense");
  assert.equal(
    await budgetField.inputValue(),
    "300.00",
  );
  await button("Save expense");
  assert.deepEqual((await names()).at(-1), ["Fuel", "Weekly", "$150.00"]);
  await act("backup");
  const spanning = JSON.parse(await download("Export full backup"));
  await close();
  assert.equal(spanning.payday, "2026-12-25");
  assert.deepEqual(
    ["2026-12", "2027-01"].map(
      (key) =>
        spanning.months[key].categories.find((c) => c.name === "New year")
          .amount,
    ),
    [40, 700],
  );
  await act("backup");
  await restore(JSON.stringify({
    version: 1, payday: "2026-12-01",
    months: { "2026-12": { salary: 100000, receipts: [], categories: rows([
      ["Internet", 3000, 1], ["Insurance", 12000, 15], ["Electricity", 18000, 14],
    ]) } },
  }));
  const verifyPeriod = async (completed, remaining) => {
    assert.equal(await $("#category-monthly").innerText(), "$330.00");
    assert.equal(await $("#expenses").innerText(), "$210.00");
    assert.equal(await $("#period-summary").innerText(),
      `Scheduled $210.00 · Completed $${completed}.00 · Spent $0.00 · Remaining due $${remaining}.00`);
    assert.equal(await $("#category-biweekly").innerText(), `$${remaining}.00`);
    await click("#period-next");
    assert.equal(await $("#category-biweekly").innerText(), "$120.00");
    await click("#period-prev");
  };
  await goTo("Dec 1 – Dec 14, 2026");
  const togglePayment = async name => {
    const check = page.getByRole("checkbox", { name: "Paid " + name, exact: true });
    await check.evaluate(el => el.scrollIntoView({ block: "center" }));
    const before = await check.boundingBox();
    await check.click();
    await page.waitForFunction(() => document.querySelector("#status").textContent.includes("Saved"));
    assert.ok(await check.evaluate(el => el === document.activeElement));
    assert.ok(Math.abs((await check.boundingBox()).y - before.y) <= 1);
  };
  await verifyPeriod(0, 210);
  await togglePayment("Internet");
  await verifyPeriod(30, 180);
  await togglePayment("Electricity");
  await verifyPeriod(210, 0);
  await click(".tabs [data-mode=monthly]");
  assert.equal(await $("#expenses").innerText(), "$330.00");
  await page.waitForFunction(() => document.querySelector("#status").textContent.includes("Saved"));
  await page.reload();
  await page.waitForSelector("#categories tr");
  await $("#month").fill("2026-12");
  await click(".tabs [data-mode=biweekly]");
  await goTo("Dec 1 – Dec 14, 2026");
  await verifyPeriod(210, 0);
  assert.equal(await $("tr.paid input:checked").count(), 2);
  await togglePayment("Electricity");
  await verifyPeriod(30, 180);
  await togglePayment("Internet");
  await verifyPeriod(0, 210);
  await act("add");
  await fill("Category name", "Fuel and Parking");
  await page.getByLabel("Spending group").selectOption("Transportation");
  await fill("Monthly budget ($)", "300");
  await button("Save expense");
  for (const [name, amount, balance] of [["Fuel", "40", 110], ["Parking", "10", 100]]) {
    await act("receipts");
    await button("＋ Record actual expense");
    await fill("Description", name);
    await page.getByLabel("Category", { exact: true }).selectOption({ label: "Fuel and Parking" });
    await fill("Actual amount ($)", amount);
    await button("Save record");
    await close();
    assert.equal(await $("#group-transportation .group-value b").last().innerText(), `$${balance}.00`);
    assert.equal(await $("#group-transportation tbody td:nth-child(3)").innerText(), `$${balance}.00`);
    assert.equal(await $("#category-biweekly").innerText(), `$${210 + balance}.00`);
  }
  // Spending above one category's limit must not shrink the tracker denominator.
  await act("backup");
  await restore(JSON.stringify({
    version: 1, payday: "2026-12-01",
    months: { "2026-12": { salary: 0,
      categories: rows([["Groceries", 18000], ["Supplies", 4000]])
        .map(c => ({ ...c, group: "Household and Food" })),
      receipts: [{ id: "purchase", category: "due-0", categoryName: "Groceries",
        name: "Shopping", store: "Aldi", date: "2026-12-05", amount: 10150 }],
    } },
  }));
  await goTo("Dec 1 – Dec 14, 2026");
  assert.equal(await sectionDue(), "$8.50");
  assert.equal(await $("#category-biweekly").innerText(), "$20.00");
  assert.equal(await trackerText(), "$101.50 / $110.00");
  assert.equal(await $(".store-total strong").textContent(), "92.27%");
  assert.equal(await $(".store-total progress").evaluate(bar => bar.max), 11000);
  const pub = await page.context().newPage();
  pub.setDefaultTimeout(5000);
  pub.on("pageerror", (e) => errors.push(e.message));
  await pub.goto(base + "/planner/");
  await pub.waitForSelector("#categories tr");
  assert.equal(await pub.innerText("#expenses"), "$0.00");
  assert.equal(await pub.innerText("#income"), "$0.00");
  await pub.evaluate(() => navigator.serviceWorker.ready);
  await pub.context().setOffline(true);
  await pub.reload();
  await pub.waitForSelector("#categories tr");
  assert.equal(await pub.innerText("#expenses"), "$0.00");
  const blocked = await browser.newPage();
  await blocked.addInitScript(() => {
    indexedDB.open = () => {
      throw Error("blocked");
    };
  });
  await blocked.goto(base);
  await blocked.waitForSelector("#categories tr");
  assert.match(await blocked.innerText("#status"), /Storage unavailable/);
  const profile = await fs.mkdtemp("private/browser-");
  let persistent;
  try {
    persistent = await chromium.launchPersistentContext(profile);
    let tab = await persistent.newPage();
    await tab.goto(base + "/planner/");
    await tab.waitForSelector("#categories tr");
    await tab.click("nav [data-action=settings]");
    await tab.fill("form input", "135.79");
    await tab.click("form button[type=submit]");
    await tab.waitForFunction(() =>
      document.querySelector("#status").textContent.includes("Saved"),
    );
    await tab.click("#expand-all");
    await tab.evaluate(() => navigator.serviceWorker.ready);
    await persistent.close();
    persistent = await chromium.launchPersistentContext(profile, {
      offline: true,
    });
    tab = await persistent.newPage();
    await tab.goto(base + "/planner/");
    await tab.waitForSelector("#categories tr", { timeout: 5000 });
    assert.equal(await tab.innerText("#income"), "$135.79");
    assert.equal(
      await tab.locator(".group-toggle[aria-expanded=true]").count(),
      5,
    );
    await tab.click("#collapse-all");
    assert.equal(
      await tab.locator(".group-toggle[aria-expanded=true]").count(),
      0,
    );
  } finally {
    await persistent?.close();
    await fs.rm(profile, { recursive: true, force: true });
  }
  assert.deepEqual(errors, []);
  console.log("Browser workflows passed");
} finally {
  server.close();
  await browser.close();
}
