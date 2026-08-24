import type {
  DecodificationMaster,
  ItemCode,
  ItemGroup,
  LineComponent,
  SpecValue,
} from '@/types';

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

/** Invariant R5: one item code per released size within a group. */
export function isSizeTaken(
  groupId: string,
  size: string,
  codes: ItemCode[],
  ignoreId?: string
): boolean {
  const s = size.trim().toLowerCase();
  return codes.some(
    (c) => c.itemGroupId === groupId && c.id !== ignoreId && c.size.trim().toLowerCase() === s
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
