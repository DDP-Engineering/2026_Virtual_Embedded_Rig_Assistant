"""A draft comparison request from saved parts_search results (spec REQ-DATA-6b26f2a5 §6): the devices become
candidates as they are (supplier values stay proposed), DigiKey alternates become candidates without offers, and
the hard constraints are left for the user to write."""

from __future__ import annotations

from typing import Any


def results_of(document: Any, notes: list[str]) -> list[dict[str, Any]]:
    """parts_search results from one result, a list of results or {"results": [...]}."""
    if isinstance(document, dict) and isinstance(document.get("results"), list):
        document = document["results"]
    items = document if isinstance(document, list) else [document]
    found = []
    for position, item in enumerate(items):
        if isinstance(item, dict) and isinstance(item.get("devices"), list):
            if item.get("kind") not in (None, "parts-search-result"):
                notes.append(f"Result {position} is of kind '{item.get('kind')}'; its devices are used.")
            found.append(item)
        else:
            notes.append(f"Item {position} is not a parts_search result and was ignored.")
    return found


def draft(results: list[dict[str, Any]], quantity: int | None, title: str | None, notes: list[str]) -> dict[str, Any]:
    candidates: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    searched: list[str] = []
    asked: int | None = None
    for result in results:
        search = result.get("search") if isinstance(result.get("search"), dict) else {}
        if search.get("text"):
            searched.append(str(search["text"]))
        if isinstance(search.get("quantity"), int) and asked is None:
            asked = search["quantity"]
        for device in result["devices"]:
            if not isinstance(device, dict) or not device.get("mpn"):
                continue
            key = (str(device.get("manufacturer") or "").casefold(), str(device["mpn"]).casefold())
            if key in seen:
                notes.append(f"{device['mpn']} appears in more than one result; it is listed once per result.")
            seen.add(key)
            candidates.append(device)
        for alternate in result.get("alternates") or []:
            if not isinstance(alternate, dict) or not alternate.get("mpn"):
                continue
            candidates.append({
                "manufacturer": alternate.get("manufacturer"),
                "mpn": alternate["mpn"],
                "description": alternate.get("description"),
            })
            notes.append(f"{alternate['mpn']} is a {alternate.get('type') or 'suggested'} alternate of {alternate.get('of')}; search it for offers.")
    if not candidates:
        notes.append("No device was found in the results; add candidates by hand.")
    amount = quantity or asked or 1
    if quantity is None and asked is None:
        notes.append("No quantity was given; 1 is used. Set quantity, or perBoard and boards.")
    return {
        "title": title or ("Comparison: " + "; ".join(searched[:3]) if searched else "Component comparison"),
        "quantity": amount,
        "constraints": [],
        "preferences": [{"criterion": "price"}],
        "candidates": candidates,
    }
