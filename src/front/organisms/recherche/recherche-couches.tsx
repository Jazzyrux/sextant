import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { createLayerSearch, emptyLayerReason } from '../../../app/layerSearch.js';
import { placedLayer, planLayerLaunch } from '../../../app/layerLaunch.js';
import { renderChoices } from '../../../app/renderModes.js';
import { createFieldSurface } from '../../../app/fieldSurface.js';
import { gestionnaire } from '../../../ui/bibliotheque/etat/contexte.js';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Any = Record<string, any>;

const POINTS = new Intl.NumberFormat('fr-FR');

/** La fraîcheur en clair : « lu le 12/12/2026 », jamais un horodatage brut. */
function fraicheurLabel(layer: Any) {
  const valeur = layer?.fraicheur?.valeur;
  if (!valeur) return t('fraîcheur non publiée');
  const date = new Date(valeur);
  if (Number.isNaN(date.getTime())) return String(valeur);
  const jour = date.toLocaleDateString('fr-FR');
  return layer.fraicheur.type === 'lu-le'
    ? `${t('lu le')} ${jour}`
    : `${t('source datée du')} ${jour}`;
}

function licenceLabel(layer: Any) {
  const licence = String(layer?.licence || '').split(/[,;(]/)[0].trim();
  return licence || t('licence non publiée');
}

/** La forme de la donnée, en clair : point, surface, champ de vecteurs. */
const FORMES: Record<string, string> = {
  point: 'point',
  surface: 'surface',
  ligne: 'ligne',
  serie: 'série',
  texte: 'texte',
  grille: 'grille',
  'champ-vecteurs': 'champ de vecteurs',
};

/** Le nombre d'objets servis, ou « aucune donnée relevée » : jamais un zéro muet. */
function etatDonnees(row: Any) {
  const points = Number(row?.donnees?.points || 0);
  if (points > 0) return POINTS.format(points);
  return null;
}

/** Les couches posées, lues sur le gestionnaire au moment du rendu. */
function etatPose() {
  const manager = gestionnaire() as Any;
  const ids: string[] = manager?.getEnabledLayerIds
    ? [...manager.getEnabledLayerIds()]
    : manager?.layers
      ? [...manager.layers.keys()].filter((id: string) => manager.isEnabled?.(id))
      : [];
  return {
    enabledLayers: ids,
    layerParams: Object.fromEntries(ids.map((id) => [id, manager?.getLayerParams?.(id) || {}])),
  };
}

/** La ligne d'un résultat : son nom, et sa donnée ou son absence de donnée. */
function LigneResultat({ layer }: { layer: Any }) {
  return (
    <span className="flex items-baseline justify-between gap-2">
      <span className="text-sm font-semibold">{layer.noms?.fr || layer.id}</span>
      {etatDonnees(layer) ? (
        <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          {`${etatDonnees(layer)} ${layer.donnees.unite || t('points')}`}
        </span>
      ) : (
        <Badge
          variant="outline"
          className="border-destructive text-[11px] text-destructive"
        >
          {t('aucune donnée relevée')}
        </Badge>
      )}
    </span>
  );
}

/** Le champ de recherche des couches : un champ, les résultats, et rien d'autre. */
export function RechercheCouches({ index }: { index: Any | null }) {
  const [query, setQuery] = React.useState('');
  const [choix, setChoix] = React.useState<Any | null>(null);
  const [rendu, setRendu] = React.useState<Any | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  const [refus, setRefus] = React.useState(false);
  /** La couche posée depuis cette fiche : ses chiffres sont ceux de la carte. */
  const [poseId, setPoseId] = React.useState<string | null>(null);
  // Ouvert d'entrée : une recherche vide montre les couches disponibles.
  const [ouvert, setOuvert] = React.useState(true);
  const moteur = React.useMemo(
    () => (index ? createLayerSearch(index as any) : null),
    [index],
  );
  const resultats = React.useMemo(
    () => (moteur ? moteur.search(query, { limit: 12 }) : []),
    [moteur, query],
  );

  /** Ce que la couche dit d'elle-même : variables, échelle, intervalle. */
  const [stats, setStats] = React.useState<Any | null>(null);

  /** La légende du choroplèthe, lue sur la couche : bornes, classes, couverture. */
  const [legende, setLegende] = React.useState<Any | null>(null);

  /** Le champ de la couche active : sa section vit dans la fiche, pas ailleurs. */
  const champRef = React.useRef<Any>(null);
  const [champ, setChamp] = React.useState<Any>(null);

  /** Ce que la couche publie : un nombre de points, ou un champ sans points. */
  function donneesLabel(row: Any) {
    const points = etatDonnees(row);
    if (points)
      return `${points} ${row.donnees.unite || t('points')}`;
    return row.formes?.includes('champ-vecteurs') ? t('champ') : t('aucune donnée relevée');
  }

  /** La fiche d'une couche vide : pourquoi, et ce qui manque. */
  function videLabel(row: Any) {
    return emptyLayerReason(row);
  }

  /** L'état de pose de chaque résultat, calculé une fois par rendu. */
  const pose = React.useMemo(() => etatPose(), [resultats, note, choix, poseId]);

  /** Ce résultat est-il déjà sur la carte ? La question pose le plan, sans agir. */
  function estPosee(layer: Any) {
    const manager = gestionnaire() as Any;
    const plan = planLayerLaunch(layer, {
      knownLayers: manager?.layers ? [...manager.layers.keys()] : [],
      indicatorBySource: layer.indicateur ? { [layer.id]: layer.indicateur } : {},
    });
    return Boolean(placedLayer(layer, plan, pose));
  }

  /** La couche qui porte le rendu : celle du plan, pas toujours `world-feeds`. */
  const [cible, setCible] = React.useState('world-feeds');

  /** L'état de la couche, lu sur la couche elle-même. */
  function statsNow(layerId: string = cible) {
    const manager = gestionnaire() as Any;
    const record = manager?.layers?.get?.(layerId);
    const module = record?.module || record;
    return module?.getRenderStats?.() || null;
  }

  /**
   * La légende de la couche posée. Une source peut se dessiner par une autre
   * couche que `world-feeds` : on lit d'abord la cible, puis les couches
   * allumées qui portent déjà une légende.
   */
  function legendePosee(layerId: string) {
    const manager = gestionnaire() as Any;
    const record = manager?.layers?.get?.(layerId);
    const direct = (record?.module || record)?.getChoroplethLegend?.();
    if (direct) return direct;
    let trouvee: Any | null = null;
    manager?.layers?.forEach?.((w: Any) => {
      if (trouvee || !w?.enabled) return;
      const legende = (w.module || w)?.getChoroplethLegend?.();
      if (legende) trouvee = legende;
    });
    return trouvee;
  }

  /** La couche charge le champ à l'ouverture : on relit son état après. */
  function rafraichirStats(delays: number[] = [600], layerId: string = cible) {
    for (const delay of delays) {
      window.setTimeout(() => {
        const manager = gestionnaire() as Any;
        const record = manager?.layers?.get?.(layerId);
        const module = record?.module || record;
        setLegende(legendePosee(layerId));
        const next = statsNow(layerId);
        // Un champ porte des nœuds ; une couche de points porte le compte
        // réellement dessiné. Les deux disent la vérité de la carte.
        if (!next || (!next.nodes && !Number.isFinite(next.drawn))) return;
        setStats(next);
      }, delay);
    }
  }

  /** Les variables lues dans le champ : la barre n'en dessine aucune. */
  const variables = stats?.variables || [];

  // Une seule section de champ, montée dans la fiche quand la couche en porte un.
  React.useEffect(() => {
    // Le champ est prêt quand des nœuds sont lus : avant, ses variables sont
    // encore partielles et la section les figerait.
    if (champ || !variables.length || !stats?.nodes) return;
    const manager = gestionnaire() as Any;
    const record = manager?.layers?.get?.(cible);
    const module = record?.module || record;
    if (!module) return;
    const controleur = createFieldSurface({
      layer: module,
      licence: choix?.licence,
      rendus: choix?.rendus,
    });
    champRef.current = controleur;
    setChamp(controleur.open());
  }, [variables.length, stats?.nodes, cible, choix, champ]);

  const appliquerChamp = (methode: string, valeur?: any) => {
    const next = champRef.current?.[methode]?.(valeur);
    if (next) setChamp(next);
  };

  function choisir(layer: Any) {
    setChoix(layer);
    setNote(null);
    setOuvert(false);
    const manager = gestionnaire() as Any;
    const knownLayers = manager?.layers ? [...manager.layers.keys()] : [];
    const plan = planLayerLaunch(layer, {
      knownLayers,
      // L'index porte l'indicateur : la recherche ne charge pas l'atlas.
      indicatorBySource: layer.indicateur
        ? { [layer.id]: layer.indicateur }
        : {},
    });
    if (plan.action === 'refuse' || plan.action === 'missing') {
      setRendu(null);
      setRefus(true);
      setNote(plan.message);
      return;
    }
    // Une couche déjà posée ne se pose pas deux fois : on ouvre sa fiche.
    const deja = placedLayer(layer, plan, pose);
    if (deja) {
      setCible(deja);
      setPoseId(layer.id);
      setRefus(false);
      setNote(t('Cette couche est déjà posée sur la carte.'));
      return;
    }
    setRefus(false);
    setPoseId(layer.id);
    const choices = renderChoices(layer.rendus || []);
    const premier = choices[0] || null;
    setRendu(premier);
    const ciblePlan = plan.layerId || 'world-feeds';
    setCible(ciblePlan);
    setStats(null);
    setLegende(null);
    champRef.current = null;
    setChamp(null);
    rafraichirStats([800, 2200, 6000, 10000, 16000, 24000, 32000], ciblePlan);
    try {
      if (plan.action === 'world-feed') {
        manager?.setLayerParams?.(
          'world-feeds',
          {
            entry: layer.id,
            ...(premier ? { render: premier.kind, cellKm: premier.cellKm } : {}),
          },
          { origin: 'user' },
        );
      }
      void manager?.setEnabled?.(plan.layerId, true, { origin: 'user' });
      setNote(plan.message);
    } catch (error: Any) {
      setNote(
        `${t('La carte a refusé la couche')} : ${String(error?.message || error)}`,
      );
    }
  }

  // La surface entière : la grille lui donne sa place (zone `search`), la
  // classe ne porte que la boîte. Aucune position fixe ici.
  const cadre = cn(
    'shadcn-scope flex w-full min-w-0 flex-col overflow-hidden',
    'rounded-xl border border-border bg-card font-sans text-card-foreground shadow-lg',
  );

  if (!index) {
    return (
      <section className={cadre} data-slot="layer-search">
        <p className="px-3 py-2.5 text-xs text-muted-foreground">
          {t('L’index de recherche n’est pas encore chargé.')}
        </p>
      </section>
    );
  }

  return (
    <section
      className={cadre}
      data-slot="layer-search"
      aria-label={t('Rechercher une couche')}
    >
      <div className="flex items-center gap-2 border-b border-border px-2.5 py-2" role="search">
        <span className="text-base text-muted-foreground" aria-hidden="true">
          ⌕
        </span>
        <Input
          type="search"
          className="h-8 min-w-0 flex-1 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
          placeholder={t('Rechercher une couche')}
          aria-label={t('Rechercher une couche')}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setNote(null);
            setOuvert(true);
          }}
          onFocus={() => setOuvert(true)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOuvert(false);
            if (event.key === 'Enter' && resultats[0]) choisir(resultats[0]);
          }}
        />
        <span className="text-xs text-muted-foreground tabular-nums" aria-hidden="true">
          {resultats.length}
        </span>
      </div>

      {note ? (
        <p
          className={cn(
            'border-b border-border px-3 py-2 text-xs',
            refus ? 'text-destructive' : 'bg-muted text-foreground',
          )}
          role="status"
          data-etat={refus ? 'erreur' : 'ok'}
        >
          {note}
        </p>
      ) : null}

      {ouvert ? (
        <ul
          className="min-h-0 list-none overflow-y-auto p-1"
          role="listbox"
          aria-label={t('Couches trouvées')}
        >
          {resultats.map((layer: Any) => (
            <li
              key={layer.id}
              role="option"
              aria-selected={choix?.id === layer.id}
              className="border-b border-border last:border-b-0"
            >
              <Button
                type="button"
                variant="ghost"
                className="h-auto w-full flex-col items-stretch gap-0.5 rounded-lg px-2 py-2 text-left whitespace-normal"
                data-layer-id={layer.id}
                data-disponible={layer.donnees?.disponible ? 'oui' : 'non'}
                onClick={() => choisir(layer)}
              >
                <LigneResultat layer={layer} />
                {estPosee(layer) ? (
                  <Badge
                    variant="secondary"
                    className="self-start text-[10px] font-bold tracking-wide uppercase"
                  >
                    {t('déjà posée')}
                  </Badge>
                ) : null}
                <span className="line-clamp-2 text-xs text-muted-foreground">
                  {layer.mesure || t('Cette couche n’a pas de fiche : ce qu’elle mesure reste à écrire.')}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {layer.source ? `${layer.source} · ` : ''}
                  {fraicheurLabel(layer)} · {licenceLabel(layer)}
                </span>
              </Button>
            </li>
          ))}
          {!resultats.length ? (
            <li className="px-3 py-3 text-xs text-muted-foreground">
              {t('Aucune couche ne correspond.')}
            </li>
          ) : null}
        </ul>
      ) : null}

      {choix ? (
        <Card
          className="min-h-0 gap-2 overflow-y-auto rounded-none border-0 border-t border-border bg-transparent py-3 shadow-none"
          data-slot="layer-sheet"
        >
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-3">
            <CardTitle className="text-sm font-bold">{choix.noms?.fr || choix.id}</CardTitle>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('Fermer la fiche')}
              onClick={() => {
                setChoix(null);
                setOuvert(true);
              }}
            >
              ×
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5 px-3">
            <p className="text-xs">
              {choix.mesure || t('Fiche non écrite : la mesure de cette couche n’est pas qualifiée.')}
            </p>

            {champ ? (
              <section
                className="rounded-lg border border-border p-2.5"
                data-slot="field-panel"
              >
                <div
                  className="mb-2 flex flex-wrap gap-1.5"
                  role="group"
                  aria-label={t('Variables du champ')}
                >
                  {champ.variables.map((entry: Any) => (
                    <Button
                      key={entry.id}
                      type="button"
                      size="xs"
                      variant={champ.variable === entry.id ? 'default' : 'outline'}
                      className="rounded-full text-[11px]"
                      aria-pressed={champ.variable === entry.id}
                      data-variable={entry.id}
                      onClick={() => appliquerChamp('setVariable', entry.id)}
                    >
                      {t(entry.label)}
                    </Button>
                  ))}
                </div>

                <div
                  className="mb-2 flex flex-wrap gap-1.5"
                  role="group"
                  aria-label={t('Rendus possibles')}
                >
                  {champ.renders.map((kind: string) => (
                    <Button
                      key={kind}
                      type="button"
                      size="xs"
                      variant={champ.render === kind ? 'default' : 'outline'}
                      className="rounded-full text-[11px]"
                      aria-pressed={champ.render === kind}
                      data-render-kind={kind}
                      onClick={() => appliquerChamp('setRender', kind)}
                    >
                      {t(
                        {
                          fleches: 'Flèches',
                          particules: 'Particules',
                          isolignes: 'Isolignes',
                          aires: 'Aires pleines',
                        }[kind as string] || kind,
                      )}
                    </Button>
                  ))}
                </div>

                {champ.render === 'isolignes' || champ.render === 'aires' ? (
                  <label className="mb-2 flex items-center gap-2 text-[11px]">
                    {t('Intervalle')}
                    <Input
                      type="number"
                      className="h-6 w-16 px-1.5 py-0 text-[11px]"
                      min="0.1"
                      step="0.5"
                      value={champ.interval ?? ''}
                      onChange={(event) => {
                        const value = Number(event.target.value);
                        if (Number.isFinite(value) && value > 0)
                          appliquerChamp('setInterval', value);
                      }}
                    />
                    <span>{champ.unit || ''}</span>
                  </label>
                ) : null}

                {champ.scale ? (
                  <figure className="mb-2">
                    <div
                      className="h-2 rounded-full bg-[linear-gradient(90deg,#1f4e9c,#2a8cbf,#5fbf8f,#e8d24a,#e08b3a,#c0392b)]"
                      aria-hidden="true"
                    />
                    <figcaption className="mt-1 flex justify-between text-[11px] text-muted-foreground">
                      {Number(champ.scale.min).toFixed(1)} –{' '}
                      {Number(champ.scale.max).toFixed(1)} {champ.unit || ''}
                    </figcaption>
                  </figure>
                ) : null}

                <p className="mb-1.5 text-[11px] tabular-nums" role="status">
                  {champ.measure ? (
                    <>
                      <strong>{POINTS.format(champ.measure.primitives)}</strong>{' '}
                      {t('primitives')} · {POINTS.format(champ.measure.ms)} ms
                    </>
                  ) : (
                    champ.message || t('Rien à dessiner pour ce réglage.')
                  )}
                </p>

                {champ.ajoute ? (
                  <p className="mb-1.5 border-l-2 border-border pl-2 text-[11px] text-muted-foreground">
                    {champ.ajoute}
                  </p>
                ) : null}
                {champ.trahit ? (
                  <p className="mb-1.5 border-l-2 border-amber-400/70 pl-2 text-[11px] text-muted-foreground">
                    {champ.trahit}
                  </p>
                ) : null}

                <dl className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 text-[11px]">
                  <dt className="text-muted-foreground">{t('Source')}</dt>
                  <dd>{champ.provenance?.source || t('non publiée')}</dd>
                  <dt className="text-muted-foreground">{t('Résolution')}</dt>
                  <dd>{champ.provenance?.resolution || t('non publiée')}</dd>
                  <dt className="text-muted-foreground">{t('Cycle')}</dt>
                  <dd>{champ.provenance?.cycle || t('non publié')}</dd>
                  <dt className="text-muted-foreground">{t('Validité')}</dt>
                  <dd>{champ.provenance?.validTime || t('non publiée')}</dd>
                </dl>
              </section>
            ) : null}
            {!choix.donnees?.disponible ? (
              <div
                className="rounded-md border border-border border-l-[3px] border-l-destructive bg-muted px-2.5 py-2"
                role="note"
                data-slot="alert"
              >
                <p className="mb-1 text-[11px]">{videLabel(choix).raison}</p>
                <p className="text-[11px] text-muted-foreground">
                  <strong>{t('Ce qui manque')}</strong> : {videLabel(choix).manque}
                </p>
              </div>
            ) : null}

            <dl className="grid grid-cols-[84px_1fr] gap-x-2 gap-y-1 text-[11px]">
              <dt className="text-muted-foreground">{t('Source')}</dt>
              <dd>{choix.source || t('non publiée')}</dd>
              <dt className="text-muted-foreground">{t('Licence')}</dt>
              <dd>{choix.licence || t('non publiée')}</dd>
              <dt className="text-muted-foreground">{t('Forme')}</dt>
              <dd>{FORMES[choix.formes?.[0]] || t('non qualifiée')}</dd>
              {choix.pointDerive ? (
                <>
                  <dt className="text-muted-foreground">{t('Point dérivé')}</dt>
                  <dd>
                    {choix.pointDerive.base}
                    {choix.pointDerive.source ? ` — ${choix.pointDerive.source}` : ''}
                  </dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">{t('Couverture')}</dt>
              <dd>{choix.couverture || t('non publiée')}</dd>
              <dt className="text-muted-foreground">{t('Période')}</dt>
              <dd>{choix.periode || t('non publiée')}</dd>
              <dt className="text-muted-foreground">{t('Cadence')}</dt>
              <dd>{choix.cadence || t('non déclarée')}</dd>
              <dt className="text-muted-foreground">{t('Fraîcheur')}</dt>
              <dd>{fraicheurLabel(choix)}</dd>
              <dt className="text-muted-foreground">{t('Données')}</dt>
              <dd>{donneesLabel(choix)}</dd>
              {choix.id === poseId && Number.isFinite(stats?.drawn) ? (
                <>
                  <dt className="text-muted-foreground">{t('Sur la carte')}</dt>
                  <dd>
                    {POINTS.format(stats.drawn)} {t('objets dessinés à l’instant')}
                  </dd>
                </>
              ) : null}
            </dl>

            {legende ? (
              <section
                className="rounded-lg border border-border p-2.5"
                data-slot="choropleth-legend"
              >
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-bold tracking-wide uppercase">
                    {legende.title}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {legende.coveredLabel ||
                      `${legende.covered} pays · ${legende.missing} sans valeur`}
                  </span>
                </div>
                <div
                  className="h-2 rounded-full"
                  style={{
                    background: `linear-gradient(90deg, ${legende.buckets.map((b: Any) => b.color).join(', ')})`,
                  }}
                  aria-hidden="true"
                />
                <p className="mt-1 flex justify-between text-[11px] tabular-nums">
                  <span>{`${legende.minLabel} ${legende.unit}`}</span>
                  <span>{`${legende.maxLabel} ${legende.unit}`}</span>
                </p>
                {legende.reading ? (
                  <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                    {legende.reading}
                  </p>
                ) : null}
              </section>
            ) : null}

            {choix.limites?.length ? (
              <section className="border-t border-border pt-2" data-slot="limits">
                <h3 className="mb-1 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
                  {t('Limites')}
                </h3>
                <ul className="list-disc pl-3.5 text-[11px]">
                  {choix.limites.map((limite: Any, position: number) => (
                    <li key={`${limite.quoi}-${position}`} className="mb-1">
                      <strong>{limite.quoi}</strong>
                      <em className="block text-muted-foreground not-italic">{limite.faudrait}</em>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {!champ && choix.rendus?.length ? (
              <ol className="list-decimal pl-4 text-[11px]">
                {choix.rendus.map((rendu: Any, position: number) => (
                  <li key={`${rendu.mode}-${position}`} className="mb-1.5">
                    <strong>{rendu.mode}</strong>
                    <span className="block">{rendu.ajoute}</span>
                    <em className="block text-muted-foreground not-italic">{rendu.trahit}</em>
                  </li>
                ))}
              </ol>
            ) : !champ ? (
              <p className="text-[11px] text-muted-foreground">
                {t('Aucun rendu qualifié pour cette couche.')}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

    </section>
  );
}
