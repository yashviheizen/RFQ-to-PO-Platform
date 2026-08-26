import { composeModelNo, optionLabel, variantOptionFor } from '@/lib/itemCoding';
import type {
  ComponentOption,
  DecodificationMaster,
  ItemCode,
  ItemGroup,
  ItemTechnical,
  LineComponent,
  LineDecodification,
  SpecRow,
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
        if (opt.isDefault)
          out.push({
            code: opt.code,
            quantity: opt.quantity ?? 1,
            values: componentDefaults(opt),
          });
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

/** A component's own attributes, as the datasheet spells them out. */
export function componentRows(opt: ComponentOption): SpecRow[] {
  return opt.rows ?? [];
}

/** Default values for a component's attribute rows. */
export function componentDefaults(opt: ComponentOption): Record<string, SpecValue> {
  const values: Record<string, SpecValue> = {};
  for (const row of componentRows(opt)) {
    if (row.kind === 'field' && row.defaultValue) values[row.key] = { text: row.defaultValue };
    else if (row.kind === 'select') {
      const def = row.options.find((o) => o.isDefault);
      if (def) values[row.key] = { optionCode: def.code };
    }
  }
  return values;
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

/**
 * The build an item code is released — and priced — at: the master's defaults,
 * settled through the rules, then whatever the code itself standardises on,
 * then its own variant pinned.
 *
 * This is the baseline everything downstream measures against. A line that
 * differs from it here is a departure from standard, which is what the enquiry
 * breakdown marks and what the option pricing charges for. Deriving it twice
 * would let the mark and the charge disagree.
 */
export function effectiveDefaults(
  group: ItemGroup,
  master: DecodificationMaster,
  item?: ItemCode | null
): Record<string, SpecValue> {
  let values = applyDefaults(master);
  // Seed defaults must satisfy the conditional rules too, or a line would open
  // in a state the master says is invalid.
  for (const rule of master.rules ?? []) {
    const res = applyRulesOnChange(master, values, rule.whenKey);
    values = res.values;
  }
  // A released code may standardise on something other than the datasheet
  // default. Its choices propagate through the rules like any other change,
  // but what the code states explicitly is final — a rule must not overwrite
  // the configuration the code was released with.
  const overrides = Object.entries(item?.defaults ?? {});
  if (overrides.length) {
    for (const [key, optionCode] of overrides) {
      values = applyRulesOnChange(master, { ...values, [key]: { optionCode } }, key).values;
    }
    for (const [key, optionCode] of overrides) values[key] = { optionCode };
  }

  // The item code already fixes its group's axis — a code for 0 to 50 Bar must
  // not open showing the master's default range.
  const pinned = item ? variantOptionFor(group, master, item.variantValue) : null;
  if (pinned && group.variantAxis.masterKey)
    values = { ...values, [group.variantAxis.masterKey]: { optionCode: pinned.code } };
  return values;
}

export function initLineDecodification(
  group: ItemGroup,
  master: DecodificationMaster,
  item?: ItemCode | null
): LineDecodification {
  const values = effectiveDefaults(group, master, item);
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

/**
 * The decodification number a finished good carries at its datasheet defaults,
 * with its own axis pinned. Every code in a family shares most of it — the
 * segment driven by the axis is what separates one released code from another,
 * which is the thing worth seeing side by side in the catalogue.
 */
export function itemModelNo(
  group: ItemGroup,
  master: DecodificationMaster,
  item: ItemCode
): string {
  return initLineDecodification(group, master, item).composedModelNo;
}

/**
 * Positions that differ across a set of numbers from the same family. Used to
 * show what a variant actually changes rather than making someone diff two
 * twenty-segment strings by eye.
 */
export function varyingSegments(numbers: string[]): Set<number> {
  const out = new Set<number>();
  if (numbers.length < 2) return out;
  const split = numbers.map((n) => n.split('-'));
  const width = Math.max(...split.map((s) => s.length));
  for (let i = 0; i < width; i += 1) {
    const first = split[0][i];
    if (split.some((s) => s[i] !== first)) out.add(i);
  }
  return out;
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
          // "Matching Flanges — 2 Nos, MOC: SS 316" reads as scope of supply,
          // which is what the datasheet and the SO document need.
          const attrs = componentRows(opt)
            .map((sub) => {
              if (sub.kind !== 'field' && sub.kind !== 'select') return '';
              const v = picked.values[sub.key];
              if (!v) return '';
              const chosen =
                sub.kind === 'select' ? sub.options.find((so) => so.code === v.optionCode) : null;
              const text = chosen ? optionLabel(chosen) : v.text ?? '';
              return text.trim() ? `${sub.label}: ${text.trim()}` : '';
            })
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
      const picked =
        row.kind === 'select' ? row.options.find((o) => o.code === value.optionCode) : null;
      const text = picked ? optionLabel(picked) : value.text ?? '';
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
