import type { DecodificationMaster, ItemCode, ItemGroup } from '@/types';
import { parseSize, sameNominalSize } from '@/lib/size';

// ---------------------------------------------------------------------------
// Reading an enquiry line against the Item Master
// ---------------------------------------------------------------------------
// An enquiry names a product the way a customer says it — "Metal tube rotameter
// 350 MM", "DP transmitter 10 KPa - 1 MPa", "EMF 100 NB". The Item Master names
// it the way the catalogue does: an item group (the family) plus the value on
// that group's variant axis. Matching the two is what lets a line carry a real
// item code, a real price and a real decodification number instead of the
// enquiry's own wording.
//
// The match is scored in two independent halves, because they fail separately
// and are chased separately:
//
//   family — which item group the wording names. A wrong family is a wrong
//            product; the sales engineer has to see the runners-up.
//   variant — which released code inside that family. A family with no matching
//            variant is a real answer ("we make this, not in that range"), and
//            it should offer the neighbouring variants rather than nothing.
//
// Nothing here guesses silently: every result carries the reason it reached, and
// the alternatives it passed over, so a human can overrule it in one click.
// ---------------------------------------------------------------------------

/** How firmly the wording resolves to one released item code. */
export type MatchQuality = 'exact' | 'strong' | 'partial' | 'family_only' | 'none';

export interface ItemSuggestion {
  item: ItemCode;
  group: ItemGroup;
  /** 0–100. Only comparable within one line's candidate list. */
  score: number;
  /** Why this candidate is here — shown next to it in the picker. */
  reason: string;
  /**
   * How this variant differs from what was asked for, in the axis's own terms
   * ("one size up", "0-15 MTRS vs 0-20m"). Empty when the axis carries no
   * magnitude to compare — "Small / Medium / Large" has no nearer and further.
   */
  delta: string;
}

/** A candidate mid-scoring, before it is ranked and trimmed for display. */
interface Candidate extends ItemSuggestion {
  variantHit: number;
  familyScore: number;
  /** |ln(a/b)| between the magnitudes; null when either carries no number. */
  distance: number | null;
}

export interface LineMatch {
  /** The released item code the line resolves to, when it resolves to one. */
  item: ItemCode | null;
  /** The family, which can resolve even when no variant in it does. */
  group: ItemGroup | null;
  master: DecodificationMaster | null;
  quality: MatchQuality;
  /** 0–100 — how much of the wording the match accounts for. */
  score: number;
  reason: string;
  /** Other codes worth offering, nearest first, excluding `item`. */
  suggestions: ItemSuggestion[];
  /** How many candidates existed before `suggestions` was trimmed for display. */
  totalCandidates: number;
}

const EMPTY: LineMatch = {
  item: null,
  group: null,
  master: null,
  quality: 'none',
  score: 0,
  reason: 'No product family in the Item Master matches this wording.',
  suggestions: [],
  totalCandidates: 0,
};

/** How many candidates the picker shows before "and N more". */
const SUGGESTION_LIMIT = 8;

/**
 * A family this far below the best still reads as the same product. Set tight:
 * it exists so two families the wording names EQUALLY well can be separated by
 * their variants, not so a loosely related family can outrank a named one.
 */
const FAMILY_TIE = 6;

/** Words that describe the enquiry, not the product. */
const NOISE = new Set([
  'the', 'and', 'for', 'with', 'type', 'nos', 'no', 'set', 'sets', 'unit', 'units',
  'qty', 'each', 'pcs', 'piece', 'pieces', 'make', 'model', 'suitable', 'as', 'per',
]);

