---
date: 2026-12-17
session: "chat étape 21 WFS France entière"
sujet: "WFS France entière sur Workers : streamer par pages et refuser chiffré au-delà de 250 objets ou 160 Mio"
type: fait_verifie
notes: "[[INDEX]]"
source: "docs/france/FLUX-WFS.md ; déploiement req-atlas-etape21-20261217-6 ; mesures live curl du 2026-12-17"
statut: apprentissage
---

# WFS France entière sur Workers : streamer par pages et refuser chiffré au-delà de 250 objets ou 160 Mio

Sur le Worker publié, la réponse WFS linéaire France entière (bbox 1.5,42.0,7.0,49.2) doit être paginée et streamée feature par feature (découverte GetCapabilities + DescribeFeatureType, préflight count=1 sans parser la géométrie, pages adaptatives cible 8 Mio, plafonds 160 Mio et 250 objets). Mesure live : régions 200/10 objets/7 pages/37 976 440 o/7,5–9,3 s ; départements 200/65/6 pages/44 574 030 o/7,4–8,8 s ; EPCI France entière 694 objets refusé avant flux en 503 JSON chiffré maxObjects=250 (pas de troncature ni 502) car le Worker coupe un flux au-delà d’environ 70 Mo/13 s ; communes 17 464 objets refusées en 503 chiffré maxBytes=167772160/estimatedBytes=422803440 ; petite emprise EPCI 200/8 objets. Toute erreur en cours de flux ferme un JSON valide ok:false complete:false blocked chiffré.
