/* Les 14 archétypes de décision B2B. Chaque famille en mobilise six ; chaque
 * secteur en tire cinq décisions, chacune déclinée sur quatre méthodes de
 * simulation. Les gabarits sont remplis avec le secteur, le territoire et la
 * méthode pour que la clé secteur + décision + territoire + méthode soit lisible.
 */
export const ARCHETYPES = {
  implantation: {
    decision: "Où implanter {projet} de {secteur} {dans} en priorisant « {methode} » ?",
    livrable: "Note d'implantation 12 p. avec synthèse et recommandation",
    prixBase: 2400,
    methodes: ['implantation_point', 'chalandise_captive', 'densite_concurrentielle', 'isochrones_acces', 'accessibilite_pmr', 'flux_frequentation', 'stress_foncier', 'controle_urbanisme'],
  },
  ciblage: {
    decision: "Quelles zones et clientèles de {secteur} cibler en priorité {dans} selon « {methode} » ?",
    livrable: "Note de ciblage 10 p. avec segments priorisés et plan d'action",
    prixBase: 2100,
    methodes: ['prospection_entreprises', 'scoring_risque', 'benchmark_territoires', 'calibrage_rh', 'flux_frequentation', 'chalandise_captive', 'mobilite_employes', 'tourisme_flux'],
  },
  acces: {
    decision: "Quel accès aux services de {secteur} améliorer en priorité {dans} avec « {methode} » ?",
    livrable: "Diagnostic d'accessibilité 10 p. avec carte des écarts",
    prixBase: 2300,
    methodes: ['isochrones_acces', 'mobilite_employes', 'acces_sante', 'accessibilite_pmr', 'dernier_km', 'couverture_equipements', 'tournee_terrain', 'flux_frequentation'],
  },
  risque: {
    decision: "Quels sites de {secteur} sont les plus exposés {dans}, et comment arbitrer selon « {methode} » ?",
    livrable: "Cartographie des risques et plan d'arbitrage 14 p.",
    prixBase: 2900,
    methodes: ['risque_site', 'contraintes_patrimoine', 'stress_hydrique', 'stress_foncier', 'resilience_approvisionnement', 'controle_urbanisme', 'scoring_risque', 'zap_artificialisation'],
  },
  reseau: {
    decision: "Comment réorganiser le réseau de {secteur} {dans} pour réduire coûts et délais selon « {methode} » ?",
    livrable: "Schéma de réseau cible 14 p. avec scénarios comparés",
    prixBase: 3100,
    methodes: ['reseau_logistique', 'dernier_km', 'tournee_terrain', 'maintenance_parc', 'resilience_approvisionnement', 'reseau_partenaires', 'veille_concurrentielle', 'mobilite_employes'],
  },
  prix_foncier: {
    decision: "Quels niveaux de prix et de loyers retenir pour {secteur} {dans} selon « {methode} » ?",
    livrable: "Étude de valeurs 12 p. avec fourchette et comparables",
    prixBase: 2500,
    methodes: ['dynamique_prix', 'stress_foncier', 'benchmark_territoires', 'vacance_logement', 'mixite_locative', 'tarification_zoned', 'ciblage_renovation', 'batiments_vacants', 'reconversion_friche'],
  },
  renovation: {
    decision: "Quels actifs de {secteur} cibler {dans} pour une rénovation ou reconversion prioritaire selon « {methode} » ?",
    livrable: "Plan de rénovation ou reconversion 12 p. avec lots priorisés",
    prixBase: 2700,
    methodes: ['ciblage_renovation', 'potentiel_solaire_toiture', 'reconversion_friche', 'batiments_vacants', 'vacance_logement', 'contraintes_patrimoine', 'stress_hydrique', 'zap_artificialisation'],
  },
  conformite: {
    decision: "Quelles contraintes réglementaires ou environnementales pèsent sur {secteur} {dans} selon « {methode} » ?",
    livrable: "Note de conformité 10 p. avec registre des points de vigilance",
    prixBase: 2200,
    methodes: ['controle_urbanisme', 'contraintes_patrimoine', 'risque_site', 'zap_artificialisation', 'permis_pipeline', 'mixite_locative', 'stress_hydrique', 'tarification_zoned'],
  },
  tournee: {
    decision: "Comment organiser les tournées et interventions de {secteur} {dans} selon « {methode} » ?",
    livrable: "Plan opérationnel de tournées 8 p. avec feuille de route",
    prixBase: 1900,
    methodes: ['tournee_terrain', 'maintenance_parc', 'dernier_km', 'flux_frequentation', 'accessibilite_pmr', 'charge_voirie', 'veille_marches', 'couverture_equipements'],
  },
  ressource: {
    decision: "Où sécuriser les ressources (foncier, main-d'œuvre, eau, énergie) de {secteur} {dans} selon « {methode} » ?",
    livrable: "Note de sécurisation des ressources 12 p. avec carte des gisements",
    prixBase: 2800,
    methodes: ['calibrage_rh', 'stress_hydrique', 'potentiel_solaire_toiture', 'mobilite_employes', 'stress_foncier', 'resilience_approvisionnement', 'acces_sante', 'foncier_agricole'],
  },
  concurrence: {
    decision: "Où se concentre l'offre concurrente de {secteur} {dans}, et quelles zones restent à couvrir selon « {methode} » ?",
    livrable: "Analyse concurrentielle 12 p. avec carte des zones blanches",
    prixBase: 2400,
    methodes: ['densite_concurrentielle', 'veille_concurrentielle', 'franchise_maillage', 'benchmark_territoires', 'veille_marches', 'permis_pipeline', 'flux_frequentation', 'chalandise_captive'],
  },
  allocation: {
    decision: "Comment répartir le budget ou le parc de {secteur} {dans} selon « {methode} » ?",
    livrable: "Scénario d'allocation 14 p. avec grille de priorisation",
    prixBase: 3200,
    methodes: ['allocation_budget', 'benchmark_territoires', 'scoring_risque', 'simulation_choc', 'tarification_zoned', 'couverture_equipements', 'ciblage_renovation', 'reseau_logistique'],
  },
  veille: {
    decision: "Quels signaux récents (permis, ouvertures, marchés, prix) suivre pour {secteur} {dans} via « {methode} » ?",
    livrable: "Tableau de veille daté 8 p. avec alertes et sources",
    prixBase: 1700,
    methodes: ['veille_marches', 'permis_pipeline', 'veille_concurrentielle', 'simulation_choc', 'dynamique_prix', 'zap_artificialisation', 'flux_frequentation', 'risque_site'],
  },
  partenaires: {
    decision: "Quels partenaires et fournisseurs de {secteur} mobiliser {dans} selon « {methode} » ?",
    livrable: "Cartographie du réseau de partenaires 10 p. avec plan de sourcing",
    prixBase: 2000,
    methodes: ['reseau_partenaires', 'reseau_logistique', 'resilience_approvisionnement', 'prospection_entreprises', 'calibrage_rh', 'benchmark_territoires', 'couverture_equipements', 'veille_concurrentielle'],
  },
};
