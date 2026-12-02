"""PostCompact / SessionEnd: forget which rules were injected this session.

After a compaction the injected rule text is gone from context, so the next matching edit should
inject it again.
"""
from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from _hooklib import read_input


def main() -> None:
    session = read_input().get("session_id")
    if not session:
        return
    shutil.rmtree(Path(tempfile.gettempdir()) / "mekhor-rules" / session[:40], ignore_errors=True)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
