/**
 * Molécule : le champ de question, son bouton et son indice. Aucune règle :
 * la validation et le calcul restent dans la couche état et la couche calcul.
 */
import type * as React from 'react';
import { SearchIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function AskForm({
  value,
  onChange,
  onSubmit,
  hint,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  hint: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  return (
    <form
      id="ask-form"
      noValidate
      className="mt-3 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <Label htmlFor="ask-input">Votre question, en français</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          ref={inputRef}
          id="ask-input"
          name="q"
          type="text"
          autoComplete="off"
          spellCheck={false}
          minLength={3}
          maxLength={300}
          aria-describedby="ask-hint"
          placeholder="Ex. : le Batavia est-il lié à une société australienne enregistrée ?"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-11"
        />
        <Button type="submit" className="front-target h-11 px-5">
          <SearchIcon aria-hidden="true" />
          Demander
        </Button>
      </div>
      <p className="text-sm text-muted-foreground" id="ask-hint">
        {hint}
      </p>
    </form>
  );
}
