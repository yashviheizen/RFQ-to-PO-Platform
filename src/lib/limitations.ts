import type { BadgeTone } from '@/lib/labels';
import type { FlowSizingRange, FlowUnit, LimitationKind, ProductLimitation } from '@/types';

export const LIMITATION_LABEL: Record<LimitationKind, string> = {
  restriction: 'Restriction',
  not_suitable: 'Not suitable',
  limitation: 'Limitation',
  recommendation: 'Recommendation',
  installation: 'Installation',
};

export const LIMITATION_TONE: Record<LimitationKind, BadgeTone> = {
  restriction: 'red',
  not_suitable: 'red',
  limitation: 'amber',
  recommendation: 'blue',
  installation: 'slate',
};

/**
 * Severity order, used wherever rules are listed against one product. A family
 * carries up to two dozen; what stops a quote has to come first.
 */
export const LIMITATION_RANK: Record<LimitationKind, number> = {
  restriction: 0,
  not_suitable: 1,
  limitation: 2,
  recommendation: 3,
  installation: 4,
};

// toFixed(6) matches the DB's Decimal(18,6) and clears binary-float noise;
// Number() then drops the trailing zeros it introduces. Rounding to fewer
// places would silently move a bound — 5.645 kg/h is a real minimum.
const num = (n: number) => String(Number(n.toFixed(6)));

// The guide was parsed out of a PDF into ASCII. Typeset the units for display
// only — the stored strings stay exactly as the database holds them, so a rule
// exported here still matches one exported from the API.
const UNIT_LABEL: Record<string, string> = {
  degC: '°C',
  'kg/m3': 'kg/m³',
  'uS/cm': 'µS/cm',
  um: 'µm',
};

const unitOf = (l: { unit?: string }) =>
  l.unit === undefined ? '' : ` ${UNIT_LABEL[l.unit] ?? l.unit}`;

/**
 * The rule's bound as one readable phrase — '≥ 5 µS/cm', '-10 to 100 °C'.
 * Returns null when the rule states no bound at all, which is normal: a
 * not-suitable entry or an installation note is prose, not a threshold.
 */
export function formatBound(l: ProductLimitation): string | null {
  const unit = unitOf(l);
  const min = l.minValue === undefined ? null : num(l.minValue);
  const max = l.maxValue === undefined ? null : num(l.maxValue);

  switch (l.operator) {
    case 'gte':
      return min === null ? null : `≥ ${min}${unit}`;
    case 'gt':
      return min === null ? null : `> ${min}${unit}`;
    case 'lte':
      return max === null ? null : `≤ ${max}${unit}`;
    case 'lt':
      return max === null ? null : `< ${max}${unit}`;
    case 'max_only':
      return max === null ? null : `max ${max}${unit}`;
    case 'range':
      return min !== null && max !== null ? `${min} to ${max}${unit}` : null;
    case 'fixed':
      return l.textValue ?? (max === null ? null : `fixed at ${max}${unit}`);
    case 'categorical':
    case 'unspecified':
      return l.textValue ?? null;
    default:
      // No operator: either an unstructured carried-forward rule, or no bound.
      return l.textValue === undefined ? null : `${l.textValue}${unit}`;
  }
}

export const FLOW_UNIT_LABEL: Record<FlowUnit, string> = {
  m3_hr: 'm³/h',
  lpm: 'LPM',
  lph: 'LPH',
  kg_hr: 'kg/h',
};

export function formatFlowRange(r: FlowSizingRange): string {
  return `${num(r.minFlow)} – ${num(r.maxFlow)} ${FLOW_UNIT_LABEL[r.flowUnit]}`;
}
