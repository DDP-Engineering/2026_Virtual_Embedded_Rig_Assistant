# -*- coding: utf-8 -*-
# VERA codesys plugin - the fixed adapter script (format 1). CODESYS runs it with --noUI --runscript; codesys-tool
# checks its SHA-256 before every launch, so any change is refused. It reads only the JSON request named by
# VERA_CODESYS_REQUEST, acts on the project file the request names and writes one JSON response. Written for
# IronPython 2.7 (CODESYS scripting) and Python 3; it executes nothing from the request. The engineering calls were
# checked on CODESYS 3.5.22.50 (ScriptEngine 4.2.0.0) on 2026-12-01; .NET objects hide their members from dir(), so
# names are probed with hasattr.
from __future__ import print_function

import io
import json
import os

try:
    from scriptengine import *  # noqa: F401,F403 - CODESYS also provides these names as builtins
except ImportError:
    pass

try:
    import __builtin__ as _builtins  # IronPython 2.7
except ImportError:
    import builtins as _builtins

TEXT = type(u"")
KINDS = {
    "6f9dac99-8de1-4efc-8465-68ac443b7d08": "pou",
    "2db5746d-d284-4425-9f7f-2663a34b0ebc": "dut",
    "ffbfa93a-b94d-45fc-a329-229860183b1d": "gvl",
    "639b491f-5557-464c-af91-1471bac9f549": "application",
    "225bfe47-7336-4dbc-9419-4105a7c831fa": "device",
    "ae1de277-a207-4a28-9efb-456c06bd52f3": "task-configuration",
    "adb5cb65-8e1d-4a00-b70a-375ea27582f3": "library-manager",
    "738bea1e-99bb-4f04-90bb-a7a567e74e3a": "folder",
}
BUILD_MESSAGES = "97f48d64-a2a3-4856-b640-75c046e37ea9"
ENGINEERING = ["projects.open", "device_repository.get_device"]
ONLINE = ["projects.open", "online.create_online_application", "online.create_online_device", "online.gateways", "OnlineChangeOption"]
# Members of the online objects the runtime operations rely on (unproven on a real soft PLC).
ONLINE_DEVICE = ["connect", "disconnect", "device_name"]
ONLINE_APPLICATION = ["login", "logout", "start", "stop", "application_state", "application_identity"]
NEEDS = {
    "inspect": ENGINEERING,
    "import": ENGINEERING + ["ImportReporter", "ConflictResolve"],
    "export": ENGINEERING,
    "build": ENGINEERING + ["system.get_message_objects"],
    "login": ONLINE,
    "download": ONLINE,
    "start": ONLINE,
    "stop": ONLINE,
}


class Answer(Exception):
    def __init__(self, status, code, message, **fields):
        Exception.__init__(self, message)
        self.status = status
        self.code = code
        self.message = message
        self.fields = fields


def resolve(dotted):
    """A scripting name as CODESYS provides it (a global or a builtin), then its attributes; None when missing."""
    parts = dotted.split(".")
    value = globals().get(parts[0], getattr(_builtins, parts[0], None))
    for part in parts[1:]:
        if value is None:
            return None
        value = getattr(value, part, None)
    return value


def text(value):
    if value is None:
        return None
    if isinstance(value, TEXT):
        return value
    try:
        return TEXT(value)
    except Exception:  # noqa: BLE001 - a .NET object without a unicode form
        return TEXT(repr(value))


def name_of(obj):
    try:
        return text(obj.get_name())
    except Exception:  # noqa: BLE001
        return None


def path_of(obj):
    names = []
    parent = getattr(obj, "parent", None)
    while parent is not None and hasattr(parent, "get_name"):
        names.insert(0, name_of(parent))
        parent = getattr(parent, "parent", None)
    return "/".join(names)


def listing(project):
    found = []
    for obj in project.get_children(True):
        kind = KINDS.get(text(obj.type).lower(), "other")
        found.append({"name": name_of(obj), "path": path_of(obj), "kind": kind, "type": text(obj.type), "guid": text(obj.guid)})
    return found


def devices(project):
    repository = resolve("device_repository")
    found = []
    for obj in project.get_children(True):
        if not getattr(obj, "is_device", False):
            continue
        ident = obj.get_device_identification()
        try:
            available = repository.get_device(ident) is not None
        except Exception:  # noqa: BLE001 - an unknown description raises in some versions
            available = False
        found.append({"path": "/".join([p for p in [path_of(obj), name_of(obj)] if p]), "type": ident.type, "id": text(ident.id), "version": text(ident.version), "available": available, "object": obj})
    return found


