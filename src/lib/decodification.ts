import { composeModelNo } from '@/lib/itemCoding';
import type {
  ComponentOption,
  DecodificationMaster,
  ItemCode,
  ItemGroup,
  ItemTechnical,
  LineComponent,
  LineDecodification,
  SpecRule,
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

/** Every component the master ships as standard, at its stated quantity. */
export function defaultComponents(master: DecodificationMaster): LineComponent[] {
  const out: LineComponent[] = [];
  for (const block of master.blocks) {
    for (const row of block.rows) {
      if (row.kind !== 'components') continue;
      for (const opt of row.options) {
        if (opt.isDefault) out.push({ code: opt.code, quantity: opt.quantity ?? 1, values: {} });
      }
    }
  }
  return out;
}

/** Find a component definition by code anywhere in the master. */
export function componentByCode(
  master: DecodificationMaster,
  code: string
): ComponentOption | null {
  for (const block of master.blocks) {
    for (const row of block.rows) {
      if (row.kind !== 'components') continue;
      const hit = row.options.find((o) => o.code === code);
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * A component's own attributes come from the master of the item it links to —
 * a Drain Valve's Size and MOC are defined once, on the Drain Valve, not copied
 * into every instrument that offers one. Falls back to inline rows.
 */
export function componentMaster(
  opt: ComponentOption,
  codes: ItemCode[],
  masters: DecodificationMaster[]
): DecodificationMaster | null {
  if (!opt.itemCodeId) return null;
  const item = codes.find((c) => c.id === opt.itemCodeId);
  return item ? masters.find((m) => m.id === item.decodificationMasterId) ?? null : null;
}

export function componentItem(opt: ComponentOption, codes: ItemCode[]): ItemCode | null {
  return opt.itemCodeId ? codes.find((c) => c.id === opt.itemCodeId) ?? null : null;
}

/**
 * Apply the conditional defaults triggered by a change to `changedKey`.
 * Rules fire only off the field the user just touched, so a value they set
 * themselves is never silently rewritten — a client-specified scale wins.
 */
export function applyRulesOnChange(
  master: DecodificationMaster,
  values: Record<string, SpecValue>,
  changedKey: string
): { values: Record<string, SpecValue>; applied: SpecRule[] } {
  const rules = (master.rules ?? []).filter((r) => r.whenKey === changedKey);
  if (!rules.length) return { values, applied: [] };
  const chosen = values[changedKey]?.optionCode;
  if (!chosen) return { values, applied: [] };

  const next = { ...values };
  const applied: SpecRule[] = [];
  for (const rule of rules) {
    if (!rule.whenOptionCodes.includes(chosen)) continue;
    next[rule.thenKey] = { optionCode: rule.thenOptionCode };
    applied.push(rule);
  }
  return { values: next, applied };
}

/** Every rule currently satisfied — used to explain the defaults on screen. */
export function activeRules(
  master: DecodificationMaster,
  values: Record<string, SpecValue>
): SpecRule[] {
  return (master.rules ?? []).filter((r) => {
    const chosen = values[r.whenKey]?.optionCode;
    return !!chosen && r.whenOptionCodes.includes(chosen);
  });
}

export function initLineDecodification(
  group: ItemGroup,
  master: DecodificationMaster
): LineDecodification {
  let values = applyDefaults(master);
  // Seed defaults must satisfy the conditional rules too, or a line would open
  // in a state the master says is invalid.
  for (const rule of master.rules ?? []) {
    const res = applyRulesOnChange(master, values, rule.whenKey);
    values = res.values;
  }
  const components = defaultComponents(master);
  return {
    masterId: master.id,
    masterVersion: master.version,
    values,
    components,
    composedModelNo: composeModelNo(group, master, values, components),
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
    composedModelNo: composeModelNo(group, master, line.values, line.components),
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
      if (row.kind === 'components') {
        for (const opt of row.options) {
          const picked = line.components.find((c) => c.code === opt.code);
          if (!picked) continue;
          // "Matching Flanges — 2 Nos, SS 316" reads as scope of supply, which
          // is what the datasheet and the SO document need.
          const attrs = Object.values(picked.values)
            .map((v) => v.text?.trim() || v.optionCode)
            .filter(Boolean);
          const qty = `${picked.quantity} ${opt.unit ?? 'Nos'}`;
          accessories.push({
            id: nextId(),
            label: opt.label,
            value: [qty, ...attrs].join(', '),
          });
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
