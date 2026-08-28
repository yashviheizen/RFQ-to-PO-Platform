import type {
  ProcessContact,
  DecodificationMaster,
  ItemCode,
  ItemGroup,
  MaterialTrait,
  SpecOption,
} from '@/types';
import { variantOptionFor } from '@/lib/itemCoding';

// ---------------------------------------------------------------------------
// Reading a decodification number back. composeModelNo turns a line's choices
// into 'FMIPL-EMFM-TS1-F-C-F1-...'; this reverses it, so a number off a
// nameplate, an old quotation or a customer's email can be read as the product
// it describes — and its process-contact materials checked against the service.
// ---------------------------------------------------------------------------

export type SegmentKind = 'option' | 'component' | 'unknown';

export interface DecodedSegment {
  code: string;
  kind: SegmentKind;
  /** Position in the model number, 1-based. */
  index: number;
  /** The option group this code answers, when it was recognised. */
  rowLabel?: string;
  rowKey?: string;
  optionLabel?: string;
  processContact?: ProcessContact;
  traits?: MaterialTrait[];
  note?: string;
  /** True when the group's own axis fixes this code via the item code. */
  pinnedByItemCode?: boolean;
}

export interface DecodeResult {
  ok: boolean;
  input: string;
  group: ItemGroup | null;
  master: DecodificationMaster | null;
  /** The released code this number resolves to, when the axis identifies one. */
  itemCode: ItemCode | null;
  segments: DecodedSegment[];
  /** Option groups in the master that this number said nothing about. */
  missing: { key: string; label: string; processContact?: ProcessContact }[];
  /** The selections this number makes, ready to recompose after an edit. */
  values: Record<string, { optionCode: string }>;
  /** Component codes the number carries, preserved when recomposing. */
  components: { code: string; quantity: number; values: Record<string, never> }[];
  reason: string;
}

const norm = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '');

/**
 * Pull a model number out of whatever was pasted. People copy it with the
 * sentence around it ("Ref: FMIPL-EMFM-TS1-F, please confirm"), so anchor on a
 * known model prefix and run to the end of the model-shaped characters.
 */
export function extractModelNo(raw: string, groups: ItemGroup[]): string {
  // Collapse spaces around the separators only. Stripping every space would
  // weld the following sentence onto the number, and its words would then be
  // read as segments.
  const hay = raw.toUpperCase().replace(/\s*-\s*/g, '-');
  let best = -1;
  for (const g of groups) {
    const at = hay.indexOf(g.modelPrefix.toUpperCase().replace(/-+$/, ''));
    if (at >= 0 && (best < 0 || at < best)) best = at;
  }
  if (best < 0) return raw.trim();
  const run = hay.slice(best).match(/^[A-Z0-9()./-]+/);
  return (run ? run[0] : hay.slice(best)).replace(/[\s-]+$/, '');
}

/** Every select row that contributes a code, in model-number order. */
function codedRows(master: DecodificationMaster) {
  const rows = master.blocks
    .flatMap((b) => b.rows)
    .flatMap((r) => (r.kind === 'select' && r.codePosition !== undefined ? [r] : []));
  return rows.sort((a, b) => (a.codePosition ?? 0) - (b.codePosition ?? 0));
}

function componentByCode(master: DecodificationMaster, code: string) {
  for (const block of master.blocks)
    for (const row of block.rows)
      if (row.kind === 'components') {
        const hit = row.options.find((o) => norm(o.code) === code);
        if (hit) return { row, option: hit };
      }
  return null;
}

/**
 * Decode a decodification number against the item-group register.
 *
 * Matching is positional but forgiving: a segment that does not belong to the
 * group it lands on is reported as unknown and the walk continues, so a number
 * with one wrong or missing part still decodes the rest rather than failing
 * whole. That is the case worth handling — a number typed off a nameplate.
 */
