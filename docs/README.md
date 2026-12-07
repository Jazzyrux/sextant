# Documentation

One page per concern. Start with the product, then read whichever layer you are
touching.

| Document                                             | Read it when                                                                                                            |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [LAYERS-FIRST.md](LAYERS-FIRST.md)                   | You are adding anything visible on the globe: a capability is a layer before it is a screen                             |
| [WORLD-REGISTERS.md](WORLD-REGISTERS.md)             | You are touching collection, the register directory, the scout or the enrichment swarm                                  |
| [KEYLESS-SOURCES.md](KEYLESS-SOURCES.md)             | You are adding a source, or asking which registers answer without an account                                            |
| [BULK-DIRECTORIES.md](BULK-DIRECTORIES.md)           | You are downloading a complete register, running the source watch, or checking a bulk licence                           |
| [VISION.md](VISION.md)                               | You want the complete product vision, the philosophy and the honest status of every idea                                |
| [SOURCE-CANDIDATES.md](SOURCE-CANDIDATES.md)         | You are choosing the next map layer and need the free sources, their licences and their traps                           |
| [SOURCE-INVENTORY.md](SOURCE-INVENTORY.md)           | You are asking where a source lives, what its status is, or why it is not imported                                      |
| [ENTERPRISE-CONNECTORS.md](ENTERPRISE-CONNECTORS.md) | You are connecting a CRM, ERP, warehouse, database, spreadsheet or another business data system                         |
| [ADMIN-CONNECTIONS.md](ADMIN-CONNECTIONS.md)         | You are connecting the owner’s accounts, Stripe billing, or checking the encrypted local vault                          |
| [CONSOLIDATED-REPORT.md](CONSOLIDATED-REPORT.md)     | You are checking bulk downloads, the agent census, book coverage or persisted studies in one owner-only report          |
| [MACRO-SOURCES.md](MACRO-SOURCES.md)                 | You are adding a France/China/world macro source, an IRIS/comté indicator, the Macro Data layer or the 24/7 macro agent |
| [PLATFORM.md](PLATFORM.md)                           | You are declaring a layer, agent, connector, skill or use case, or changing the Extensions console                      |
| [INTELLIGENCE.md](INTELLIGENCE.md)                   | You are touching the entity graph, sectorisation, routes, or the reference comparison                                   |
| [BUSINESS-INTELLIGENCE.md](BUSINESS-INTELLIGENCE.md) | You need the end-to-end story of the two agents and the book                                                            |
| [COMMERCIAL.md](COMMERCIAL.md)                       | You are changing plans, quotas, Stripe, the marketing site or its deployment                                            |
| [READ-API-S5-EXTRACTION.md](READ-API-S5-EXTRACTION.md) | You are moving agents, connectors, probes or billing out of the read path (S5) |
| [DATA-PRODUCT.md](DATA-PRODUCT.md)                   | You are selling, exporting or licensing the Norwegian register dataset                                                  |
| [INTELLIGENCES.md](INTELLIGENCES.md)                 | You are selling a vertical intelligence, a bundle, or changing the specialist catalogue                                 |
| [AGENTS.md](AGENTS.md)                               | You are changing the platform census, account micro agents, scoping or agent limits                                     |
| [SOURCE-DISCOVERY.md](SOURCE-DISCOVERY.md)           | You are running the autonomous source discovery, or promoting a candidate into the bulk catalogue                       |
| [MCP-DISCOVERY.md](MCP-DISCOVERY.md)                 | You are running the MCP registry discovery, checking a server candidate, or reading the persisted MCP catalogue          |
| [AI-MODELS.md](AI-MODELS.md)                         | You are touching the model endpoint, the free local model or token metering                                             |
| [VECTORS.md](VECTORS.md)                             | You are adding vector search or embeddings, or checking what is encrypted in the local databases                        |
| [PUBLIC-ACCESS.md](PUBLIC-ACCESS.md)                 | You are exposing the app or Stripe checkout beyond localhost and need authentication and TLS                            |

Two rules cut across every document:

1. **One source of truth.** A plan's price and quota come from
   `server/billing/plans.js`, and the site is generated from it. A register is
   declared once, in `worldRegisters.js`, and the connectors, the scout and the
   coverage layer read it.
2. **No invented data.** A figure is `reported` or `estimated`; an endpoint is
   `reachable` only after a probe; a country is `blocked` when no machine access
   exists. Reporting a gap is a feature.
