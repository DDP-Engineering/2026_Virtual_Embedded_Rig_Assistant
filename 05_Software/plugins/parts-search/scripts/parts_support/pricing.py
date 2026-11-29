"""Offers at the requested quantity, purchase plans and the comparison currency (spec REQ-DATA-6b26f2a5 §4).

An offer's order is the quantity raised to the first price break, the MOQ and the multiple; a larger break is
bought when it costs less in total. A device's plan buys from the cheapest offer whose stock covers the order, else
splits the order over offers in stock, else takes an offer of unstated stock. Prices compare only in one currency,
or through exchange rates the request gives.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta
from typing import Any

from .request import Offer, Request

STALE_AFTER = timedelta(hours=24)
COVER_TIER = {True: 0, None: 1, False: 2}


def _round_up(amount: int, multiple: int | None) -> int:
    return amount if not multiple or amount % multiple == 0 else amount + multiple - amount % multiple


def _unit(priced: list[tuple[int, float]], order: int) -> float | None:
    applicable = [price for amount, price in priced if amount <= order]
    return applicable[-1] if applicable else None


def price_at(offer: Offer, quantity: int, stock: int | None = None) -> dict[str, Any]:
    """Order quantity, unit and extended price of `quantity` pieces from one offer, with the notes of each step."""
    priced = [(amount, price) for amount, price in offer.price_breaks if price is not None]
    notes: list[str] = []
    order = max(quantity, offer.moq or 0)
    if priced and order < priced[0][0]:
        order = priced[0][0]
        notes.append(f"the first price break, {order}, is the smallest order")
    order = _round_up(order, offer.multiple)
    unit = _unit(priced, order)
    extended = None if unit is None else unit * order
    buy_up = None
    if unit is not None and extended is not None:
        for amount, _ in priced:
            larger = _round_up(amount, offer.multiple)
            if larger <= order or (stock is not None and larger > stock):
                continue
            cost = (_unit(priced, larger) or 0) * larger
            if cost < extended - 1e-9:
                buy_up = {"from": order, "to": larger, "saves": round(extended - cost, 6)}
                order, unit, extended = larger, _unit(priced, larger), cost
        if buy_up:
            notes.append(f"ordering {buy_up['to']} instead of {buy_up['from']} costs {buy_up['saves']:g} less")
    return {
        "orderQuantity": order,
        "unitPrice": unit,
        "extendedPrice": None if extended is None else round(extended, 6),
        "buyUp": buy_up,
        "notes": notes,
    }


def price_offer(offer: Offer, quantity: int, started: datetime) -> dict[str, Any]:
    priced = price_at(offer, quantity, offer.stock)
    return {
        "supplier": offer.supplier,
        "sku": offer.sku,
        "packaging": offer.packaging,
        "stock": offer.stock,
        "moq": offer.moq,
        "multiple": offer.multiple,
        "currency": offer.currency,
        "region": offer.region,
        "url": offer.url,
        "leadTime": offer.lead_time,
        "quantityNeeded": quantity,
        "orderQuantity": priced["orderQuantity"],
        "unitPrice": priced["unitPrice"],
        "extendedPrice": priced["extendedPrice"],
        "buyUp": priced["buyUp"],
        "stockCovers": None if offer.stock is None else offer.stock >= priced["orderQuantity"],
        "retrievedAt": offer.retrieved_text,
        "basis": "snapshot",
        "stale": started - offer.retrieved_at > STALE_AFTER,
        "notes": priced["notes"],
        "_offer": offer,
    }


def currency_key(offer: dict[str, Any]) -> str:
    """An offer's currency, or a stand-in naming the supplier and region of an offer that states none."""
    if offer["currency"]:
        return offer["currency"]
    return f"unstated ({offer['supplier']}{', ' + offer['region'] if offer['region'] else ''})"


def choose_currency(request: Request, rows: list[dict[str, Any]]) -> tuple[str | None, list[str]]:
    """The currency prices compare in, and a warning for every offer that is left out of the comparison."""
    priced = [offer for row in rows for offer in row["offers"] if offer["unitPrice"] is not None]
    if not priced:
        return request.currency, []
    counts = Counter(currency_key(offer) for offer in priced)
    wanted = request.currency
    if wanted and request.rates:
        missing = sorted(key for key in counts if key not in request.rates)
        return wanted, ([f"Offers in {', '.join(missing)} have no exchange rate and are left out of the price comparison."] if missing else [])
    if wanted and wanted in counts:
        others = sorted(key for key in counts if key != wanted)
        return wanted, ([f"Offers in {', '.join(others)} are left out of the price comparison in {wanted}; give rates to include them."] if others else [])
    real = Counter({key: count for key, count in counts.items() if not key.startswith("unstated")})
    chosen = min((real or counts).items(), key=lambda item: (-item[1], item[0]))[0]
    warnings = []
    if wanted:
        warnings.append(f"No offer is in {wanted}; prices are compared in {chosen}, the currency of {counts[chosen]} of {len(priced)} priced offers.")
    elif len(counts) > 1:
        warnings.append(
            f"The offers are in several currencies ({', '.join(f'{key} {count}' for key, count in sorted(counts.items()))}); "
            f"prices are compared in {chosen}. Give a request currency and rates to include the others."
        )
    elif chosen.startswith("unstated"):
        warnings.append(f"The priced offers state no currency; they all come from {chosen[10:-1]} and are compared as one currency.")
    return chosen, warnings


