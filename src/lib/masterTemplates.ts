import type { DecodificationMaster, ItemGroup, SpecBlock } from '@/types';

let seq = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq += 1)}`;

/** 'VTFM' -> 'FMIPL-VTFM-'. True for 33 of the 34 seeded groups. */
export function deriveModelPrefix(prefix: string): string {
  const p = prefix.trim().toUpperCase();
  return p ? `FMIPL-${p}-` : '';
}

/**
 * Copy an existing family's datasheet onto a new group. A new vortex-like
 * meter shares almost all of its rows and options with Vortex, so cloning and
 * editing beats authoring ~34 rows and ~43 options from a blank slate.
 * Every id is regenerated so the two masters never share row identity.
 */
export function cloneMasterForGroup(
  source: DecodificationMaster,
  itemGroupId: string,
  name: string
): DecodificationMaster {
  const blocks: SpecBlock[] = source.blocks.map((b) => ({
    id: uid('blk'),
    name: b.name,
    rows: b.rows.map((r) => ({ ...structuredClone(r), id: uid('row') })),
  }));
  return { id: uid('idec'), itemGroupId, name, version: 1, blocks, active: true };
}

export function blankMaster(itemGroupId: string, name: string): DecodificationMaster {
  return {
    id: uid('idec'),
    itemGroupId,
    name,
    version: 1,
    blocks: [{ id: uid('blk'), name, rows: [] }],
    active: true,
  };
}

export function newGroupId(prefix: string): string {
  return `igrp-${prefix.trim().toLowerCase() || uid('g')}`;
}

/** Families whose datasheet is worth offering as a starting point. */
export function templateCandidates(
  groups: ItemGroup[],
  masters: DecodificationMaster[]
): { master: DecodificationMaster; group: ItemGroup }[] {
  return masters
    .filter((m) => m.active)
    .map((m) => ({ master: m, group: groups.find((g) => g.id === m.itemGroupId) }))
    .filter((x): x is { master: DecodificationMaster; group: ItemGroup } => !!x.group)
    .sort((a, b) => a.group.name.localeCompare(b.group.name));
}
