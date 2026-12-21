import sys

import pcbnew  # noqa: E402

board = pcbnew.LoadBoard(sys.argv[1])
sys.exit(0 if pcbnew.ExportSpecctraDSN(board, sys.argv[2]) else 1)
