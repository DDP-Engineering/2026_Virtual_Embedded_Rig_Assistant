# REQ-DATA-9fd50acb — Parts search: tool contract, supplier mapping, access gate and errors

VERA's first-party catalog capability for the official plugin `parts-search`. The host owns the supplier
credentials and the HTTP calls; the agent reaches them only through the read tool `parts_search`, and plugin
programs never receive a credential or a network endpoint. API contracts were read from the suppliers' public
documentation on 2026-11-12/13 (Mouser Search API v2, DigiKey Product Information v4, TME API v2, element14
Product Search API, Rutronik Shop API manual v1.3 of 21.11.2023); behaviour the documents do not state is marked
"not confirmed" and is settled by the live probes.

## 1 Suppliers and credentials

| Id | Name | Credential (credential store id `parts:<id>`) | Region inputs |
|---|---|---|---|
| `mouser` | Mouser | API key | none (the account decides) |
| `digikey` | DigiKey | client id + client secret | country, language, currency |
| `tme` | TME | API token + application secret | country, language, currency |
| `farnell` | Farnell / element14 | API key | store id (`storeInfo.id`, such as `uk.farnell.com`) |
| `rutronik` | Rutronik | API key | none |

- Stored as `{type: "api_key", key: <secret>}`; a two-part credential adds `env: {id: <client id or token>}`.
- A key, secret, client id or token is 1..4096 printable ASCII characters without spaces (`[!-~]`).
- Settings `partsSearch` (format of the settings file unchanged): `suppliers.<id>.enabled` (default false for
  every supplier), `country` (2 letters, default `US`), `language` (2 letters, default `en`), `currency`
  (3 letters, default `USD`), `farnellStore` (3..64 characters of `[a-z0-9.-]`, starting and ending with a letter or digit, default
  `uk.farnell.com`).
- The command-line interface reads `MOUSER_API_KEY`, `DIGIKEY_CLIENT_ID` + `DIGIKEY_CLIENT_SECRET`,
  `TME_API_TOKEN` + `TME_API_SECRET`, `FARNELL_API_KEY`, `RUTRONIK_API_KEY` into memory-only credential slots; a
  supplier whose variables are all present is enabled for that run, others are not. Region inputs come from the
  CLI's settings.

## 2 Access gate

`parts_search` is offered to the model only while all hold, and every call checks them again before and after
it resolves a credential:

