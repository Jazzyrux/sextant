/**
 * Molécule : un badge qui dit « fixture ». Il répond à une seule
 * micro-question — cette valeur est-elle une démonstration ?
 */
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

export function FixtureBadge({ label = 'fixture' }: { label?: string }) {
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
