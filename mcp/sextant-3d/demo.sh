#!/usr/bin/env bash
# A real MCP session, piped into the server: initialize → tools/list → calls.
#
#   ./mcp/sextant-3d/demo.sh [chemin-du-svg] [base-du-pont]
#
# The first argument defaults to artifacts/revit-3d.svg; the second is the
# Revit bridge to read for `revit_geometrie_lire` (default 127.0.0.1:4191).
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SORTIE="${1:-artifacts/revit-3d.svg}"
PONT="${2:-http://127.0.0.1:4191/mcp}"

{
  printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"demo.sh","version":"0"}}}'
  printf '%s\n' '{"jsonrpc":"2.0","method":"notifications/initialized"}'
  printf '%s\n' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
  printf '%s\n' '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"bibliotheque_lister","arguments":{}}}'
  printf '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"revit_geometrie_lire","arguments":{"base":"%s"}}}\n' "$PONT"
  printf '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"revit_rendre_3d","arguments":{"source":"fixture","sortie":"%s"}}}\n' "$SORTIE"
} | node "$RACINE/mcp/sextant-3d/server.mjs" --base "$PONT"

echo
echo "SVG : $RACINE/$SORTIE ($(wc -c < "$RACINE/$SORTIE") octets)"
