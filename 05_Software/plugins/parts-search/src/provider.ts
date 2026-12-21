import type {
  PartsCredential,
  PartsLifecycleStatus,
  PartsSupplierId,
  PartsSupplierStatus,
} from "@vera/shared";
import type { PartsHttpOptions } from "./http.js";

export interface PriceBreak {
  quantity: number;
  unitPrice: number | null;
  text: string | null;
}
export interface OfferPricing {
  quantity: number;
  orderQuantity: number;
  unitPrice: number | null;
  extendedPrice: number | null;
  stockCovers: boolean | null;
  note: string | null;
}
export interface PartsOffer {
  supplier: PartsSupplierId;
  sku: string;
  packaging: string | null;
  stock: number | null;
  moq: number | null;
  multiple: number | null;
  leadTime: string | null;
  currency: string | null;
  region: string | null;
  productUrl: string | null;
  priceBreaks: PriceBreak[];
  retrievedAt: string;
  pricing?: OfferPricing;
}
export interface PartsItem {
  manufacturer: string | null;
  mpn: string;
  package: string | null;
  description: string | null;
  lifecycle: string | null;
  datasheetUrl: string | null;
  parameters: { name: string; value: string }[];
  offer: Omit<PartsOffer, "supplier" | "retrievedAt" | "pricing">;
}
export interface PartsDevice {
  manufacturer: string | null;
  mpn: string;
  package: string | null;
  description: string | null;
  lifecycle: string | null;
  lifecycleStatus: PartsLifecycleStatus;
  datasheetUrl: string | null;
  parameters: { supplier: PartsSupplierId; name: string; value: string }[];
  offers: PartsOffer[];
}
export interface PartsAlternate {
  supplier: PartsSupplierId;
  of: string;
  type: string | null;
  manufacturer: string | null;
  mpn: string;
  sku: string | null;
  description: string | null;
  stock: number | null;
  productUrl: string | null;
}
export interface SupplierRequest {
  by: "keyword" | "mpn";
  text: string;
  limit: number;
  country: string;
  language: string;
  currency: string;
  farnellStore: string;
  inStock?: boolean;
  manufacturer?: string;
  alternates?: boolean;
}
export interface SupplierAnswer {
  items: PartsItem[];
  partial: boolean;
  errors: string[];
  note?: string;
  alternates?: PartsAlternate[];
}
export interface AccessToken {
  value: string;
  expiresIn: number;
}
export interface SupplierAdapter {
  token?(credential: PartsCredential, signal: AbortSignal, http: PartsHttpOptions): Promise<AccessToken>;
  search(
    request: SupplierRequest,
    auth: { credential: PartsCredential; token?: string },
    signal: AbortSignal,
    http: PartsHttpOptions,
  ): Promise<SupplierAnswer>;
  notice?: string;
}
export interface SupplierReport {
  supplier: PartsSupplierId;
  status: PartsSupplierStatus;
  retrievedAt?: string;
  items: number;
  message?: string;
  notice?: string;
}
export interface PartsSearchResult {
  kind: "parts-search-result";
  search: {
    by: "keyword" | "mpn";
    text: string;
    limit: number;
    quantity?: number;
    inStock?: boolean;
    manufacturer?: string;
  };
  retrievedAt: string;
  suppliers: SupplierReport[];
  devices: PartsDevice[];
  alternates?: PartsAlternate[];
  truncated: boolean;
  notes: string[];
}
export const partsResultNotes = [
  "Offers are each supplier's declared values at its retrievedAt time and are not live stock afterwards; taxes, shipping, duties and future availability are not included.",
  "Supplier parameters are unconfirmed until checked in the manufacturer's datasheet (page or table and conditions).",
  "Nothing is ordered and nothing is stored; search again for current values.",
];

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this removes.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
export function text(value: unknown, max = 300): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const cleaned = String(value).replace(CONTROL, " ").replace(/\s+/g, " ").trim();
  return cleaned ? cleaned.slice(0, max) : null;
}
export function count(value: unknown): number | null {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : null;
  if (typeof value === "string" && /^\s*\d{1,15}\s*$/.test(value)) return Number(value.trim());
  return null;
}
export function link(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim() || value.length > 2048) return null;
  try {
    const url = new URL(value.trim().startsWith("//") ? `https:${value.trim()}` : value.trim());
    if (!["https:", "http:"].includes(url.protocol)) return null;
    return url.href;
  } catch {
    return null;
  }
}
export function currency(value: unknown): string | null {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value.trim()) ? value.trim() : null;
}
const POINT_CURRENCIES = new Set([
  "USD",
  "GBP",
  "CAD",
  "AUD",
  "NZD",
  "SGD",
  "HKD",
  "JPY",
  "CNY",
  "INR",
  "MXN",
]);
export function price(value: unknown, currencyHint?: string | null): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== "string") return null;
  const digits = value.replace(/[^\d.,]/g, "");
  if (!/\d/.test(digits) || /[^\d.,]/.test(digits)) return null;
  const commas = (digits.match(/,/g) ?? []).length;
  const points = (digits.match(/\./g) ?? []).length;
  let normal: string;
  if (commas && points) {
    const decimal = digits.lastIndexOf(",") > digits.lastIndexOf(".") ? "," : ".";
    const other = decimal === "," ? "." : ",";
    if ((decimal === "," ? commas : points) !== 1) return null;
    normal = digits.split(other).join("").replace(",", ".");
  } else if (commas + points > 1) return null;
  else if (
    commas === 1 &&
    /^[1-9]\d{0,2},\d{3}$/.test(digits) &&
    (/[$£]/.test(value) || POINT_CURRENCIES.has(currencyHint ?? ""))
  )
    normal = digits.replace(",", "");
  else normal = digits.replace(",", ".");
  const number = Number(normal);
  return /^\d+(\.\d+)?$/.test(normal) && Number.isFinite(number) ? number : null;
}
export function priceBreak(
  quantity: unknown,
  unit: unknown,
  shown?: unknown,
  currencyHint?: string | null,
): PriceBreak | null {
  const amount =
    count(quantity) ?? (typeof quantity === "string" ? count(quantity.replace(/[.,\s]/g, "")) : null);
  if (amount === null || amount < 1) return null;
  return { quantity: amount, unitPrice: price(unit, currencyHint), text: text(shown ?? unit, 40) };
}
export function parameters(entries: Iterable<[unknown, unknown]>): { name: string; value: string }[] {
  const list: { name: string; value: string }[] = [];
  for (const [name, value] of entries) {
    const n = text(name, 80),
      v = text(value, 120);
    if (n && v && list.length < 30) list.push({ name: n, value: v });
  }
  return list;
}

