// ---------------------------------------------------------------------------
// Minimal, dependency-free PDF writer.
//
// The platform ships no PDF library, so this module builds a valid PDF 1.4
// document by hand: A4 pages, Helvetica / Helvetica-Bold text, hairline rules
// and filled rectangles. That is everything a business document needs and
// nothing more — it is deliberately NOT a general-purpose renderer (no images,
// no embedded fonts, no vector paths beyond lines and boxes).
//
// Encoding note: the two base-14 fonts are declared WinAnsiEncoding, so every
// string is first folded to Latin-1 by `pdfSafe` (the rupee sign, bullets and
// en/em dashes have no WinAnsi slot and are transliterated). Keeping every
// emitted byte inside 0-255 also means the file's character length equals its
// byte length, which is what makes the xref offsets below correct.
// ---------------------------------------------------------------------------

export const PDF_PAGE_WIDTH = 595.28; // A4 portrait, points
export const PDF_PAGE_HEIGHT = 841.89;

export type PdfColor = [number, number, number];

export interface PdfTextOpts {
  size?: number;
  bold?: boolean;
  color?: PdfColor;
}

const DEFAULT_INK: PdfColor = [0.11, 0.13, 0.18];
const DEFAULT_RULE: PdfColor = [0.8, 0.83, 0.87];

// Characters WinAnsiEncoding cannot render, mapped to their nearest ASCII form.
const TRANSLITERATE: Record<string, string> = {
  '\u20b9': 'Rs. ', // rupee sign
  '\u2022': '-', // bullet
  '\u00b7': '-', // middle dot
  '\u2013': '-', // en dash
  '\u2014': '-', // em dash
  '\u2018': "'",
  '\u2019': "'",
  '\u201c': '"',
  '\u201d': '"',
  '\u2026': '...',
  '\u00a0': ' ', // non-breaking space
  '\u2192': '->',
  '\u2713': 'Yes', // check mark
  '\t': ' ',
};

/** Folds a UI string down to something the base-14 Helvetica fonts can print. */
export function pdfSafe(s: string): string {
  let out = '';
  for (const ch of s ?? '') {
    const swap = TRANSLITERATE[ch];
    if (swap !== undefined) {
      out += swap;
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    out += code >= 32 && code <= 255 ? ch : '?';
  }
  return out;
}

// Approximate Helvetica advance widths as a fraction of the font size. Exact
// metrics would need the AFM tables; these buckets are accurate enough to wrap
// and truncate a table cell so it never overruns its column.
function charWidth(ch: string): number {
  if (ch === ' ') return 0.278;
  if ("iljI.,:;|!'`".includes(ch)) return 0.28;
  if ('ftr()[]{}/\\-'.includes(ch)) return 0.34;
  if ('mw'.includes(ch)) return 0.83;
  if ('MW@'.includes(ch)) return 0.92;
  if (ch >= '0' && ch <= '9') return 0.556;
  if (ch >= 'A' && ch <= 'Z') return 0.68;
  return 0.55;
}

/** Rendered width of `s` in points. */
export function textWidth(s: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of pdfSafe(s)) w += charWidth(ch);
  return w * size * (bold ? 1.04 : 1);
}

