# Italie — numéros civiques et parcelles

Depuis la racine du dépôt, avec Python 3.10+ et curl, choisir un volume persistant suffisamment grand pour les données brutes et les GeoJSON. Prévoir de la mémoire pour un document communal décompressé. Les grandes villes peuvent nécessiter plusieurs Gio.

```sh
python3 scripts/atlas/italy_wave.py --out /data/atlas-it --codes 048017 037006 072006 015146 082053
python3 scripts/atlas/italy_wave.py --out /data/atlas-it --all --layers addresses
python3 scripts/atlas/italy_wave.py --out /data/atlas-it --all --layers parcels
```

Chaque exécution relit les empreintes SHA-256 et saute les exports valides. Après interruption, répéter la même commande. Pour actualiser les données, ajouter --refresh. Utiliser un seul processus par dossier. Les fichiers italy-wave.json décrivent le dernier lot, les fichiers *.receipt.json conservent le dernier état de chaque couche et commune. Ne publier que les exports marqués ok dont la somme correspond. Une erreur ne remplace pas un ancien GeoJSON et produit une sortie non nulle après traitement du lot.

Le référentiel des codes ISTAT est fourni par [AgID](https://cruscotto-italia.dati.gov.it/data/lookup/comuni-index.json). Les exports GeoJSON WGS84 conservent les attributs de la source avec it_comune (chaîne à six chiffres) et it_nome. Les adresses sont des points ANNCSU géoréférencés. Le nombre déclaré de civiques peut être bien supérieur. Les parcelles cadastrales INSPIRE (Agenzia delle Entrate via AgID, CC BY 4.0) excluent notamment les provinces autonomes de Trente et de Bolzano. Les filtres géométriques vérifient le type et une enveloppe large, sans validation topologique. Les empreintes bâties issues du modèle Microsoft restent une couche indépendante, traitée par italy.py. Ne pas additionner les deux sources d'adresses de Milan ni assimiler une parcelle à un bâtiment. [Documentation des sources](https://cruscotto-italia.dati.gov.it/).

Le fichier italy_wave_sample.json donne les mesures d'un lot réel. Il ne constitue pas une preuve d'ingestion nationale.
