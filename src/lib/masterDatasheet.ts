import type { DecodificationMaster, SpecRow, SpecValue } from '@/types';
import { optionLabel } from '@/lib/itemCoding';

// ---------------------------------------------------------------------------
// Reading the requirement datasheet through the item's own decodification master
// ---------------------------------------------------------------------------
// Two datasheets meet on an enquiry line, and they are not the same document.
//
//   The REQUIREMENT datasheet (lib/requirementFields) is one fixed schema shared
//   by every line, because the extraction panel, the comparison matrix and the
//   compare-with-source view all read many lines side by side and need a common
//   vocabulary to line them up on.
//
//   The DECODIFICATION master is the real datasheet of one product family: its
//   own option groups, its own option lists, its own codes.
//
// Where they overlap — wetted MOC, process connection, output, enclosure — the
// master is the authority. It knows that a metal tube rotameter is offered in
// SS 304 / SS 316 / SS 316L, not in the generic ten-material list, and that its
// standard build is SS 316. So once a line resolves to an item code, the shared
// fields are seeded from that master's defaults and their option lists are
// narrowed to what the family is actually offered in.
//
// Matching is on the row LABEL rather than a per-master lookup table: the sheets
// the masters were imported from spell the same group several ways ("PROCESS
// CONNETION MOC", "PROCESS CONNTECTION TYPE") and a table keyed on 32 masters
// would have to be corrected every time a family is added.
// ---------------------------------------------------------------------------

/** Requirement-datasheet field key → the master row label that answers it. */
const ROW_PATTERNS: { key: string; test: RegExp }[] = [
  // Typos in the source workbook are matched, not corrected: CONNETION and
  // CONNTECTION are both in the imported sheets.
  { key: 'connectionType', test: /^(MAIN |PROCESS )?CONN?(ECTION|ETION|TECTION)\s*TYPE$/ },
  { key: 'connectionMoc', test: /^(MAIN |PROCESS )?CONN?(ECTION|ETION|TECTION)\s*MOC$/ },
  { key: 'connectionStandard', test: /^(MAIN |PROCESS )?CONN?(ECTION|ETION|TECTION)\s*(STD|STANDARD)\.?$/ },
  { key: 'connectionSize', test: /^(PROCESS )?CONNECTION SIZE$/ },
  // A DP transmitter's diaphragm IS its wetted element — the family has no row
  // called "wetted parts", but it is exactly the material the service attacks.
  { key: 'wettedMoc', test: /^(WETTED PARTS( HOUSING)?|DIAPH?G?RAM) MOC$/ },
  { key: 'floatMoc', test: /^FLOAT MOC( WITH MAGNETISED)?$/ },
  // "LININIG MATERIAL" is the sheet's own spelling of the flowtube lining.
  { key: 'linerMaterial', test: /^(LINER MOC|LININ?I?G (MATERIAL|TYPE))$/ },
  { key: 'electrodeMaterial', test: /^ELECTRODE MATERIAL$/ },
  { key: 'flowTubeMoc', test: /^FLOW ?TUBE MOC$/ },
  { key: 'measuringTubeMaterial', test: /^(SENSOR|STEM|MAIN CHAMBER) MOC$/ },
  { key: 'bodyMoc', test: /^(BODY|MAIN BODY|BODY HOUSING|HOUSING|COIL HOUSING|ENCLOSURE) MOC$/ },
  {
    key: 'areaClassification',
    test: /^((ENCLOSURE|HOUSING|DISPLAY|SENSOR) )?PROTECTION( TYPE| STD)?$|^ENCLOSURE (TYPE|PROTECTION TYPE)$/,
  },
  { key: 'output', test: /^(OUTPUT|OUTPUT TYPE|OUTPUT DETAILS|COMMUNICATION( OUTPUT)?)$/ },
  // Deliberately NOT the pressure-range groups: a transmitter's measuring range
  // is what it reads, not what its flange is rated to hold.
  { key: 'connectionRating', test: /^(FLANGE STD|FLANGE TYPE)$/ },
];

/** Every coded option group in the master, in model-number order. */
export function codedRows(master: DecodificationMaster): Extract<SpecRow, { kind: 'select' }>[] {
  return master.blocks
    .flatMap((b) => b.rows)
    .flatMap((r) => (r.kind === 'select' && r.codePosition !== undefined ? [r] : []))
    .sort((a, b) => (a.codePosition ?? 0) - (b.codePosition ?? 0));
}

/** Every select row, coded or datasheet-only. */
export function selectRows(master: DecodificationMaster): Extract<SpecRow, { kind: 'select' }>[] {
  return master.blocks.flatMap((b) => b.rows).flatMap((r) => (r.kind === 'select' ? [r] : []));
}

