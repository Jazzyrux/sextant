/**
 * Organisme : une réponse du moteur, de son verdict à ses inconnus. Il ne
 * décide rien : chaque valeur vient du moteur, une valeur absente s'écrit
 * « inconnu ».
 */
import { LinkIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DatePair } from '@/molecules/date-pair';
import { FixtureBadge } from '@/molecules/fixture-badge';
import { safeHref, TARGET, VERDICT_LABELS } from '@/mechanics/format.mjs';
import { ClaimsBlock } from './claims-block';
import { CorrectionsBlock } from './corrections-block';
import { ErrorPanel } from './error-panel';
import { HistoryBlock } from './history-block';
import { OriginsBlock } from './origins-block';
import { RefusalPanel } from './refusal-panel';
import { UnknownsBlock } from './unknowns-block';

function VesselLine({ vessel }: { vessel: any }) {
  const href = safeHref(vessel.url);
  return (
    <p className="mt-2 break-words text-sm">
      <strong>{vessel.name || 'navire sans nom'}</strong>
      {` · identifiant ${vessel.id || 'inconnu'} · naufrage ${vessel.year ?? vessel.dating ?? 'date inconnue'} · source ${vessel.source || 'inconnue'}`}
      {href ? (
        <>
          {' · '}
          <a href={href} target="_blank" rel="noreferrer noopener" className={TARGET}>
            <LinkIcon className="size-4" aria-hidden="true" />
            notice
          </a>
        </>
      ) : null}
    </p>
  );
}

export function Answer({ result }: { result: any }) {
  if (!result) return <ErrorPanel message="résultat vide" />;
  const verdictKey = Object.hasOwn(VERDICT_LABELS, result.verdict) ? result.verdict : null;
  const claims = Array.isArray(result.claims) ? result.claims : [];
  const unknowns = Array.isArray(result.unknowns) ? result.unknowns : [];
  return (
    <div className="mt-6 space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={verdictKey === 'hors-domaine' ? 'destructive' : 'default'}>
              {verdictKey ? VERDICT_LABELS[verdictKey] : String(result.verdict ?? 'inconnu')}
            </Badge>
            {result.fixture?.used ? <FixtureBadge /> : null}
            {result.dataState ? (
              <Badge variant="secondary">
                {result.dataState.mode === 'live' ? 'donnée en direct' : 'extrait daté'}
              </Badge>
            ) : null}
          </div>
          <CardTitle className="mt-2 text-lg leading-snug break-words">
            {result.answer || 'Aucune réponse rendue.'}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {result.vessel ? <VesselLine vessel={result.vessel} /> : null}
          <DatePair result={result} />
        </CardContent>
      </Card>
      <OriginsBlock origins={result.origins} />
      <HistoryBlock history={result.history} />
      {result.verdict === 'constat' && Array.isArray(result.corrections) ? (
        <CorrectionsBlock corrections={result.corrections} />
      ) : null}
      {result.refusal ? <RefusalPanel result={result} /> : null}
      {claims.length ? (
        <ClaimsBlock claims={claims} />
      ) : result.verdict !== 'hors-domaine' ? (
        <p className="text-sm text-muted-foreground">
          Aucune affirmation décisive n’est établie. La réponse reste « inconnu » : elle n’est pas
          présentée comme validée.
        </p>
      ) : null}
      {unknowns.length ? <UnknownsBlock unknowns={unknowns} /> : null}
    </div>
  );
}
