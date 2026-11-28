import test from "node:test";
import assert from "node:assert/strict";
import * as c from "../core.js";

const MONTH = "2026-11";

test("вбудована категорія «Погашення боргів» з'являється в наявних даних", () => {
  const d = c.ensureBuiltinCategories({ categories: [{ id: "groceries", name: "Продукти", order: 1, hidden: false }], entries: [] });
  const debt = d.categories.find((x) => x.id === c.DEBT_CATEGORY_ID);
  assert.equal(debt.name, "Погашення боргів");
  assert.ok(debt.order > 1);
  assert.equal(c.ensureBuiltinCategories(d).categories.filter((x) => x.id === c.DEBT_CATEGORY_ID).length, 1);
});

test("погашення боргів окремим підсумком, не входить до «на життя»", () => {
  let d = c.ensureBuiltinCategories({ categories: [{ id: "groceries", name: "Продукти", order: 1, hidden: false }], entries: [] });
  d = c.applyOp(d, { kind: "addEntry", entry: { id: "d1", type: "purchase", amountGrosz: 30000, date: "2026-11-05", categoryId: c.DEBT_CATEGORY_ID, note: "" } });
  d = c.applyOp(d, { kind: "addEntry", entry: { id: "p1", type: "purchase", amountGrosz: 2000, date: "2026-11-05", categoryId: "groceries", note: "" } });
  const s = c.summarizeMonth(d.entries, MONTH);
  assert.equal(s.debt, 30000);
  assert.equal(s.living, 2000);
  assert.equal(s.purchases, 32000);
});
