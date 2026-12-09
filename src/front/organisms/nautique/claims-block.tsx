/**
 * Organisme : la fiche de preuve. Une carte par affirmation décisive, avec sa
 * valeur, sa provenance, ses droits et, si besoin, la raison du masque.
 */
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { FixtureBadge } from '@/molecules/fixture-badge';
import { ACCESS_LABELS, isFixtureClaim, stateVariant } from '@/mechanics/format.mjs';

function RightsRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 break-words">{value ?? 'inconnu'}</dd>
    </>
  );
}

function ClaimCard({ claim }: { claim: any }) {
  const source = claim.source || {};
  const value = claim.mask ? (
    <span className="text-muted-foreground">valeur masquée</span>
  ) : claim.value !== null && claim.value !== undefined ? (
    String(claim.value)
  ) : (
    'inconnu'
  );
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={stateVariant(claim.state)}>{claim.state || 'inconnu'}</Badge>
          {isFixtureClaim(claim) ? <FixtureBadge /> : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="break-words font-medium">{claim.text || 'Affirmation sans texte.'}</p>
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[10rem_1fr]">
          <RightsRow label={claim.valueLabel || 'Valeur'} value={value as string} />
          <RightsRow label="Source" value={source.name || 'inconnu'} />
          <RightsRow label="Droit" value={source.law} />
          <RightsRow label="Date de version" value={source.versionDate} />
          <RightsRow
            label="Identifiant"
            value={
              claim.identifier
                ? `${claim.identifier.type || 'id'} ${claim.identifier.value || ''}`.trim()
                : 'inconnu'
            }
          />
          <RightsRow label="Licence" value={source.license} />
          <RightsRow
            label="Accès public"
            value={ACCESS_LABELS[source.access] ?? source.access ?? 'inconnu'}
          />
          <RightsRow label="Redistribution" value={source.redistribution ?? 'inconnu'} />
          <RightsRow label="Apprentissage" value={source.learning ?? 'inconnu'} />
        </dl>
        {claim.mask ? (
          <p className="break-words">
            <strong>Valeur masquée.</strong>{' '}
            {claim.mask.reason ||
              'Le droit de redistribuer cette source n’est pas établi. Seule la provenance reste visible.'}
          </p>
        ) : null}
        {claim.unknown ? (
          <div className="break-words">
            <p>
              <strong>Inconnu.</strong> {claim.unknown.reason || 'La donnée n’est pas disponible.'}
            </p>
            {Array.isArray(claim.unknown.needs) && claim.unknown.needs.length ? (
              <ul className="mt-1 list-disc pl-5">
                {claim.unknown.needs.map((need: string, index: number) => (
                  <li key={index}>{need}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function ClaimsBlock({ claims }: { claims: any[] }) {
  return (
    <section className="mt-4 space-y-3">
      <h3 className="text-base font-semibold">
        Fiche de preuve · {claims.length} {claims.length > 1 ? 'affirmations' : 'affirmation'}
      </h3>
      {claims.map((claim, index) => (
        <ClaimCard key={claim.id || index} claim={claim} />
      ))}
    </section>
  );
}
