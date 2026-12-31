"""Started by FreeCAD's window program: runs <folder>/do.py whenever it appears and writes what it prints to do.out."""
import contextlib
import io
import os
import traceback

import FreeCAD
import FreeCADGui
from PySide import QtCore

FOLDER = os.environ["VERA_TEST_WINDOW_FOLDER"]
SCOPE = {"App": FreeCAD, "Gui": FreeCADGui, "FOLDER": FOLDER}


def tick():
    path = os.path.join(FOLDER, "do.py")
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as handle:
        code = handle.read()
    os.remove(path)
    printed = io.StringIO()
    with contextlib.redirect_stdout(printed):
        try:
            exec(code, SCOPE)
        except Exception:
            traceback.print_exc(file=printed)
    with open(os.path.join(FOLDER, "do.tmp"), "w", encoding="utf-8") as handle:
        handle.write(printed.getvalue())
    os.replace(os.path.join(FOLDER, "do.tmp"), os.path.join(FOLDER, "do.out"))


FreeCAD.veraTestTimer = QtCore.QTimer()
FreeCAD.veraTestTimer.timeout.connect(tick)
FreeCAD.veraTestTimer.start(100)
