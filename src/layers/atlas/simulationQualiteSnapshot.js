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
  "generatedAt": "2026-12-17T18:08:31.682Z",
  "resultats": {
    "total": 1000,
    "reels": 979,
    "bloques": 21,
    "erreurs": 0,
    "tauxReels": 97.9,
    "tauxBloques": 2.1
  },
  "parTerritoire": {
    "metropole": {
      "total": 704,
      "reels": 697,
      "bloques": 7,
      "erreurs": 0,
      "tauxReels": 99,
      "tauxBloques": 1
    },
    "etranger": {
      "total": 182,
      "reels": 176,
      "bloques": 6,
      "erreurs": 0,
      "tauxReels": 96.7,
      "tauxBloques": 3.3
    },
    "dom": {
      "total": 114,
      "reels": 106,
      "bloques": 8,
      "erreurs": 0,
      "tauxReels": 93,
      "tauxBloques": 7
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
      "reels": 16,
      "bloques": 2,
      "erreurs": 0,
      "tauxReels": 88.9,
      "tauxBloques": 11.1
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
      "reels": 6,
      "bloques": 2,
      "erreurs": 0,
      "tauxReels": 75,
      "tauxBloques": 25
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
      "reels": 13,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "États-Unis": {
      "total": 11,
      "reels": 10,
      "bloques": 1,
      "erreurs": 0,
      "tauxReels": 90.9,
      "tauxBloques": 9.1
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
      "reels": 14,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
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
      "reels": 10,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "Royaume-Uni": {
      "total": 9,
      "reels": 9,
      "bloques": 0,
      "erreurs": 0,
      "tauxReels": 100,
      "tauxBloques": 0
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
      "reels": 15,
      "bloques": 1,
      "erreurs": 0,
      "tauxReels": 93.8,
      "tauxBloques": 6.3
    }
  },
  "parType": {
    "permis_pipeline": {
      "total": 26,
      "reels": 25,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 17,
          "reels": 17,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
          "total": 4,
          "reels": 3,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 75,
          "tauxBloques": 25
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
      "tauxReels": 96.2,
      "tauxBloques": 3.8
    },
    "mobilite_employes": {
      "total": 30,
      "reels": 30,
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
          "total": 8,
          "reels": 8,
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
    "charge_voirie": {
      "total": 15,
      "reels": 15,
      "bloques": 0,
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
          "reels": 7,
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
    "contraintes_patrimoine": {
      "total": 26,
      "reels": 26,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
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
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "couverture_equipements": {
      "total": 28,
      "reels": 28,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 21,
          "reels": 21,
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
    "tourisme_flux": {
      "total": 16,
      "reels": 15,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 10,
          "reels": 10,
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
      "tauxReels": 93.8,
      "tauxBloques": 6.3
    },
    "stress_foncier": {
      "total": 24,
      "reels": 22,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 5,
          "reels": 4,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 80,
          "tauxBloques": 20
        },
        "dom": {
          "total": 2,
          "reels": 2,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 17,
          "reels": 16,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 94.1,
          "tauxBloques": 5.9
        }
      },
      "tauxReels": 91.7,
      "tauxBloques": 8.3
    },
    "flux_frequentation": {
      "total": 19,
      "reels": 19,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 12,
          "reels": 12,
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
    "risque_site": {
      "total": 34,
      "reels": 34,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 26,
          "reels": 26,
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
    "acces_sante": {
      "total": 30,
      "reels": 30,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 7,
          "reels": 7,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 18,
          "reels": 18,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "calibrage_rh": {
      "total": 28,
      "reels": 28,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 19,
          "reels": 19,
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
    "reseau_partenaires": {
      "total": 38,
      "reels": 38,
      "bloques": 0,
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
        "metropole": {
          "total": 21,
          "reels": 21,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "dom": {
          "total": 6,
          "reels": 6,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "ciblage_renovation": {
      "total": 25,
      "reels": 24,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 8,
          "reels": 8,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 14,
          "reels": 13,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 92.9,
          "tauxBloques": 7.1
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
      "tauxReels": 96,
      "tauxBloques": 4
    },
    "isochrones_acces": {
      "total": 26,
      "reels": 26,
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
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "simulation_choc": {
      "total": 19,
      "reels": 19,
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
        "dom": {
          "total": 1,
          "reels": 1,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "etranger": {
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
      "reels": 17,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 11,
          "reels": 11,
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
      "tauxReels": 94.4,
      "tauxBloques": 5.6
    },
    "benchmark_territoires": {
      "total": 23,
      "reels": 23,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 16,
          "reels": 16,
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
    "dernier_km": {
      "total": 30,
      "reels": 30,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 23,
          "reels": 23,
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
    "densite_concurrentielle": {
      "total": 26,
      "reels": 26,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 20,
          "reels": 20,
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
    "mixite_locative": {
      "total": 22,
      "reels": 21,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 5,
          "reels": 5,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 13,
          "reels": 13,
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
      "tauxReels": 95.5,
      "tauxBloques": 4.5
    },
    "chalandise_captive": {
      "total": 29,
      "reels": 29,
      "bloques": 0,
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
          "total": 19,
          "reels": 19,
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
    "stress_hydrique": {
      "total": 29,
      "reels": 29,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 22,
          "reels": 22,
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
    "veille_marches": {
      "total": 25,
      "reels": 24,
      "bloques": 1,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 18,
          "reels": 17,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 94.4,
          "tauxBloques": 5.6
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
      "tauxReels": 96,
      "tauxBloques": 4
    },
    "zap_artificialisation": {
      "total": 26,
      "reels": 24,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 5,
          "reels": 3,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 60,
          "tauxBloques": 40
        },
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
          "reels": 15,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 92.3,
      "tauxBloques": 7.7
    },
    "veille_concurrentielle": {
      "total": 20,
      "reels": 20,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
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
        },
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
    "reconversion_friche": {
      "total": 22,
      "reels": 22,
      "bloques": 0,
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
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "vacance_logement": {
      "total": 22,
      "reels": 20,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 17,
          "reels": 15,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 88.2,
          "tauxBloques": 11.8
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
    "reseau_logistique": {
      "total": 27,
      "reels": 27,
      "bloques": 0,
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
          "reels": 16,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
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
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "implantation_point": {
      "total": 20,
      "reels": 18,
      "bloques": 2,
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
          "total": 2,
          "reels": 0,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 0,
          "tauxBloques": 100
        }
      },
      "tauxReels": 90,
      "tauxBloques": 10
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
    "prospection_entreprises": {
      "total": 21,
      "reels": 21,
      "bloques": 0,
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
        "dom": {
          "total": 3,
          "reels": 3,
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
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "controle_urbanisme": {
      "total": 23,
      "reels": 21,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 4,
          "reels": 2,
          "bloques": 2,
          "erreurs": 0,
          "tauxReels": 50,
          "tauxBloques": 50
        },
        "metropole": {
          "total": 17,
          "reels": 17,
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
      "tauxReels": 91.3,
      "tauxBloques": 8.7
    },
    "maintenance_parc": {
      "total": 21,
      "reels": 21,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "etranger": {
          "total": 4,
          "reels": 4,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 15,
          "reels": 15,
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
    "resilience_approvisionnement": {
      "total": 25,
      "reels": 25,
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
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "scoring_risque": {
      "total": 25,
      "reels": 25,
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
        "dom": {
          "total": 1,
          "reels": 1,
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
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "foncier_agricole": {
      "total": 23,
      "reels": 22,
      "bloques": 1,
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
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 95.7,
      "tauxBloques": 4.3
    },
    "tournee_terrain": {
      "total": 24,
      "reels": 24,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "metropole": {
          "total": 17,
          "reels": 17,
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
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "accessibilite_pmr": {
      "total": 27,
      "reels": 27,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "dom": {
          "total": 3,
          "reels": 3,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
        "metropole": {
          "total": 24,
          "reels": 24,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "potentiel_solaire_toiture": {
      "total": 13,
      "reels": 13,
      "bloques": 0,
      "erreurs": 0,
      "parTerritoire": {
        "dom": {
          "total": 1,
          "reels": 1,
          "bloques": 0,
          "erreurs": 0,
          "tauxReels": 100,
          "tauxBloques": 0
        },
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
        }
      },
      "tauxReels": 100,
      "tauxBloques": 0
    },
    "batiments_vacants": {
      "total": 22,
      "reels": 20,
      "bloques": 2,
      "erreurs": 0,
      "parTerritoire": {
        "dom": {
          "total": 2,
          "reels": 1,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 50,
          "tauxBloques": 50
        },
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
        "dom": {
          "total": 3,
          "reels": 2,
          "bloques": 1,
          "erreurs": 0,
          "tauxReels": 66.7,
          "tauxBloques": 33.3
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
      "tauxReels": 95.2,
      "tauxBloques": 4.8
    }
  },
  "blocages": {
    "parSource": [
      {
        "source": "zone-flux:dvf",
        "cas": 14,
        "occurrences": 14,
        "codes": {
          "source_bloquee": 14
        },
        "part": null
      },
      {
        "source": "zone-flux:permis",
        "cas": 6,
        "occurrences": 6,
        "codes": {
          "source_bloquee": 6
        },
        "part": null
      },
      {
        "source": "zones:marches-publics-boamp",
        "cas": 1,
        "occurrences": 1,
        "codes": {
          "source_indisponible": 1
        },
        "part": null
      }
    ],
    "parCode": [
      {
        "code": "source_bloquee",
        "cas": 20,
        "occurrences": 20,
        "sources": {
          "zone-flux:permis": 6,
          "zone-flux:dvf": 14
        },
        "part": null
      },
      {
        "code": "source_indisponible",
        "cas": 1,
        "occurrences": 1,
        "sources": {
          "zones:marches-publics-boamp": 1
        },
        "part": null
      }
    ]
  },
  "substitutions": {
    "cas": 72,
    "parCouche": {
      "cadastre": 41,
      "dvf": 54,
      "permis": 12
    },
    "parOrigine": {
      "officielle": 14,
      "osm": 93
    },
    "sourcesOfficielles": [
      {
        "source": "ArcGIS Hub — Mean Residential Property Sales (RPPI), First Time Buyers, 2022, Ireland",
        "url": "https://www.arcgis.com/home/item.html?id=69e273cbf7984599aefd9fa28aaed887",
        "licence": "custom",
        "origine": "Jeu de données officiel « Mean Residential Property Sales (RPPI), First Time Buyers, 2022, Ireland » publié par Esri Ireland Data via ArcGIS Hub (service services6.arcgis.com)",
        "cas": 3,
        "couches": {
          "dvf": 3
        },
        "portees": {
          "bbox du territoire résolu": 3
        }
      },
      {
        "source": "Portail officiel data.gov.ie (CKAN) — Annual New Property Prices",
        "url": "https://opendata.housing.gov.ie/dataset/bf577a62-ac29-4d02-b7f2-b450f7b6cb60",
        "licence": "Creative Commons Attribution Share-Alike 4.0",
        "origine": "Jeu de données officiel « Annual New Property Prices » publié par Department of Housing, Local Government and Heritage sur https://data.gov.ie (source Wikidata P8402 (open data portal), site officiel P856)",
        "cas": 3,
        "couches": {
          "dvf": 3
        },
        "portees": {
          "jeu de données régional ciblant Cork": 3
        }
      },
      {
        "source": "ArcGIS Online — Parcels Public",
        "url": "https://www.arcgis.com/home/item.html?id=521dfebd21684dcba227e727058c31b1",
        "licence": "This dataset is made available under the Open Data Commons Attribution License: https://opendatacommons.org/licenses/by/",
        "origine": "Jeu de données officiel « Parcels Public » publié par smgov_agoladmin via ArcGIS Online (service gis.santamonica.gov)",
        "cas": 2,
        "couches": {
          "cadastre": 2
        },
        "portees": {
          "bbox du territoire résolu": 2
        }
      },
      {
        "source": "ArcGIS Hub — British Columbia Parcels",
        "url": "https://www.arcgis.com/home/item.html?id=e1d0bda25723462c92b110e9c33e7395",
        "licence": "custom",
        "origine": "Jeu de données officiel « British Columbia Parcels » publié par restoration@galianoconservancy.ca via ArcGIS Hub (service maps.gov.bc.ca)",
        "cas": 1,
        "couches": {
          "cadastre": 1
        },
        "portees": {
          "bbox du territoire résolu": 1
        }
      },
      {
        "source": "ArcGIS Hub — Victoria Property And Parcel",
        "url": "https://www.arcgis.com/home/item.html?id=32c4c32ea097463e9200b91f3e72caef",
        "licence": "Licence non précisée",
        "origine": "Jeu de données officiel « Victoria Property And Parcel » publié par Chris_SS via ArcGIS Hub (service corp-gis.mapshare.vic.gov.au)",
        "cas": 1,
        "couches": {
          "cadastre": 1
        },
        "portees": {
          "bbox du territoire résolu": 1
        }
      },
      {
        "source": "data.europa.eu — Autorisation de construire - Dossier (opendata.swiss)",
        "url": "https://vector.sitg.ge.ch/arcgis/rest/services/SIT_AUTOR_DOSSIER/MapServer",
        "licence": "http://dcat-ap.ch/vocabulary/licenses/terms_open",
        "origine": "Jeu de données officiel « Autorisation de construire - Dossier » publié par Office des autorisations de construire via le catalogue DCAT data.europa.eu (Switzerland)",
        "cas": 1,
        "couches": {
          "permis": 1
        },
        "portees": {
          "bbox du territoire résolu": 1
        }
      },
      {
        "source": "Open Data Soft — Liegenschaften: Parzellen (data.bs.ch)",
        "url": "https://data.bs.ch/explore/dataset/100201/",
        "licence": "CC BY 4.0",
        "origine": "Jeu de données officiel « Liegenschaften: Parzellen » publié par Grundbuch- und Vermessungsamt sur le portail Open Data Soft data.bs.ch",
        "cas": 1,
        "couches": {
          "cadastre": 1
        },
        "portees": {
          "bbox du territoire résolu": 1
        }
      },
      {
        "source": "Portail officiel data.gov.ie (CKAN) — DLR Planning Applications",
        "url": "https://data.smartdublin.ie/dataset/dun-laoghaire-rathdown-county-council-planning-applications",
        "licence": "Creative Commons Attribution 4.0",
        "origine": "Jeu de données officiel « DLR Planning Applications » publié par Dún Laoghaire-Rathdown County Council sur https://data.gov.ie (source Wikidata P8402 (open data portal), site officiel P856)",
        "cas": 1,
        "couches": {
          "permis": 1
        },
        "portees": {
          "jeu de données régional ciblant Dún Laoghaire-Rathdown": 1
        }
      },
      {
        "source": "Portail officiel data.gov.ie (CKAN) — PSRA - Dublin Residential Property Price Register",
        "url": "https://data.smartdublin.ie/dataset/dublin-residential-property-price-register",
        "licence": "Creative Commons Attribution 4.0",
        "origine": "Jeu de données officiel « PSRA - Dublin Residential Property Price Register » publié par Property Services Regulatory Authority sur https://data.gov.ie (source Wikidata P8402 (open data portal), site officiel P856)",
        "cas": 1,
        "couches": {
          "dvf": 1
        },
        "portees": {
          "filtre officiel County=Dublin (territoire résolu)": 1
        }
      }
    ]
  },
  "note": "Chiffres issus d’exécutions réelles de /api/atlas/simulation ; relevé 1000 du 2026-12-17 (970 réels / 30 bloqués) fusionné avec la relance de 9 cas bloqués par indisponibilités transitoires (tous repassés résultat) : 979 réels / 21 bloqués / 0 erreur.",
  "catalogue": {
    "total": 10000,
    "shardsRead": 10,
    "typesCouverts": 42
  }
};
