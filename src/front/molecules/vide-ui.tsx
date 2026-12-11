/**
 * The kit's empty state: one line, with an optional hint after it.
 */
export function VideUi({
  titre,
  indice,
  className,
}: {
  titre: string;
  indice?: string;
  className?: string;
}) {
  return (
    <div className={className ? `${className} ui-empty` : 'ui-empty'}>
      {titre}
      {indice ? <span className="ui-empty__hint">{indice}</span> : null}
    </div>
  );
}
