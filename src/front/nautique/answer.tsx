/**
 * Le rendu d'une réponse du moteur nautique : verdict, deux dates séparées,
 * origines, historique, corrections, fiche de preuve, refus et inconnus.
 *
 * Ce fichier ne décide rien. Chaque valeur vient de `engine.js` ; une valeur
 * absente s'écrit « inconnu ».
 */
import * as React from 'react';
import { AlertTriangleIcon, InfoIcon, LinkIcon, ShieldAlertIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  ACCESS_LABELS,
  formatDate,
  isFixtureClaim,
  safeHref,
  stateVariant,
  TARGET,
  VERDICT_LABELS,
} from './format';

function FixtureBadge({ label = 'fixture' }: { label?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" className="bg-muted text-muted-foreground">
          {label}
        </Badge>
      </TooltipTrigger>
      <TooltipContent>
        Fixture de démonstration : elle prouve un comportement, jamais une donnée réelle.
      </TooltipContent>
    </Tooltip>
  );
}

function DateBadge({
  kind,
  label,
  value,
}: {
  kind: 'data' | 'answer';
  label: string;
  value?: string | null;
}) {
  const formatted = formatDate(value);
  return (
    <Badge
      variant="outline"
      data-date-kind={kind}
      className="flex min-h-11 w-full flex-col items-start gap-0 rounded-lg px-3 py-2 text-left text-sm font-normal whitespace-normal text-card-foreground"
    >
      <span className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span className="block break-words font-medium">{formatted ?? 'date inconnue'}</span>
    </Badge>
  );
}

export function DatesBlock({ result }: { result: any }) {
  const corrections = Array.isArray(result.corrections) ? result.corrections : [];
  return (
    <div className="mt-4">
      <div
        className="grid gap-2 sm:grid-cols-2"
        aria-label="Dates de la donnée et de la réponse"
      >
        <DateBadge kind="data" label="Donnée" value={result.dataDate} />
        <DateBadge kind="answer" label="Réponse" value={result.answerDate} />
      </div>
      {corrections.length ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Cette réponse reprend une correction datée. La date de l’extrait ci-dessus n’est pas la
          date de la correction : chaque valeur corrigée porte sa propre date sous « Corrections de
          registre ».
        </p>
      ) : null}
    </div>
  );
}

