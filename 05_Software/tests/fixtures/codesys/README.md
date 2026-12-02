# codesys fixtures

`pump-station.project` is not a CODESYS project: it is the JSON project format of the CODESYS stand-in
(`tests/support/fake-codesys/fake_codesys.py`), which codesys-tool treats as opaque bytes like a real `.project` file.
It holds a placeholder device (type 4096, id `0000 0004`, version 3.5.20.0), an application with a POU, a GVL, a task
configuration and a library manager. Nothing here comes from a real CODESYS installation.