1. global Web access is enabled (`settings.webAccess.enabled`);
2. the open workbench has the plugin `parts-search` enabled, installed from the official catalog tier, valid and
   unchanged since review (the workbench's loaded plugins);
3. at least one supplier is enabled in `partsSearch`.

A call refused by the gate fails with "Parts search is unavailable. Enable Web access and the official
parts-search plugin for this workbench, and enable a supplier in the plugin’s Configuration on the Plugins page." Saving the parts
settings, removing a credential, changing Web access or closing the host aborts the calls in flight; they fail
with "Parts search request cancelled or its authorization changed." The parts search form's "Test" (in the
parts-search plugin's Configuration) runs one
keyword search (`resistor`, limit 1) for one supplier with its stored credential and needs gate rule 1 and the installed official plugin, not an enabled supplier or an open workbench.

## 3 Tool `parts_search` (class `read`)

Arguments (strict): exactly one of `query` (keyword text, 2..200 characters on one line) and `mpn` (a manufacturer
or supplier part number, 2..64 printable ASCII characters, no `|`, not starting or ending with a space);
`supplier`: a supplier id or `all` (default `all`: every enabled supplier); `limit`: 1..20 results per supplier
(default 5; for DigiKey products, each with all its packaging variations); `quantity` 1..1 000 000 000 (optional:
every offer gets `pricing` at that quantity); `inStock` (optional: offers with a stated stock of 0 are left out,
and devices left without an offer; Mouser and DigiKey are asked for stocked parts); `manufacturer` (1..80
characters, optional: devices of other makers, by the manufacturer key of §3, are left out; Mouser is sent it as
`manufacturerName`); `alternates` (optional, with `mpn`: DigiKey's substitutes of the part number). Only the query
text or part number, the manufacturer, the in-stock wish, the limit and the region inputs leave VERA.

Result (JSON, returned to the model):

```json
{
  "kind": "parts-search-result",
  "search": {"by": "keyword", "text": "N-channel MOSFET 30 V SOT-23", "limit": 5, "quantity": 100},
  "retrievedAt": "2026-11-13T10:00:00.000Z",
  "suppliers": [
    {"supplier": "mouser", "status": "ok", "retrievedAt": "...", "items": 5},
    {"supplier": "tme", "status": "partial", "retrievedAt": "...", "items": 3,
     "message": "...", "notice": "powered by TME.eu Data; no guarantee of data accuracy; ..."},
    {"supplier": "digikey", "status": "key-required", "items": 0, "message": "..."}
  ],
  "devices": [
    {"manufacturer": "...", "mpn": "...", "package": "SOT-23" , "description": "...",
     "lifecycle": "Active / End of Life", "lifecycleStatus": "eol",
     "datasheetUrl": "https://...", "parameters": [{"supplier": "mouser", "name": "Vds", "value": "30 V"}],
     "offers": [
       {"supplier": "mouser", "sku": "...", "packaging": "Cut Tape", "stock": 1200, "moq": 1, "multiple": 1,
        "leadTime": null, "currency": "EUR", "region": null, "productUrl": "https://...",
        "priceBreaks": [{"quantity": 1, "unitPrice": 0.42, "text": "0,42 €"}], "retrievedAt": "...",
        "pricing": {"quantity": 100, "orderQuantity": 100, "unitPrice": 0.42, "extendedPrice": 42,
                    "stockCovers": true, "note": null}}
     ]}
  ],
  "alternates": [{"supplier": "digikey", "of": "...", "type": "Direct", "manufacturer": "...", "mpn": "...",
                  "sku": "...", "description": "...", "stock": 120, "productUrl": "https://..."}],
  "truncated": false,
  "notes": ["..."]
}
```

- Supplier `status`: `ok`; `partial` (the supplier answered with errors next to results, or some of its items
  could not be read and were left out); `failed` (it answered with errors only - Mouser errors without a code count as `supplier-error` - or with a
  JSON body that is not its documented shape, code `unexpected-answer`, or with a body that is not JSON, without a code); `key-required` (no stored credential); `auth` (401 or 403, after one token refresh for
  DigiKey and TME); `rate-limited` (429 after the one retry); `timeout` (no complete answer within 30 s);
  `unavailable` (any other HTTP status, a connection failure or an answer over 4 MiB). `message` is a fixed text
  per status (never a response body, URL or credential); `failed` may name supplier error codes reduced to
  `[A-Za-z0-9_.-]{1,40}`, at most 5; an adapter's note (what it shortened or could not read) is added to the
  message, also for `ok`.
- The call fails as a whole only when its arguments are invalid, the named supplier is not enabled, the gate refuses it, the caller cancels it, a revocation ends it, or an
  internal error occurs (a credential that cannot be read, a defect) - then every supplier request of the call is
  aborted; every supplier failure is that supplier's status, and the other suppliers' results are still returned.
- A supplier's documented zero-result answer (Mouser `NumberOfResult: 0`, Farnell `numberOfResults: 0`, as a number or
  a numeric text) is `ok` with no item.
- A field the supplier did not send, or sent in a form that cannot be read, is `null` (a list is empty) - never
  0, never guessed. `stock` is the supplier's declared quantity; `leadTime` is its text (Rutronik: `<n> weeks`).
- `priceBreaks` keep the supplier's text in `text` and its number in `unitPrice` (`null` when the text cannot be
  read: a number is read when it has one decimal separator - a comma or point - or when both appear and the last
  one is the decimal separator; a lone comma before three digits after a non-zero number is a thousands comma when
  the text has `$` or `£` or the price's currency writes a decimal point - USD, GBP, CAD, AUD, NZD, SGD, HKD, JPY,
  CNY, INR, MXN). `currency` is the ISO code the supplier stated; Farnell states none, so its offers take the
  currency of a known store (uk GBP; ie, de, at, fr, it, es, nl, be, fi, pt EUR; ch CHF; dk DKK; se SEK; no NOK;
  pl PLN; cz CZK; hu HUF; www.newark.com USD; canada.newark.com CAD; au/nz/sg/in.element14.com AUD/NZD/SGD/INR,
  from the stores' public sites, not confirmed live) and `null` for any other store.
- Devices: offers of one MPN (compared without letter case and surrounding space) whose manufacturers have one
  manufacturer key form one device; anything else stays a separate device. The key: the name without diacritics,
  letter case, punctuation and company words (inc, corp, ltd, gmbh, ag, ...), looked up whole and by its first
  word in an alias table (ti/texasinstruments -> texas, st/stmicro -> stmicroelectronics, on/onsemiconductor ->
  onsemi, adi/analogdevices/maxim/lineartechnology -> analog, nxpsemiconductors/freescale -> nxp,
  we/wurthelektronik -> wurth, ir/internationalrectifier/cypress -> infineon, atmel/microsemi -> microchip,
  intersil/idt -> renesas), else its first word. `package`, `description` and `datasheetUrl` come from the first
  offer that states them; `lifecycle` joins every distinct supplier text with " / " and `lifecycleStatus` is the
  worst state of them (active < unknown < nrnd < eol < obsolete; `unknown` with no text): obsolete for obsolete,
  no longer manufactured, cannot be ordered, not in offer, discontinued; eol for end of life, EOL, last time buy,
  LTB, phase out, while stocks last, discontinued at <supplier>; nrnd for not recommended, NRND, not for new
  designs; active for active, new (product), production, stocked, preliminary.
- `pricing` (with `quantity`): the order is the quantity raised to the first priced break, the MOQ and the
  multiple; a larger break is ordered when its total costs less and the stated stock allows it; unit price,
  extended price (rounded to 6 decimals), `stockCovers` (null without a stated stock) and a `note` when the first price break or a cheaper larger break raised it.
  parts-compare applies the same rule.
- Narrowing (`manufacturer`, `inStock`) and the DigiKey Digi-Reel reeling fee are said in `notes`; `alternates`
  requested for a keyword query, or without DigiKey in the search, give a note.
- URLs (`datasheetUrl`, `productUrl`) are kept as written, user name and password included, only when they are absolute `https:` (or `http:`) URLs
  (a protocol-relative `//host/...` is read as `https:`); others are `null`. Text fields are cut to 300 characters, parameter values to 120; a device keeps at
  most 30 parameters and an offer 10 price breaks.
- Devices are listed taking each supplier's items in turn. The result stays within 30 000 JSON characters (the
  registry caps a tool result at 32 000): over that, supplier parameters are cut to 10 per device and then to none,
  price breaks to 3 per offer (the break that applies at `quantity`, the one below and the next above; without a
  quantity the first three), alternates to 5, and devices are dropped from the end; `truncated` is then true and a
  note says so.