def libraries(project):
    found = []
    for obj in project.get_children(True):
        if KINDS.get(text(obj.type).lower()) == "library-manager":
            for library in obj.get_libraries():
                found.append({"name": text(getattr(library, "name", library))})
    return found


def plain(items):
    return [dict((key, value) for key, value in item.items() if key != "object") for item in items]


def active(project):
    try:
        return project.active_application
    except Exception:  # noqa: BLE001 - a project without application raises (ValueError: empty Guid) on 3.5.22.50
        return None


def application(project, request):
    wanted = request.get("application")
    if wanted:
        for obj in project.get_children(True):
            if KINDS.get(text(obj.type).lower()) == "application" and name_of(obj) == wanted:
                return obj
        raise Answer("refused", "application-missing", "The project has no application named %s." % wanted)
    app = active(project)
    if app is None:
        raise Answer("refused", "application-missing", "The project has no active application.")
    return app


def inspect(project, request):
    apps = [item["name"] for item in listing(project) if item["kind"] == "application"]
    current = active(project)
    return {"objects": listing(project), "devices": plain(devices(project)), "libraries": libraries(project), "applications": apps, "active": name_of(current) if current is not None else None}


def do_import(project, request):
    before = listing(project)
    existing = set(item["name"] for item in before if item["kind"] in ("pou", "dut", "gvl"))
    conflicts = [name for name in request["names"] if name in existing]
    if conflicts and not request.get("replace"):
        raise Answer("refused", "import-conflict", "Objects with these names exist already: %s." % ", ".join(conflicts), conflicts=conflicts)
    resolution = resolve("ConflictResolve")
    events = {"added": [], "replaced": [], "skipped": [], "errors": [], "warnings": []}
    replace = bool(request.get("replace"))

    class Reporter(resolve("ImportReporter")):
        def error(self, message):
            events["errors"].append(text(message))

        def warning(self, message):
            events["warnings"].append(text(message))

        def resolve_conflict(self, obj):
            return resolution.Replace if replace else resolution.Skip

        def added(self, obj):
            events["added"].append(name_of(obj))

        def replaced(self, obj):
            events["replaced"].append(name_of(obj))

        def skipped(self, obj):
            events["skipped"].append(name_of(obj) or text(obj))

        @property
        def aborting(self):
            return False

    target = application(project, request)
    target.import_xml(Reporter(), request["xml"])
    project.save()
    result = {"before": before, "after": listing(project)}
    result.update(events)
    return result


def export(project, request):
    target = application(project, request)
    project.export_xml(target.get_children(False), request["output"], True)
    return {"objects": listing(project)}


def severity(message):
    """error, warning or info; None for CODESYS's progress lines (severity Text)."""
    value = text(getattr(message, "severity", "")).lower()
    if "error" in value or "fatal" in value:
        return "error"
    if "warn" in value:
        return "warning"
    if "info" in value:
        return "info"
    return None


def position(message):
    value = getattr(message, "position", None)
    try:
        if value is None or int(value) < 0:
            return None
    except (TypeError, ValueError):
        pass
    return text(value)


def build(project, request):
    missing = [item["path"] for item in devices(project) if not item["available"]]
    if missing:
        raise Answer("refused", "device-description-missing", "The device description of %s is not installed in the device repository." % ", ".join(missing), devices=missing)
    target = application(project, request)
    target.build()
    diagnostics = []
    for message in resolve("system").get_message_objects(BUILD_MESSAGES) or []:
        level = severity(message)
        if level is None:
            continue
        obj = getattr(message, "object", None)
        diagnostics.append({"severity": level, "text": text(getattr(message, "text", "")), "object": name_of(obj) if obj is not None and hasattr(obj, "get_name") else text(obj), "position": position(message)})
    if any(item["severity"] == "error" for item in diagnostics):
        raise Answer("failed", "build-errors", "The build reported errors.", diagnostics=diagnostics, application=name_of(target))
    target.generate_code()
    project.save()
    target.create_boot_application(request["bootApplication"])
    return {"diagnostics": diagnostics, "application": name_of(target)}


def classify(error):
    message = text(error) or ""
    lower = message.lower()
    if "licen" in lower:
        return Answer("refused", "licence-missing", message)
    if "access" in lower or "denied" in lower or "user management" in lower or "password" in lower:
        return Answer("refused", "access-denied", message)
    return Answer("failed", "runtime-unavailable", message)


