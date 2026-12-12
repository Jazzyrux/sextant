/**
 * La fiche d'une ligne : tout ce que les deux anciens panneaux disaient d'une
 * source, au même endroit.
 *
 * Elle reçoit la ligne et l'entrée brute du catalogue : licence, attribution,
 * URL, unité, échantillon, relevé mesuré, sources citées. Rien n'est recopié
 * dans un second état ; la fiche lit ce que la table a reçu.
 */
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { ActionsGlobe } from '@/molecules/sources/actions-globe';
import { EtatSource } from '@/molecules/sources/etat-source';

type Any = Record<string, any>;

const ligne = (label: string, value: React.ReactNode) => (
  <p className="break-words">
    <span className="text-foreground">{label}</span> {value}
  </p>
);

/** Le relevé mesuré, tel quel : un code, une taille, un échec daté. */
function releve(entry: Any) {
  const probe = entry?.probe;
  if (!probe) return 'aucun relevé mesuré';
  const parts = [
    Number.isFinite(probe.http) ? `HTTP ${probe.http}` : null,
    Number.isFinite(probe.bytes) ? `${probe.bytes} octets` : null,
    probe.ok === false ? 'relevé en échec' : null,
    probe.at ? String(probe.at) : null,
    probe.error ? String(probe.error) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'relevé sans code';
}

export function DetailSource({ ligneSource }: { ligneSource: Any }) {
  if (!ligneSource) return null;
  const entry = ligneSource.entry || {};
  const sources = Array.isArray(entry.sources) ? entry.sources : [];
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <span className="min-w-0 break-words">{ligneSource.nom}</span>
          <EtatSource etat={ligneSource.etat} label={ligneSource.etatLabel} />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-1.5 text-sm text-muted-foreground">
        <div className="pb-2">
          <p className="mb-2 text-xs text-muted-foreground">
            Sur le globe : « Voler vers » ouvre la vue sur le point publié, la
            couche allumée. « Basculer la couche » l’allume sans bouger la
            caméra. Un point non publié ne se promet pas : l’action manque.
          </p>
          <ActionsGlobe
            token={ligneSource.jeton}
            lat={ligneSource.lat}
            lon={ligneSource.lon}
          />
        </div>
        <Separator className="my-2" />
        {ligne('Famille', ligneSource.famille)}
        {ligne('Type', ligneSource.kind)}
        {ligne('Fournisseur', ligneSource.fournisseur || '—')}
        {ligne('Fraîcheur', ligneSource.fraicheur || '—')}
        {ligne('Raison', ligneSource.raison || '—')}
        <Separator className="my-2" />
        {ligne('Licence', ligneSource.licence || '—')}
        {ligne('Attribution', entry.attribution || '—')}
        {ligne('Unité', entry.unit || '—')}
        {ligne('Échantillon', entry.sample || '—')}
        {entry.protocol ? ligne('Protocole', entry.protocol) : null}
        {entry.cadence ? ligne('Cadence', entry.cadence) : null}
        {entry.geom ? ligne('Rendu', entry.geom) : null}
        {entry.tracks ? ligne('Pistes', entry.tracks) : null}
        {entry.region ? ligne('Région', entry.region) : null}
        {entry.auth ? ligne('Authentification', entry.auth) : null}
        {ligne(
          'Point publié',
          ligneSource.lat != null && ligneSource.lon != null
            ? `${Number(ligneSource.lat).toFixed(4)}, ${Number(ligneSource.lon).toFixed(4)}`
            : '—',
        )}
        {ligne('Relevé', releve(entry))}
        {entry.sourceUrl ? (
          <p className="break-all">
            <span className="text-foreground">Source</span>{' '}
            <a
              className="front-target inline-flex min-h-11 items-center underline"
              href={entry.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {entry.sourceUrl}
            </a>
          </p>
        ) : (
          ligne('Source', '—')
        )}
        {entry.docs && entry.docs !== entry.sourceUrl && entry.docs !== entry.url ? (
          <p className="break-all">
            <span className="text-foreground">Documentation</span>{' '}
            <a
              className="front-target inline-flex min-h-11 items-center underline"
              href={entry.docs}
              target="_blank"
              rel="noopener noreferrer"
            >
              {entry.docs}
            </a>
          </p>
        ) : null}
        {sources.length ? (
          <>
            <Separator className="my-2" />
            <p className="text-foreground">Sources citées</p>
            <ul className="list-disc space-y-1 pl-5">
              {sources.map((source: Any, index: number) => (
                <li key={`${source?.url || source?.name || index}`} className="break-all">
                  {source?.name ? <span className="text-foreground">{source.name} </span> : null}
                  {source?.url ? (
                    <a
                      className="underline"
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {source.url}
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <Separator className="my-2" />
        <p>
          <span className="text-foreground">Identifiant</span>{' '}
          <Badge variant="outline" className="font-mono">
            {ligneSource.id}
          </Badge>
        </p>
      </CardContent>
    </Card>
  );
}