const LIFECYCLE_RULES: [PartsLifecycleStatus, RegExp][] = [
  ["obsolete", /obsolete|no longer manufactured|cannot be ordered|not in offer|discontinued(?! at)/],
  [
    "eol",
    /end of life|\beol\b|last time buy|\bltb\b|last buy|phas(e|ing) out|while stocks? last|discontinued at/,
  ],
  ["nrnd", /not recommended|\bnrnd\b|not for new design/],
  ["active", /\bactive\b|new product|\bnew\b|in production|\bproduction\b|\bstocked\b|preliminary/],
];
const LIFECYCLE_TIER: Record<PartsLifecycleStatus, number> = {
  active: 0,
  unknown: 1,
  nrnd: 2,
  eol: 3,
  obsolete: 4,
};
const plain = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
export function lifecycleStatus(value: string | null): PartsLifecycleStatus {
  if (!value) return "unknown";
  const words = plain(value).replace(/_/g, " ");
  for (const [status, rule] of LIFECYCLE_RULES) if (rule.test(words)) return status;
  return "unknown";
}
export function worstLifecycle(statuses: PartsLifecycleStatus[]): PartsLifecycleStatus {
  return statuses.reduce<PartsLifecycleStatus>(
    (worst, status) => (LIFECYCLE_TIER[status] > LIFECYCLE_TIER[worst] ? status : worst),
    statuses.length ? "active" : "unknown",
  );
}

const CORPORATE = new Set([
  "inc",
  "incorporated",
  "corp",
  "corporation",
  "co",
  "company",
  "ltd",
  "limited",
  "llc",
  "gmbh",
  "ag",
  "sa",
  "plc",
  "the",
  "kg",
  "bv",
  "nv",
  "srl",
  "spa",
  "oy",
  "ab",
  "as",
]);
const MANUFACTURER_ALIASES: Record<string, string> = {
  ti: "texas",
  texasinstruments: "texas",
  st: "stmicroelectronics",
  stmicro: "stmicroelectronics",
  on: "onsemi",
  onsemiconductor: "onsemi",
  adi: "analog",
  analogdevices: "analog",
  maxim: "analog",
  maximintegrated: "analog",
  lineartechnology: "analog",
  nxpsemiconductors: "nxp",
  freescale: "nxp",
  freescalesemiconductor: "nxp",
  we: "wurth",
  wurthelektronik: "wurth",
  internationalrectifier: "infineon",
  ir: "infineon",
  cypress: "infineon",
  cypresssemiconductor: "infineon",
  atmel: "microchip",
  microsemi: "microchip",
  intersil: "renesas",
  idt: "renesas",
  integrateddevicetechnology: "renesas",
};
export function manufacturerKey(name: string | null): string {
  if (!name) return "";
  const words = (plain(name.replace(/&/g, " and ")).match(/[a-z0-9]+/g) ?? []).filter(
    (word) => !CORPORATE.has(word),
  );
  const [first] = words;
  if (first === undefined) return "";
  return MANUFACTURER_ALIASES[words.join("")] ?? MANUFACTURER_ALIASES[first] ?? first;
}