/** Greedy word wrap; over-long single words are hard-split rather than clipped. */
export function wrapText(s: string, maxWidth: number, size: number, bold = false): string[] {
  const words = pdfSafe(s ?? '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = '';
  const push = () => {
    if (line) lines.push(line);
    line = '';
  };
  for (let word of words) {
    // A single token wider than the column (a long item code) is chopped.
    while (textWidth(word, size, bold) > maxWidth) {
      let cut = word.length - 1;
      while (cut > 1 && textWidth(word.slice(0, cut), size, bold) > maxWidth) cut--;
      push();
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    const candidate = line ? `${line} ${word}` : word;
    if (textWidth(candidate, size, bold) <= maxWidth) line = candidate;
    else {
      push();
      line = word;
    }
  }
  push();
  return lines.length ? lines : [''];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// PDF literal strings escape the delimiters; everything outside printable ASCII
// goes out as an octal escape so the emitted stream stays 7-bit.
function escapeString(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (ch === '\\' || ch === '(' || ch === ')') out += `\\${ch}`;
    else if (c < 32 || c > 126) out += `\\${c.toString(8).padStart(3, '0')}`;
    else out += ch;
  }
  return out;
}

/**
 * A one-column A4 document with a top-down cursor. Callers either draw at an
 * explicit baseline (`textAt`) or reserve a row and let the cursor advance
 * (`row` / `line`); `ensure` breaks to a new page before anything would fall
 * below the bottom margin.
 */
export class PdfDoc {
  readonly margin: number;
  private readonly pages: string[][] = [];
  private ops: string[];
  private cursor: number;

  constructor(margin = 44) {
    this.margin = margin;
    this.ops = [];
    this.pages.push(this.ops);
    this.cursor = PDF_PAGE_HEIGHT - margin;
  }

  get left(): number {
    return this.margin;
  }
  get right(): number {
    return PDF_PAGE_WIDTH - this.margin;
  }
  get contentWidth(): number {
    return PDF_PAGE_WIDTH - this.margin * 2;
  }
  get y(): number {
    return this.cursor;
  }
  get pageCount(): number {
    return this.pages.length;
  }

  addPage(): void {
    this.ops = [];
    this.pages.push(this.ops);
    this.cursor = PDF_PAGE_HEIGHT - this.margin;
  }

  /** Breaks to a new page when `needed` points would run past the bottom margin. */
  ensure(needed: number): void {
    if (this.cursor - needed < this.margin) this.addPage();
  }

  /** Moves the cursor down without drawing. */
  down(points: number): void {
    this.cursor -= points;
  }

  /** Reserves a row `leading` points tall and returns the text baseline in it. */
  row(size: number, leading?: number): number {
    const lead = leading ?? size + 4;
    this.ensure(lead);
    this.cursor -= size;
    const baseline = this.cursor;
    this.cursor -= lead - size;
    return baseline;
  }

  /** Draws text at an explicit baseline. Does not move the cursor. */
  textAt(s: string, x: number, baseline: number, o: PdfTextOpts = {}): void {
    const size = o.size ?? 10;
    const [r, g, b] = o.color ?? DEFAULT_INK;
    this.ops.push(
      `BT ${o.bold ? '/F2' : '/F1'} ${size} Tf ${r} ${g} ${b} rg ` +
        `1 0 0 1 ${round2(x)} ${round2(baseline)} Tm (${escapeString(pdfSafe(s))}) Tj ET`
    );
  }

  /** Draws one line of text at the cursor and advances past it. */
  line(s: string, o: PdfTextOpts & { x?: number; leading?: number } = {}): void {
    const size = o.size ?? 10;
    const baseline = this.row(size, o.leading);
    this.textAt(s, o.x ?? this.left, baseline, o);
  }

  /** Horizontal hairline across the content width (or an explicit span). */
  rule(o: { y?: number; x1?: number; x2?: number; color?: PdfColor; width?: number } = {}): void {
    const [r, g, b] = o.color ?? DEFAULT_RULE;
    const y = o.y ?? this.cursor;
    this.ops.push(
      `${r} ${g} ${b} RG ${o.width ?? 0.6} w ${round2(o.x1 ?? this.left)} ${round2(y)} m ` +
        `${round2(o.x2 ?? this.right)} ${round2(y)} l S`
    );
  }

  /** Filled rectangle, given its BOTTOM-left corner (PDF's own origin). */
  rect(x: number, bottom: number, w: number, h: number, fill: PdfColor): void {
    this.ops.push(`${fill.join(' ')} rg ${round2(x)} ${round2(bottom)} ${round2(w)} ${round2(h)} re f`);
  }

  /** Serialises the document. Object ids: 1 catalog, 2 pages, then page/content pairs, then the two fonts. */
  build(): Uint8Array {
    const pageCount = this.pages.length;
    const fontRegular = 3 + pageCount * 2;
    const fontBold = fontRegular + 1;
    const objects: string[] = [];

    objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
    objects[1] =
      `<< /Type /Pages /Kids [${this.pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pageCount} >>`;

    this.pages.forEach((ops, i) => {
      const pageId = 3 + i * 2;
      const contentId = pageId + 1;
      objects[pageId - 1] =
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${round2(PDF_PAGE_WIDTH)} ${round2(PDF_PAGE_HEIGHT)}] ` +
        `/Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentId} 0 R >>`;
      const stream = ops.join('\n');
      objects[contentId - 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    });

    objects[fontRegular - 1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objects[fontBold - 1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';

    let file = '%PDF-1.4\n';
    const offsets: number[] = [];
    objects.forEach((body, i) => {
      offsets[i] = file.length;
      file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });

    const xrefAt = file.length;
    file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const off of offsets) file += `${String(off).padStart(10, '0')} 00000 n \n`;
    file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;

    const bytes = new Uint8Array(file.length);
    for (let i = 0; i < file.length; i++) bytes[i] = file.charCodeAt(i) & 0xff;
    return bytes;
  }
}

/** Saves PDF bytes to the user's machine. */
export function downloadPdf(filename: string, bytes: Uint8Array): void {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Rough size label for an attachment chip — the byte count, not a guess. */
export function byteSizeLabel(bytes: Uint8Array): string {
  const kb = bytes.length / 1024;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(kb))} KB`;
}
