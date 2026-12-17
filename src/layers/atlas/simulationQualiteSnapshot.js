/**
 * Relevé qualité précalculé de l’échantillon 1 000 cas (graine 20261217).
 * Généré par scripts/atlas-simulation-qualite.mjs à partir d’exécutions
 * réelles de /api/atlas/simulation, puis embarqué comme module Worker pour
 * répondre en moins d’une seconde. `refresh=1` force un recalcul en direct.
 */
export const QUALITE_SNAPSHOT_DEFAUT = {
  "ok": true,
  "echantillon": {
    "taille": 1000,
    "graine": "20261217",
    "mode": "stratifie_territoires",
    "parType": null,
    "types": [
      "prospection_entreprises",
      "scoring_risque",
      "benchmark_territoires",
      "calibrage_rh",
      "densite_concurrentielle",
      "veille_concurrentielle",
      "franchise_maillage",
      "veille_marches",
      "dynamique_prix",
      "stress_foncier",
      "vacance_logement",
      "mixite_locative",
      "isochrones_acces",
      "mobilite_employes",
      "acces_sante",
      "accessibilite_pmr",
      "permis_pipeline",
      "simulation_choc",
      "zap_artificialisation",
      "flux_frequentation",
      "implantation_point",
      "chalandise_captive",
      "controle_urbanisme",
      "tarification_zoned",
      "ciblage_renovation",
      "batiments_vacants",
      "reconversion_friche",
      "dernier_km",
      "couverture_equipements",
      "tournee_terrain",
      "risque_site",
      "tourisme_flux",
      "contraintes_patrimoine",
      "stress_hydrique",
      "resilience_approvisionnement",
      "potentiel_solaire_toiture",
      "allocation_budget",
      "reseau_logistique",
      "foncier_agricole",
      "maintenance_parc",
      "reseau_partenaires",
      "charge_voirie"
    ],
    "parTerritoireEffectif": {
      "metropole": 704,
      "dom": 114,
      "etranger": 182
    },
    "parTypeEffectif": null,
    "cible": "stratifie_territoires",
    "sample": 1000
  },
  "generatedAt": "2026-12-17T10:30:16.936Z",
  "resultats": {
    "total": 1000,
    "reels": 912,
    "bloques": 88,
    "erreurs": 0,
    "tauxReels": 91.2,
    "tauxBloques": 8.8
  },
  "parTerritoire": {
    "metropole": {
      "total": 704,
      "reels": 646,
      "bloques": 58,
      "erreurs": 0,
      "tauxReels": 91.8,
      "tauxBloques": 8.2
    },
    "dom": {
      "total": 114,
      "reels": 102,
      "bloques": 12,
      "erreurs": 0,
      "tauxReels": 89.5,
      "tauxBloques": 10.5
    },
    "etranger": {
      "total": 182,
      "reels": 164,
      "bloques": 18,
      "erreurs": 0,
      "tauxReels": 90.1,
      "tauxBloques": 9.9
    }
  },
  "parPays": {
    "Allemagne": {
      "total": 13,
      "reels": 13,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Argentine": {
      "total": 5,
      "reels": 5,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Australie": {
      "total": 18,
      "reels": 15,
      "bloques": 3,
      "erreurs": 0,
      "tauxReels": 83.3,
      "tauxBloques": 16.7
    },
    "Autriche": {
      "total": 2,
      "reels": 2,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Belgique": {
      "total": 7,
      "reels": 7,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Brésil": {
      "total": 3,
      "reels": 3,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Canada": {
      "total": 8,
      "reels": 4,
      "bloques": 4,
      "erreurs": 0,
      "tauxReels": 50,
      "tauxBloques": 50
    },
    "Danemark": {
      "total": 8,
      "reels": 8,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Espagne": {
      "total": 13,
      "reels": 11,
      "bloques": 2,
      "erreurs": 0,
      "tauxReels": 84.6,
      "tauxBloques": 15.4
    },
    "États-Unis": {
      "total": 11,
      "reels": 7,
      "bloques": 4,
      "erreurs": 0,
      "tauxReels": 63.6,
      "tauxBloques": 36.4
    },
    "Irlande": {
      "total": 12,
      "reels": 12,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Italie": {
      "total": 14,
      "reels": 13,
      "bloques": 1,
      "erreurs": 0,
      "tauxReels": 92.9,
      "tauxBloques": 7.1
    },
    "Luxembourg": {
      "total": 1,
      "reels": 1,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Norvège": {
      "total": 10,
      "reels": 10,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Pays-Bas": {
      "total": 14,
      "reels": 14,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Pologne": {
      "total": 5,
      "reels": 5,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Portugal": {
      "total": 10,
      "reels": 9,
      "bloques": 1,
      "erreurs": 0,
      "tauxReels": 90,
      "tauxBloques": 10
    },
    "Royaume-Uni": {
      "total": 9,
      "reels": 8,
      "bloques": 1,
      "erreurs": 0,
      "tauxReels": 88.9,
      "tauxBloques": 11.1
    },
    "Suède": {
      "total": 3,
      "reels": 3,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Suisse": {
      "total": 16,
      "reels": 14,
      "bloques": 2,
      "erreurs": 0,
      "tauxReels": 87.5,
      "tauxBloques": 12.5
    }
  },
  "parType": {
    "prospection_entreprises": {
      "total": 21,
      "reels": 20,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 13,
          "reels": 12,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 92.3,
          "tauxBloques": 7.7
        },
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 95.2,
      "tauxBloques": 4.8
    },
    "scoring_risque": {
      "total": 25,
      "reels": 24,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 19,
          "reels": 19,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 5,
          "reels": 4,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 80,
          "tauxBloques": 20
        },
        "dom": {
          "total": 1,
          "reels": 1,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 96,
      "tauxBloques": 4
    },
    "benchmark_territoires": {
      "total": 23,
      "reels": 23,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 16,
          "reels": 16,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "franchise_maillage": {
      "total": 18,
      "reels": 15,
      "bloques": 3,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 11,
          "reels": 9,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 81.8,
          "tauxBloques": 18.2
        },
        "dom": {
          "total": 4,
          "reels": 3,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 75,
          "tauxBloques": 25
        },
        "etranger": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 83.3,
      "tauxBloques": 16.7
    },
    "stress_foncier": {
      "total": 24,
      "reels": 14,
      "bloques": 10,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 17,
          "reels": 9,
          "bloques": 8,
          "erreurs": 0,
          "tauxReels": 52.9,
          "tauxBloques": 47.1
        },
        "etranger": {
          "total": 5,
          "reels": 3,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 60,
          "tauxBloques": 40
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 58.3,
      "tauxBloques": 41.7
    },
    "vacance_logement": {
      "total": 22,
      "reels": 20,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 17,
          "reels": 15,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 88.2,
          "tauxBloques": 11.8
        },
        "etranger": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 90.9,
      "tauxBloques": 9.1
    },
    "accessibilite_pmr": {
      "total": 27,
      "reels": 27,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 24,
          "reels": 24,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "zap_artificialisation": {
      "total": 26,
      "reels": 17,
      "bloques": 9,
      "erreurs": 0,
      "parTerritoire": {
        "dom": {
          "total": 6,
          "reels": 6,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 15,
          "reels": 9,
          "bloques": 6,
          "erreurs": 0,
          "tauxReels": 60,
          "tauxBloques": 40
        },
        "etranger": {
          "total": 5,
          "reels": 2,
          "bloques": 3,
          "erreurs": 0,
          "tauxReels": 40,
          "tauxBloques": 60
        }
      },
      "tauxReels": 65.4,
      "tauxBloques": 34.6
    },
    "flux_frequentation": {
      "total": 19,
      "reels": 18,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 12,
          "reels": 11,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 91.7,
          "tauxBloques": 8.3
        },
        "dom": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 94.7,
      "tauxBloques": 5.3
    },
    "chalandise_captive": {
      "total": 29,
      "reels": 28,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 19,
          "reels": 19,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 6,
          "reels": 6,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 4,
          "reels": 3,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 75,
          "tauxBloques": 25
        }
      },
      "tauxReels": 96.6,
      "tauxBloques": 3.4
    },
    "ciblage_renovation": {
      "total": 25,
      "reels": 22,
      "bloques": 3,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 8,
          "reels": 7,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 87.5,
          "tauxBloques": 12.5
        },
        "metropole": {
          "total": 14,
          "reels": 12,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 85.7,
          "tauxBloques": 14.3
        },
        "dom": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 88,
      "tauxBloques": 12
    },
    "reconversion_friche": {
      "total": 22,
      "reels": 20,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 6,
          "reels": 4,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 66.7,
          "tauxBloques": 33.3
        },
        "metropole": {
          "total": 14,
          "reels": 14,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 90.9,
      "tauxBloques": 9.1
    },
    "dernier_km": {
      "total": 30,
      "reels": 29,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 23,
          "reels": 23,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 2,
          "reels": 1,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 50,
          "tauxBloques": 50
        }
      },
      "tauxReels": 96.7,
      "tauxBloques": 3.3
    },
    "couverture_equipements": {
      "total": 28,
      "reels": 27,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 21,
          "reels": 20,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 95.2,
          "tauxBloques": 4.8
        },
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 96.4,
      "tauxBloques": 3.6
    },
    "mobilite_employes": {
      "total": 30,
      "reels": 28,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 19,
          "reels": 17,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 89.5,
          "tauxBloques": 10.5
        },
        "dom": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 8,
          "reels": 8,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 93.3,
      "tauxBloques": 6.7
    },
    "risque_site": {
      "total": 34,
      "reels": 33,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 26,
          "reels": 25,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 96.2,
          "tauxBloques": 3.8
        },
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 97.1,
      "tauxBloques": 2.9
    },
    "permis_pipeline": {
      "total": 26,
      "reels": 19,
      "bloques": 7,
      "erreurs": 0,
      "parTerritoire": {
        "dom": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 17,
          "reels": 12,
          "bloques": 5,
          "erreurs": 0,
          "tauxReels": 70.6,
          "tauxBloques": 29.4
        },
        "etranger": {
          "total": 4,
          "reels": 2,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 50,
          "tauxBloques": 50
        }
      },
      "tauxReels": 73.1,
      "tauxBloques": 26.9
    },
    "simulation_choc": {
      "total": 19,
      "reels": 17,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 16,
          "reels": 15,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 93.8,
          "tauxBloques": 6.3
        },
        "etranger": {
          "total": 2,
          "reels": 1,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 50,
          "tauxBloques": 50
        },
        "dom": {
          "total": 1,
          "reels": 1,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 89.5,
      "tauxBloques": 10.5
    },
    "dynamique_prix": {
      "total": 15,
      "reels": 15,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 15,
          "reels": 15,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "isochrones_acces": {
      "total": 26,
      "reels": 25,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 19,
          "reels": 18,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 94.7,
          "tauxBloques": 5.3
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 96.2,
      "tauxBloques": 3.8
    },
    "calibrage_rh": {
      "total": 28,
      "reels": 28,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 19,
          "reels": 19,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "mixite_locative": {
      "total": 22,
      "reels": 20,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 13,
          "reels": 13,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 5,
          "reels": 4,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 80,
          "tauxBloques": 20
        },
        "dom": {
          "total": 4,
          "reels": 3,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 75,
          "tauxBloques": 25
        }
      },
      "tauxReels": 90.9,
      "tauxBloques": 9.1
    },
    "tarification_zoned": {
      "total": 21,
      "reels": 20,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 15,
          "reels": 15,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 3,
          "reels": 2,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 66.7,
          "tauxBloques": 33.3
        }
      },
      "tauxReels": 95.2,
      "tauxBloques": 4.8
    },
    "tourisme_flux": {
      "total": 16,
      "reels": 12,
      "bloques": 4,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 10,
          "reels": 8,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 80,
          "tauxBloques": 20
        },
        "dom": {
          "total": 2,
          "reels": 1,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 50,
          "tauxBloques": 50
        },
        "etranger": {
          "total": 4,
          "reels": 3,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 75,
          "tauxBloques": 25
        }
      },
      "tauxReels": 75,
      "tauxBloques": 25
    },
    "veille_marches": {
      "total": 25,
      "reels": 25,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 18,
          "reels": 18,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "contraintes_patrimoine": {
      "total": 26,
      "reels": 26,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 18,
          "reels": 18,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 1,
          "reels": 1,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 7,
          "reels": 7,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "stress_hydrique": {
      "total": 29,
      "reels": 28,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 22,
          "reels": 21,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 95.5,
          "tauxBloques": 4.5
        },
        "etranger": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 96.6,
      "tauxBloques": 3.4
    },
    "reseau_logistique": {
      "total": 27,
      "reels": 25,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 6,
          "reels": 6,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 16,
          "reels": 14,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 87.5,
          "tauxBloques": 12.5
        },
        "dom": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 92.6,
      "tauxBloques": 7.4
    },
    "implantation_point": {
      "total": 20,
      "reels": 16,
      "bloques": 4,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 18,
          "reels": 16,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 88.9,
          "tauxBloques": 11.1
        },
        "dom": {
          "total": 2,
          "reels": 0,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 0,
          "tauxBloques": 100
        }
      },
      "tauxReels": 80,
      "tauxBloques": 20
    },
    "resilience_approvisionnement": {
      "total": 25,
      "reels": 24,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 19,
          "reels": 18,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 94.7,
          "tauxBloques": 5.3
        },
        "dom": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 96,
      "tauxBloques": 4
    },
    "potentiel_solaire_toiture": {
      "total": 13,
      "reels": 13,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 9,
          "reels": 9,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 1,
          "reels": 1,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "controle_urbanisme": {
      "total": 23,
      "reels": 16,
      "bloques": 7,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 17,
          "reels": 12,
          "bloques": 5,
          "erreurs": 0,
          "tauxReels": 70.6,
          "tauxBloques": 29.4
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 4,
          "reels": 2,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 50,
          "tauxBloques": 50
        }
      },
      "tauxReels": 69.6,
      "tauxBloques": 30.4
    },
    "batiments_vacants": {
      "total": 22,
      "reels": 19,
      "bloques": 3,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 18,
          "reels": 17,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 94.4,
          "tauxBloques": 5.6
        },
        "etranger": {
          "total": 2,
          "reels": 1,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 50,
          "tauxBloques": 50
        },
        "dom": {
          "total": 2,
          "reels": 1,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 50,
          "tauxBloques": 50
        }
      },
      "tauxReels": 86.4,
      "tauxBloques": 13.6
    },
    "acces_sante": {
      "total": 30,
      "reels": 28,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "dom": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 7,
          "reels": 7,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 18,
          "reels": 16,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 88.9,
          "tauxBloques": 11.1
        }
      },
      "tauxReels": 93.3,
      "tauxBloques": 6.7
    },
    "veille_concurrentielle": {
      "total": 20,
      "reels": 18,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 15,
          "reels": 13,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 86.7,
          "tauxBloques": 13.3
        },
        "etranger": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 90,
      "tauxBloques": 10
    },
    "tournee_terrain": {
      "total": 24,
      "reels": 22,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 17,
          "reels": 15,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 88.2,
          "tauxBloques": 11.8
        },
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 91.7,
      "tauxBloques": 8.3
    },
    "foncier_agricole": {
      "total": 23,
      "reels": 21,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 18,
          "reels": 17,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 94.4,
          "tauxBloques": 5.6
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 3,
          "reels": 2,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 66.7,
          "tauxBloques": 33.3
        }
      },
      "tauxReels": 91.3,
      "tauxBloques": 8.7
    },
    "densite_concurrentielle": {
      "total": 26,
      "reels": 25,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 20,
          "reels": 19,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 95,
          "tauxBloques": 5
        },
        "etranger": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 96.2,
      "tauxBloques": 3.8
    },
    "reseau_partenaires": {
      "total": 38,
      "reels": 36,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 11,
          "reels": 11,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 6,
          "reels": 4,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 66.7,
          "tauxBloques": 33.3
        },
        "metropole": {
          "total": 21,
          "reels": 21,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 94.7,
      "tauxBloques": 5.3
    },
    "allocation_budget": {
      "total": 17,
      "reels": 16,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 14,
          "reels": 14,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 2,
          "reels": 1,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 50,
          "tauxBloques": 50
        },
        "etranger": {
          "total": 1,
          "reels": 1,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 94.1,
      "tauxBloques": 5.9
    },
    "charge_voirie": {
      "total": 15,
      "reels": 12,
      "bloques": 3,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 6,
          "reels": 6,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 7,
          "reels": 4,
          "bloques": 3,
          "erreurs": 0,
          "tauxReels": 57.1,
          "tauxBloques": 42.9
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 80,
      "tauxBloques": 20
    },
    "maintenance_parc": {
      "total": 21,
      "reels": 21,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 15,
          "reels": 15,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    }
  },
  "blocages": {
    "parSource": [
      {
        "source": "zone-flux:permis",
        "cas": 31,
        "occurrences": 31,
        "codes": {
          "source_bloquee": 31
        },
        "part": null
      },
      {
        "source": "zone-flux:dvf",
        "cas": 25,
        "occurrences": 25,
        "codes": {
          "source_bloquee": 25
        },
        "part": null
      },
      {
        "source": "zone-flux:entreprises",
        "cas": 22,
        "occurrences": 22,
        "codes": {
          "source_bloquee": 22
        },
        "part": null
      },
      {
        "source": "zone-flux:cadastre",
        "cas": 9,
        "occurrences": 9,
        "codes": {
          "source_bloquee": 9
        },
        "part": null
      },
      {
        "source": "zone-flux:population",
        "cas": 8,
        "occurrences": 8,
        "codes": {
          "source_bloquee": 8
        },
        "part": null
      },
      {
        "source": "wfs-zone:roads",
        "cas": 3,
        "occurrences": 3,
        "codes": {
          "source_bloquee": 3
        },
        "part": null
      },
      {
        "source": "zone-travel:geocode",
        "cas": 2,
        "occurrences": 2,
        "codes": {
          "geocodage_zone_bloque": 2
        },
        "part": null
      }
    ],
    "parCode": [
      {
        "code": "source_bloquee",
        "cas": 86,
        "occurrences": 98,
        "sources": {
          "zone-flux:dvf": 25,
          "zone-flux:permis": 31,
          "zone-flux:population": 8,
          "zone-flux:entreprises": 22,
          "zone-flux:cadastre": 9,
          "wfs-zone:roads": 3
        },
        "part": null
      },
      {
        "code": "geocodage_zone_bloque",
        "cas": 2,
        "occurrences": 2,
        "sources": {
          "zone-travel:geocode": 2
        },
        "part": null
      }
    ]
  },
  "substitutions": {
    "cas": 60,
    "parCouche": {
      "cadastre": 34,
      "dvf": 44,
      "permis": 9
    }
  },
  "note": "Chiffres issus d’exécutions réelles de /api/atlas/simulation ; aucun résultat inventé.",
  "catalogue": {
    "total": 10000,
    "shardsRead": 10,
    "typesCouverts": 42
  }
};
