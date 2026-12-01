"""browse: hierarchical forward references from the profile's declared roots, level by level, within the depth and
reference limit (spec REQ-DATA-cc17ab09 section 5, REQ-FUNC-aaefb45c). No other start node is browsed."""

from __future__ import annotations

from typing import Any

from . import values

PER_NODE = 100
HIERARCHICAL = 33
CLASS_MASK = 1 | 2 | 4  # Object, Variable, Method
KIND_LETTERS = {"Numeric": "i", "TwoByte": "i", "FourByte": "i", "String": "s", "Guid": "g", "ByteString": "b"}


def _key(uri: str, kind: str, identifier: Any) -> tuple[str, str, str]:
    return (uri, kind, str(identifier))


async def browse(session: Any) -> None:
    from asyncua import ua  # noqa: PLC0415

    profile = session.plan.profile
    link = session.link
    limit = profile.max_references
    declared: dict[tuple[str, str, str], str] = {}
    for point in profile.points.values():
        declared.setdefault(_key(point.node.uri, point.node.kind, point.node.identifier), point.name)
    for method in profile.methods.values():
        declared.setdefault(_key(method.method.uri, method.method.kind, method.method.identifier), method.name)
    nodes: list[dict[str, Any]] = []
    truncated = False
    level: list[tuple[str, Any, str]] = [(name, session.node_id(profile.roots[name]), profile.roots[name].text) for name in session.plan.roots]
    session.document["browse"] = {"roots": list(session.plan.roots), "depth": session.plan.depth, "nodes": nodes, "truncated": False}

    def entry_of(root: str, depth: int, parent: str, reference: Any) -> tuple[dict[str, Any], Any]:
        target = reference.NodeId
        index = int(target.NamespaceIndex)
        uri = getattr(target, "NamespaceUri", None) or (link.namespaces[index] if index < len(link.namespaces) else "")
        letter = KIND_LETTERS.get(target.NodeIdType.name, "s")
        text = values.node_text(uri if index else "", letter, target.Identifier)
        node_class = ua.NodeClass(int(reference.NodeClass)).name
        entry = {
            "root": root,
            "depth": depth,
            "parent": parent,
            "nodeId": text,
            "browseName": str(reference.BrowseName.Name or "")[:256],
            "displayName": str(reference.DisplayName.Text or "")[:256],
            "nodeClass": node_class,
        }
        match = declared.get(_key(uri if index else "", letter, target.Identifier))
        if match:
            entry["declared"] = match
        return entry, ua.NodeId(target.Identifier, index, target.NodeIdType)

    for depth in range(1, session.plan.depth + 1):
        if not level or truncated:
            break
        params = ua.BrowseParameters()
        params.RequestedMaxReferencesPerNode = PER_NODE
        params.NodesToBrowse = [
            ua.BrowseDescription(
                NodeId=node,
                BrowseDirection=ua.BrowseDirection.Forward,
                ReferenceTypeId=ua.NodeId(HIERARCHICAL),
                IncludeSubtypes=True,
                NodeClassMask=CLASS_MASK,
                ResultMask=63,
            )
            for _, node, _ in level
        ]
        results = await link.plain("Browse", lambda client, params=params: client.uaclient.browse(params))
        following: list[tuple[str, Any, str]] = []
        for (root, _, parent), result in zip(level, results):
            references = list(result.References or [])
            point = result.ContinuationPoint
            while point and len(nodes) + len(references) < limit:
                more = ua.BrowseNextParameters(ReleaseContinuationPoints=False, ContinuationPoints=[point])
                page = await link.plain("BrowseNext", lambda client, more=more: client.uaclient.browse_next(more))
                references += list(page[0].References or [])
                point = page[0].ContinuationPoint
            for reference in references:
                if len(nodes) >= limit:
                    truncated = True
                    break
                entry, node = entry_of(root, depth, parent, reference)
                nodes.append(entry)
                if entry["nodeClass"] in ("Object", "Variable"):
                    following.append((root, node, entry["nodeId"]))
            if point:
                truncated = True
                release = ua.BrowseNextParameters(ReleaseContinuationPoints=True, ContinuationPoints=[point])
                await link.plain("BrowseNext", lambda client, release=release: client.uaclient.browse_next(release))
            if truncated:
                break
        level = following
    session.document["browse"]["truncated"] = truncated
