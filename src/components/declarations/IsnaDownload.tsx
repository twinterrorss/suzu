// «Скачать для ИСНА»: the declaration as a JSON file for upload to the tax administration system.
import { FileJson } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadIsna } from '@/utils/declarations/isna';

interface Props {
  fileName: string;
  /** Builds the file content; called on click. */
  build: (() => Parameters<typeof downloadIsna>[1]) | null;
  blockers: string[];
}

export function IsnaButton({ fileName, build, blockers }: Props) {
  const disabled = !build || blockers.length > 0;
  return (
    <Button variant="outline" disabled={disabled} title={blockers.join(' ')} data-testid="isna-download"
      onClick={() => { if (build && !blockers.length) downloadIsna(fileName, build()); }}>
      <FileJson className="mr-2 h-4 w-4" />Скачать для ИСНА
    </Button>
  );
}

/** Why the file is unavailable, or what to check after upload. */
export function IsnaNotes({ blockers, notes }: { blockers: string[]; notes: string[] }) {
  const lines = blockers.length ? blockers : notes;
  if (!lines.length) return null;
  return (
    <div className="text-xs text-muted-foreground" data-testid="isna-notes">
      {lines.map(line => <p key={line}>Файл для ИСНА: {line}</p>)}
    </div>
  );
}
