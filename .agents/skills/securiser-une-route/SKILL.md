---
name: securiser-une-route
description: Poser ou modifier une route, un accès propriétaire, une clé ou un secret dans Sextant sans élargir la surface — autorisation, même origine, coffre de clés, isolation de compte. À utiliser pour toute nouvelle API, tout accès owner-only, tout réglage de host/proxy ou toute manipulation d'identifiants.
---

# Sécuriser une route

## Autorisation

- Le niveau plateforme est propriétaire : `GET /api/businesses/platform` répond
  **403** sans `GEV_OWNER_ACCESS=1`, et un démarrage explicite ignore
  `GEV_BUSINESS_AGENTS=0` — cliquer « démarrer » est une intention réelle.
- Les mutations vérifient la même origine (rafraîchissement macro, cycle mondial,
  file visuelle, réglages de clés).
- Les routes de carte comparent l'`Origin` du navigateur au `Host` vu par le
  serveur : derrière un proxy, transmettre le `Host` d'origine et
  `X-Forwarded-Proto`.

## Clés et secrets

- Une clé permanente reste sur le serveur local ; le navigateur ne reçoit qu'un
  identifiant de session court et à usage unique.
- Provider Settings n'accepte que la boucle locale ou un pair de confiance
  déclaré. En publication large, poser `GEV_KEY_SETUP_TRUSTED_PEERS=none`.
- Nom d'hôte servi : `GEV_ALLOWED_HOSTS` avec le nom exact ; les jokers à point
  initial sont ignorés volontairement.
- `.env` et `pinokio/ENVIRONMENT` sont ignorés par Git et rendus accessibles au
  seul propriétaire **avant** l'écriture d'un secret. Jamais dans un commit, un
  log, une capture ou un lien de partage.
- Les clés côté navigateur (Google Maps, Cesium ion) se restreignent chez le
  fournisseur ; l'app ne peut pas le faire à leur place.

## Isolation de compte

- Chaque table et chaque requête prennent `account`. Un identifiant fourni par
  le client ne fait jamais autorité : il ne permet ni lecture, ni lancement, ni
  modification, ni suppression depuis un autre compte.
- Un agent micro lit la base mère par `globalStore.search` : aucune méthode
  d'écriture, jamais dans `companies`.

## Pièges

- Un 200 n'est pas une autorisation : vérifier le 403 attendu, pas seulement le
  chemin heureux.
- Sous le réseau pont Docker par défaut, tous les clients arrivent par l'adresse
  de la passerelle : ils partagent un seau de limitation et cette adresse ne
  doit pas être crue pour Provider Settings.
- Un hôte public rend le `.env` lisible par quiconque utilise l'app : c'est un
  cas de publication large, pas un réglage anodin.
- Ne pas affaiblir une vérification de redirection ou d'émetteur pour faire
  passer un test : diagnostiquer d'abord.

## Où lire

`SECURITY.md` (modèle de menace), `docs/PUBLIC-ACCESS.md`,
`docs/ADMIN-CONNECTIONS.md` (coffre chiffré), `server/security/publicAccess.js`.