/**
 * The master's option group that answers a requirement-datasheet field, if it
 * has one. The first match in label order wins — a family with both a process
 * and a main connection is read on the one its own sheet lists first.
 */
export function masterRowFor(
  master: DecodificationMaster,
  fieldKey: string
): Extract<SpecRow, { kind: 'select' }> | null {
  const pattern = ROW_PATTERNS.find((p) => p.key === fieldKey);
  if (!pattern) return null;
  return selectRows(master).find((r) => pattern.test.test(r.label.trim().toUpperCase())) ?? null;
}

/**
 * The materials and fittings this family is actually offered in, for a shared
 * datasheet field. Null when the master says nothing about it, in which case the
 * requirement datasheet's own generic list stands.
 */
export function masterFieldOptions(
  master: DecodificationMaster | null,
  fieldKey: string
): string[] | null {
  if (!master) return null;
  const row = masterRowFor(master, fieldKey);
  if (!row) return null;
  const labels = row.options.filter((o) => !o.requiresText).map(optionLabel);
  return labels.length ? Array.from(new Set(labels)) : null;
}

/**
 * The shared datasheet fields as the master's current selections read them —
 * what the family would be built as if it were quoted at this configuration.
 * Only fields the master actually covers are returned, so a caller can layer
 * this over what the enquiry itself stated.
 */
export function masterFieldSeed(
  master: DecodificationMaster,
  values: Record<string, SpecValue>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { key } of ROW_PATTERNS) {
    if (out[key]) continue;
    const row = masterRowFor(master, key);
    if (!row) continue;
    const chosen = values[row.key]?.optionCode;
    const opt = row.options.find((o) => o.code === chosen);
    if (opt) out[key] = optionLabel(opt);
  }
  return out;
}

/**
 * The reverse: a requirement-datasheet value pushed back onto the master's own
 * option group, so correcting "Wetted parts MOC" in the drawer moves the
 * decodification number too. Returns the row key and option code to set, or null
 * when the family does not offer that value.
 */
export function masterSelectionFor(
  master: DecodificationMaster,
  fieldKey: string,
  label: string
): { rowKey: string; optionCode: string } | null {
  const row = masterRowFor(master, fieldKey);
  if (!row) return null;
  const wanted = label.trim().toLowerCase();
  const opt = row.options.find((o) => optionLabel(o).trim().toLowerCase() === wanted);
  return opt ? { rowKey: row.key, optionCode: opt.code } : null;
}

/** Requirement-datasheet field keys some master could have an opinion about. */
export const MASTER_BACKED_FIELDS: string[] = ROW_PATTERNS.map((p) => p.key);

/**
 * The shared fields THIS family's datasheet covers — whether or not it names a
 * default for them. A family that codes an output but ships no standard one
 * still owns the field: the answer is one of its three options, and inventing a
 * fourth would be worse than leaving it to be asked.
 */
export function masterCoveredFields(master: DecodificationMaster | null): Set<string> {
  const out = new Set<string>();
  if (!master) return out;
  for (const { key } of ROW_PATTERNS) if (masterRowFor(master, key)) out.add(key);
  return out;
}

/**
 * Fields that describe a PART rather than a property. Every instrument has a
 * body, a process connection and an enclosure, so a master that does not code
 * them says nothing — the enquiry may still state one. But a family with no
 * electrode row has no electrodes, and a rotameter offered an electrode
 * material is the same fiction as before this was wired to the catalogue at all.
 */
export const PART_FIELDS: string[] = [
  'electrodeMaterial',
  'measuringTubeMaterial',
  'floatMoc',
  'linerMaterial',
  'flowTubeMoc',
];

/**
 * Fields already answered by another one the master DOES code, keyed by the
 * field they are answered by.
 *
 * "ASA 150 # RF" is a flange standard AND its rating; printing a separately
 * invented "Flange rating: PN25" beside it put two contradictory statements
 * about the same flange on one datasheet. Eighteen of the thirty-two families
 * code the standard and nothing else, so this is the common case, not an edge.
 */
const SUBSUMED_BY: Record<string, string> = {
  connectionRating: 'connectionStandard',
};

/** Fields this family states through another field, and must not restate. */
export function subsumedFields(master: DecodificationMaster | null): string[] {
  if (!master) return [];
  return Object.entries(SUBSUMED_BY)
    .filter(([field, by]) => !masterRowFor(master, field) && !!masterRowFor(master, by))
    .map(([field]) => field);
}
