# The adaptor's worker: freecad-tool copies this folder into a staging folder and runs
#   freecadcmd --safe-mode worker/worker_main.py
# with VERA_FREECAD_REQUEST naming request.json. It runs inside FreeCAD's own Python, does one operation and writes
# response.json next to the request. Nothing here reads the model's folder: the model is a copy in the staging folder.
import json
import os
import sys
import time
import traceback

REQUEST = os.environ["VERA_FREECAD_REQUEST"]
BASE = os.path.dirname(REQUEST)
sys.path.insert(0, os.path.join(BASE, "worker"))
sys.dont_write_bytecode = True


def _respond(document):
    path = os.path.join(BASE, "response.json")
    with open(path + ".part", "w", encoding="utf-8") as handle:
        json.dump(document, handle, default=str)
    os.replace(path + ".part", path)


def _main():
    with open(REQUEST, encoding="utf-8") as handle:
        request = json.load(handle)
    if request.get("testSleep"):
        time.sleep(float(request["testSleep"]))
    import vera_ops

    try:
        result = vera_ops.dispatch(request)
        _respond({"ok": True, **result})
    except vera_ops.Refusal as refusal:
        _respond({"ok": False, "refused": True, "code": refusal.code, "message": str(refusal)})
    except Exception as error:  # noqa: BLE001 - every failure becomes the response
        _respond({"ok": False, "code": "engine", "message": f"{type(error).__name__}: {error}"[:600],
                  "trace": traceback.format_exc()[-4000:]})


_main()
