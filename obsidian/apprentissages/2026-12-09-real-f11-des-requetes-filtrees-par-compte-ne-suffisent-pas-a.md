---
date: 2026-12-09
session: "conversion-atlas-obsidian-20261209"
sujet: "REAL-F11 — Des requêtes filtrées par compte ne suffisent pas à un service public multicomptes"
type: fait_verifie
notes: "[[execution/conception/corrections/REAL-F11]]"
source: "https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/micro.js#L294-L319 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/providers/businesses.js#L563-L579 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/providers/businesses.js#L586-L598 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/server/security/publicAccess.js#L10-L21 ; https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/server/security/publicAccess.js#L370-L377 ; PDF global p. 26, 32, 35"
statut: apprentissage
---

# REAL-F11 — Des requêtes filtrées par compte ne suffisent pas à un service public multicomptes

Périmètre : observé.

Le store micro-agents filtre bien plusieurs requêtes par account. Le résolveur courant tire cependant le compte de l’instance de facturation, avec un contrôle local owner. Le middleware public se décrit explicitement comme une protection pour un opérateur unique ; il propose une session propriétaire. Ces briques constituent une base utile, mais ne démontrent pas une identité utilisateur et une isolation tenant complètes de bout en bout pour plusieurs clients publics.

Conséquence proposée : Préserver les filtres account, puis éprouver la chaîne identité authentifiée → compte → ressource → action → audit. Définir la cible mono-opérateur ou SaaS avant d’ajouter une gestion d’utilisateurs ; tester explicitement deux comptes, les ressources devinées et les rôles de service.
