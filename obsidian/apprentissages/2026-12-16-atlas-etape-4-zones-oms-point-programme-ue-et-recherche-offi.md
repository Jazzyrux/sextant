---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — étape 4 : zones OMS, point programme UE et recherche officielle stricte"
type: best_practice
notes: "[[CONTEXTE]], [[INDEX]]"
source: "scripts/atlas-derive-points.mjs; tests/atlas-derive-points.test.mjs"
statut: apprentissage
---

# ATLAS — étape 4 : zones OMS, point programme UE et recherche officielle stricte

Les fiches bloquées se débloquent sans table en dur ni siège inventé.

- OMS : les zones (région, AFRO, échelle mondiale) sont construites à l’exécution depuis Natural Earth 1:110m admin_0 (CONTINENT, SUBREGION, REGION_UN, REGION_WB), la liste officielle OMS AFRO et le paquet Natural Earth 1:10m local. Une preuve `zone` porte le nom de la zone, la source géométrique, l’emprise, le libellé source et la précision « point de région, pas de pays » (ou « point d’échelle mondiale, pas un pays »). Un point de zone ne doit jamais fusionner avec un lieu géocodé du même nom : la clé de groupe distingue `zone:` de `lieu:`.
- OMS : les lieux du corps de la page (réunion à Genève) sont lus avant la recherche ; la recherche Internet n’est tentée que pour un titre locatif, un titre « Statement ... WHO » ou un corps vide, et n’accepte qu’une page live who.int. Côte d’Ivoire (2002) est retrouvée par le résultat officiel OMS 2003DON148 ; Swine influenza donne Mexico et États-Unis depuis la déclaration officielle. Restent 4 blocages nommés (TSE, multi-pays sans zone unique, Surveillance Standards, H5N1 épidémiologie) faute de pays ou de zone unique dans la page.
- UE : le registre officiel XML fournit adresses, nationalités, lieux de naissance et remarques explicitement localisées (« Place of registration », « X-based »), avec géocodage de la ville si le pays est inconnu. La recherche Internet n’est retenue que sur un champ étiqueté explicite, une source officielle UE/ONU/OMS et un titre de résultat qui nomme l’entité ; les agrégateurs tiers sont ignorés. À défaut, le point programme est ancré sur l’adresse officielle de l’Office des publications de l’UE lue à l’exécution (https://op.europa.eu/en/web/about-us/contact-us), avec preuve `programme` (URL, extrait, lieu retenu, mention « pas le siège »).
- Résultat de l’étape : maladie 3208/3212 posés (4 bloqués nommés), sanctions UE 6443/6443 posés (0 bloqué, dont 98 entités en point programme et 22 par champs du registre) ; 22 tests verts, nbval 8/8 à 100/100, lint:atlas, boundaries, build et 46 tests MCP verts.
