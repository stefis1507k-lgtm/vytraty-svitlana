import test from "node:test";
import assert from "node:assert/strict";
import * as c from "../core.js";

const MONTH = "2026-11";
const groceries = { id: "groceries", name: "Продукти", order: 1, hidden: false };
const base = () => ({ categories: [groceries], entries: [] });

test("гривні форматуються з позначкою грн, злоті лишаються як були", () => {
  assert.equal(c.formatMoney(123456, "UAH"), "+1 234,56 грн");
  assert.equal(c.formatMoney(5000, "UAH", { sign: false }), "50,00 грн");
  assert.equal(c.formatPln(5000, { sign: false }), "50,00 zł");
  assert.equal(c.formatMoney(12345, "USD", { sign: false }), "123,45 USD");
});

test("запис без поля currency вважається злотими, баланс гривень його не чіпає", () => {
  const entries = [{ id: "old", type: "income", amountGrosz: 10000, date: "2026-11-02", categoryId: null }];
  assert.equal(c.calculateBalance(entries, 0, "PLN"), 10000);
  assert.equal(c.calculateBalance(entries, 0, "UAH"), 0);
  assert.equal(c.summarizeMonth(entries, MONTH).income, 10000);
  assert.equal(c.summarizeMonth(entries, MONTH, "UAH").income, 0);
});

test("покупка в гривнях йде у свою валюту і не змішується зі злотими", () => {
  let d = base();
  d = c.applyOp(d, { kind: "addEntry", entry: { id: "u1", type: "purchase", currency: "UAH", amountGrosz: 50000, date: "2026-11-05", categoryId: "groceries", note: "" } });
  d = c.applyOp(d, { kind: "addEntry", entry: { id: "p1", type: "purchase", amountGrosz: 2000, date: "2026-11-05", categoryId: "groceries", note: "" } });
  assert.equal(d.entries[0].currency, "UAH");
  assert.equal(d.entries[1].currency, "PLN");
  assert.equal(c.summarizeMonth(d.entries, MONTH).purchases, 2000);
  assert.equal(c.summarizeMonth(d.entries, MONTH, "UAH").purchases, 50000);
  assert.equal(c.calculateBalance(d.entries, 0, "UAH"), -50000);
  assert.equal(c.calculateBalance(d.entries, 0, "PLN"), -2000);
});

test("редагування гривневого запису не переводить його у злоті", () => {
  let d = base();
  d = c.applyOp(d, { kind: "addEntry", entry: { id: "u1", type: "purchase", currency: "UAH", amountGrosz: 50000, date: "2026-11-05", categoryId: "groceries", note: "" } });
  d = c.applyOp(d, { kind: "updateEntry", entry: { id: "u1", type: "purchase", amountGrosz: 1000, date: "2026-11-05", categoryId: "groceries", note: "" } });
  assert.equal(d.entries[0].currency, "UAH");
  assert.equal(d.entries[0].amountGrosz, 1000);
});

test("невідома валюта відхиляється", () => {
  assert.throws(() => c.applyOp(base(), { kind: "addEntry", entry: { id: "x", type: "purchase", currency: "EUR", amountGrosz: 100, date: "2026-11-05", categoryId: "groceries" } }), /Невідома валюта/);
});

test("залишок на початок у гривнях зберігається окремо від злотих", () => {
  let d = base();
  d = c.applyOp(d, { kind: "setOpening", grosz: 100000, currency: "UAH" });
  assert.equal(d.openingUah, 100000);
  assert.equal(d.openingGrosz, undefined);
  d = c.applyOp(d, { kind: "setOpening", grosz: 5000 });
  assert.equal(d.openingGrosz, 5000);
  assert.equal(d.openingUah, 100000);
});

test("курс на місяць зберігається, а некоректний відхиляється", () => {
  let d = base();
  d = c.applyOp(d, { kind: "setRates", month: MONTH, usdUah: 45.5293, usdPln: 3.9251 });
  assert.equal(d.rates[MONTH].usdUah, 45.5293);
  assert.equal(d.rates[MONTH].usdPln, 3.9251);
  assert.throws(() => c.applyOp(d, { kind: "setRates", month: "2026-1", usdUah: 45, usdPln: 4 }));
  assert.throws(() => c.applyOp(d, { kind: "setRates", month: MONTH, usdUah: 0, usdPln: 4 }));
  assert.throws(() => c.applyOp(d, { kind: "setRates", month: MONTH, usdUah: 45, usdPln: NaN }));
});

test("введений курс: кома або крапка, до чотирьох знаків, більше 0", () => {
  assert.equal(c.parseRate("45,5293"), 45.5293);
  assert.equal(c.parseRate(" 3.9 "), 3.9);
  assert.throws(() => c.parseRate("0"));
  assert.throws(() => c.parseRate("abc"));
  assert.throws(() => c.parseRate("45.12345"));
});

test("курс на місяць: спершу дані трекера, потім вбудована таблиця, інакше null", () => {
  const fallback = { [MONTH]: { usdUah: 45, usdPln: 4 } };
  assert.deepEqual(c.ratesFor({ rates: { [MONTH]: { usdUah: 46, usdPln: 4.1 } } }, MONTH, fallback), { usdUah: 46, usdPln: 4.1 });
  assert.deepEqual(c.ratesFor({}, MONTH, fallback), { usdUah: 45, usdPln: 4 });
  assert.equal(c.ratesFor({}, "2026-09", fallback), null);
});

test("звіт у доларах: злоті й гривні переводяться курсом місяця", () => {
  const rates = { usdUah: 40, usdPln: 4 };
  let d = base();
  d = c.applyOp(d, { kind: "addEntry", entry: { id: "i1", type: "income", amountGrosz: 40000, date: "2026-11-02", categoryId: null, note: "" } });
  d = c.applyOp(d, { kind: "addEntry", entry: { id: "u1", type: "purchase", currency: "UAH", amountGrosz: 80000, date: "2026-11-05", categoryId: "groceries", note: "" } });
  d = c.applyOp(d, { kind: "addEntry", entry: { id: "p1", type: "purchase", amountGrosz: 4000, date: "2026-11-06", categoryId: "groceries", note: "" } });
  const s = c.summarizeMonthUsd(d.entries, MONTH, rates);
  assert.equal(s.income, 10000);
  assert.equal(s.purchases, 3000);
  assert.equal(s.byCategory.groceries, 3000);
  assert.deepEqual(s.missing, []);
  assert.equal(s.original.PLN.income, 40000);
  assert.equal(s.original.PLN.purchases, 4000);
  assert.equal(s.original.UAH.purchases, 80000);
});

test("без курсу суми в USD не рахуються, але оригінали видно і валюта позначена як missing", () => {
  let d = base();
  d = c.applyOp(d, { kind: "addEntry", entry: { id: "u1", type: "purchase", currency: "UAH", amountGrosz: 80000, date: "2026-11-05", categoryId: "groceries", note: "" } });
  d = c.applyOp(d, { kind: "addEntry", entry: { id: "p1", type: "purchase", amountGrosz: 4000, date: "2026-11-06", categoryId: "groceries", note: "" } });
  const s = c.summarizeMonthUsd(d.entries, MONTH, { usdPln: 4 });
  assert.deepEqual(s.missing, ["UAH"]);
  assert.equal(s.purchases, 1000);
  assert.equal(s.original.UAH.purchases, 80000);
});

test("курс округлюється до центів", () => {
  assert.equal(c.usdOf(10000, "PLN", { usdPln: 3 }), 3333);
  assert.equal(c.usdOf(10000, "UAH", {}), null);
});
