// CSV RFC 4180, avec BOM UTF-8 et séparateurs « ; » pour que les fichiers s'ouvrent correctement dans un Excel français.

export const CSV_SEPARATOR = ';';

function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (typeof value === 'number') text = String(value).replace('.', ',');
  else if (typeof value === 'object') text = JSON.stringify(value);
  else text = String(value);
  // Neutraliser l'injection de formules de tableur dans les cellules en texte libre.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(columns: string[], rows: Array<Record<string, unknown>>): string {
  const lines = [columns.map(cell).join(CSV_SEPARATOR)];
  for (const row of rows) lines.push(columns.map((c) => cell(row[c])).join(CSV_SEPARATOR));
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** Analyse un texte CSV (séparé par « ; » ou « , », cellules entre guillemets prises en charge), avec le numéro de ligne dans le fichier. */
export function parseCsvLines(text: string): { header: string[]; lines: Array<{ line: number; cells: string[] }> } {
  const input = text.replace(/^﻿/, '');
  const firstLine = input.slice(0, input.search(/\r?\n|$/));
  const separator = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';

  const rows: Array<{ line: number; cells: string[] }> = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (ch === '\n' || (ch === '\r' && input[i + 1] !== '\n')) line += 1;
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        value += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else value += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === separator) {
      row.push(value);
      value = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') {
        i += 1;
        line += 1;
      }
      row.push(value);
      rows.push({ line: rowLine, cells: row });
      rowLine = line;
      row = [];
      value = '';
    } else value += ch;
  }
  if (value !== '' || row.length) {
    row.push(value);
    rows.push({ line: rowLine, cells: row });
  }

  const [header, ...lines] = rows.filter((r) => r.cells.some((c) => c.trim() !== ''));
  return { header: header?.cells.map((h) => h.trim()) ?? [], lines };
}

/** Enregistrements d'un texte CSV, indexés par en-tête. */
export function parseCsv(text: string): Array<Record<string, string>> {
  const { header: keys, lines } = parseCsvLines(text);
  return lines.map(({ cells }) => Object.fromEntries(keys.map((key, i) => [key, (cells[i] ?? '').trim()])));
}

export function downloadFile(name: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
