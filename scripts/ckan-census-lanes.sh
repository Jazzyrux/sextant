#!/usr/bin/env bash
# Deux voies pour le recensement, en tâche de fond.
#
#   rapide : une tranche de moins de cinq minutes, 32 jeux en vol au départ,
#            concurrence adaptative gardée dans progress.json ;
#   lente  : les portails qui tombent (504, 502, 429, coupure), une page à la
#            fois, avec une pause entre deux essais.
#
# Usage : bash scripts/ckan-census-lanes.sh [fast|slow|both]
set -u
cd "$(dirname "$0")/.." || exit 1
which="${1:-both}"
# Chaque jeu lu garde ses ressources en mémoire : on plafonne le tas et les
# lots pour que la tranche ne meure pas sur une allocation.
export NODE_OPTIONS="--max-old-space-size=6144"

if [ "$which" = "fast" ] || [ "$which" = "both" ]; then
  for i in $(seq 1 400); do
    node scripts/ckan-census-slice.mjs --seconds 200 --timeout 8000 --chunk 300 \
      >> .gev/pipeline/ckan/slices.log 2>&1
    if grep -q '"done": true' .gev/pipeline/ckan/progress.json 2>/dev/null; then
      echo "FINI tranche $i" >> .gev/pipeline/ckan/slices.log
      break
    fi
  done
fi

if [ "$which" = "slow" ] || [ "$which" = "both" ]; then
  for i in $(seq 1 400); do
    node scripts/ckan-census-slow.mjs --pause 40000 --pages 3 >> .gev/pipeline/ckan/slow.log 2>&1
    if grep -q '"remaining": \[\]' .gev/pipeline/ckan/slow.log 2>/dev/null; then break; fi
    sleep 60
  done
fi