- `notes` always says that offers are the suppliers' declared values at `retrievedAt`, that taxes, shipping and
  future availability are not included, and that supplier parameters are unconfirmed until checked in the
  manufacturer's datasheet. TME results carry TME's notice (TME API terms 2026-07-01, s.8.7-8.8).
- No result is cached or stored by VERA (supplier terms: Farnell s.4(A), TME s.8.6, DigiKey s.5.1); every call
  is live.

## 4 HTTP rules

- Destinations, exact origin and path (no others, no redirects, no user name, password or fragment):
  `https://api.mouser.com/api/v2/search/keywordandmanufacturer`,
  `https://api.mouser.com/api/v2/search/partnumberandmanufacturer`,
  `https://api.digikey.com/v1/oauth2/token`, `https://api.digikey.com/products/v4/search/keyword`,
  `https://api.tme.eu/auth/token`, `https://api.tme.eu/products/search`, `https://api.tme.eu/products/data`,
  `https://api.element14.com/catalog/products`, `https://www.rutronik24.com/api/search/`, and
  `https://api.digikey.com/products/v4/search/<product number>/substitutions` with the product number URL-encoded
  as one path segment.
- 30 s per request including the body; at most 4 MiB per body (declared or streamed); JSON only.
- 429: one retry after `Retry-After` seconds (integer form only) bounded to 5 s, or 1 s without the header.
- Tokens (DigiKey `client_credentials` with client id and secret in the form; TME `client_credentials` with HTTP
  Basic `token:secret`) are kept in memory per supplier and credential, reused until 60 s before `expires_in`
  (default 300 s when absent), requested once at a time per supplier, dropped on a credential change or
  revocation, and refreshed once when a search answers 401 or 403.
- Keys sent in a query string (Mouser `apiKey`, Farnell `callInfo.apiKey`, Rutronik `apikey`) make the request URL
  secret: it is never logged, returned or put into an error.

## 5 Supplier mapping

- Mouser: keyword `{"SearchByKeywordMfrNameRequest": {"manufacturerName"?, "keyword", "records": limit,
  "pageNumber": 1, "searchOptions": "InStock" with inStock, else "None"}}`; MPN `{"SearchByPartMfrNameRequest":
  {"mouserPartNumber": mpn, "manufacturerName"?, "partSearchOptions": "None"}}` (`manufacturerName` only with
  `manufacturer`). Price texts are read with the break's `Currency` as the hint. `SearchResults.Parts[]`: `Manufacturer`, `ManufacturerPartNumber`,
  `Description`, `LifecycleStatus`, `DataSheetUrl`; offer `MouserPartNumber`, `ProductDetailUrl`,
  `AvailabilityInStock` (digits only, else null), `Min`, `Mult`, `LeadTime`, attribute `Packaging`, `PriceBreaks`
  (`Quantity`, `Price` text, `Currency`); `package` from the attribute `Package / Case`; other `ProductAttributes`
  become parameters. A non-empty `Errors` list makes the answer `partial` (with parts) or `failed` (without).
