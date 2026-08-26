import type { ProductLimitation } from '@/types';
import { formatBound } from '@/lib/limitations';

// ---------------------------------------------------------------------------
// Product Limitations, read against one enquiry line
// ---------------------------------------------------------------------------
// Master → Product Limitations holds 286 rules across the families. A family
// carries up to two dozen of them, and listing all two dozen against every line
// is the same as listing none: the one that matters — "this service is 185 °C
// and the flowtube stops at 100" — is buried among installation notes nobody
// reads at quotation time.
//
// So a rule is only shown here when it has something to say ABOUT THIS LINE.
// Three things can make it relevant:
//
//   1. The line states a value the rule bounds, and the value is outside it.
//      This is the finding that stops a quote.
//   2. The line states nothing where a hard restriction needs a number. The
//      rule cannot be cleared, which is a different fact from passing it.
//   3. The rule rules the product out for a service the line actually is — a
//      "not suitable for slurries" rule on a line the enquiry marks abrasive.
//
// A rule that is checked and PASSES is not a finding; it is counted, so the
// line can say how much was verified rather than staying silent about it.
//
// Everything is graded onto the three words a sales engineer acts on:
// Recommendation, Warning, Not Suitable. The guide's own five kinds are an
// editorial taxonomy — restriction / limitation / not_suitable / recommendation
// / installation — and two of them mean the same thing on a quotation.
// ---------------------------------------------------------------------------

export type FindingLevel = 'not_suitable' | 'warning' | 'recommendation';

export const FINDING_LABEL: Record<FindingLevel, string> = {
  not_suitable: 'Not Suitable',
  warning: 'Warning',
  recommendation: 'Recommendation',
};

export const FINDING_RANK: Record<FindingLevel, number> = {
  not_suitable: 0,
  warning: 1,
  recommendation: 2,
};

export interface LimitationFinding {
  /** Stable per rule — the acknowledgement hangs off it. */
  key: string;
  limitation: ProductLimitation;
  level: FindingLevel;
  /**
   * `breach` — a stated value falls outside the rule.
   * `unverified` — the rule bounds something this line never states.
   * `advisory` — the rule is prose that applies to the service as described.
   */
  status: 'breach' | 'unverified' | 'advisory';
  /** The rule's own bound, '-10 to 100 °C'. Null when it states none. */
  bound: string | null;
  /** What this line states against it, '120 to 185 °C'. */
  actual: string | null;
  /** One sentence: how this line stands against the rule. */
  message: string;
  /** A human has to accept this before the line can be quoted. */
  mustConfirm: boolean;
}

export interface LimitationCheck {
  findings: LimitationFinding[];
  /** Rules with a bound this line's values satisfy. */
  passed: number;
  /** Family rules that say nothing about this line — still readable in full. */
  quiet: ProductLimitation[];
  blocking: number;
  warnings: number;
}

type Fields = Record<string, string>;