def runtime(project, request):
    operation = request["operation"]
    target = request["target"]
    found = devices(project)
    if not found:
        raise Answer("refused", "device-missing", "The project has no device to connect.")
    device = found[0]["object"]
    engine = resolve("online")
    online_device = engine.create_online_device(device)
    app = application(project, request)
    online_app = engine.create_online_application(app)
    missing = ["online device." + name for name in ONLINE_DEVICE if not hasattr(online_device, name)]
    missing += ["online application." + name for name in ONLINE_APPLICATION if not hasattr(online_app, name)]
    if missing:
        raise Answer("refused", "api-incompatible", "This CODESYS scripting interface lacks %s; nothing was connected." % ", ".join(missing), api=missing)
    gateways = [gateway for gateway in engine.gateways if text(getattr(gateway, "name", "")) == target["gateway"]]
    if not gateways:
        raise Answer("refused", "gateway-unknown", "CODESYS has no gateway named %s." % target["gateway"])
    device.set_gateway_and_address(gateways[0].guid, target["address"])
    option = resolve("OnlineChangeOption")
    try:
        online_device.connect()
        name = text(online_device.device_name)
        online_device.disconnect()
    except AttributeError:
        raise
    except Exception as error:  # noqa: BLE001 - mapped to licence, access or unavailable
        raise classify(error)
    if name != target["deviceName"]:
        raise Answer("refused", "target-identity-mismatch", "The device answers as %s, not %s." % (name, target["deviceName"]), deviceName=name)

    def state():
        return {"deviceName": name, "applicationState": text(online_app.application_state).lower(), "applicationIdentity": text(online_app.application_identity), "matchesBuild": text(online_app.application_identity) == request["expectedIdentity"]}

    try:
        online_app.login(option.Keep, False)
    except Exception as error:  # noqa: BLE001
        raise classify(error)
    try:
        current = state()
        if operation == "download":
            if current["applicationState"] == "run":
                raise Answer("refused", "runtime-running", "The application on the runtime is running; stop it first.", runtime=current)
            online_app.logout()
            try:
                online_app.login(option.Never, False)
            except Exception as error:  # noqa: BLE001 - the download may have started: never reported as refused
                answer = classify(error)
                answer.status = "failed"
                raise answer
        elif operation == "start":
            if not current["matchesBuild"]:
                raise Answer("refused", "application-mismatch", "The runtime does not hold the application of this build; download it first.", runtime=current)
            online_app.start()
        elif operation == "stop":
            online_app.stop()
        return {"runtime": state()}
    finally:
        try:
            online_app.logout()
        except Exception:  # noqa: BLE001 - already logged out
            pass


HANDLERS = {"inspect": inspect, "import": do_import, "export": export, "build": build, "login": runtime, "download": runtime, "start": runtime, "stop": runtime}


def write(path, document):
    data = json.dumps(document, ensure_ascii=True, indent=1, sort_keys=True)
    if not isinstance(data, TEXT):
        data = data.decode("ascii")
    with io.open(path + ".tmp", "w", encoding="utf-8", newline="\n") as handle:
        handle.write(data)
    if os.path.exists(path):
        os.remove(path)
    os.rename(path + ".tmp", path)


def main():
    with io.open(os.environ["VERA_CODESYS_REQUEST"], "r", encoding="utf-8") as handle:
        request = json.loads(handle.read())
    operation = request["operation"]
    response = {"format": 1, "kind": "vera-codesys-response", "operation": operation, "status": "ok", "api": []}
    try:
        missing = [name for name in NEEDS[operation] if resolve(name) is None]
        if missing:
            raise Answer("refused", "api-incompatible", "This CODESYS scripting interface lacks %s." % ", ".join(missing), api=missing)
        project = resolve("projects").open(request["project"])
        try:
            response.update(HANDLERS[operation](project, request))
        finally:
            try:
                project.close()
            except Exception:  # noqa: BLE001
                pass
    except Answer as answer:
        response.update(answer.fields)
        response.update({"status": answer.status, "code": answer.code, "message": answer.message})
    except AttributeError as error:
        response.update({"status": "refused", "code": "api-incompatible", "message": "The scripting interface lacks a name: %s" % text(error)})
    except Exception as error:  # noqa: BLE001 - reported, never retried
        response.update({"status": "failed", "code": "script-error", "message": "%s: %s" % (type(error).__name__, text(error))})
    write(request["response"], response)


main()