def rate(key: str, comparison: str | None, rates: dict[str, float]) -> float | None:
    if comparison is None:
        return None
    if key == comparison:
        return 1.0
    return rates.get(key) if comparison in rates else None


def _line(offer: dict[str, Any], priced: dict[str, Any], factor: float) -> dict[str, Any]:
    return {
        "supplier": offer["supplier"],
        "sku": offer["sku"],
        "packaging": offer["packaging"],
        "orderQuantity": priced["orderQuantity"],
        "unitPrice": priced["unitPrice"],
        "extendedPrice": priced["extendedPrice"],
        "currency": offer["currency"],
        "cost": round(priced["extendedPrice"] * factor, 6),
        "stock": offer["stock"],
        "leadTime": offer["leadTime"],
        "retrievedAt": offer["retrievedAt"],
        "stale": offer["stale"],
        "url": offer["url"],
    }


def plan(row: dict[str, Any], quantity: int, comparison: str | None, rates: dict[str, float]) -> dict[str, Any] | None:
    """How to buy `quantity` of one device in the comparison currency, or None without a comparable price."""
    usable = [
        (offer, factor)
        for offer in row["offers"]
        if offer["unitPrice"] is not None and (factor := rate(currency_key(offer), comparison, rates)) is not None
    ]
    if not usable:
        return None

    def cost(entry: tuple[dict[str, Any], float]) -> float:
        return entry[0]["extendedPrice"] * entry[1]

    def single(entry: tuple[dict[str, Any], float], covers: bool | None, notes: list[str]) -> dict[str, Any]:
        offer, factor = entry
        line = _line(offer, offer, factor)
        short = 0 if covers is not False else max(0, quantity - (offer["stock"] or 0))
        return {"currency": comparison, "total": line["cost"], "covers": covers, "short": short, "lines": [line], "notes": notes + offer["notes"]}

    covering = [entry for entry in usable if entry[0]["stockCovers"] is True]
    if covering:
        return single(min(covering, key=cost), True, [])
    split = _split(usable, quantity, comparison)
    if split and split["covers"]:
        return split
    unknown = [entry for entry in usable if entry[0]["stockCovers"] is None]
    if unknown:
        return single(min(unknown, key=cost), None, ["stock is not stated; check it before ordering"])
    if split:
        return split
    return single(min(usable, key=cost), False, ["no offer has stock"])


def _split(usable: list[tuple[dict[str, Any], float]], quantity: int, comparison: str | None) -> dict[str, Any] | None:
    remaining, lines = quantity, []
    for offer, factor in sorted(usable, key=lambda entry: entry[0]["unitPrice"] * entry[1]):
        stock = offer["stock"]
        if remaining <= 0 or not stock:
            continue
        source: Offer = offer["_offer"]
        priced = price_at(source, min(remaining, stock), stock)
        if priced["orderQuantity"] > stock:
            step = source.multiple or 1
            cap = stock - stock % step
            if cap <= 0:
                continue
            priced = price_at(source, cap, stock)
            if priced["orderQuantity"] > stock:
                continue
        if priced["unitPrice"] is None:
            continue
        lines.append(_line(offer, priced, factor))
        remaining -= priced["orderQuantity"]
    if len(lines) < 2 and remaining > 0:
        return None if not lines else {
            "currency": comparison, "total": round(sum(line["cost"] for line in lines), 6), "covers": False,
            "short": remaining, "lines": lines, "notes": [f"stock covers {quantity - remaining} of {quantity}"],
        }
    covers = remaining <= 0
    notes = [f"split over {len(lines)} offers: no single offer has the stock"] if len(lines) > 1 else []
    if not covers:
        notes.append(f"stock covers {quantity - remaining} of {quantity}")
    return {"currency": comparison, "total": round(sum(line["cost"] for line in lines), 6), "covers": covers,
            "short": max(0, remaining), "lines": lines, "notes": notes}


def own_currency(row: dict[str, Any]) -> str | None:
    """The currency most of a device's priced offers use (alphabetical on a tie)."""
    counts = Counter(currency_key(offer) for offer in row["offers"] if offer["unitPrice"] is not None)
    return min(counts.items(), key=lambda item: (-item[1], item[0]))[0] if counts else None
