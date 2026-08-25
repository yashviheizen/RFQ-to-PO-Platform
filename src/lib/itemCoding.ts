import { sameNominalSize } from '@/lib/size';
import type {
  DecodificationMaster,
  ItemCode,
  ItemGroup,
  SpecOption,
  LineComponent,
  SpecValue,
} from '@/types';

/**
 * How an option reads when it has to stand on its own.
 *
 * A datasheet option's note is not a footnote — it is often the only thing that
 * separates it from its neighbour. A rotameter's process connection standard
 * lists "BSP" twice, male and female, distinguished purely by a note of "M" or
 * "F"; a DP transmitter lists "5 MTR Capillary" three times for 1", 2" and 3"
 * flanges. Printing the bare label puts two identical rows in a dropdown, makes
 * the second unreachable by name, and lets a coin-flip decide which code lands
 * in the decodification number. Anywhere an option is offered or looked up by
 * what it says, it says this.
 */
export function optionLabel(option: { label: string; note?: string }): string {
  const note = option.note?.trim();
  return note ? `${option.label} (${note})` : option.label;
}

/** 'VTFM' + 14 -> 'VTFM-0014'. Zero-padded to 4 (invariant R3). */
export function formatItemCode(prefix: string, sequence: number): string {
  return `${prefix}-${String(sequence).padStart(4, '0')}`;
}

export function nextItemCode(group: ItemGroup): string {
  return formatItemCode(group.prefix, group.nextSequence);
}

/**
 * The decodification number: the group's model prefix followed by the code of
 * every selected option that carries a codePosition, in position order, then
 * the codes of the components attached to the line. Rows without a codePosition are datasheet-only.
 */
export function composeModelNo(
  group: ItemGroup,
  master: DecodificationMaster,
  values: Record<string, SpecValue>,
  components: LineComponent[]
): string {
  const segments: { pos: number; code: string }[] = [];
  for (const block of master.blocks) {
    for (const row of block.rows) {
      if (row.kind !== 'select' || row.codePosition === undefined) continue;
      const code = values[row.key]?.optionCode;
      if (code) segments.push({ pos: row.codePosition, code });
    }
  }
  segments.sort((a, b) => a.pos - b.pos);
  const head = group.modelPrefix.replace(/-+$/, '');
  const parts = [...segments.map((s) => s.code), ...components.map((c) => c.code)];
  return parts.length ? `${head}-${parts.join('-')}` : head;
}

/** Invariant R2: no item code without an active master on its group. */
export function canReleaseItemCode(
  group: ItemGroup,
  masters: DecodificationMaster[]
): { ok: boolean; reason?: string } {
  if (!group.active) return { ok: false, reason: 'Item group is inactive.' };
  if (!group.decodificationMasterId)
    return { ok: false, reason: 'This group has no decodification master yet.' };
  const master = masters.find((m) => m.id === group.decodificationMasterId);
  if (!master) return { ok: false, reason: 'Linked decodification master not found.' };
  if (!master.active) return { ok: false, reason: 'Decodification master is inactive.' };
  return { ok: true };
}

/** Invariant R5: one item code per position on the group's axis. */
export function isVariantTaken(
  groupId: string,
  variantValue: string,
  codes: ItemCode[],
  ignoreId?: string
): boolean {
  const v = variantValue.trim().toLowerCase();
  return codes.some(
    (c) =>
      c.itemGroupId === groupId &&
      c.id !== ignoreId &&
      c.variantValue.trim().toLowerCase() === v
  );
}

/** 'Vortex flowmeter' + 'DN50' -> 'Vortex flowmeter DN50'. */
export function composeItemName(group: ItemGroup, variantValue: string): string {
  return [group.name.trim(), variantValue.trim()].filter(Boolean).join(' ');
}

/**
 * The datasheet options this group catalogues its variants on, when its axis
 * is bound to a coded option group. Null means the axis is free text.
 */
export function variantOptions(
  group: ItemGroup,
  master: DecodificationMaster | null
): SpecOption[] | null {
  const key = group.variantAxis.masterKey;
  if (!key || !master) return null;
  for (const block of master.blocks)
    for (const row of block.rows)
      if (row.kind === 'select' && row.key === key)
        return row.options.filter((o) => !o.requiresText);
  return null;
}

/** The option a released code sits on, matched on the value it was named for. */
export function variantOptionFor(
  group: ItemGroup,
  master: DecodificationMaster | null,
  variantValue: string
): SpecOption | null {
  const opts = variantOptions(group, master);
  if (!opts) return null;
  const v = variantValue.trim().toLowerCase();
  return (
    opts.find((o) => o.label.trim().toLowerCase() === v) ??
    opts.find((o) => o.label.toLowerCase().startsWith(v)) ??
    null
  );
}

/** Invariant R1: prefixes are unique across groups. */
export function isPrefixTaken(prefix: string, groups: ItemGroup[], ignoreId?: string): boolean {
  const p = prefix.trim().toLowerCase();
  return groups.some((g) => g.id !== ignoreId && g.prefix.trim().toLowerCase() === p);
}

/** Invariant R1: a prefix is frozen once the series has been used. */
export function groupHasItemCodes(groupId: string, codes: ItemCode[]): boolean {
  return codes.some((c) => c.itemGroupId === groupId);
}

/**
 * Resolve a detected product family and variant to a finished-good item code —
 * the item-master half of enquiry mapping. When the family is catalogued on
 * size the comparison is by nominal bore, so an enquiry saying "100 NB" matches
 * a code catalogued as DN100; on any other axis the value is matched literally.
 */
export function resolveItemCode(
  groups: ItemGroup[],
  codes: ItemCode[],
  query: { family: string; size?: string }
): { code: ItemCode | null; group: ItemGroup | null; reason: string } {
  const q = query.family.trim().toLowerCase();
  if (!q) return { code: null, group: null, reason: 'No product family given.' };

  const scored = groups
    .filter((g) => g.active)
    .map((g) => {
      const name = g.name.toLowerCase();
      let score = 0;
      if (name === q) score = 100;
      else if (name.includes(q) || q.includes(name)) score = 70;
      else {
        const words = q.split(/\s+/).filter((w) => w.length > 3);
        score = words.filter((w) => name.includes(w)).length * 20;
      }
      return { g, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const group = scored[0]?.g ?? null;
  if (!group) return { code: null, group: null, reason: `No item group matches "${query.family}".` };

  const inGroup = codes.filter((c) => c.itemGroupId === group.id && c.goodsType === 'finished' && c.active);
  if (!inGroup.length)
    return { code: null, group, reason: `${group.name} has no finished-good codes released yet.` };

  const axis = group.variantAxis;
  if (!query.size)
    return {
      code: null,
      group,
      reason: `${group.name} matched, but no ${axis.label.toLowerCase()} was given.`,
    };

  const wanted = query.size.trim().toLowerCase();
  const hit = inGroup.find((c) =>
    axis.kind === 'size'
      ? sameNominalSize(c.variantValue, query.size as string)
      : c.variantValue.trim().toLowerCase() === wanted
  );
  if (!hit)
    return {
      code: null,
      group,
      reason: `${group.name} has no code for ${axis.label.toLowerCase()} ${query.size}. Released: ${inGroup
        .map((c) => c.variantValue)
        .join(', ')}.`,
    };

  return { code: hit, group, reason: `Matched on ${group.name} + ${hit.variantValue}.` };
}