/** Abbreviations customers write instead of the catalogue's own family name. */
const ALIASES: Record<string, string> = {
  emf: 'electromagnetic flowmeter',
  mag: 'electromagnetic flowmeter',
  magmeter: 'electromagnetic flowmeter',
  dpt: 'differential pressure transmitter',
  dp: 'differential pressure',
  pt: 'pressure transmitter',
  lt: 'level transmitter',
  ft: 'flow transmitter',
  mli: 'magnetic level indicator',
  rtd: 'temperature sensor',
  orf: 'orifice',
  usfm: 'ultrasonic flowmeter',
  vtfm: 'vortex flowmeter',
  tfm: 'turbine flowmeter',
};

function normalise(raw: string): string {
  return raw
    .toLowerCase()
    // A customer's "flow meter" is the catalogue's "flowmeter".
    .replace(/\bflow\s+meter\b/g, 'flowmeter')
    .replace(/[^a-z0-9./"'\s-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function words(raw: string): string[] {
  return normalise(raw)
    .split(/\s+/)
    .flatMap((w) => (ALIASES[w] ? ALIASES[w].split(' ') : [w]))
    .filter((w) => w.length > 1 && !NOISE.has(w) && !/^\d+$/.test(w));
}

/**
 * How well an enquiry's wording names this family, 0–100.
 *
 * Scored on the FAMILY's words, not the enquiry's: a family whose every word is
 * present is named, however much size and duty the enquiry piles on after it.
 * Scoring the other way round would punish "Metal tube rotameter 350 MM" for
 * saying more than "Metal tube rotameter".
 */
function familyScore(lineWords: string[], group: ItemGroup): number {
  const gw = words(group.name);
  if (!gw.length || !lineWords.length) return 0;
  const line = new Set(lineWords);
  const hits = gw.filter((w) => line.has(w)).length;
  if (!hits) return 0;
  const covered = hits / gw.length;
  // Every word of the family name present is a name, not a coincidence.
  let score = Math.round(covered * 90);
  if (covered === 1) score += 10;
  // A one-word family ("Rotameter") inside a longer line is weaker evidence than
  // a three-word family fully present, so long names are worth more.
  score += Math.min(8, gw.length * 2);
  // Instrument names are head-final: "Glass tube ROTAMETER", "Cable float
  // SWITCH". A line carrying the head noun names the family; one carrying only a
  // modifier does not — "Cable tray" is not a cable float switch.
  if (line.has(gw[gw.length - 1])) score += 20;
  return Math.min(100, score);
}

/**
 * Below this a family is a coincidence of shared modifiers, not a reading. Set
 * just above a lone-modifier hit on a three-word family so those are dropped
 * rather than offered as a match nobody asked for.
 */
const FAMILY_FLOOR = 40;

/**
 * The part of the line left over once the family name is accounted for.
 *
 * A word is dropped when it names the family either literally or through its
 * alias, so "EMF 100 NB" leaves "100 nb" — the size — rather than carrying the
 * abbreviation into the size comparison and failing to parse.
 */
function variantText(line: string, group: ItemGroup): string {
  const gw = new Set(words(group.name));
  return normalise(line)
    .split(/\s+/)
    .filter((w) => {
      if (NOISE.has(w) || gw.has(w)) return false;
      const alias = ALIASES[w];
      return !alias || !alias.split(' ').every((a) => gw.has(a));
    })
    .join(' ')
    .trim();
}

// --- Reading a variant value ------------------------------------------------
// Catalogues and customers write the same quantity differently: "0-20 MTRS" and
// "0-20m", "350 MM" and "350mm", "2 inch" and 2". Two jobs need that reconciled
// — deciding whether a variant IS the one asked for, and ranking the ones that
// are not by how near they come.

/** Unit spellings collapsed to one token. Longest first: mm before m. */
const UNIT_WORDS: [RegExp, string][] = [
  [/\b(?:millimet(?:er|re)s?|mms?)\b/g, 'mm'],
  [/\b(?:met(?:er|re)s?|mtrs?|m)\b/g, 'm'],
  [/\b(?:inch(?:es)?|")/g, 'in'],
  [/\bkgs?\/cm2?\b/g, 'kgcm2'],
];

/** A variant value reduced to what it actually says, spelling aside. */
function canonical(value: string): string {
  let s = value.trim().toLowerCase();
  for (const [re, to] of UNIT_WORDS) s = s.replace(re, to);
  return s.replace(/[^a-z0-9]/g, '');
}

/** Multipliers to a common base, so 1 MPa can be compared with 250 KPa. */
const UNIT_SCALE: [RegExp, number][] = [
  [/^mpa$/, 1e6],
  [/^kpa$/, 1e3],
  [/^pa$/, 1],
  [/^bar$/, 1e5],
  [/^kgcm2g?$/, 98066],
  [/^mm$/, 0.001],
  [/^m$/, 1],
  [/^in$/, 0.0254],
];

/**
 * How big a variant value is, on its own axis. Ranges take their top end, since
 * that is what sizes an instrument: "0-20 MTRS" is a 20 metre probe, "10 KPa -
 * 1 MPa" is a 1 MPa cell. Null when the value carries no number at all, which
 * is the honest answer for "Small" or "Flanged".
 */
function magnitude(value: string): number | null {
  let s = value.trim().toLowerCase();
  for (const [re, to] of UNIT_WORDS) s = s.replace(re, to);
  const parts = [...s.matchAll(/(\d+(?:\.\d+)?)\s*([a-z0-9/]*)/g)];
  if (!parts.length) return null;
  let best: number | null = null;
  for (const [, num, rawUnit] of parts) {
    const n = Number(num);
    if (!Number.isFinite(n)) continue;
    const scale = UNIT_SCALE.find(([re]) => re.test(rawUnit))?.[1] ?? 1;
    const scaled = n * scale;
    if (best === null || scaled > best) best = scaled;
  }
  return best;
}

/**
 * Does this released code's variant value answer the leftover wording? Size
 * axes compare by nominal bore so "100 NB" finds a code catalogued as DN100;
 * every other axis is read literally once spelling is normalised, because
 * "0 to 50 Bar" means what it says.
 */
function variantScore(group: ItemGroup, code: ItemCode, rest: string): number {
  const v = code.variantValue.trim().toLowerCase();
  if (!v) return 0;
  const r = rest.trim().toLowerCase();
  if (!r) return 0;
  if (r === v) return 100;
  if (group.variantAxis.kind === 'size' && sameNominalSize(code.variantValue, rest)) return 95;
  if (r.includes(v)) return 85;
  // "0-20m" against "0-20 MTRS" — the same range, typed the way a customer
  // types it rather than the way the catalogue prints it.
  const cr = canonical(r);
  const cv = canonical(v);
  if (cr === cv) return 92;
  if (cr.includes(cv)) return 80;
  return 0;
}

/**
 * How far a candidate sits from what the enquiry asked for, as a ratio of the
 * two magnitudes. Null when either side carries no number — an axis of "Small /
 * Medium / Large" has no near and far, and guessing one would rank the list on
 * nothing.
 */
function variantDistance(group: ItemGroup, code: ItemCode, rest: string): number | null {
  if (group.variantAxis.kind === 'size') {
    const a = parseSize(code.variantValue).nominalMm;
    const b = parseSize(rest).nominalMm;
    if (a !== undefined && b !== undefined) return Math.abs(Math.log(a / b));
  }
  const a = magnitude(code.variantValue);
  const b = magnitude(rest);
  if (a === null || b === null || a <= 0 || b <= 0) return null;
  return Math.abs(Math.log(a / b));
}

function candidateReason(group: ItemGroup, item: ItemCode, variantHit: number): string {
  const axis = group.variantAxis.label.toLowerCase();
  return variantHit
    ? `${group.name} · ${axis} ${item.variantValue}`
    : `${group.name} · ${axis}`;
}

/**
 * How a candidate differs from what the enquiry asked for, said plainly. This
 * replaces the percentage the picker used to print beside every row: on a list
 * where each entry scored the same 70%, the number carried no information at
 * all, while "one size up" is the whole reason to pick one row over another.
 */
function describeDelta(
  group: ItemGroup,
  item: ItemCode,
  /** What the ENQUIRY asked for, read against the family it named. Candidates
   *  from other families are compared with the same phrase, so the wording of a
   *  runner-up's own leftover ("the radar 0-20m asked") never leaks in. */
  asked: string,
  variantHit: number
): string {
  if (!asked.trim()) return '';
  if (variantHit >= 92) return 'as asked';
  const size = group.variantAxis.kind === 'size';
  const a = size ? parseSize(item.variantValue).nominalMm ?? null : magnitude(item.variantValue);
  const b = size ? parseSize(asked).nominalMm ?? null : magnitude(asked);
  if (a === null || b === null || a <= 0 || b <= 0) return '';
  if (a === b) return 'as asked';
  return `${a > b ? 'above' : 'below'} the ${asked.trim()} asked`;
}

/**
 * Order the candidates the way someone chooses between them.
 *
 * The matched family leads as a block: a nearby size in the right family beats
 * an exact one in the wrong family, and offering the wrong technology first is
 * the mistake worth making hardest to make. Within it the nearest variant comes
 * first, so an enquiry for a 0-12 m probe is offered 0-10 and 0-15 before 0-6.
 *
 * Everything after that block is every OTHER family interleaved by nearness
 * rather than family by family. Grouping them by family instead buried the one
 * row a "0-20 m" enquiry most needed — the only 0-20 m transmitter we make —
 * under eight nearer-family variants that were all short of the range.
 *
 * Ranking happens BEFORE the display cap, so the cap can never hide the answer:
 * an enquiry for 6" was previously offered six sizes in code order and the
 * exact 150 NB fell off the end of the list.
 */
function rankSuggestions(candidates: Candidate[], preferredGroupId: string): ItemSuggestion[] {
  const near = (a: Candidate, b: Candidate) => {
    if (b.variantHit !== a.variantHit) return b.variantHit - a.variantHit;
    if (a.distance !== null && b.distance !== null && a.distance !== b.distance) {
      return a.distance - b.distance;
    }
    if ((a.distance === null) !== (b.distance === null)) return a.distance === null ? 1 : -1;
    return 0;
  };
  const ordered = [...candidates].sort((a, b) => {
    const own = Number(b.group.id === preferredGroupId) - Number(a.group.id === preferredGroupId);
    if (own) return own;
    const byNearness = near(a, b);
    if (byNearness) return byNearness;
    if (a.group.id !== b.group.id) return b.familyScore - a.familyScore;
    return a.item.code.localeCompare(b.item.code);
  });
  return ordered
    .slice(0, SUGGESTION_LIMIT)
    .map(({ variantHit: _v, familyScore: _f, distance: _d, ...rest }) => rest);
}

/**
 * Resolve one enquiry line's wording to the Item Master.
 *
 * `codes` should already be narrowed to what a document may quote (finished
 * goods, no companion-only families) — this decides WHICH of them fits, not
 * whether the catalogue allows it.
 */
export function matchLineToItem(
  line: string,
  groups: ItemGroup[],
  codes: ItemCode[],
  masters: DecodificationMaster[]
): LineMatch {
  const text = line.trim();
  if (!text) return EMPTY;

  const lineWords = words(text);
  const families = groups
    .filter((g) => g.active)
    .map((g) => ({ group: g, score: familyScore(lineWords, g) }))
    .filter((f) => f.score >= FAMILY_FLOOR)
    .sort((a, b) => b.score - a.score);

  if (!families.length) return { ...EMPTY, reason: `No item group matches "${text}".` };

  // Candidates are gathered across the top families rather than only the winner:
  // "pressure transmitter" names two families, and the variant value is often
  // what actually separates them.
  const top = families.filter((f) => f.score >= families[0].score - 20).slice(0, 4);

  // What the enquiry asked for, read against the family it names most clearly.
  const asked = variantText(text, families[0].group);

  const scored: Candidate[] = [];
  for (const { group, score: fScore } of top) {
    const rest = variantText(text, group);
    for (const item of codes.filter((c) => c.itemGroupId === group.id)) {
      const variantHit = variantScore(group, item, rest);
      // Family carries most of the weight: quoting the right family in the wrong
      // size is a correction, quoting the wrong family is a different product.
      const score = Math.round(fScore * 0.7 + variantHit * 0.3);
      scored.push({
        item,
        group,
        score,
        reason: candidateReason(group, item, variantHit),
        delta: describeDelta(group, item, asked, variantHit),
        variantHit,
        familyScore: fScore,
        distance: variantDistance(group, item, rest),
      });
    }
  }

  // A code only wins when the leftover wording actually named its variant. The
  // winner may come from a family other than the top-scoring one, but ONLY from
  // one the wording names just as well: "Pressure transmitter 0 to 50 Bar" reads
  // two families identically and the range settles it, whereas "Radar level
  // transmitter 0-20m" names radar outright — a hydrostatic transmitter that
  // happens to be built in that range is not what was asked for.
  const eligible = scored.filter((s) => s.familyScore >= families[0].score - FAMILY_TIE);
  const winner =
    eligible
      .filter((s) => s.variantHit > 0)
      .sort((a, b) => b.variantHit - a.variantHit || b.score - a.score)[0] ?? null;

  if (!winner) {
    const best = families[0];
    const master = masters.find((m) => m.id === best.group.decodificationMasterId) ?? null;
    const rest = variantText(text, best.group);
    const tied = families.filter((f) => f.score >= best.score - FAMILY_TIE);
    const inGroup = scored.filter((s) => s.group.id === best.group.id).length;
    const suggestions = rankSuggestions(scored, best.group.id);
    return {
      item: null,
      group: best.group,
      master,
      quality: 'family_only',
      score: Math.round(best.score * 0.7),
      reason: !inGroup
        ? `${best.group.name} matched, but it has no released item codes yet.`
        : tied.length > 1
        ? `${tied.length} product families read the same from this wording — ${tied
            .map((f) => f.group.name)
            .join(', ')}. None has a released code for "${
            rest || 'the stated variant'
          }"; the nearest are below.`
        : `${best.group.name} matched, but no released code answers "${rest || 'the stated variant'}". ${inGroup} ${
            inGroup === 1 ? 'variant is' : 'variants are'
          } catalogued — nearest first below.`,
      suggestions,
      totalCandidates: scored.length,
    };
  }

  const familyHit = winner.familyScore;
  const quality: MatchQuality =
    familyHit >= 95 && winner.variantHit >= 95 ? 'exact' : winner.score >= 75 ? 'strong' : 'partial';

  return {
    item: winner.item,
    group: winner.group,
    master: masters.find((m) => m.id === winner.group.decodificationMasterId) ?? null,
    quality,
    score: winner.score,
    reason:
      quality === 'exact'
        ? `Exact match on ${winner.group.name} + ${winner.group.variantAxis.label.toLowerCase()} ${winner.item.variantValue}.`
        : `Matched ${winner.group.name} · ${winner.item.variantValue} (${winner.score}% confidence). Check before quoting.`,
    suggestions: rankSuggestions(
      scored.filter((s) => s.item.id !== winner.item.id),
      winner.group.id
    ),
    totalCandidates: scored.length - 1,
  };
}

export const MATCH_QUALITY_LABEL: Record<MatchQuality, string> = {
  exact: 'Exact item match',
  strong: 'Likely item match',
  partial: 'Weak item match',
  family_only: 'Family only — no variant',
  none: 'No item master match',
};
