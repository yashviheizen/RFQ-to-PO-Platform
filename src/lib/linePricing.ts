import type { DecodificationMaster, SpecOption, SpecValue } from '@/types';
import { optionLabel } from '@/lib/itemCoding';
import { selectRows } from '@/lib/masterDatasheet';

// ---------------------------------------------------------------------------
// What a configured line actually costs
// ---------------------------------------------------------------------------
// The item code carries ONE list price — the price of the family in its
// standard build. Move the electrode to Hastelloy, lift the flange to 600#,
// certify it for Zone 0, and the same code is a materially different meter that
// the catalogue price no longer describes.
//
// Master → Decodification carries a `priceAdjust` on every option for exactly
// this, but it is unset across the whole imported dataset, and the masters file
// is generated — hand-editing 500 KB of it to invent numbers would be worse
// than useless. So the uplift is derived from what the option IS, as a
// percentage of the line's own list price: a titanium wetted part costs a
// proportion of the meter, not a flat fee that would be absurd on a 25 NB line
// and invisible on a 200 NB one.
//
// An explicit `priceAdjust` always wins where the data ever gets one, so filling
// the master in later silently retires the estimate for that option.
//
// Every contribution is itemised and carries its own reason, because a price
// that moves without saying why is a price the sales engineer will not defend
// on a call.
// ---------------------------------------------------------------------------

export interface PriceComponent {
  /** Stable across re-renders — the pricing acknowledgement hangs off it. */
  key: string;
  /** 'Electrode Material — Hastelloy C276' */
  label: string;
  /** Why it costs more. */
  reason: string;
  amount: number;
  /** True when a sales user typed both the option and the number. */
  custom?: boolean;
  /** True when the number came from the uplift table rather than the master. */
  estimated?: boolean;
}

export interface LinePrice {
  /** The item code's own catalogue price. */
  listPrice: number;
  components: PriceComponent[];
  /** listPrice + every contribution. */
  configured: number;
  /** Sum of the contributions alone. */
  uplift: number;
  hasCustom: boolean;
}

/** A sales user's own option on a row the master does not offer. */
export interface CustomOption {
  label: string;
  price: number;
}

/**
 * Percentage uplifts, matched against the option's LABEL. The label is what the
 * import preserved faithfully; codes vary family to family ('FT2' is a wetted
 * material here and a transmitter type there), so matching on them would price
 * the wrong thing.
 *
 * Ordered — the first match wins, so the exotic alloys are listed ahead of the
 * stainless grades they contain as substrings.
 */
