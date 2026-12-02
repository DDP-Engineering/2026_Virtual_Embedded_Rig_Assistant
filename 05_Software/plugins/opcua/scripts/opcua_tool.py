# /// script
# requires-python = ">=3.11"
# dependencies = ["asyncua==2.1.0"]
# ///
"""Bounded OPC UA client operations on a declared server for VERA (program `opcua-tool` of the opcua plugin).

Operations: capabilities, endpoints, browse, read, subscribe, write, call, release. The server is declared in
lab/resources.json ($OPCUA_REGISTRY, kind opcua-server) and its nodes, security and limits in a profile file. The
server certificate is always pinned, the declared security policy is never replaced by another, nodes are resolved by
namespace URI, and a write or method call is never sent twice. Exit codes: 0 pass, 1 fail, 2 blocked before any
server effect, 3 incomplete or error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from opcua_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
