---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "Relais fetch Node : ne jamais recopier Content-Length après décompression automatique"
type: piege
notes: "[[INDEX]], [[CONTEXTE]]"
source: "scripts/site-worker.mjs ; mesure relais /api/atlas/roads 2026-12-16"
statut: apprentissage
---

# Relais fetch Node : ne jamais recopier Content-Length après décompression automatique

Avec fetch Node/undici, le corps est décompressé (gzip) mais l'en-tête Content-Length amont peut rester celui du flux compressé. Le recopier dans la Response relayée coupe le flux : qtvDir.xml faisait 1 247 045 octets et 1203 siteMeasurements en direct, mais seulement 25 373 octets et 23 sites via le relais local. Supprimer Content-Length (laisser le chunked) rétablit le corps entier ; refDir.csv 107 148 octets et content.xml 1,7 Mo passent aussi. Vérifier les tailles et compteurs avant/après le relais.
