import test from "node:test";
import assert from "node:assert/strict";
import * as c from "../core.js";

test("фото картки звіту зберігається окремо для доходів і витрат", () => {
  let d = { categories: [], entries: [] };
  d = c.applyOp(d, { kind: "setReportImage", card: "income", image: "uploads/report-income-1.jpg" });
  d = c.applyOp(d, { kind: "setReportImage", card: "expense", image: "uploads/report-expense-1.jpg" });
  assert.equal(d.reportImages.income, "uploads/report-income-1.jpg");
  assert.equal(d.reportImages.expense, "uploads/report-expense-1.jpg");
  d = c.applyOp(d, { kind: "setReportImage", card: "income", image: "uploads/report-income-2.jpg" });
  assert.equal(d.reportImages.income, "uploads/report-income-2.jpg");
  assert.equal(d.reportImages.expense, "uploads/report-expense-1.jpg");
});

test("невідома картка або порожнє фото відхиляються", () => {
  const d = { categories: [], entries: [] };
  assert.throws(() => c.applyOp(d, { kind: "setReportImage", card: "other", image: "x.jpg" }), /Невідома картка/);
  assert.throws(() => c.applyOp(d, { kind: "setReportImage", card: "income", image: "" }), /Вкажи фото/);
});

test("звіт в USD виділяє борги і відкладене окремо від решти витрат", () => {
  const categories = [
    { id: "groceries", name: "Продукти", order: 1, hidden: false },
    { id: c.DEBT_CATEGORY_ID, name: "Погашення боргів", order: 2, hidden: false },
    { id: c.SET_ASIDE_CATEGORY_ID, name: "Відклала", order: 3, hidden: false },
  ];
  const d = { categories, entries: [
    { id: "a", type: "purchase", amountGrosz: 4000, date: "2026-11-02", categoryId: "groceries" },
    { id: "b", type: "purchase", amountGrosz: 8000, date: "2026-11-03", categoryId: c.DEBT_CATEGORY_ID },
    { id: "e", type: "purchase", currency: "UAH", amountGrosz: 40000, date: "2026-11-04", categoryId: c.SET_ASIDE_CATEGORY_ID },
  ] };
  const s = c.summarizeMonthUsd(d.entries, "2026-11", { usdUah: 40, usdPln: 4 });
  assert.equal(s.purchases, 1000 + 2000 + 1000);
  assert.equal(s.debt, 2000);
  assert.equal(s.saved, 1000);
  assert.equal(s.original.PLN.debt, 8000);
  assert.equal(s.original.UAH.saved, 40000);
});