const UPLIFT: { test: RegExp; pct: number; reason: string }[] = [
  // Wetted materials, dearest first.
  { test: /tantalum/i, pct: 0.62, reason: 'Tantalum wetted part' },
  { test: /zirconium/i, pct: 0.55, reason: 'Zirconium wetted part' },
  { test: /titanium/i, pct: 0.45, reason: 'Titanium wetted part' },
  { test: /hastelloy/i, pct: 0.38, reason: 'Hastelloy wetted part' },
  { test: /inconel|incoloy/i, pct: 0.34, reason: 'Nickel alloy wetted part' },
  { test: /monel/i, pct: 0.3, reason: 'Monel wetted part' },
  { test: /duplex|alloy 20|alloy-20/i, pct: 0.26, reason: 'Duplex / Alloy 20 wetted part' },
  { test: /tungsten|stellite/i, pct: 0.24, reason: 'Hard-faced wetted part' },
  { test: /platinum|iridium/i, pct: 0.5, reason: 'Precious-metal electrode' },
  { test: /\bss\s*904/i, pct: 0.28, reason: 'SS 904L upgrade' },
  { test: /\bss\s*317/i, pct: 0.14, reason: 'SS 317 upgrade' },
  { test: /\bss\s*316\s*ti/i, pct: 0.1, reason: 'SS 316Ti upgrade' },
  { test: /\bss\s*316\s*l/i, pct: 0.06, reason: 'SS 316L upgrade' },

  // Downgrades are real too, and a quotation that only ever moves up is a
  // quotation that overcharges the customer who asked for less.
  { test: /\bss\s*304/i, pct: -0.04, reason: 'SS 304 in place of SS 316' },
  { test: /^(ms|cs)\b|mild steel|carbon steel|\ba105\b|\bwcb\b/i, pct: -0.08, reason: 'Carbon steel in place of stainless' },
  { test: /polypropylene|\bpp\b|\bpvc\b|\bhdpe\b|acrylic|\babs\b/i, pct: -0.06, reason: 'Plastic in place of metal' },

  // Linings and coatings.
  { test: /\bpfa\b/i, pct: 0.14, reason: 'PFA lining' },
  { test: /\bptfe\b|teflon/i, pct: 0.08, reason: 'PTFE lining' },
  { test: /halar|ecft?fe|\bpvdf\b/i, pct: 0.11, reason: 'Fluoropolymer lining' },
  { test: /\bceramic\b/i, pct: 0.18, reason: 'Ceramic lining' },
  { test: /rubber|neoprene|polyurethane/i, pct: 0.05, reason: 'Elastomer lining' },

  // Hazardous area certification.
  { test: /zone\s*0|ex\s*ia|intrinsically safe/i, pct: 0.16, reason: 'Zone 0 / Ex ia certification' },
  { test: /zone\s*1|ex\s*d\b|flameproof|\bflp\b/i, pct: 0.12, reason: 'Flameproof certification' },
  { test: /zone\s*2|ex\s*n|non-?sparking/i, pct: 0.06, reason: 'Zone 2 certification' },
  { test: /\bsil\s*[23]\b/i, pct: 0.15, reason: 'SIL-rated build' },

  // Flange class — the label carries the ANSI or the PN, not both.
  { test: /2500\s*#|\bpn\s*4[0-9]{2}\b/i, pct: 0.42, reason: '2500# flange rating' },
  { test: /1500\s*#|\bpn\s*250\b/i, pct: 0.32, reason: '1500# flange rating' },
  { test: /900\s*#|\bpn\s*150\b/i, pct: 0.25, reason: '900# flange rating' },
  { test: /600\s*#|\bpn\s*(100|64|40)\b/i, pct: 0.18, reason: '600# flange rating' },
  { test: /300\s*#|\bpn\s*25\b/i, pct: 0.08, reason: '300# flange rating' },

  // Signal and protocol.
  { test: /foundation\s*field|\bff\b/i, pct: 0.09, reason: 'Foundation Fieldbus output' },
  { test: /profibus/i, pct: 0.07, reason: 'Profibus output' },
  { test: /modbus/i, pct: 0.05, reason: 'Modbus output' },
  { test: /\bhart\b/i, pct: 0.03, reason: 'HART output' },

  // Build and finish.
  { test: /remote (mount|transmitter|electronics)/i, pct: 0.1, reason: 'Remote-mount electronics' },
  { test: /\bip\s*6[78]\b|submersible/i, pct: 0.07, reason: 'IP67/68 enclosure' },
  { test: /jacket|steam trace|heat trace/i, pct: 0.13, reason: 'Jacketed / traced build' },
  { test: /oxygen|degreas/i, pct: 0.09, reason: 'Oxygen-clean preparation' },
  { test: /\b3\.1\b|ndt|radiograph|\bpmi\b|material certificate/i, pct: 0.04, reason: 'Certification / testing' },
  { test: /calibration|witness/i, pct: 0.05, reason: 'Witnessed calibration' },
  { test: /high temp|\bht\b/i, pct: 0.12, reason: 'High-temperature build' },
];

/** Anything non-standard that the table does not name still is not free. */
const FALLBACK = { pct: 0.02, reason: 'Non-standard selection' };

const upliftFor = (label: string) => UPLIFT.find((u) => u.test.test(label)) ?? FALLBACK;

/** Rupees, rounded to something a quotation would actually print. */
const round = (n: number) => Math.round(n / 50) * 50;

/**
 * Price one configured line.
 *
 * `values` is the line's live decodification — every deviation from the build
 * the list price already covers contributes. A line left exactly on its
 * suggested configuration costs the list price and shows no breakdown, which is
 * the honest answer.
 */
export function priceLine(
  master: DecodificationMaster | null,
  values: Record<string, SpecValue>,
  /**
   * The build the list price already pays for — the family's defaults narrowed
   * by the item code. Not the master's raw defaults: a code's variant axis IS a
   * non-default option of the master, and charging an uplift for a 100 NB meter
   * being 100 NB would put a surcharge on every line in the catalogue.
   */
  baseline: Record<string, SpecValue>,
  listPrice: number,
  customOptions: Record<string, CustomOption> = {}
): LinePrice {
  const components: PriceComponent[] = [];

  if (master) {
    for (const row of selectRows(master)) {
      // A custom option replaces the row's contribution outright — the user
      // priced the whole selection, not a delta on top of a code they rejected.
      if (customOptions[row.key]) continue;

      const code = values[row.key]?.optionCode;
      if (!code || code === baseline[row.key]?.optionCode) continue;
      const option = row.options.find((o: SpecOption) => o.code === code);
      if (!option) continue;

      // An adjustment authored on the master is a number someone signed off
      // on, so it retires the estimate below for this option outright.
      const adjust = option.priceAdjust;
      if (adjust && adjust.value !== 0) {
        components.push({
          key: `price:${row.key}`,
          label: `${row.label} — ${optionLabel(option)}`,
          reason: adjust.note ?? 'Price from the decodification master',
          amount:
            adjust.mode === 'percent' ? round((listPrice * adjust.value) / 100) : adjust.value,
        });
        continue;
      }

      const { pct, reason } = upliftFor(optionLabel(option));
      const amount = round(listPrice * pct);
      if (amount === 0) continue;
      components.push({
        key: `price:${row.key}`,
        label: `${row.label} — ${optionLabel(option)}`,
        reason,
        amount,
        estimated: true,
      });
    }
  }

  for (const [key, custom] of Object.entries(customOptions)) {
    if (!custom.label.trim()) continue;
    const row = master ? selectRows(master).find((r) => r.key === key) : undefined;
    components.push({
      key: `price:${key}`,
      label: `${row ? row.label : key} — ${custom.label.trim()}`,
      reason: 'Custom option, priced by sales',
      amount: custom.price,
      custom: true,
    });
  }

  const uplift = components.reduce((sum, c) => sum + c.amount, 0);
  return {
    listPrice,
    components,
    uplift,
    configured: listPrice + uplift,
    hasCustom: components.some((c) => c.custom),
  };
}
