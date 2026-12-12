/**
 * La page `/statut/` : elle branche l'état sur la disposition, et rien de plus.
 *
 * Elle appelle le cas d'usage (`useEtat`) et passe les zones déjà rendues au
 * template. Aucun accès aux fichiers, aucun calcul de vue ici.
 */
import { useEtat } from '@/data/statut/use-etat';
import { Section } from '@/molecules/statut/section';
import { ApiSection } from '@/organisms/statut/api-section';
import { ChainesSection } from '@/organisms/statut/chaines-section';
import { CoffreSection } from '@/organisms/statut/coffre-section';
import { CommitCard } from '@/organisms/statut/commit-card';
import { DonneesIndisponibles } from '@/organisms/statut/donnees-indisponibles';
import { PaysSection } from '@/organisms/statut/pays-section';
import { SourcesSection } from '@/organisms/statut/sources-section';
import { StatutFooter } from '@/organisms/statut/statut-footer';
import { StatutHeader } from '@/organisms/statut/statut-header';
import { WorkflowsSection } from '@/organisms/statut/workflows-section';
import { StatutTemplate } from '@/templates/statut-template';

export function App() {
  const { etat, pastille, pays, depot, texte, dernierSucces, erreur, chargement, charger } =
    useEtat();

  return (
    <StatutTemplate
      header={
        <StatutHeader
          texte={texte}
          pastille={pastille}
          versionCourt={etat?.commit?.court}
          dernierSucces={dernierSucces}
          chargement={chargement}
          onCharger={() => void charger()}
        />
      }
      alert={
        erreur ? (
          <DonneesIndisponibles erreur={erreur} onCharger={() => void charger()} />
        ) : undefined
      }
      footer={
        <StatutFooter depot={depot} genereLe={etat?.genere_le} commitCourt={etat?.commit?.court} />
      }
    >
      <Section id="s-commit" title="Dernier commit de main">
        <CommitCard commit={etat?.commit} />
      </Section>

      <Section id="s-api" title="API des registres">
        <ApiSection api={etat?.api} />
      </Section>

      <Section id="s-pays" title="Pays servis et plafonds">
        <PaysSection pays={pays} />
      </Section>

      <Section id="s-chain" title="Chaînes pays">
        <ChainesSection chaines={etat?.chaines} />
      </Section>

      <Section id="s-vault" title="Coffre Obsidian">
        <CoffreSection coffre={etat?.coffre} />
      </Section>

      <Section id="s-wf" title="Workflows GitHub Actions">
        <WorkflowsSection workflows={etat?.workflows} />
      </Section>

      <Section id="s-src" title="Sources mondiales retenues">
        <SourcesSection sources={etat?.sources} />
      </Section>
    </StatutTemplate>
  );
}