const num = (s: string | undefined): number | null => {
  const t = (s ?? '').trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

const yes = (s: string | undefined) => (s ?? '').trim().toLowerCase() === 'yes';
const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();

/** Gauge pressure in the datasheet's own unit → bar gauge. */
const PRESSURE_TO_BAR: Record<string, number> = {
  'bar g': 1,
  'kg/cm²g': 0.980665,
  'kg/cm2g': 0.980665,
  'psi g': 0.0689476,
  'kpa g': 0.01,
};

/** Volumetric flow in the datasheet's own unit → LPH. Mass flow has no answer. */
const FLOW_TO_LPH: Record<string, number> = {
  'm³/h': 1000,
  'nm³/h': 1000,
  lpm: 60,
  lph: 1,
};

/**
 * The datasheet fields a rule's parameter would be read from — empty when the
 * guide bounds something this datasheet does not record at all.
 *
 * The distinction decides whether an uncleared rule is WORK or NEWS. "Line size
 * is blank" is work: fill it in and the rule resolves itself. "Reynolds number
 * is not on any datasheet we hold" can never resolve, and demanding a tick for
 * it on every line would train people to tick without reading.
 */
function parameterFields(l: ProductLimitation): string[] {
  const p = norm(l.parameter);
  const unit = norm(l.unit);
  if (p === 'temperature' && unit === 'degc') return ['tempMin', 'tempMax'];
  if (p === 'pressure' && (unit === 'bar' || unit === 'bar abs')) return ['pressMin', 'pressMax'];
  if (p === 'viscosity' && unit === 'cp') return ['fluidViscosity'];
  if ((p === 'density' || p === 'fluid density') && unit === 'kg/m3') return ['fluidDensity'];
  if (/^(line size|pipe size|pipe size \/ connection)$/.test(p) && (unit === 'nb' || unit === 'mm'))
    return ['lineSize', 'connectionSize'];
  if (p === 'fluid conductivity') return ['conductiveFluid'];
  return [];
}

/** A nominal bore read off '80 NB', 'DN 80', '80NB'. */
function nominalBore(...raw: (string | undefined)[]): number | null {
  for (const s of raw) {
    const t = (s ?? '').trim();
    if (!t) continue;
    const m = t.match(/(\d+(?:\.\d+)?)/);
    if (m) return Number(m[1]);
  }
  return null;
}

/** What the line states for the parameter a rule bounds, in the rule's unit. */
interface Reading {
  min: number;
  max: number;
  /** How it reads on screen, with its unit — '120 to 185 °C'. */
  text: string;
}

const one = (v: number, unit: string): Reading => ({ min: v, max: v, text: `${v}${unit}` });

function readParameter(l: ProductLimitation, f: Fields): Reading | null {
  const p = norm(l.parameter);
  const unit = norm(l.unit);

  if (p === 'temperature' && unit === 'degc') {
    const lo = num(f.tempMin);
    const hi = num(f.tempMax);
    if (lo === null && hi === null) return null;
    const min = lo ?? (hi as number);
    const max = hi ?? (lo as number);
    return { min, max, text: min === max ? `${min} °C` : `${min} to ${max} °C` };
  }

  if (p === 'pressure' && (unit === 'bar' || unit === 'bar abs')) {
    const factor = PRESSURE_TO_BAR[norm(f.pressureUnit)];
    if (factor === undefined) return null;
    const lo = num(f.pressMin);
    const hi = num(f.pressMax);
    if (lo === null && hi === null) return null;
    // The guide states a handful of bounds in absolute; a datasheet is written
    // in gauge. Converting one to the other is the difference between "1 bar
    // minimum" reading as satisfied and reading as a cavitation risk.
    const shift = unit === 'bar abs' ? 1.01325 : 0;
    const min = (lo ?? (hi as number)) * factor + shift;
    const max = (hi ?? (lo as number)) * factor + shift;
    const label = unit === 'bar abs' ? 'bar a' : 'bar g';
    const r = (n: number) => Number(n.toFixed(2));
    return {
      min,
      max,
      text: r(min) === r(max) ? `${r(min)} ${label}` : `${r(min)} to ${r(max)} ${label}`,
    };
  }

  if (p === 'viscosity' && unit === 'cp') {
    const v = num(f.fluidViscosity);
    return v === null ? null : one(v, ' cP');
  }

  if ((p === 'density' || p === 'fluid density') && unit === 'kg/m3') {
    const v = num(f.fluidDensity);
    return v === null ? null : one(v, ' kg/m³');
  }

  if (/^(line size|pipe size|pipe size \/ connection)$/.test(p) && (unit === 'nb' || unit === 'mm')) {
    // NB and mm are the same number on a nominal bore, which is how both the
    // guide and the enquiry write it.
    const v = nominalBore(f.lineSize, f.connectionSize);
    return v === null ? null : one(v, ' NB');
  }

  return null;
}

/**
 * Whether the rule's own qualifier holds for this line. Null when the qualifier
 * names something the datasheet does not hold — an ambient temperature, a beta
 * ratio — in which case the rule is not evaluated at all rather than being
 * checked against the wrong number.
 */
function qualifierHolds(l: ProductLimitation, f: Fields): boolean | null {
  const q = norm(l.qualifier);
  if (!q) return true;

  const phase = norm(f.phase);
  if (q === 'liquid') return phase === 'liquid' || phase === 'slurry';
  if (q === 'gas') return phase === 'gas';
  if (q === 'steam') return phase === 'steam';
  if (q === 'liquid/gas') return phase === 'liquid' || phase === 'gas' || phase === 'slurry';
  if (q === 'ptfe-lined') return /ptfe|pfa/i.test(f.linerMaterial ?? '');
  if (q === 'standard ss') return /^ss\s/i.test((f.wettedMoc ?? '').trim());

  const band = q.match(/^(?:we|max flow)\s*(<|>=)\s*([\d,]+)\s*lph$/);
  if (band) {
    const factor = FLOW_TO_LPH[norm(f.flowUnit)];
    const flow = num(f.flowMax);
    if (factor === undefined || flow === null) return null;
    const lph = flow * factor;
    const bound = Number(band[2].replace(/,/g, ''));
    return band[1] === '<' ? lph < bound : lph >= bound;
  }

  return null;
}

/** Whether the line's reading falls outside the rule. Null when unanswerable. */
function breaches(l: ProductLimitation, r: Reading): boolean | null {
  const { minValue: lo, maxValue: hi } = l;
  switch (l.operator) {
    case 'gte':
      return lo === undefined ? null : r.min < lo;
    case 'gt':
      return lo === undefined ? null : r.min <= lo;
    case 'lte':
    case 'max_only':
      return hi === undefined ? null : r.max > hi;
    case 'lt':
      return hi === undefined ? null : r.max >= hi;
    case 'range':
      if (lo === undefined || hi === undefined) return null;
      return r.min < lo || r.max > hi;
    default:
      return null;
  }
}

/**
 * The services a prose rule rules the product out for, and how to tell whether
 * this line IS one. Without this, every "not suitable for slurries" rule would
 * fire on every clean-water line in the enquiry.
 */
const SERVICE_TRAITS: { test: RegExp; holds: (f: Fields) => boolean; because: string }[] = [
  {
    test: /slurr/i,
    holds: (f) => yes(f.fluidAbrasive) || norm(f.phase) === 'slurry',
    because: 'this line is quoted on a slurry / abrasive service',
  },
  {
    test: /abrasive/i,
    holds: (f) => yes(f.fluidAbrasive),
    because: 'the enquiry marks this fluid abrasive',
  },
  {
    test: /non-?conductive/i,
    holds: (f) => norm(f.conductiveFluid) === 'no',
    because: 'this line is not stated as a conductive fluid',
  },
  {
    test: /two-?phase|entrained (gas|air)|flashing/i,
    holds: (f) => norm(f.phase) === 'two-phase',
    because: 'the enquiry states a two-phase fluid',
  },
  {
    test: /\bsteam\b/i,
    holds: (f) => norm(f.phase) === 'steam',
    because: 'this line is a steam service',
  },
  {
    test: /\bgas(es)?\b|compressed air/i,
    holds: (f) => norm(f.phase) === 'gas',
    because: 'this line is a gas service',
  },
  {
    test: /corrosive/i,
    holds: (f) => yes(f.fluidCorrosive),
    because: 'the enquiry marks this fluid corrosive',
  },
  {
    test: /viscous|high viscosity/i,
    holds: (f) => (num(f.fluidViscosity) ?? 0) > 50,
    because: 'the stated viscosity is above 50 cP',
  },
  {
    test: /scaling|fouling|coating|sticky/i,
    holds: (f) => yes(f.fluidScaling),
    because: 'the enquiry marks this fluid scaling / fouling',
  },
  {
    test: /vacuum/i,
    holds: (f) => (num(f.pressMin) ?? 1) < 0,
    because: 'the stated minimum pressure is below atmosphere',
  },
  {
    test: /flammable|hazardous area/i,
    holds: (f) => yes(f.fluidFlammable),
    because: 'the enquiry marks this fluid flammable',
  },
];

function serviceTrait(l: ProductLimitation, f: Fields): string | null {
  const text = `${l.title} ${l.detail}`;
  for (const t of SERVICE_TRAITS) if (t.test.test(text) && t.holds(f)) return t.because;
  return null;
}

/** An installation note that constrains WHERE the meter can be fitted. */
function isMountingRequirement(l: ProductLimitation): boolean {
  const text = `${l.title} ${l.detail}`;
  // "No straight run required" is the absence of a constraint, not one.
  if (/straight run/i.test(text)) return !/\bno straight run\b/i.test(text);
  return /orientation/i.test(text) && !/orientation\s*:?\s*any/i.test(text);
}

const levelOf = (l: ProductLimitation, breached: boolean): FindingLevel => {
  if (l.kind === 'not_suitable') return 'not_suitable';
  if (l.kind === 'restriction') return breached ? 'not_suitable' : 'warning';
  if (l.kind === 'limitation') return 'warning';
  return 'recommendation';
};

/**
 * Read a family's rules against one line's datasheet.
 *
 * `limitations` is the whole live rule set; the line's family and item code
 * narrow it. A rule written against the FAMILY applies to every code in it; one
 * written against a CODE applies only where that code was actually matched.
 */
export function checkLimitations(
  limitations: ProductLimitation[],
  target: { itemGroupId: string; itemId: string },
  fields: Fields
): LimitationCheck {
  const mine = limitations.filter(
    (l) =>
      l.active &&
      ((!!target.itemGroupId && l.itemGroupId === target.itemGroupId) ||
        (!!target.itemId && l.itemCodeId === target.itemId))
  );

  const findings: LimitationFinding[] = [];
  const quiet: ProductLimitation[] = [];
  let passed = 0;

  for (const l of mine) {
    const bound = formatBound(l);
    const applies = qualifierHolds(l, fields);
    const reading = applies === true ? readParameter(l, fields) : null;
    const breached = reading ? breaches(l, reading) : null;

    if (reading && breached === true) {
      const level = levelOf(l, true);
      findings.push({
        key: `lim:${l.id}`,
        limitation: l,
        level,
        status: 'breach',
        bound,
        actual: reading.text,
        message: `This line states ${reading.text}; the ${l.parameter?.toLowerCase() ?? 'rule'} limit is ${bound ?? l.detail}.`,
        mustConfirm: level !== 'recommendation',
      });
      continue;
    }

    if (reading && breached === false) {
      passed += 1;
      continue;
    }

    // Conductivity is held as a flag, not a number, so it is read on its own
    // terms: a magmeter on a fluid nobody has called conductive is the single
    // most common way this family gets quoted into a complete failure.
    if (applies === true && norm(l.parameter) === 'fluid conductivity') {
      const flag = norm(fields.conductiveFluid);
      if (flag === 'no') {
        findings.push({
          key: `lim:${l.id}`,
          limitation: l,
          level: 'not_suitable',
          status: 'breach',
          bound,
          actual: 'Fluid not stated as conductive',
          message: `The enquiry does not state a conductive fluid; this family needs ${bound ?? 'a conductive medium'}.`,
          mustConfirm: true,
        });
        continue;
      }
      if (flag === 'yes') {
        passed += 1;
        continue;
      }
    }

    // A hard restriction that cannot be cleared is not the same as one that
    // passes, and quoting past it silently is how the guide gets ignored.
    if (applies === true && l.kind === 'restriction' && bound && !reading) {
      const keys = parameterFields(l);
      const stated = keys.filter((k) => (fields[k] ?? '').trim() !== '');
      // The one case where the figure IS on the sheet and still cannot be read:
      // a pressure with no unit beside it. Saying "pressure is not stated" over
      // a datasheet that plainly states 11 would read as a bug, not a warning.
      const unitGap =
        norm(l.parameter) === 'pressure' && stated.length > 0 && !fields.pressureUnit?.trim();
      findings.push({
        key: `lim:${l.id}`,
        limitation: l,
        level: 'warning',
        status: 'unverified',
        bound,
        actual: null,
        message: unitGap
          ? `This line states a pressure but no unit, so the ${bound} limit cannot be cleared.`
          : keys.length > 0
          ? `${l.parameter ?? l.title} is not stated on this line, so the ${bound} limit cannot be cleared — state it on the datasheet.`
          : `${l.parameter ?? l.title} is not something this datasheet records, so the ${bound} limit has to be checked by hand.`,
        // Only ask for a tick where a tick is the answer. Where the datasheet
        // could carry the figure, filling it in is the answer instead.
        mustConfirm: keys.length > 0,
      });
      continue;
    }

    const trait = serviceTrait(l, fields);
    if (trait && (l.kind === 'not_suitable' || l.kind === 'restriction')) {
      findings.push({
        key: `lim:${l.id}`,
        limitation: l,
        level: 'not_suitable',
        status: 'advisory',
        bound,
        actual: null,
        message: `${l.detail} — ${trait}.`,
        mustConfirm: true,
      });
      continue;
    }

    if (l.kind === 'recommendation' || (trait && l.kind === 'limitation')) {
      findings.push({
        key: `lim:${l.id}`,
        limitation: l,
        level: l.kind === 'recommendation' ? 'recommendation' : 'warning',
        status: 'advisory',
        bound,
        actual: null,
        message: trait ? `${l.detail} — ${trait}.` : l.detail,
        mustConfirm: l.kind !== 'recommendation',
      });
      continue;
    }

    // Installation notes are mostly good practice, but a straight-run length or
    // a mandatory orientation is a REQUIREMENT of the family — it decides
    // whether the meter can go where the customer intends to put it, and it is
    // the thing that gets discovered on site rather than in the quotation.
    // 'Orientation: Any' constrains nothing, so it stays quiet.
    if (l.kind === 'installation' && isMountingRequirement(l)) {
      findings.push({
        key: `lim:${l.id}`,
        limitation: l,
        level: 'recommendation',
        status: 'advisory',
        bound,
        actual: null,
        message: l.detail,
        mustConfirm: false,
      });
      continue;
    }

    quiet.push(l);
  }

  findings.sort(
    (a, b) =>
      FINDING_RANK[a.level] - FINDING_RANK[b.level] ||
      a.limitation.title.localeCompare(b.limitation.title)
  );

  return {
    findings,
    passed,
    quiet,
    blocking: findings.filter((f) => f.level === 'not_suitable').length,
    warnings: findings.filter((f) => f.level === 'warning').length,
  };
}
