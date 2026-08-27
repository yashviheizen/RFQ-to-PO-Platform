/**
 * Excel copy-paste bulk entry — the machinery under the grid.
 *
 * Master data arrives from customers and factories as spreadsheets, and the
 * honest way to load one is to let somebody select the block in Excel, press
 * Ctrl+C and press Ctrl+V here. That means three things this module owns:
 *
 *   Parsing — Excel puts TAB-separated text on the clipboard, quoting any cell
 *   that contains a tab, a quote or a newline. A naive `split('\t')` tears a
 *   two-line description in half and silently shifts every column after it.
 *
 *   Mapping — the pasted column order is whatever the sheet happened to use.
 *   Headers are matched against each field's label and its known spellings so
 *   the common case needs no mapping at all, and the uncommon case is a
 *   dropdown rather than a re-arranged spreadsheet.
 *
 *   Reading a cell — "₹ 12,500", "1,250.00", "Yes", "TRUE", "Active" are all
 *   things a real sheet says. Refusing them would push the cleanup back into
 *   Excel, which is the work this screen exists to remove.
 *
 * What a row MEANS is deliberately not here: each master validates and imports
 * its own rows, because only it knows its invariants.
 */

/** One system field the grid can hold, and how a pasted column finds it. */
export interface BulkColumn {
  key: string;
  label: string;
  required?: boolean;
  /** Grid column width. */
  width?: string;
  /** Shown under the field name in the mapping strip. */
  hint?: string;
  /**
   * Fixed choices. When set the cell renders as a select — but a pasted value
   * outside the list is still shown, so a wrong cell can be seen and fixed
   * rather than silently blanked.
   */
  options?: { value: string; label: string }[];
  /** Header spellings that map onto this field without being asked. */
  aliases?: string[];
  /** What the downloaded template shows in its sample row. */
  example?: string;
}

export interface BulkRow {
  id: string;
  cells: Record<string, string>;
}

/** What importing this row would do. */
export type BulkAction = 'create' | 'update' | 'skip' | 'error';

export interface BulkReport {
  action: BulkAction;
  /** Field key → why the row cannot be imported as it stands. */
  errors: Record<string, string>;
  /** Field key → something worth reading that does not block the import. */
  warnings: Record<string, string>;
  /** One line describing what the row will do — 'Updates VTFM-0014'. */
  note?: string;
}

export interface BulkSummary {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  /** The rows that could not be imported, by their line number in the grid. */
  failures: { line: number; reason: string }[];
  /** Anything the importer wants to say about the batch as a whole. */
  note?: string;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/**
 * Tabs win when the text has any outside a quoted cell: Excel's clipboard
 * format is tab-separated, and a description with a comma in it is far more
 * common than a genuinely comma-separated paste.
 */
function detectDelimiter(text: string): string {
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === '\t' && !quoted) return '\t';
  }
  return ',';
}

/**
 * Clipboard text → a rectangle of cells. Handles quoted cells containing the
 * delimiter, doubled quotes ("" → ") and newlines inside a quoted cell.
 */
export function parseClipboardTable(raw: string): string[][] {
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!text.trim()) return [];
  const delim = detectDelimiter(text);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
      continue;
    }
    if (ch === '"' && cell.trim() === '') {
      quoted = true;
      continue;
    }
    if (ch === delim) {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    cell += ch;
  }
  row.push(cell);
  rows.push(row);

  // A trailing newline is normal on a copied block — it is not a blank record.
  while (rows.length && rows[rows.length - 1].every((c) => !c.trim())) rows.pop();
  return rows.map((r) => r.map((c) => c.trim()));
}

/** 'Unit Price (₹)' and 'unit_price' are the same header. */
export function normaliseHeader(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function headerTargets(col: BulkColumn): string[] {
  return [col.label, col.key, ...(col.aliases ?? [])].map(normaliseHeader).filter(Boolean);
}

/**
 * Which system field each pasted column holds. Unrecognised columns map to
 * null — 'ignore this column' — rather than to whatever field happened to be
 * next, because a wrong guess is worse than no guess here.
 */
export function autoMapColumns(header: string[], columns: BulkColumn[]): (string | null)[] {
  const taken = new Set<string>();
  return header.map((h) => {
    const n = normaliseHeader(h);
    if (!n) return null;
    const hit = columns.find((c) => !taken.has(c.key) && headerTargets(c).includes(n));
    if (!hit) return null;
    taken.add(hit.key);
    return hit.key;
  });
}

/**
 * Whether the first pasted row names the columns rather than being data.
 * People paste both ways — with the sheet's header row and without it — and
 * eating a real record as a header would lose it without a word.
 */
export function looksLikeHeader(row: string[], columns: BulkColumn[]): boolean {
  const filled = row.filter((c) => c.trim());
  if (!filled.length) return false;
  const mapped = autoMapColumns(row, columns).filter(Boolean).length;
  return mapped >= Math.max(1, Math.ceil(filled.length / 2));
}

/** Columns in system order when the paste carries no header to map. */
export function positionalMapping(width: number, columns: BulkColumn[]): (string | null)[] {
  return Array.from({ length: width }, (_, i) => columns[i]?.key ?? null);
}

/** Apply a mapping to the pasted rectangle, producing one record per line. */
export function applyMapping(
  raw: string[][],
  mapping: (string | null)[],
  columns: BulkColumn[],
  idPrefix = 'r'
): BulkRow[] {
  return raw.map((line, i) => {
    const cells: Record<string, string> = {};
    for (const c of columns) cells[c.key] = '';
    mapping.forEach((key, col) => {
      if (key) cells[key] = line[col] ?? '';
    });
    return { id: `${idPrefix}-${i}`, cells };
  });
}

/** A row nobody typed anything into — dropped rather than reported as broken. */
export function isBlankRow(row: BulkRow): boolean {
  return Object.values(row.cells).every((v) => !v.trim());
}

export function blankRow(columns: BulkColumn[], id: string): BulkRow {
  const cells: Record<string, string> = {};
  for (const c of columns) cells[c.key] = '';
  return { id, cells };
}

// ---------------------------------------------------------------------------
// Reading a cell
// ---------------------------------------------------------------------------

const TRUE_WORDS = new Set(['y', 'yes', 'true', '1', 'active', 'default', 'standard', 'x', '✓']);
const FALSE_WORDS = new Set(['n', 'no', 'false', '0', 'inactive', '-', '—']);

/** null means 'this is not a yes/no' — the caller decides if that is an error. */
export function parseBoolCell(v: string): boolean | null {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  if (TRUE_WORDS.has(s)) return true;
  if (FALSE_WORDS.has(s)) return false;
  return null;
}

/** Tolerates '₹', thousands separators and stray spaces; null if not a number. */
export function parseNumberCell(v: string): number | null {
  const s = v.replace(/[₹$,\s]/g, '').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Match a pasted word against a fixed option list, on value or on label. */
export function matchOption(
  v: string,
  options: { value: string; label: string }[]
): string | null {
  const n = normaliseHeader(v);
  if (!n) return null;
  const hit =
    options.find((o) => normaliseHeader(o.value) === n) ??
    options.find((o) => normaliseHeader(o.label) === n) ??
    options.find((o) => normaliseHeader(o.label).startsWith(n));
  return hit?.value ?? null;
}

/** The header row plus one worked example, for the Download Template action. */
export function templateRows(columns: BulkColumn[]): (string | number)[][] {
  return [columns.map((c) => c.label), columns.map((c) => c.example ?? '')];
}
