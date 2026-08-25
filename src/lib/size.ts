import type { ItemCode, ItemGroup, SizeStandard } from '@/types';

// Sizes arrive in five conventions across the catalogue — DN50, 50 NB, 500 mm,
// 1/2" NPT — and two of them measure different things. A bore and a tube length
// are both "500", so comparing the raw label is wrong. Parsing to a nominal
// bore in millimetres, and only where the convention actually IS a bore, lets
// an orifice plate match its flange assembly without relying on both sheets
// having typed the size identically.

/**
 * Nominal bore for inch-denominated sizes, in millimetres — threads at the
 * small end, pipe sizes above them. Both spellings of the fractional sizes are
 * listed: sheets write 1 1/2" and 1.5" for the same size, and reading the
 * second as a bare 1 would call it 25 mm instead of 40.
 *
 * The larger sizes earn their place: an enquiry saying 6" is asking for the
 * 150 NB plate, and with the table stopping at 4" it matched nothing at all.
 */
const THREAD_MM: Record<string, number> = {
  '1/4': 8,
  '0.25': 8,
  '3/8': 10,
  '0.375': 10,
  '1/2': 15,
  '0.5': 15,
  '3/4': 20,
  '0.75': 20,
  '1': 25,
  '1 1/4': 32,
  '1.25': 32,
  '1 1/2': 40,
  '1.5': 40,
  '2': 50,
  '2 1/2': 65,
  '2.5': 65,
  '3': 80,
  '4': 100,
  '5': 125,
  '6': 150,
  '8': 200,
  '10': 250,
  '12': 300,
  '14': 350,
  '16': 400,
  '18': 450,
  '20': 500,
  '24': 600,
};

export interface ParsedSize {
  standard: SizeStandard;
  /** Nominal bore in mm. Only set for conventions that measure a bore. */
  nominalMm?: number;
  label: string;
}

export function parseSize(raw: string): ParsedSize {
  const label = raw.trim();
  const s = label.toUpperCase();

  const dn = s.match(/^DN\s*(\d+(?:\.\d+)?)/);
  if (dn) return { standard: 'DN', nominalMm: Number(dn[1]), label };

  const nb = s.match(/^(\d+(?:\.\d+)?)\s*NB\b/);
  if (nb) return { standard: 'NB', nominalMm: Number(nb[1]), label };

  // Threads: 1/2" NPT, 1 1/2" BSP, 3/4", 1.5", 2 INCH
  // Longest form first — a bare \d+ would otherwise swallow the '1' of '1/2'.
  // A bare "IN" is deliberately NOT accepted: "600 MM IN LENGTH" is a tube, and
  // reading its 600 as a bore would let a level gauge match a pipe.
  const thread = s.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+\.\d+|\d+)\s*(?:"|''|INCH(?:ES)?)?\s*(NPT|BSP|BSPT)?/);
  if (thread && /["']|NPT|BSP|INCH/.test(s)) {
    const key = thread[1].trim().replace(/\s+/g, ' ');
    const mm = THREAD_MM[key];
    return { standard: 'THREAD', nominalMm: mm, label };
  }

  // A bare length — a level-indicator tube, not a bore. Deliberately no
  // nominalMm, so it can never be compared against a pipe size.
  if (/^\d+(\.\d+)?\s*(MM|M|MTR)\b/.test(s)) return { standard: 'LENGTH', label };

  return { standard: 'OTHER', label };
}

/**
 * Do two size labels describe the same physical bore? Only true when both
 * parse to a nominal bore — a 500 mm tube never matches a DN500 pipe.
 */
export function sameNominalSize(a: string, b: string): boolean {
  if (a.trim().toLowerCase() === b.trim().toLowerCase()) return true;
  const pa = parseSize(a);
  const pb = parseSize(b);
  return (
    pa.nominalMm !== undefined && pb.nominalMm !== undefined && pa.nominalMm === pb.nominalMm
  );
}

/** 'DN50' -> 'DN50 (50 mm)' for display where the convention may be unfamiliar. */
export function describeSize(raw: string): string {
  const p = parseSize(raw);
  if (p.nominalMm === undefined) return p.label;
  if (new RegExp(`\\b${p.nominalMm}\\b`).test(p.label) && p.standard !== 'THREAD') return p.label;
  return `${p.label} (${p.nominalMm} mm)`;
}

/** Item codes in a group whose size matches, across naming conventions. */
export function codesMatchingSize(
  codes: ItemCode[],
  groupId: string,
  size: string
): ItemCode[] {
  return codes.filter((c) => c.itemGroupId === groupId && sameNominalSize(c.variantValue, size));
}

/**
 * How to show a variant. Nominal-bore expansion only makes sense on a size
 * axis — '0 to 50 Bar' and '3 Nos.' are shown exactly as catalogued.
 */
export function describeVariant(group: ItemGroup, variantValue: string): string {
  return group.variantAxis.kind === 'size' ? describeSize(variantValue) : variantValue;
}
