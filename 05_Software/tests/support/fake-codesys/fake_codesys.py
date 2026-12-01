"""A CODESYS Development System stand-in for tests/plugins/codesys.test.ts.

make_exe.py packs this file into a real CODESYS.exe (pip's distlib launcher with an appended zip), placed in a fake
`CODESYS <version>/CODESYS/Common/` folder. Like CODESYS with `--noUI --runscript=<file>`, it runs the given script
with the scripting names (`projects`, `online`, `system`, `device_repository`, `OnlineChangeOption`,
`ConflictResolve`, `ImportReporter`) as builtins and as a `scriptengine` module. The API follows the shapes the
plugin's spec describes (the engineering part as CODESYS 3.5.22.50 showed them on 2026-12-01: build messages from
`system.get_message_objects` with severity Text for progress lines and an integer position, gateways selected by
GUID); it is written here from that description and imports nothing from the plugin.

A project file is JSON (`fake-codesys-project`): objects with guid, name, type GUID, parent guid and, for a device,
its identification. The runtime is a JSON state file. VERA_FAKE_CODESYS names a scenario:
`{"repository": [{type, id, version}], "runtime": "<state file>", "faults": [...]}`. Faults: `api-missing:<dotted
name>`, `hang`, `licence-missing`, `access-denied`, `runtime-unavailable`, `lose-object`, `export-skip:<name>`,
`build-error`, `incomplete-install`, `download-error`. Every launch appends `{"launch": {...}}` and every API effect `{"call": ...}` to
`<scenario>.calls.jsonl`.
"""

import builtins
import hashlib
import json
import os
import sys
import time
import types
import uuid
import xml.etree.ElementTree as ET

TC6 = "http://www.plcopen.org/xml/tc6_0201"
EXPORT_TC6 = "http://www.plcopen.org/xml/tc6_0200"
POU = "6f9dac99-8de1-4efc-8465-68ac443b7d08"
DUT = "2db5746d-d284-4425-9f7f-2663a34b0ebc"
GVL = "ffbfa93a-b94d-45fc-a329-229860183b1d"
APPLICATION = "639b491f-5557-464c-af91-1471bac9f549"
DEVICE = "225bfe47-7336-4dbc-9419-4105a7c831fa"
LIBMAN = "adb5cb65-8e1d-4a00-b70a-375ea27582f3"
BUILD_CATEGORY = "97f48d64-a2a3-4856-b640-75c046e37ea9"
GATEWAY_GUID = "c0000000-0000-4000-8000-000000000001"

SCENARIO_PATH = os.environ.get("VERA_FAKE_CODESYS", "")
SCENARIO = {}
CALLS = SCENARIO_PATH + ".calls.jsonl"


def record(entry):
    if SCENARIO_PATH:
        with open(CALLS, "a", encoding="utf-8") as handle:
            handle.write(json.dumps(entry) + "\n")


def faults():
    return SCENARIO.get("faults", [])


def fault_value(prefix):
    return [item[len(prefix) :] for item in faults() if item.startswith(prefix)]


class Enum:
    def __init__(self, name):
        self.name = name

    def __str__(self):
        return self.name

    def __eq__(self, other):
        return isinstance(other, Enum) and other.name == self.name

    def __hash__(self):
        return hash(self.name)


class OnlineChangeOption:
    Never = Enum("Never")
    Force = Enum("Force")
    Try = Enum("Try")
    Keep = Enum("Keep")


class ConflictResolve:
    Skip = Enum("Skip")
    Replace = Enum("Replace")
    Copy = Enum("Copy")


class ImportReporter:
    def error(self, message):
        pass

    def warning(self, message):
        pass

    def resolve_conflict(self, obj):
        return ConflictResolve.Skip

    def added(self, obj):
        pass

    def replaced(self, obj):
        pass

    def skipped(self, obj):
        pass

    @property
    def aborting(self):
        return False


class Identification:
    def __init__(self, raw):
        self.type = raw["type"]
        self.id = raw["id"]
        self.version = raw["version"]


