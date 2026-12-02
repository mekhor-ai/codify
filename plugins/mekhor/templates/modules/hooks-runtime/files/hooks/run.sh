#!/usr/bin/env bash
# Runs a mekhor hook script with whichever Python 3.8+ this machine has.
# Usage (from hooks.json): bash "${CLAUDE_PLUGIN_ROOT}/hooks/run.sh" <script.py> [args...]
#
# python3 / python / py are tried in turn. The version probe also skips the Windows Store
# "python3" stub, which exists on PATH but only opens the Store. With no usable Python the hook
# exits 0: a missing interpreter must never block the person's work.
dir="$(cd "$(dirname "$0")" && pwd)"
script="$1"; shift
for py in python3 python py; do
  if command -v "$py" >/dev/null 2>&1 \
     && "$py" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' >/dev/null 2>&1; then
    exec "$py" "$dir/scripts/$script" "$@"
  fi
done
exit 0
