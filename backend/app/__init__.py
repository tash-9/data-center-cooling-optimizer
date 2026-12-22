"""Cloud backend package. Version grows one lecture at a time."""

import sys
from pathlib import Path

VERSION = "0.3.0-week3"

_PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))