class FakeObject:
    def __init__(self, project, raw):
        self._project = project
        self._raw = raw

    def get_name(self):
        return self._raw["name"]

    @property
    def guid(self):
        return self._raw["guid"]

    @property
    def type(self):
        return self._raw["type"]

    @property
    def parent(self):
        guid = self._raw.get("parent")
        return self._project._object(guid) if guid else self._project

    @property
    def is_device(self):
        return self._raw["type"] == DEVICE

    def get_children(self, recursive=False):
        return self._project._children(self.guid, recursive)

    def get_device_identification(self):
        if not self.is_device:
            raise TypeError("not a device")
        return Identification(self._raw["device"])

    def get_libraries(self):
        return [types.SimpleNamespace(name=name) for name in self._raw.get("libraries", [])]

    def set_gateway_and_address(self, gateway, address):
        if gateway != GATEWAY_GUID:
            raise SystemError("Guid should contain 32 digits with 4 dashes (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx).")
        record({"call": "set_gateway_and_address", "gateway": gateway, "address": address})
        self._project._target = (gateway, address)

    # application
    def build(self):
        record({"call": "build"})
        self._project._built = True

    def generate_code(self):
        record({"call": "generate_code"})

    def create_boot_application(self, path):
        record({"call": "create_boot_application"})
        with open(path, "wb") as handle:
            handle.write(self._project._boot_bytes())

    def import_xml(self, reporter, path):
        record({"call": "import_xml"})
        self._project._import(self, reporter, path)