export function groupDevices(
  found: { supplier: PartsSupplierId; retrievedAt: string; items: PartsItem[] }[],
) {
  const devices: PartsDevice[] = [];
  const index = new Map<string, PartsDevice>();
  const lifecycles = new Map<PartsDevice, string[]>();
  const turns: { supplier: PartsSupplierId; retrievedAt: string; item: PartsItem }[] = [];
  for (let position = 0; found.some(({ items }) => position < items.length); position++)
    for (const { supplier, retrievedAt, items } of found) {
      const item = items[position];
      if (item) turns.push({ supplier, retrievedAt, item });
    }
  for (const { supplier, retrievedAt, item } of turns) {
    const key = `${item.mpn.trim().toLowerCase()}\u0000${manufacturerKey(item.manufacturer)}`;
    let device = index.get(key);
    if (!device) {
      device = {
        manufacturer: item.manufacturer,
        mpn: item.mpn,
        package: item.package,
        description: item.description,
        lifecycle: null,
        lifecycleStatus: "unknown",
        datasheetUrl: item.datasheetUrl,
        parameters: [],
        offers: [],
      };
      index.set(key, device);
      devices.push(device);
      lifecycles.set(device, []);
    }
    device.manufacturer ??= item.manufacturer;
    device.package ??= item.package;
    device.description ??= item.description;
    device.datasheetUrl ??= item.datasheetUrl;
    const texts = lifecycles.get(device) ?? [];
    if (item.lifecycle && !texts.includes(item.lifecycle)) texts.push(item.lifecycle);
    for (const parameter of item.parameters)
      if (device.parameters.length < 30) device.parameters.push({ supplier, ...parameter });
    device.offers.push({
      supplier,
      ...item.offer,
      priceBreaks: item.offer.priceBreaks.slice(0, 10),
      retrievedAt,
    });
  }
  for (const [device, texts] of lifecycles) {
    device.lifecycle = texts.length ? texts.join(" / ").slice(0, 160) : null;
    device.lifecycleStatus = worstLifecycle(texts.map(lifecycleStatus));
  }
  return devices;
}

const roundUp = (amount: number, multiple: number | null) =>
  !multiple || amount % multiple === 0 ? amount : amount + multiple - (amount % multiple);
export function offerPricing(offer: PartsOffer, quantity: number): OfferPricing {
  const priced = offer.priceBreaks
    .filter((entry): entry is PriceBreak & { unitPrice: number } => entry.unitPrice !== null)
    .sort((a, b) => a.quantity - b.quantity);
  const unitAt = (order: number) =>
    priced.filter((entry) => entry.quantity <= order).at(-1)?.unitPrice ?? null;
  const notes: string[] = [];
  let order = Math.max(quantity, offer.moq ?? 0);
  const first = priced[0];
  if (first && order < first.quantity) {
    order = first.quantity;
    notes.push(`the first price break, ${order}, is the smallest order`);
  }
  order = roundUp(order, offer.multiple);
  let unit = unitAt(order);
  let extended = unit === null ? null : unit * order;
  if (extended !== null) {
    const from = order;
    for (const entry of priced) {
      const larger = roundUp(entry.quantity, offer.multiple);
      if (larger <= order || (offer.stock !== null && larger > offer.stock)) continue;
      const cost = (unitAt(larger) ?? 0) * larger;
      if (cost < extended - 1e-9) [order, unit, extended] = [larger, unitAt(larger), cost];
    }
    if (order !== from) notes.push(`ordering ${order} instead of ${from} costs less`);
  }
  return {
    quantity,
    orderQuantity: order,
    unitPrice: unit,
    extendedPrice: extended === null ? null : Math.round(extended * 1e6) / 1e6,
    stockCovers: offer.stock === null ? null : offer.stock >= order,
    note: notes.length ? notes.join("; ") : null,
  };
}

export const PARTS_RESULT_LIMIT = 30000;
function nearBreaks(breaks: PriceBreak[], quantity?: number): PriceBreak[] {
  if (!quantity || breaks.length <= 3) return breaks.slice(0, 3);
  const applies = breaks.reduce((found, entry, index) => (entry.quantity <= quantity ? index : found), 0);
  const start = Math.max(0, Math.min(applies - 1, breaks.length - 3));
  return breaks.slice(start, start + 3);
}
export function fitResult(result: PartsSearchResult, limit = PARTS_RESULT_LIMIT): PartsSearchResult {
  const size = () => JSON.stringify(result).length;
  if (size() <= limit) return result;
  result.truncated = true;
  result.notes.push(
    "Supplier parameters, price breaks, alternates or devices were left out to fit the tool output; search one supplier or a narrower query for the rest.",
  );
  for (const keep of [10, 0]) {
    for (const device of result.devices) device.parameters = device.parameters.slice(0, keep);
    if (size() <= limit) return result;
  }
  for (const device of result.devices)
    for (const offer of device.offers)
      offer.priceBreaks = nearBreaks(offer.priceBreaks, result.search.quantity);
  if (size() <= limit) return result;
  if (result.alternates) result.alternates = result.alternates.slice(0, 5);
  while (size() > limit && result.devices.length > 0) result.devices.pop();
  return result;
}
export function errorCodes(values: unknown[]): string[] {
  const codes: string[] = [];
  for (const value of values) {
    const code = typeof value === "string" || typeof value === "number" ? String(value) : "";
    const safe = code.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 40);
    if (safe && !codes.includes(safe) && codes.length < 5) codes.push(safe);
  }
  return codes;
}
