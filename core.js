// Логіка трекера: гроші, підсумки, шифрування, зберігання у GitHub.
// Працює і в браузері, і в Node (для тестів).

export const REPO = { owner: "stefis1507k-lgtm", name: "vytraty-svitlana", branch: "main", dataPath: "data/ledger.json" };

// ---------- Гроші (цілі гроші, без float) ----------
export function toGrosz(value) {
  const s = String(value).trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error("Некоректна сума");
  const [whole, fraction = ""] = s.split(".");
  const g = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (g <= 0) throw new Error("Сума має бути більшою за 0");
  return g;
}

// Валюти застосунку. Суми зберігаються цілими числами в мінімальних одиницях (гроші, копійки, центи).
// Поле amountGrosz у записі — це сума в мінімальних одиницях валюти запису.
export const CURRENCIES = { PLN: { symbol: "zł" }, UAH: { symbol: "грн" }, USD: { symbol: "USD" } };
// Запис без поля currency — це злоті: старі записи не змінюються.
export const currencyOf = (e) => (e.currency === "UAH" ? "UAH" : "PLN");

export function formatMoney(grosz, currency = "PLN", { sign = true } = {}) {
  const s = !sign ? "" : grosz > 0 ? "+" : grosz < 0 ? "−" : "";
  const abs = Math.abs(grosz);
  const zl = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${s}${zl},${String(abs % 100).padStart(2, "0")} ${CURRENCIES[currency].symbol}`;
}

export function formatPln(grosz, opts) {
  return formatMoney(grosz, "PLN", opts);
}

// Залишок на початок задається окремо (поля openingGrosz і openingUah у даних) і не рахується ні як дохід, ні як витрата.
export function calculateBalance(entries, openingGrosz = 0, currency = "PLN") {
  return openingGrosz + entries.filter((e) => currencyOf(e) === currency).reduce((t, e) => t + (e.type === "income" ? e.amountGrosz : -e.amountGrosz), 0);
}

// Категорія, витрати на яку — «на бізнес». Решта витрат — «на життя».
export const BUSINESS_CATEGORY_ID = "business-investments";

// Вбудована категорія «Відклала»: витрати, які відкладаються. Додається, якщо її ще немає.
export const SET_ASIDE_CATEGORY_ID = "set-aside";
// Вбудована категорія «Погашення боргів»: віддача боргів. Окремий підсумок, не входить до «на життя».
export const DEBT_CATEGORY_ID = "debt-repayment";
const BUILTIN_CATEGORIES = [
  { id: SET_ASIDE_CATEGORY_ID, name: "Відклала" },
  { id: DEBT_CATEGORY_ID, name: "Погашення боргів", image: "photos/debt.jpg" },
];
export function ensureBuiltinCategories(data) {
  for (const b of BUILTIN_CATEGORIES) {
    const existing = data.categories.find((c) => c.id === b.id);
    // Якщо фото ще не задано (наприклад, категорію створено раніше), додаємо стандартне. Власне фото не чіпаємо.
    if (existing) { if (!existing.image && b.image) existing.image = b.image; continue; }
    const order = Math.max(0, ...data.categories.map((c) => c.order)) + 1;
    data.categories.push({ id: b.id, name: b.name, image: "", order, hidden: false, createdAt: new Date().toISOString() });
  }
  return data;
}

export function entriesOfMonth(entries, month) {
  return entries.filter((e) => e.date.startsWith(month));
}

// Підсумки місяця в одній валюті (за замовчуванням злоті).
export function summarizeMonth(entries, month, currency = "PLN") {
  const byCategory = {}, incomeByCategory = {};
  let purchases = 0, income = 0, business = 0, living = 0, saved = 0, debt = 0;
  for (const e of entriesOfMonth(entries, month).filter((x) => currencyOf(x) === currency)) {
    if (e.type === "income") {
      income += e.amountGrosz;
      if (e.categoryId) incomeByCategory[e.categoryId] = (incomeByCategory[e.categoryId] ?? 0) + e.amountGrosz;
    } else {
      purchases += e.amountGrosz;
      byCategory[e.categoryId] = (byCategory[e.categoryId] ?? 0) + e.amountGrosz;
      if (e.categoryId === BUSINESS_CATEGORY_ID) business += e.amountGrosz;
      else if (e.categoryId === SET_ASIDE_CATEGORY_ID) saved += e.amountGrosz;
      else if (e.categoryId === DEBT_CATEGORY_ID) debt += e.amountGrosz;
      else living += e.amountGrosz;
    }
  }
  return { byCategory, incomeByCategory, purchases, income, business, living, saved, debt };
}

// ---------- Курси і звіт у доларах ----------
// Курс на місяць: usdUah — гривень за 1 USD (НБУ), usdPln — злотих за 1 USD (НБП), на перше число місяця.
// Один курс на весь місяць. Старі звіти не змінюються, коли курс рухається далі.
export const RATE_KEY = { UAH: "usdUah", PLN: "usdPln" };

export function parseRate(value) {
  const s = String(value).trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,4})?$/.test(s)) throw new Error("Некоректний курс");
  const n = Number(s);
  if (!(n > 0)) throw new Error("Курс має бути більшим за 0");
  return n;
}

// Курс на місяць: спершу з даних трекера, інакше з вбудованої таблиці офіційних курсів (fallback).
export function ratesFor(data, month, fallback = {}) {
  return data.rates?.[month] ?? fallback[month] ?? null;
}

// Сума запису в USD (цілі центи). null — для цієї валюти немає курсу.
export function usdOf(grosz, currency, rates) {
  const r = rates?.[RATE_KEY[currency]];
  return r ? Math.round(grosz / r) : null;
}

// Звіт місяця в доларах. Записи без курсу не входять у суми в USD, їхні валюти йдуть у missing.
export function summarizeMonthUsd(entries, month, rates) {
  const res = { income: 0, purchases: 0, debt: 0, saved: 0, incomeByCategory: {}, byCategory: {}, missing: [], original: { PLN: { income: 0, purchases: 0, debt: 0, saved: 0 }, UAH: { income: 0, purchases: 0, debt: 0, saved: 0 } } };
  for (const e of entriesOfMonth(entries, month)) {
    const cur = currencyOf(e), kind = e.type === "income" ? "income" : "purchases";
    res.original[cur][kind] += e.amountGrosz;
    if (kind === "purchases" && e.categoryId === DEBT_CATEGORY_ID) res.original[cur].debt += e.amountGrosz;
    if (kind === "purchases" && e.categoryId === SET_ASIDE_CATEGORY_ID) res.original[cur].saved += e.amountGrosz;
    const usd = usdOf(e.amountGrosz, cur, rates);
    if (usd === null) { if (!res.missing.includes(cur)) res.missing.push(cur); continue; }
    res[kind] += usd;
    if (kind === "purchases" && e.categoryId === DEBT_CATEGORY_ID) res.debt += usd;
    if (kind === "purchases" && e.categoryId === SET_ASIDE_CATEGORY_ID) res.saved += usd;
    const bucket = kind === "income" ? res.incomeByCategory : res.byCategory;
    if (e.categoryId) bucket[e.categoryId] = (bucket[e.categoryId] ?? 0) + usd;
  }
  return res;
}

// Видимі на головному екрані: не приховані + приховані, що мають закупи в цьому місяці.
export function categoriesForMonth(categories, byCategory) {
  return categories
    .filter((c) => !c.hidden || byCategory[c.id])
    .sort((a, b) => a.order - b.order);
}

export function shiftMonth(month, delta) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const MONTHS = ["Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень", "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень"];
export function monthLabel(month) {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

// ---------- Операції з даними (чисті функції) ----------
export function validateEntry(input, categories) {
  if (input.type !== "income" && input.type !== "purchase") throw new Error("Невідомий тип запису");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error("Вкажи дату");
  if (!Number.isInteger(input.amountGrosz) || input.amountGrosz <= 0) throw new Error("Сума має бути більшою за 0");
  if (input.currency !== undefined && input.currency !== "PLN" && input.currency !== "UAH") throw new Error("Невідома валюта");
  const known = categories.some((c) => c.id === input.categoryId);
  if (input.type === "purchase" && !known) throw new Error("Обери категорію");
  if (input.type === "income" && input.categoryId && !known) throw new Error("Невідоме джерело доходу");
}

export function applyOp(data, op) {
  const d = ensureBuiltinCategories(structuredClone(data));
  const now = new Date().toISOString();
  switch (op.kind) {
    case "addEntry": {
      validateEntry(op.entry, d.categories);
      d.entries.push({ ...op.entry, currency: currencyOf(op.entry), categoryId: op.entry.categoryId ?? null, createdAt: now, updatedAt: now });
      break;
    }
    case "updateEntry": {
      const i = d.entries.findIndex((e) => e.id === op.entry.id);
      if (i < 0) throw new Error("Запис уже видалено");
      validateEntry(op.entry, d.categories);
      d.entries[i] = { ...d.entries[i], ...op.entry, currency: currencyOf(op.entry.currency ? op.entry : d.entries[i]), categoryId: op.entry.categoryId ?? null, updatedAt: now };
      break;
    }
    case "deleteEntry":
      d.entries = d.entries.filter((e) => e.id !== op.id);
      break;
    case "setOpening": {
      if (!Number.isInteger(op.grosz)) throw new Error("Некоректна сума залишку");
      if (op.currency === "UAH") d.openingUah = op.grosz;
      else d.openingGrosz = op.grosz;
      break;
    }
    case "setRates": {
      if (!/^\d{4}-\d{2}$/.test(op.month ?? "")) throw new Error("Некоректний місяць");
      const ok = (x) => typeof x === "number" && Number.isFinite(x) && x > 0;
      if (!ok(op.usdUah) || !ok(op.usdPln)) throw new Error("Курс має бути більшим за 0");
      d.rates = { ...(d.rates ?? {}), [op.month]: { usdUah: op.usdUah, usdPln: op.usdPln, updatedAt: now } };
      break;
    }
    case "setReportImage": {
      if (!["income", "expense", "debt", "saved"].includes(op.card)) throw new Error("Невідома картка звіту");
      if (typeof op.image !== "string" || !op.image) throw new Error("Вкажи фото");
      d.reportImages = { ...(d.reportImages ?? {}), [op.card]: op.image };
      break;
    }
    case "saveCategory": {
      const name = String(op.category.name ?? "").trim();
      if (!name) throw new Error("Вкажи назву категорії");
      const i = d.categories.findIndex((c) => c.id === op.category.id);
      if (i < 0) d.categories.push({ image: "", hidden: false, order: Math.max(0, ...d.categories.map((c) => c.order)) + 1, createdAt: now, ...op.category, name });
      else d.categories[i] = { ...d.categories[i], ...op.category, name };
      break;
    }
    case "moveCategory": {
      const list = d.categories.slice().sort((a, b) => a.order - b.order);
      const i = list.findIndex((c) => c.id === op.id), j = i + op.delta;
      if (i < 0 || j < 0 || j >= list.length) break;
      [list[i], list[j]] = [list[j], list[i]];
      list.forEach((c, k) => (c.order = k + 1));
      d.categories = list;
      break;
    }
    default:
      throw new Error("Невідома дія");
  }
  return d;
}

export function newId() {
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

// ---------- Шифрування (AES-GCM, ключ живе лише в посиланні після #) ----------
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64 = {
  from: (bytes) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); },
  to: (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0)),
};
const b64url = {
  from: (bytes) => b64.from(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  to: (s) => b64.to(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)),
};

export function generateKeyString() {
  return b64url.from(crypto.getRandomValues(new Uint8Array(32)));
}

async function importKey(keyString) {
  const raw = b64url.to(keyString);
  if (raw.length !== 32) throw new Error("Неправильний ключ у посиланні");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptData(data, keyString) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await importKey(keyString), enc.encode(JSON.stringify(data))));
  return JSON.stringify({ v: 1, iv: b64.from(iv), ct: b64.from(ct) });
}

export async function decryptData(fileText, keyString) {
  const f = JSON.parse(fileText);
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64.to(f.iv) }, await importKey(keyString), b64.to(f.ct));
    return JSON.parse(dec.decode(pt));
  } catch {
    throw new Error("Ключ у посиланні не підходить");
  }
}

// UTF-8 текст <-> base64 для GitHub Contents API
export const utf8b64 = {
  from: (text) => b64.from(enc.encode(text)),
  to: (s) => dec.decode(b64.to(s.replace(/\s/g, ""))),
};

// ---------- GitHub ----------
const API = `https://api.github.com/repos/${REPO.owner}/${REPO.name}/contents/`;

function ghHeaders(token) {
  const h = { Accept: "application/vnd.github+json" };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

export async function loadRemote(keyString, token, fetchImpl = fetch) {
  const r = await fetchImpl(`${API}${REPO.dataPath}?ref=${REPO.branch}&t=${Date.now()}`, { headers: ghHeaders(token), cache: "no-store" });
  if (!r.ok) throw new Error(r.status === 403 ? "GitHub тимчасово обмежив запити. Спробуй за кілька хвилин" : `Не вдалося завантажити дані (${r.status})`);
  const j = await r.json();
  return { data: await decryptData(utf8b64.to(j.content), keyString), sha: j.sha };
}

async function putFile(path, base64Content, message, token, sha, fetchImpl) {
  const body = { message, content: base64Content, branch: REPO.branch };
  if (sha) body.sha = sha;
  return fetchImpl(API + path, { method: "PUT", headers: { ...ghHeaders(token), "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

// Застосовує операцію до найсвіжіших даних і зберігає. При конфлікті версій — перечитує й повторює.
export async function commitOp(op, keyString, token, fetchImpl = fetch) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, sha } = await loadRemote(keyString, token, fetchImpl);
    const next = applyOp(data, op);
    const r = await putFile(REPO.dataPath, utf8b64.from(await encryptData(next, keyString)), "Оновлення записів", token, sha, fetchImpl);
    if (r.ok) return { data: next, sha: (await r.json()).content.sha };
    if (r.status === 409 || r.status === 422) continue;
    if (r.status === 401 || r.status === 403 || r.status === 404) throw new Error("Немає дозволу на зміну. Перевір ключ керування");
    throw new Error(`Не збережено (${r.status})`);
  }
  throw new Error("Не збережено: дані змінилися. Спробуй ще раз");
}

// Перший запуск: створює зашифрований файл із записами. Якщо файл уже є — нічого не перезаписує.
export async function createLedger(data, keyString, token, fetchImpl = fetch) {
  const existing = await fetchImpl(`${API}${REPO.dataPath}?ref=${REPO.branch}`, { headers: ghHeaders(token), cache: "no-store" });
  if (existing.ok) throw new Error("Записи вже створено. Скористайся посиланням для входу");
  const r = await putFile(REPO.dataPath, utf8b64.from(await encryptData(data, keyString)), "Створення записів", token, null, fetchImpl);
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "Немає дозволу на зміну. Перевір ключ керування" : `Не створено (${r.status})`);
}

export async function uploadPhoto(path, base64Jpeg, token, fetchImpl = fetch) {
  const r = await putFile(path, base64Jpeg, "Фото категорії", token, null, fetchImpl);
  if (!r.ok) throw new Error(`Фото не завантажено (${r.status})`);
}

export async function checkToken(token, fetchImpl = fetch) {
  const r = await fetchImpl(`https://api.github.com/repos/${REPO.owner}/${REPO.name}`, { headers: ghHeaders(token) });
  if (!r.ok) return false;
  const j = await r.json();
  return Boolean(j.permissions?.push);
}

export function imageUrl(image) {
  if (!image) return "";
  if (/^https?:/.test(image)) return image;
  if (image.startsWith("photos/")) return image; // фото, що входять до сайту
  return `https://raw.githubusercontent.com/${REPO.owner}/${REPO.name}/${REPO.branch}/${image}`;
}