export function decodeModelNo(
  input: string,
  groups: ItemGroup[],
  masters: DecodificationMaster[],
  codes: ItemCode[] = []
): DecodeResult {
  const raw = input.trim();
  const empty: DecodeResult = {
    ok: false,
    input: raw,
    group: null,
    master: null,
    itemCode: null,
    segments: [],
    missing: [],
    values: {},
    components: [],
    reason: '',
  };
  if (!raw) return { ...empty, reason: 'Enter a decodification number.' };

  const needle = norm(extractModelNo(raw, groups));
  // Longest prefix wins, so a family whose prefix extends another still
  // resolves to the more specific one.
  const group =
    groups
      .filter((g) => needle.startsWith(norm(g.modelPrefix).replace(/-+$/, '')))
      .sort(
        (a, b) => norm(b.modelPrefix).length - norm(a.modelPrefix).length
      )[0] ?? null;

  if (!group)
    return {
      ...empty,
      reason: `No product family has a model prefix matching "${raw}".`,
    };

  const master = masters.find((m) => m.id === group.decodificationMasterId) ?? null;
  if (!master)
    return {
      ...empty,
      group,
      reason: `${group.name} matched, but its datasheet has not been authored yet.`,
    };

  const head = norm(group.modelPrefix).replace(/-+$/, '');
  const tail = needle.slice(head.length).replace(/^-+/, '');
  const parts = tail ? tail.split('-').filter(Boolean) : [];

  const rows = codedRows(master);
  const segments: DecodedSegment[] = [];
  const answered = new Set<string>();

  let cursor = 0;
  for (const [i, code] of parts.entries()) {
    let matched = false;
    // Try the next unanswered group first, then any later one — a number that
    // omits an optional group should not throw everything after it out.
    for (let r = cursor; r < rows.length; r += 1) {
      const row = rows[r];
      const hit = row.options.find((o: SpecOption) => norm(o.code) === code);
      if (!hit) continue;
      segments.push({
        code,
        kind: 'option',
        index: i + 1,
        rowLabel: row.label,
        rowKey: row.key,
        optionLabel: hit.label,
        processContact: row.processContact,
        traits: hit.traits,
        note: hit.note ?? row.note,
      });
      answered.add(row.key);
      cursor = r + 1;
      matched = true;
      break;
    }
    if (matched) continue;

    const comp = componentByCode(master, code);
    if (comp) {
      segments.push({
        code,
        kind: 'component',
        index: i + 1,
        rowLabel: comp.row.label,
        optionLabel: comp.option.label,
        note: comp.option.note,
      });
      continue;
    }

    segments.push({ code, kind: 'unknown', index: i + 1 });
  }

  // Which released item code this number describes, when the family's axis is
  // one of the groups the number answers.
  const axisKey = group.variantAxis.masterKey;
  const axisSeg = axisKey ? segments.find((s) => s.rowKey === axisKey) : undefined;
  const itemCode =
    axisSeg && axisSeg.optionLabel
      ? codes.find(
          (c) =>
            c.itemGroupId === group.id &&
            variantOptionFor(group, master, c.variantValue)?.code.toUpperCase() ===
              axisSeg.code
        ) ?? null
      : null;
  if (axisSeg) axisSeg.pinnedByItemCode = !!itemCode;

  const missing = rows
    .filter((r) => !answered.has(r.key))
    .map((r) => ({ key: r.key, label: r.label, processContact: r.processContact }));

  const unknown = segments.filter((s) => s.kind === 'unknown').length;
  const reason = unknown
    ? `${group.name}: ${segments.length - unknown} of ${segments.length} segments recognised, ${unknown} not in this datasheet.`
    : `${group.name}: all ${segments.length} segments recognised.`;

  const values: Record<string, { optionCode: string }> = {};
  for (const s of segments)
    if (s.kind === 'option' && s.rowKey) values[s.rowKey] = { optionCode: s.code };

  return {
    ok: unknown === 0 && segments.length > 0,
    input: raw,
    group,
    master,
    itemCode,
    segments,
    missing,
    values,
    components: segments
      .filter((s) => s.kind === 'component')
      .map((s) => ({ code: s.code, quantity: 1, values: {} as Record<string, never> })),
    reason,
  };
}

// --- Suitability ------------------------------------------------------------

export const TRAIT_LABEL: Record<MaterialTrait, string> = {
  corrosion_prone: 'Prone to corrosion',
  chloride_sensitive: 'Pits in chlorides',
  corrosion_resistant: 'Corrosion resistant',
  chemically_inert: 'Chemically inert',
  temperature_limited: 'Temperature limited',
  brittle: 'Brittle',
};

/** Traits worth warning about when the part is in contact with the medium. */
const RISKY: MaterialTrait[] = ['corrosion_prone', 'chloride_sensitive', 'temperature_limited', 'brittle'];

export interface SuitabilityFlag {
  rowLabel: string;
  optionLabel: string;
  trait: MaterialTrait;
  message: string;
}

const TRAIT_MESSAGE: Record<MaterialTrait, string> = {
  corrosion_prone: 'rusts in wet or aggressive service. Confirm the medium before quoting.',
  chloride_sensitive: 'pits in chlorides and seawater. SS 316 or a lining may be needed.',
  corrosion_resistant: '',
  chemically_inert: '',
  temperature_limited: 'softens well below metal limits. Check the operating temperature.',
  brittle: 'is brittle. Confirm the pressure and any thermal shock.',
};

/**
 * Materials in contact with the process medium that carry a service risk. Only
 * those groups are checked: mild steel in a coil housing is fine, mild steel in
 * a flowtube is a question worth asking before the quotation goes out.
 */
export function suitabilityFlags(
  master: DecodificationMaster,
  chosen: { rowKey: string; optionCode: string }[]
): SuitabilityFlag[] {
  const out: SuitabilityFlag[] = [];
  for (const block of master.blocks)
    for (const row of block.rows) {
      if (row.kind !== 'select' || row.processContact !== 'process_contact') continue;
      const pick = chosen.find((c) => c.rowKey === row.key);
      if (!pick) continue;
      const opt = row.options.find((o) => o.code === pick.optionCode);
      if (!opt?.traits) continue;
      for (const trait of opt.traits) {
        if (!RISKY.includes(trait)) continue;
        out.push({
          rowLabel: row.label,
          optionLabel: opt.label,
          trait,
          message: `${opt.label} on ${row.label.toLowerCase()} ${TRAIT_MESSAGE[trait]}`,
        });
      }
    }
  return out;
}

/**
 * Every process-contact group's chosen material, for the scope-of-supply
 * summary. The trade calls these the wetted parts; the datasheet row labels
 * still say so, and this is the same set under a plainer name.
 */
export function processContactParts(
  master: DecodificationMaster,
  chosen: { rowKey: string; optionCode: string }[]
): { rowLabel: string; optionLabel: string; traits: MaterialTrait[] }[] {
  const out: { rowLabel: string; optionLabel: string; traits: MaterialTrait[] }[] = [];
  for (const block of master.blocks)
    for (const row of block.rows) {
      if (row.kind !== 'select' || row.processContact !== 'process_contact') continue;
      const pick = chosen.find((c) => c.rowKey === row.key);
      const opt = pick && row.options.find((o) => o.code === pick.optionCode);
      if (!opt) continue;
      out.push({ rowLabel: row.label, optionLabel: opt.label, traits: opt.traits ?? [] });
    }
  return out;
}
