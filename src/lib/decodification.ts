import { composeModelNo } from '@/lib/itemCoding';
import type {
  DecodificationMaster,
  ItemCode,
  ItemGroup,
  ItemTechnical,
  LineDecodification,
  SoKeyValue,
  SpecValue,
} from '@/types';

/** Every select's default option and every field's default value. */
export function applyDefaults(master: DecodificationMaster): Record<string, SpecValue> {
  const values: Record<string, SpecValue> = {};
  for (const block of master.blocks) {
    for (const row of block.rows) {
      if (row.kind === 'select') {
        const def = row.options.find((o) => o.isDefault);
        if (def) values[row.key] = { optionCode: def.code };
      } else if (row.kind === 'field' && row.defaultValue) {
        values[row.key] = { text: row.defaultValue };
      }
    }
  }
  return values;
}

export function defaultAddOns(master: DecodificationMaster): string[] {
  const codes: string[] = [];
  for (const block of master.blocks) {
    for (const row of block.rows) {
      if (row.kind !== 'addons') continue;
      for (const opt of row.options) if (opt.isDefault) codes.push(opt.code);
    }
  }
  return codes;
}

export function initLineDecodification(
  group: ItemGroup,
  master: DecodificationMaster
): LineDecodification {
  const values = applyDefaults(master);
  const addOns = defaultAddOns(master);
  return {
    masterId: master.id,
    masterVersion: master.version,
    values,
    addOns,
    composedModelNo: composeModelNo(group, master, values, addOns),
  };
}

/** Rebuild the model number after the user changes a selection. */
export function recompose(
  group: ItemGroup,
  master: DecodificationMaster,
  line: LineDecodification
): LineDecodification {
  return {
    ...line,
    composedModelNo: composeModelNo(group, master, line.values, line.addOns),
  };
}

export function masterForItemCode(
  code: ItemCode,
  masters: DecodificationMaster[]
): DecodificationMaster | null {
  return masters.find((m) => m.id === code.decodificationMasterId) ?? null;
}

/** Invariant R8: a line pinned to an older version needs an explicit refresh. */
export function isStale(line: LineDecodification, master: DecodificationMaster): boolean {
  return line.masterVersion < master.version;
}

/**
 * Project the line's selections onto the ItemTechnical block the Sales Order
 * document already renders. Only non-empty values are emitted so no blank rows
 * are printed.
 */
export function toItemTechnical(
  master: DecodificationMaster,
  line: LineDecodification
): ItemTechnical {
  const specs: SoKeyValue[] = [];
  const documents: SoKeyValue[] = [];
  const accessories: SoKeyValue[] = [];
  let seq = 0;
  const nextId = () => `dk-${(seq += 1)}`;

  for (const block of master.blocks) {
    let section = '';
    for (const row of block.rows) {
      if (row.kind === 'section') {
        section = row.label;
        continue;
      }
      if (row.kind === 'addons') {
        for (const opt of row.options) {
          if (line.addOns.includes(opt.code))
            accessories.push({ id: nextId(), label: opt.label, value: opt.code });
        }
        continue;
      }
      const value = line.values[row.key];
      if (!value) continue;
      const text =
        row.kind === 'select'
          ? row.options.find((o) => o.code === value.optionCode)?.label ?? value.text ?? ''
          : value.text ?? '';
      if (!text.trim()) continue;
      const target = section.toUpperCase().includes('DOCUMENT') ? documents : specs;
      target.push({ id: nextId(), label: row.label, value: text });
    }
  }

  return {
    decodificationNo: line.composedModelNo,
    modelNo: line.composedModelNo,
    specs,
    documents,
    accessories,
    otherDetails: [],
  };
}