- DigiKey: headers `X-DIGIKEY-Client-Id`, `Authorization: Bearer`, `X-DIGIKEY-Locale-Site` (country),
  `-Language`, `-Currency`; body `{"Keywords": text, "Limit": limit, "Offset": 0}` for both kinds, with
  `"FilterOptionsRequest": {"SearchOptions": ["InStock"]}` for inStock; `limit` counts products, every variation of
  a counted product is an offer. With `alternates` and an MPN: `GET .../search/<mpn>/substitutions` (same headers),
  `ProductSubstitutes[]` (at most 20): `SubstituteType`, `ManufacturerProductNumber`, `Manufacturer.Name`,
  `DigiKeyProductNumber`, `Description`, `QuantityAvailable`, `ProductUrl`; a failure other than 401/403 or
  cancellation keeps the search result with the note "DigiKey's alternates could not be read." The filter and the
  substitutes are read from the public Product Information v4 documentation and are not confirmed live. `Products[]`
  (exact matches first for an MPN): `Manufacturer.Name`, `ManufacturerProductNumber`,
  `Description.ProductDescription`, `ProductStatus.Status`, `DatasheetUrl`, `Parameters` (`ParameterText`:
  `ValueText`, `package` from `Package / Case`); one offer per `ProductVariations[]`: `DigiKeyProductNumber`,
  `PackageType.Name`, `QuantityAvailableforPackageType`, `MinimumOrderQuantity`, `StandardPricing`
  (`BreakQuantity`, `UnitPrice`), `ProductUrl`; `currency` and `region` from `SearchLocaleUsed`.
- TME: header `Accept-Language` (language); `GET /products/search` (`scope[]=products`, `phrase`, `country`,
  `limit`) gives the product symbols - a phrase over 40 characters (TME's limit) is cut at the last word that ends
  within 40 characters (or at 40) and TME is `partial` with the note "TME searched the first 40 characters: '...'";
  an envelope whose `status` is not `OK` is `unexpected-answer`; `GET /products/data` (`symbols[]`, `country`,
  `currency`) gives stock and prices - when it fails other than 401/403 or cancellation, the products are kept
  without stock and prices and TME is `partial` with a note. Offer `sku` is the
  TME symbol; `mpn` from `manufacturer_symbols` / the product's manufacturer symbol; MPN search uses the same
  search with the part number as the phrase. Field names beyond the published OpenAPI are not confirmed.
- Farnell: `GET` with `callInfo.responseDataFormat=JSON`, `callInfo.apiKey`, `term` (`any:<text>` or
  `manuPartNum:<mpn>`), `storeInfo.id`, `resultsSettings.offset=0`, `resultsSettings.numberOfResults=limit`,
  `resultsSettings.responseGroup=large`. `products[]` under the first `*Return` object: `brandName`,
  `translatedManufacturerPartNumber`, `displayName`, `datasheets[0].url`, `productStatus`, `attributes`
  (`attributeLabel`: `attributeValue attributeUnit`); offer `sku`, `packSize`/`unitOfMeasure` as packaging,
  `stock.level`, `translatedMinimumOrderQuality`, `prices[]` (`from`, `cost`); `region` is the store id and
  `currency` the store's (§3).
- Rutronik: `GET /api/search/?apikey&searchterm` for both kinds; the answer is a list of at most 10:
  `manufacturer`, `mpn`, `description`, `package`; offer `sku`, `packaging`, `url`, `pu` (multiple), `moq`,
  `stock`, `leadtime` (weeks), `currency`, `pricebreaks` (`quantity`, `price`, each a number or a numeric
  string).

## Acceptance

E03-A (fixtures per supplier: good answer, missing fields, two currencies and several price breaks, 401, 403,
429, cancel; review 2026-11-29: quantity pricing, in-stock and manufacturer narrowing, DigiKey product limit,
filter and substitutes, TME phrase cut and price failure, Farnell store currency, lifecycle states, manufacturer
aliases, breaks kept around the quantity, "$1,234"), E03-B (no credential in settings or snapshot; keys only in each supplier's documented place; a
supplier answer that echoes a key is returned unchanged), E03-G (plugin or Web access off hides and refuses the tool, concurrent calls share one token request,
revocation aborts calls and drops tokens, a 401 refreshes the token once), E03-F (live probe per supplier the user
grants, redacted; others recorded as unverified).