export function OriginsBlock({ origins }: { origins: any }) {
  if (!origins || !Number.isFinite(origins.count)) return null;
  const groups = Array.isArray(origins.groups) ? origins.groups : [];
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="text-base">Origines qui soutiennent la conclusion</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-sm font-medium break-words">{origins.label || 'inconnu'}</p>
        {origins.count <= 1 ? (
          <Alert>
            <InfoIcon aria-hidden="true" />
            <AlertDescription>Une seule origine : ce n’est pas un consensus.</AlertDescription>
          </Alert>
        ) : null}
        {groups.length ? (
          <ul className="space-y-1 text-sm">
            {groups.map((group: any) => {
              const date = formatDate(group.date) ?? group.date ?? 'date inconnue';
              return (
                <li key={group.id} className="break-words">
                  <strong>{group.label || group.id || 'origine sans nom'}</strong>
                  {` · ${group.kind || 'nature inconnue'} · ${date}`}
                  {group.copyOf
                    ? ` · copie de ${group.copyOf}, non indépendante`
                    : group.independent === false
                      ? ' · ne compte pas comme origine'
                      : ' · indépendante'}
                </li>
              );
            })}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function CorrectionsBlock({ corrections }: { corrections: any[] }) {
  if (!Array.isArray(corrections) || !corrections.length) return null;
  return (
    <section className="mt-4 space-y-3" aria-label="Corrections de registre">
      <h3 className="text-base font-semibold">Corrections de registre</h3>
      {corrections.map((correction) => {
        const old = correction.old || {};
        const fresh = correction.new || {};
        return (
          <Card key={correction.id}>
            <CardHeader>
              <CardTitle className="text-sm">
                {correction.taskLabel || correction.taskId || 'tâche non nommée'}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Affirmation originale
                </p>
                <p className="break-words">
                  {formatDate(old.date) ?? old.date ?? 'date inconnue'}
                  {` · ${old.reading || 'affirmation originale'} · ${old.value ?? 'valeur inconnue'} · source : ${old.source || 'inconnue'}`}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Correction datée
                </p>
                <p className="break-words">
                  {formatDate(fresh.date) ?? fresh.date ?? 'date inconnue'}
                  {` · ${fresh.reading || 'correction datée'} · ${fresh.value ?? 'valeur inconnue'} · source : ${fresh.source || 'inconnue'}`}
                  {fresh.sha ? ` · sha ${fresh.sha}` : ''}
                </p>
              </div>
              {correction.why ? (
                <p className="break-words">Pourquoi : {correction.why}</p>
              ) : null}
              {correction.origin ? (
                <p className="break-words">Correction enregistrée par : {correction.origin}</p>
              ) : null}
              <p className="font-medium">L’affirmation originale reste visible.</p>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}

export function HistoryBlock({ history }: { history: any }) {
  if (!history) return null;
  const versions = Array.isArray(history.versions) ? history.versions : [];
  const same = Array.isArray(history.same) ? history.same : [];
  const changed = Array.isArray(history.changed) ? history.changed : [];
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="text-base">Deux versions datées de la même origine</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Ces deux versions sont datées et marquées. Ce ne sont pas des corrections : c’est la même
          origine Wikidata, relevée deux fois.
        </p>
        {versions.length ? (
          <ScrollArea className="w-full rounded-md border">
            <div className="overflow-x-auto">
              <div className="min-w-[34rem]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Version</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Route</TableHead>
                  <TableHead>Enregistrements</TableHead>
                  <TableHead>Origine</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {versions.map((version: any) => (
                  <TableRow key={version.id || version.label}>
                    <TableCell>{version.label || version.id || 'version'}</TableCell>
                    <TableCell>
                      {formatDate(version.date) ?? version.date ?? 'date inconnue'}
                    </TableCell>
                    <TableCell>{version.route || 'inconnue'}</TableCell>
                    <TableCell>
                      {Number.isFinite(version.records) ? String(version.records) : 'inconnu'}
                    </TableCell>
                    <TableCell>{version.originId || 'inconnue'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
              </div>
            </div>
          </ScrollArea>
        ) : null}
        {same.length ? (
          <div>
            <h4 className="font-medium">Ce qui ne change pas</h4>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {same.map((field: any, index: number) => (
                <li key={`${field.field}-${index}`} className="break-words">
                  {field.field} : {field.value} (identique dans les deux versions)
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {changed.length ? (
          <div>
            <h4 className="font-medium">
              Ce qui change, avec les deux dates et les deux sources
            </h4>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {changed.map((change: any, index: number) => (
                <li key={`${change.field}-${index}`} className="break-words">
                  <strong>{change.field || 'champ sans nom'}</strong> :{' '}
                  {`« ${change.before ?? 'inconnu'} » (${formatDate(change.beforeDate) ?? change.beforeDate ?? 'date inconnue'} · ${change.beforeSource || 'source inconnue'})`}{' '}
                  →{' '}
                  {`« ${change.after ?? 'inconnu'} » (${formatDate(change.afterDate) ?? change.afterDate ?? 'date inconnue'} · ${change.afterSource || 'source inconnue'})`}
                  {change.why ? <span className="text-muted-foreground"> Pourquoi : {change.why}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {history.note ? <p className="text-muted-foreground">{history.note}</p> : null}
      </CardContent>
    </Card>
  );
}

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
  const value =
    claim.mask ? (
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
              <strong>Inconnu.</strong>{' '}
              {claim.unknown.reason || 'La donnée n’est pas disponible.'}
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

export function RefusalPanel({ result }: { result: any }) {
  const handles = Array.isArray(result.perimeter?.handles) ? result.perimeter.handles : [];
  return (
    <Alert variant="destructive" className="mt-4" aria-label="Refus">
      <ShieldAlertIcon aria-hidden="true" />
      <AlertTitle>Refus — hors périmètre</AlertTitle>
      <AlertDescription>
        <p>{result.refusal?.reason || 'Cette question sort du domaine.'}</p>
        <p>
          Cette question n’est pas traitée. Le système ne la présente pas comme une réponse
          validée.
        </p>
        {handles[0] ? <p>Ce que le domaine traite : {handles[0]}</p> : null}
      </AlertDescription>
    </Alert>
  );
}

export function UnknownsBlock({ unknowns }: { unknowns: any[] }) {
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="text-base">Ce qui reste inconnu</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2 text-sm">
          {unknowns.map((unknown, index) => {
            const needs = Array.isArray(unknown.needs) ? unknown.needs : [];
            return (
              <li key={index} className="break-words">
                <strong>{unknown.question || 'Question sans intitulé'}</strong>
                {` — ${unknown.reason || 'raison inconnue'}`}
                {needs.length ? ` Pour le savoir : ${needs.join(' ; ')}.` : ''}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

export function ErrorPanel({ message }: { message: string }) {
  return (
    <Alert variant="destructive" className="mt-4">
      <AlertTriangleIcon aria-hidden="true" />
      <AlertTitle>Pas de réponse</AlertTitle>
      <AlertDescription>
        <p>
          Le moteur n’a pas rendu de résultat. Aucune réponse n’est affichée et rien n’est présenté
          comme validé.
        </p>
        <p className="break-words">{message}</p>
      </AlertDescription>
    </Alert>
  );
}

function VesselLine({ vessel }: { vessel: any }) {
  const href = safeHref(vessel.url);
  return (
    <p className="mt-2 break-words text-sm">
      <strong>{vessel.name || 'navire sans nom'}</strong>
      {` · identifiant ${vessel.id || 'inconnu'} · naufrage ${vessel.year ?? vessel.dating ?? 'date inconnue'} · source ${vessel.source || 'inconnue'}`}
      {href ? (
        <>
          {' · '}
          <a
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className={TARGET}
          >
            <LinkIcon className="size-4" aria-hidden="true" />
            notice
          </a>
        </>
      ) : null}
    </p>
  );
}

export function Result({ result }: { result: any }) {
  if (!result) return <ErrorPanel message="résultat vide" />;
  const verdictKey = Object.hasOwn(VERDICT_LABELS, result.verdict) ? result.verdict : null;
  const claims = Array.isArray(result.claims) ? result.claims : [];
  const unknowns = Array.isArray(result.unknowns) ? result.unknowns : [];
  return (
    <TooltipProvider delayDuration={200}>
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
            <DatesBlock result={result} />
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
    </TooltipProvider>
  );
}
