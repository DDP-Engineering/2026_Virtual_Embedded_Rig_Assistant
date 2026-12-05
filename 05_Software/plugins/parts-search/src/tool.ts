import { partsSearchArgsSchema } from "@vera/shared";
import type { ToolDefinition } from "../../../src/libraries/core/src/tools/context.js";

export const partsSearchTool: ToolDefinition = {
  name: "parts_search",
  class: "read",
  description:
    "Search the enabled supplier catalogs (Mouser, DigiKey, TME, Farnell, Rutronik) by keyword (query) or by a manufacturer or supplier part number (mpn). Only the query or part number, the manufacturer and the in-stock wish leave VERA. Returns devices (manufacturer, MPN, package, lifecycle and lifecycleStatus active/nrnd/eol/obsolete/unknown, supplier parameters) with each supplier's offers (SKU, packaging, declared stock, MOQ, multiple, lead time, price breaks, currency, query time) and a status per supplier. Optional: quantity prices every offer at that quantity (order quantity raised to MOQ, multiple and a cheaper larger break; unit and extended price; whether stock covers it); inStock leaves out offers with no stock; manufacturer keeps one maker's devices; alternates (with mpn) adds DigiKey's substitutes. Values a supplier did not state are null. Offers are a snapshot, not live stock, without taxes or shipping; supplier parameters are unconfirmed until checked in the datasheet. A device or offer can be pasted into a parts-compare request as it is. Never orders anything.",
  params: partsSearchArgsSchema,
  available: (ctx) => ctx.parts !== undefined,
  execute: async (ctx, args, signal) => {
    if (!ctx.parts) throw Error("Parts search is unavailable in this host.");
    return { ...(await ctx.parts.search(partsSearchArgsSchema.parse(args), signal)) };
  },
};
