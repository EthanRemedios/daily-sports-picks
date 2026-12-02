/**
 * Minimal RFC 4180 reader: quoted fields, doubled quotes, commas and newlines
 * inside quotes, CRLF or LF. Yields one object per data row, keyed by header.
 */
export function* readCsv(text: string): Generator<Record<string, string>> {
  let header: string[] | null = null;
  for (const row of readCsvRows(text)) {
    if (!header) {
      header = row;
      if (header[0]?.charCodeAt(0) === 0xfeff) header[0] = header[0].slice(1);
      continue;
    }
    if (row.length === 1 && row[0] === '') continue; // blank line
    if (row.length !== header.length) {
      throw new Error(`CSV row has ${row.length} fields, header has ${header.length}: ${row.slice(0, 4).join(',')}…`);
    }
    const record: Record<string, string> = {};
    for (let i = 0; i < header.length; i += 1) record[header[i] as string] = row[i] as string;
    yield record;
  }
}

export function* readCsvRows(text: string): Generator<string[]> {
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      // Fast path: copy everything up to the next quote in one slice.
      const next = text.indexOf('"', i);
      const end = next === -1 ? n : next;
      field += text.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      i += 1;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      field = '';
      yield row;
      row = [];
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      field += ch;
      i += 1;
    }
  }
  if (inQuotes) throw new Error('CSV ended inside a quoted field');
  if (field !== '' || row.length > 0) {
    row.push(field);
    yield row;
  }
}

/** Parse a whole-number cell such as "69" or "2370.0". Throws on anything else. */
export function wholeNumber(cell: string, what: string): number {
  const value = Number(cell);
  if (cell.trim() === '' || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`Expected a whole number for ${what}, got "${cell}"`);
  }
  return value;
}
