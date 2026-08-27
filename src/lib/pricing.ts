import { effectiveDefaults } from '@/lib/decodification';
import { optionLabel } from '@/lib/itemCoding';
import type {
  DecodificationMaster,
  ItemCode,
  ItemGroup,
  LineDecodification,
  LinePricing,
  PriceAdjust,
  PriceAdjustment,
  SpecRow,
} from '@/types';

/**
 * What a configured line costs, and why.
 *
 * An item code's `unitPrice` is the price of the build it was RELEASED at —
 * the master's defaults settled through the rules, plus whatever the code
 * itself standardises on. So a charge is owed only where the line departs from
 * that, never from the bare datasheet default: a code released on SS 316 has
 * SS 316 in its price already, and charging the upgrade again would bill it
 * twice.
 *
 * Three consequences fall out of measuring against the code's own build rather
 * than the master's, and all three are wanted:
 *   · a value a conditional rule applied is free, because the rules have
 *     already run by the time the baseline is taken — picking an MS cage
 *     charges for the cage, not for the scale the cage forces;
 *   · the variant axis is never charged, being what the code IS;
 *   · an option group with no default has no baseline, so every pick on it is
 *     an add-on in its own right.
 */
export function computeLinePrice(
  group: ItemGroup,
  master: DecodificationMaster,
  item: ItemCode | null | undefined,
  line: LineDecodification
): LinePricing | null {
  // No released code means no list price to adjust. A free-text line is priced
  // by hand, as it always was.
  if (!item) return null;

  const base = item.unitPrice;
  const effective = effectiveDefaults(group, master, item);
  const adjustments: PriceAdjustment[] = [];

  for (const block of master.blocks) {
    for (const row of block.rows) {
      if (row.kind === 'select') {
        const chosen = line.values[row.key]?.optionCode;
        if (!chosen || chosen === effective[row.key]?.optionCode) continue;
        const opt = row.options.find((o) => o.code === chosen);
        if (!opt?.priceAdjust) continue;
        adjustments.push(charge(row.key, row.label, optionLabel(opt), opt.priceAdjust, base, 1));
        continue;
      }
      if (row.kind !== 'components') continue;
      for (const opt of row.options) {
        // Supplied as standard: already inside the list price. Dropping one
        // from a line earns no credit either — a deletion is a change of
        // scope for someone to price, not an automatic discount.
        if (opt.isDefault || !opt.priceAdjust) continue;
        const picked = line.components.find((c) => c.code === opt.code);
        if (!picked) continue;
        const qty = picked.quantity ?? opt.quantity ?? 1;
        const detail = qty > 1 ? `${opt.label} × ${qty}` : opt.label;
        adjustments.push(charge(opt.code, row.label, detail, opt.priceAdjust, base, qty));
      }
    }
  }

  let percentTotal = 0;
  let amountTotal = 0;
  for (const a of adjustments) {
    if (a.mode === 'percent') percentTotal += a.value;
    else amountTotal += a.amount;
  }

  return {
    base,
    adjustments,
    percentTotal,
    amountTotal,
    // Rounded once, at the end. Rounding each adjustment would leave the
    // breakdown adding up to something other than the total it sits under.
    suggested: Math.round(base * (1 + percentTotal / 100) + amountTotal),
  };
}

/** A component's charge is per unit supplied, so two flanges cost twice one. */
function charge(
  key: string,
  label: string,
  detail: string,
  adjust: PriceAdjust,
  base: number,
  quantity: number
): PriceAdjustment {
  const value = adjust.value * quantity;
  return {
    key,
    label,
    detail,
    mode: adjust.mode,
    value,
    amount: adjust.mode === 'percent' ? (base * value) / 100 : value,
    note: adjust.note,
  };
}

/** '+12%' / '−₹8,500' — how an adjustment reads wherever it is shown. */
export function formatPriceAdjust(adjust: PriceAdjust | PriceAdjustment): string {
  const sign = adjust.value < 0 ? '−' : '+';
  const size = Math.abs(adjust.value);
  return adjust.mode === 'percent'
    ? `${sign}${size}%`
    : `${sign}₹${size.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

/** The adjustment an option carries, for showing the cost beside the choice. */
export function optionPriceAdjust(row: SpecRow, optionCode: string): PriceAdjust | undefined {
  if (row.kind !== 'select' && row.kind !== 'components') return undefined;
  return row.options.find((o) => o.code === optionCode)?.priceAdjust;
}

/**
 * Whether a line's price still follows its configuration. A price typed by
 * hand is left alone — the person who typed it knows something the master
 * does not — but the gap is worth showing rather than hiding.
 */
export function priceFollowsConfiguration(
  unitPrice: number,
  pricing: LinePricing | null | undefined
): boolean {
  return !pricing || unitPrice === pricing.suggested;
}
