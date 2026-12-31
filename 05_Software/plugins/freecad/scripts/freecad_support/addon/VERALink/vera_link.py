"""VERA Link: a pipe of the current user over which VERA asks what is open and selected in this FreeCAD window."""
import hashlib
import json
import os
import sys
import tempfile
import time

import FreeCAD
import FreeCADGui
from PySide import QtCore, QtNetwork, QtWidgets

import vera_link_answers

FORMAT = 1
MESSAGE_LIMIT = 256 * 1024
MESSAGE_SECONDS = 5
FOLDER = os.path.dirname(os.path.abspath(__file__))
OFF = os.path.join(FOLDER, "off")
OWN = ("InitGui.py", "vera_link.py", "vera_link_answers.py", "vera_link_apply.py")
SHARED = ("vera_facts.py", "vera_modify.py", "vera_ops.py", "vera_script.py")  # what makes the same change on a copy
TEXTS = {
    "English": ("VERA can see what is open and selected in this window, and change a document after your approval. Click to switch this off.", "VERA cannot see this window. Click to switch this on.",
                "VERA Link could not start: {}"),
    "German": ("VERA kann sehen, was in diesem Fenster offen und ausgewählt ist, und nach Ihrer Freigabe ein Dokument ändern. Zum Ausschalten klicken.", "VERA sieht dieses Fenster nicht. Zum Einschalten klicken.",
               "VERA Link konnte nicht starten: {}"),
    "French": ("VERA peut voir ce qui est ouvert et sélectionné dans cette fenêtre, et modifier un document après votre approbation. Cliquez pour désactiver.", "VERA ne voit pas cette fenêtre. Cliquez pour activer.",
               "VERA Link n’a pas pu démarrer : {}"),
    "Romanian": ("VERA poate vedea ce este deschis și selectat în această fereastră și poate modifica un document după aprobarea ta. Clic pentru a opri.", "VERA nu vede această fereastră. Clic pentru a porni.",
                 "VERA Link nu a putut porni: {}"),
}


def digest(folder):
    """The version of the add-on: a hash of its files."""
    total = hashlib.sha256()
    for name in OWN + SHARED:
        with open(os.path.join(folder, name), "rb") as handle:
            total.update(name.encode() + b"\0" + handle.read() + b"\0")
    return total.hexdigest()[:12]


def pipe_name(pid):
    if sys.platform == "win32":
        return f"vera-freecad-{pid}"
    runtime = f"/run/user/{os.getuid()}"
    return os.path.join(runtime if os.path.isdir(runtime) else tempfile.gettempdir(), f"vera-freecad-{os.getuid()}-{pid}")


class Link(QtCore.QObject):
    def __init__(self, parent):
        super().__init__(parent)
        self.addon = digest(FOLDER)
        self.server = QtNetwork.QLocalServer(self)
        self.server.setSocketOptions(QtNetwork.QLocalServer.UserAccessOption)
        self.server.newConnection.connect(self.connected)
        language = FreeCAD.ParamGet("User parameter:BaseApp/Preferences/General").GetString("Language", "English")
        self.texts = TEXTS.get(language, TEXTS["English"])
        bar = parent.addToolBar("VERA Link")
        bar.setObjectName("VERALink")
        self.switch = bar.addAction("VERA")
        self.switch.setCheckable(True)
        self.switch.setChecked(not os.path.exists(OFF))
        self.switch.toggled.connect(self.switched)
        self.listen(self.switch.isChecked())

    def switched(self, on):
        self.listen(on)
        try:
            if not on:
                open(OFF, "w").close()
            elif os.path.exists(OFF):
                os.remove(OFF)
        except OSError:
            pass  # `link remove` has deleted the folder; the switch then counts until FreeCAD is closed

    def listen(self, on):
        self.server.close()
        text = self.texts[0 if on else 1]
        if on:
            name = pipe_name(os.getpid())
            QtNetwork.QLocalServer.removeServer(name)
            if not self.server.listen(name):
                text = self.texts[2].format(self.server.errorString())
        self.switch.setToolTip(text)

    def connected(self):
        while self.server.hasPendingConnections():
            Conversation(self.server.nextPendingConnection(), self.addon)


class Conversation(QtCore.QObject):
    """One request and its answer, each a line of JSON; then the connection ends."""

    def __init__(self, socket, addon):
        super().__init__(socket)
        self.socket, self.addon, self.received, self.done = socket, addon, bytearray(), False
        socket.disconnected.connect(socket.deleteLater)
        socket.readyRead.connect(self.read)
        QtCore.QTimer.singleShot(MESSAGE_SECONDS * 1000, self.expire)
        self.read()

    def expire(self):
        if not self.done:
            self.answer({"ok": False, "code": "message", "message": f"no complete request arrived within {MESSAGE_SECONDS} s"})

    def read(self):
        if self.done:
            return
        self.received += self.socket.readAll().data()
        if len(self.received) > MESSAGE_LIMIT:
            self.answer({"ok": False, "code": "message", "message": f"the request is longer than {MESSAGE_LIMIT} bytes"})
        elif b"\n" in self.received:
            self.done = True
            self.answer(self.result(bytes(self.received).split(b"\n")[0]))

    def result(self, line):
        try:
            try:
                request = json.loads(line)
            except ValueError:
                request = None
            if not isinstance(request, dict) or request.get("format") != FORMAT:
                return {"ok": False, "code": "message", "message": f"the request is not a JSON object of format {FORMAT}"}
            if request.get("addon") != self.addon and not (request.get("addon") is None and request.get("request") in vera_link_answers.ANY_VERSION):
                return {"ok": False, "code": "addon-version", "message": "VERA brings another version of the add-on"}
            if time.time() > request["until"]:
                return {"ok": False, "code": "busy", "message": "FreeCAD was busy until the request had expired"}
            return {"ok": True, "result": vera_link_answers.answer(request)}
        except vera_link_answers.Refusal as refusal:
            return {"ok": False, "code": refusal.code, "message": str(refusal), **({"printed": refusal.printed} if refusal.printed else {})}
        except Exception as error:  # noqa: BLE001 - FreeCAD must go on, and VERA must hear what went wrong
            return {"ok": False, "code": "failed", "message": f"{type(error).__name__}: {error}"[:600]}

    def answer(self, body):
        self.done = True
        self.socket.write(json.dumps({"format": FORMAT, "addon": self.addon, "pid": os.getpid(), **body}).encode() + b"\n")
        self.socket.flush()
        self.socket.disconnectFromServer()


def start():
    """Waits for the main window, which FreeCAD shows after it has loaded its add-ons."""
    QtCore.QTimer.singleShot(0, _start)


def _start():
    window = FreeCADGui.getMainWindow()
    if window is None or not isinstance(window, QtWidgets.QMainWindow):
        QtCore.QTimer.singleShot(500, _start)
    elif window.findChild(QtWidgets.QToolBar, "VERALink") is None:
        window.veraLink = Link(window)
