import type { DecodificationMaster, ItemCode, ItemGroup } from '@/types';
import { sameNominalSize } from '@/lib/size';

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
  /** Other codes worth offering, best first, excluding `item`. */
  suggestions: ItemSuggestion[];
}

const EMPTY: LineMatch = {
  item: null,
  group: null,
  master: null,
  quality: 'none',
  score: 0,
  reason: 'No product family in the Item Master matches this wording.',
  suggestions: [],
};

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

/**
 * Does this released code's variant value answer the leftover wording? Size
 * axes compare by nominal bore so "100 NB" finds a code catalogued as DN100;
 * every other axis is a literal read, because "0 to 50 Bar" means what it says.
 */
function variantScore(group: ItemGroup, code: ItemCode, rest: string): number {
  const v = code.variantValue.trim().toLowerCase();
  if (!v) return 0;
  const r = rest.trim().toLowerCase();
  if (!r) return 0;
  if (r === v) return 100;
  if (group.variantAxis.kind === 'size' && sameNominalSize(code.variantValue, rest)) return 95;
  if (r.includes(v)) return 85;
  // "10 kpa - 1 mpa" against "10 KPa - 1 MPa" once punctuation and spacing are
  // stripped — the same value, typed differently.
  const squash = (s: string) => s.replace(/[^a-z0-9]/g, '');
  if (squash(r) === squash(v)) return 92;
  if (squash(r).includes(squash(v))) return 80;
  return 0;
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

  const scored: (ItemSuggestion & { variantHit: number })[] = [];
  for (const { group, score: fScore } of top) {
    const rest = variantText(text, group);
    for (const item of codes.filter((c) => c.itemGroupId === group.id)) {
      const variantHit = variantScore(group, item, rest);
      // Family carries most of the weight: quoting the right family in the wrong
      // size is a correction, quoting the wrong family is a different product.
      const score = Math.round(fScore * 0.7 + variantHit * 0.3);
      const reason = variantHit
        ? `${group.name} · ${group.variantAxis.label} ${item.variantValue}`
        : `${group.name} — other ${group.variantAxis.label.toLowerCase()}`;
      scored.push({ item, group, score, reason, variantHit });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.item.code.localeCompare(b.item.code));
  const suggestions: ItemSuggestion[] = scored.map(({ variantHit: _hit, ...rest }) => rest);

  // A code only wins when the leftover wording actually named its variant — and
  // the winner is taken across every candidate family, not just the top-scoring
  // one. "Pressure transmitter 0 to 50 Bar" names two families equally well; the
  // one that actually catalogues that range is the answer.
  const winner = scored.find((s) => s.variantHit > 0) ?? null;

  if (!winner) {
    const best = families[0];
    const master = masters.find((m) => m.id === best.group.decodificationMasterId) ?? null;
    const rest = variantText(text, best.group);
    const tied = families.filter((f) => f.score === best.score).length;
    const inGroup = scored.filter((s) => s.group.id === best.group.id).length;
    return {
      item: null,
      group: best.group,
      master,
      quality: 'family_only',
      score: Math.round(best.score * 0.7),
      reason: !inGroup
        ? `${best.group.name} matched, but it has no released item codes yet.`
        : tied > 1
        ? `${tied} product families read the same from this wording. No released code answers "${
            rest || 'the stated variant'
          }" — pick the family and variant below.`
        : `${best.group.name} matched, but no released code answers "${rest || 'the stated variant'}". ${inGroup} ${
            inGroup === 1 ? 'variant is' : 'variants are'
          } catalogued.`,
      suggestions: suggestions.slice(0, 6),
    };
  }

  const familyHit = families.find((f) => f.group.id === winner.group.id)?.score ?? 0;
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
    suggestions: suggestions.filter((s) => s.item.id !== winner.item.id).slice(0, 6),
  };
}

export const MATCH_QUALITY_LABEL: Record<MatchQuality, string> = {
  exact: 'Exact item match',
  strong: 'Likely item match',
  partial: 'Weak item match',
  family_only: 'Family only — no variant',
  none: 'No item master match',
};
