import type { ItemCode, ItemTechnical, LineDecodification } from '@/types';
import { initLineDecodification, toItemTechnical } from '@/lib/decodification';
import { ITEM_GROUPS } from '@/data/itemGroups';
import { DECODIFICATION_MASTERS } from '@/data/decodificationMasters';
import { DECODIFICATION_RULES } from '@/data/decodificationRules';

// Seeded quotations and sales orders predate the item-master model, so their
// lines carried no decodification and opened showing the old flat technical
// block. Building it here means every existing document reads the same way as
// one created today — which is the whole point of the demo.

const MASTERS = DECODIFICATION_MASTERS.map((m) =>
  DECODIFICATION_RULES[m.id] ? { ...m, rules: DECODIFICATION_RULES[m.id] } : m
);

const groupById = new Map(ITEM_GROUPS.map((g) => [g.id, g]));
const masterById = new Map(MASTERS.map((m) => [m.id, m]));

/** The decodification a line would get if the item were picked today. */
export function seedDecodification(item: ItemCode): {
  decodification?: LineDecodification;
  technical?: ItemTechnical;
} {
  const group = groupById.get(item.itemGroupId);
  const master = masterById.get(item.decodificationMasterId);
  if (!group || !master) return {};
  const decodification = initLineDecodification(group, master, item);
  return { decodification, technical: toItemTechnical(master, decodification) };
}

const COMPANION_ONLY_IDS = new Set(
  ITEM_GROUPS.filter((g) => g.isCompanionOnly).map((g) => g.id)
);

/** What a quotation may pick: finished goods from the instrument families. */
export function quotableItems(codes: ItemCode[]): ItemCode[] {
  return codes.filter(
    (c) =>
      c.active &&
      c.goodsType === 'finished' &&
      // A flange assembly accompanies a plate; it is never a line on its own.
      !COMPANION_ONLY_IDS.has(c.itemGroupId)
  );
}
