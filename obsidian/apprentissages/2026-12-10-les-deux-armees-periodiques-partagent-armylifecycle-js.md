---
date: 2026-12-10
session: "doublons groupe 5, lot 11b"
sujet: "Les deux armees periodiques partagent armyLifecycle.js"
type: decision
notes: "[[sextant]], [[agents]]"
source: "PR 51 et 52, services/starnet/agents/armyLifecycle.js"
statut: apprentissage
---

# Les deux armees periodiques partagent armyLifecycle.js

countryArmy.js et countryAcquisitionArmy.js portaient chacun sa copie de la meme minuterie : timer, interval, startedAt, runInFlight, une paire demarrage/arret, un tick saute pendant un passage en cours.

Decision : services/starnet/agents/armyLifecycle.js porte la mecanique. createArmyLifecycle() rend start({ delayMs, intervalMs, run }), stop(), et les getters running, startedAt, inFlight. Une armee garde ses reglages (intervalMs, sourceProbe, options) et son statut.

Ce qui ne change pas : stopCountryArmy et stopCountryAcquisitionArmy gardent signature et statut ; businesses.js n est pas touche. startCountryAcquisitionArmy refuse encore quand un passage est en cours : garde army.running || army.inFlight.
