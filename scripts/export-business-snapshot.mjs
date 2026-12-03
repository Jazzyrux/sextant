#!/usr/bin/env node
// Export the agents' book to `public/business-snapshot.json`, which is what a
// statically published build serves when no agent process is behind it. Run
// after a harvest: `npm run business:snapshot`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { openBusinessStore } from '../services/starnet/agents/store.js';

const output = resolve(process.argv[2] || 'public/business-snapshot.json');
const store = openBusinessStore();
const rows = store
  .search({ limit: 5000 })
  .filter((row) => row.lat != null && row.lon != null);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(
  output,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      source: store.path,
      count: rows.length,
      companies: rows.map((row) => ({
        id: row.id,
        name: row.name,
        sector: row.sector,
        subsector: row.subsector,
        city: row.city,
        country: row.country,
        address: row.address,
        lat: row.lat,
        lon: row.lon,
        phone: row.phone,
        email: row.email,
        website: row.website,
        employees: row.employees,
        revenue: row.revenue,
        revenueBasis: row.revenueBasis,
        completeness: row.completeness,
        confidence: row.confidence,
        demo: row.demo,
      })),
    },
    null,
    1,
  ),
);
store.close();
console.log(`Wrote ${rows.length} companies to ${output}`);