class FakeProject:
    def __init__(self, path):
        self.path = path
        with open(path, encoding="utf-8") as handle:
            self._data = json.load(handle)
        if self._data.get("kind") != "fake-codesys-project":
            raise IOError("not a project")
        self._target = None
        self._built = False

    def _object(self, guid):
        for raw in self._data["objects"]:
            if raw["guid"] == guid:
                return FakeObject(self, raw)
        return None

    def _children(self, parent, recursive):
        found = []
        for raw in self._data["objects"]:
            if raw.get("parent") == parent:
                found.append(FakeObject(self, raw))
                if recursive:
                    found.extend(self._children(raw["guid"], True))
        return found

    def get_children(self, recursive=False):
        return self._children(None, recursive)

    @property
    def active_application(self):
        for raw in self._data["objects"]:
            if raw["type"] == APPLICATION:
                return FakeObject(self, raw)
        return None

    def save(self):
        record({"call": "save"})
        with open(self.path, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(self._data, handle, indent=1, sort_keys=True)

    def close(self):
        pass

    def _boot_bytes(self):
        canonical = json.dumps(self._data["objects"], sort_keys=True).encode("utf-8")
        return b"FAKE-CODESYS-BOOTAPP\n" + hashlib.sha256(canonical).hexdigest().encode("ascii") + b"\n"

    def _import(self, application, reporter, path):
        root = ET.parse(path).getroot()
        names = [(element.get("name"), POU) for element in root.iter("{%s}pou" % TC6)]
        names += [(element.get("name"), DUT) for element in root.iter("{%s}dataType" % TC6)]
        # As CODESYS 3.5.22.50: an application's global variable lists come from CODESYS's own addData entry, and a
        # PLCopen configuration is not accepted under an application.
        for data in root.iter("{%s}data" % TC6):
            if data.get("name") == "http://www.3s-software.com/plcopenxml/globalvars":
                names += [(element.get("name"), GVL) for element in data.findall("{%s}globalVars" % TC6)]
        for element in root.iter("{%s}configuration" % TC6):
            reporter.error("Object '%s' is not accepted by parent object, or invalid (e. g. missing plugin or device description)." % element.get("name"))
        under = application.guid
        for name, kind in names:
            existing = [raw for raw in self._data["objects"] if raw["name"] == name and raw["type"] in (POU, DUT, GVL)]
            if existing:
                resolution = reporter.resolve_conflict(FakeObject(self, existing[0]))
                if resolution == ConflictResolve.Replace:
                    existing[0]["text"] = "imported"
                    reporter.replaced(FakeObject(self, existing[0]))
                else:
                    reporter.skipped(FakeObject(self, existing[0]))
                continue
            raw = {"guid": str(uuid.uuid4()), "name": name, "type": kind, "parent": under}
            self._data["objects"].append(raw)
            reporter.added(FakeObject(self, raw))
        if "lose-object" in faults():
            for raw in list(self._data["objects"]):
                if raw["type"] == GVL:
                    self._data["objects"].remove(raw)
                    break

    def export_xml(self, objects, path, recursive=False):
        record({"call": "export_xml"})
        skip = set(fault_value("export-skip:"))
        TC6 = EXPORT_TC6  # CODESYS 3.5.22.50 exports PLCopen TC6 2.00
        ET.register_namespace("", TC6)
        project = ET.Element("{%s}project" % TC6)
        types_ = ET.SubElement(project, "{%s}types" % TC6)
        data_types = ET.SubElement(types_, "{%s}dataTypes" % TC6)
        pous = ET.SubElement(types_, "{%s}pous" % TC6)
        listed = []
        for obj in objects:
            listed.append(obj)
            if recursive:
                listed.extend(obj.get_children(True))
        add = ET.SubElement(ET.SubElement(project, "{%s}addData" % TC6), "{%s}data" % TC6, {"name": "http://www.3s-software.com/plcopenxml/globalvars", "handleUnknown": "implementation"})
        for obj in listed:
            if obj.get_name() in skip:
                continue
            if obj.type == POU:
                ET.SubElement(pous, "{%s}pou" % TC6, {"name": obj.get_name(), "pouType": "program"})
            elif obj.type == DUT:
                ET.SubElement(data_types, "{%s}dataType" % TC6, {"name": obj.get_name()})
            elif obj.type == GVL:
                ET.SubElement(add, "{%s}globalVars" % TC6, {"name": obj.get_name()})
        ET.ElementTree(project).write(path, encoding="utf-8", xml_declaration=True)


class Projects:
    def __init__(self):
        self.primary = None

    def open(self, path, password=None, primary=True):
        record({"call": "projects.open"})
        project = FakeProject(path)
        self.primary = project
        return project


class Message:
    def __init__(self, severity, text, obj, position):
        self.severity = Enum(severity)
        self.text = text
        self.object = obj
        self.position = position


class System:
    def get_message_objects(self, category):
        if category != BUILD_CATEGORY:
            return []
        project = PROJECTS.primary
        if project is None or not project._built:
            return []
        prg = next((FakeObject(project, raw) for raw in project._data["objects"] if raw["type"] == POU), None)
        messages = [Message("Text", "------ Build started: Application: Device.Application -------", None, -1)]
        messages.append(Message("Warning", "C0373: unused variable 'spare'", prg, 12))
        if "build-error" in faults():
            messages.append(Message("Error", "C0032: cannot convert type 'BOOL' to type 'INT'", prg, 7))
        messages.append(Message("Text", "Compile complete", None, -1))
        return messages


class DeviceRepository:
    def get_device(self, identification):
        for raw in SCENARIO.get("repository", []):
            if (raw["type"], raw["id"], raw["version"]) == (identification.type, identification.id, identification.version):
                return raw
        return None


def runtime_state():
    with open(SCENARIO["runtime"], encoding="utf-8") as handle:
        return json.load(handle)


def save_runtime(state):
    with open(SCENARIO["runtime"], "w", encoding="utf-8", newline="\n") as handle:
        json.dump(state, handle, indent=1, sort_keys=True)


def reach():
    if "runtime-unavailable" in faults():
        raise IOError("The gateway could not reach the device at the configured address.")
    if not SCENARIO.get("runtime"):
        raise IOError("No device found.")


class OnlineDevice:
    def __init__(self, device):
        self.device = device
        self.connected = False

    def connect(self):
        record({"call": "device.connect"})
        reach()
        self.connected = True

    @property
    def device_name(self):
        return runtime_state()["deviceName"]

    def disconnect(self):
        self.connected = False


class OnlineApplication:
    def __init__(self, application):
        self.application = application
        self.logged_in = False

    def login(self, option, delete_foreign_apps):
        record({"call": "login", "option": str(option)})
        reach()
        if "licence-missing" in faults():
            raise RuntimeError("No valid license found for the runtime system (demo mode expired).")
        if "access-denied" in faults():
            raise RuntimeError("Access denied: the device requires user management login.")
        self.logged_in = True
        if option == OnlineChangeOption.Never and "download-error" in faults():
            record({"call": "download-started"})
            raise RuntimeError("Access to the file PlcLogic/Application/Application.app was denied during the download.")
        if option == OnlineChangeOption.Never:
            state = runtime_state()
            boot = self.application._project._boot_bytes()
            state["application"] = {"name": self.application.get_name(), "identity": hashlib.sha256(boot).hexdigest()}
            state["state"] = "stop"
            save_runtime(state)
            record({"call": "download"})

    @property
    def application_state(self):
        return Enum(runtime_state().get("state", "none"))

    @property
    def application_identity(self):
        application = runtime_state().get("application")
        return application["identity"] if application else None

    def start(self):
        record({"call": "start"})
        state = runtime_state()
        state["state"] = "run"
        save_runtime(state)

    def stop(self):
        record({"call": "stop"})
        state = runtime_state()
        state["state"] = "stop"
        save_runtime(state)

    def logout(self):
        record({"call": "logout"})
        self.logged_in = False


class Online:
    gateways = [types.SimpleNamespace(name="Gateway-1", guid=GATEWAY_GUID)]

    def create_online_application(self, application):
        return OnlineApplication(application)

    def create_online_device(self, device):
        return OnlineDevice(device)


PROJECTS = Projects()


def engine_module():
    module = types.ModuleType("scriptengine")
    names = {
        "projects": PROJECTS,
        "online": Online(),
        "system": System(),
        "device_repository": DeviceRepository(),
        "OnlineChangeOption": OnlineChangeOption,
        "ConflictResolve": ConflictResolve,
        "ImportReporter": ImportReporter,
    }
    for dotted in fault_value("api-missing:"):
        head, _, attribute = dotted.partition(".")
        if attribute:
            names[head] = types.SimpleNamespace(**{key: getattr(names[head], key) for key in dir(names[head]) if not key.startswith("_") and key != attribute})
        else:
            names.pop(head, None)
    for key, value in names.items():
        setattr(module, key, value)
        setattr(builtins, key, value)
    return module


def main():
    global SCENARIO
    if SCENARIO_PATH:
        with open(SCENARIO_PATH, encoding="utf-8") as handle:
            SCENARIO = json.load(handle)
    argv = sys.argv[1:]
    script = next((value[len("--runscript=") :] for value in argv if value.startswith("--runscript=")), None)
    profile = next((value[len("--profile=") :] for value in argv if value.startswith("--profile=")), None)
    script_sha = None
    if script and os.path.isfile(script):
        with open(script, "rb") as handle:
            script_sha = hashlib.sha256(handle.read()).hexdigest()
    request = os.environ.get("VERA_CODESYS_REQUEST")
    operation = None
    if request and os.path.isfile(request):
        with open(request, encoding="utf-8") as handle:
            operation = json.load(handle).get("operation")
    record({"launch": {"argv": argv, "pid": os.getpid(), "scriptSha256": script_sha, "operation": operation}})
    common = os.path.join(os.path.dirname(os.path.abspath(sys.argv[0])))
    profiles = os.path.join(os.path.dirname(common), "Profiles")
    if profile is None or not os.path.isfile(os.path.join(profiles, profile + ".profile.xml")):
        sys.stderr.write("Profile not found.\n")
        return 1
    if "--noUI" not in argv or script is None:
        sys.stderr.write("The stand-in only runs scripts without UI.\n")
        return 1
    if "incomplete-install" in faults():
        # What CODESYS 3.5.22.50 printed on 2026-12-01 before its first start with administrator rights.
        sys.stdout.write("Found incomplete deferred plug-in installations. Restart with admin rights to complete these.\n")
        return 1
    if "hang" in faults():
        while True:
            time.sleep(0.2)
    sys.modules["scriptengine"] = engine_module()
    with open(script, encoding="utf-8") as handle:
        source = handle.read()
    code = compile(source, script, "exec")
    exec(code, {"__name__": "__main__", "__file__": script})
    return 0
