/**
 * Organisme : le pied de page « Sources et limites ». Il nomme l'extrait, la
 * route, la fixture et le dépôt. Aucun chiffre n'y est calculé.
 */
import { ExternalLinkIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { TARGET } from '@/mechanics/format.mjs';

export function SourcesFooter({ extractMeta }: { extractMeta: string }) {
  return (
    <footer className="border-t">
      <div className="mx-auto w-full max-w-5xl px-4 pb-10 pt-6 sm:px-6">
        <h2 className="text-base font-semibold">Sources et limites</h2>
        <p id="extract-meta" className="mt-2 text-sm text-muted-foreground">
          {extractMeta}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Les épaves viennent de la route <code>/api/shipwrecks</code> de l’application, ou, si elle
          ne répond pas, de l’extrait réel Wikidata daté ci-dessus. Le registre australien réel n’est
          pas installé : seule la fixture est affichée, et elle est marquée.
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Une fixture prouve un comportement, jamais une performance réelle. Aucun chiffre n’est
          inventé : une donnée absente s’écrit « inconnu ».
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a
            className={TARGET}
            href="https://github.com/Jazzyrux/sextant"
            target="_blank"
            rel="noreferrer noopener"
          >
            <ExternalLinkIcon className="size-4" aria-hidden="true" />
            Code source
          </a>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="outline" className="front-target px-3">
                ACN : fixture marquée
              </Badge>
            </TooltipTrigger>
            <TooltipContent>
              Les ACN affichés sont fictifs. Seul leur contrôle mod 10 est réel.
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </footer>
  );
}
