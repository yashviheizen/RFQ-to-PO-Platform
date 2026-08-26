import type {
  DecodificationMaster,
  LineDecodification,
  ProductLimitation,
  SpecOption,
} from '@/types';
import { optionLabel } from '@/lib/itemCoding';
import { masterSelectionFor, selectRows } from '@/lib/masterDatasheet';
import { checkLimitations, type LimitationFinding } from '@/lib/limitationCheck';
import { priceLine, type CustomOption, type LinePrice } from '@/lib/linePricing';

// ---------------------------------------------------------------------------
// One line, read against everything the masters know about it
// ---------------------------------------------------------------------------
// Three masters have things to say about an extracted line, and until now the
// quotation flow heard none of them at the point it mattered:
//
//   Decodification  — what this family is BUILT as when nobody asks otherwise.
//   Product Limits  — what this family must not be asked to do.
//   Item Master     — what the standard build costs.
//
// This is the join. It answers, for one line: here is the standard build; here
// is where this enquiry departs from it and who asked for the departure; here
// are the rules that have something to say about the result; and here is what
// the departure does to the price.
//
// The DEVIATIONS are the point. A configuration screen that lists all forty
// option groups is a configuration screen nobody reads. Listing only the three
// rows where this enquiry is not standard turns the same data into a decision.
// ---------------------------------------------------------------------------

export interface ConfigDeviation {
  /** Acknowledgement key — moves when the selection moves, so an old tick
   *  cannot vouch for a value the user has since changed. */
  key: string;
  rowKey: string;
  /** The option group's own label — 'ELECTRODE MATERIAL'. */
  label: string;
  /** What the family ships as standard. */
  standard: string;
  /** What this line is configured to instead. */
  requested: string;
  /**
   * `enquiry` — the customer asked for it.
   * `user` — a sales engineer changed it here.
   * `custom` — a sales engineer typed an option the master does not offer.
   */
  origin: 'enquiry' | 'user' | 'custom';
}

export const ORIGIN_LABEL: Record<ConfigDeviation['origin'], string> = {
  enquiry: 'Asked for in the enquiry',
  user: 'Changed by sales',
  custom: 'Custom option',
};

export interface PendingConfirmation {
  key: string;
  kind: 'deviation' | 'limitation' | 'pricing';
  title: string;
  detail: string;
}

export interface LineReview {
  /** The suggested build for this family / item type, before anyone touched it. */
  suggestedModelNo: string;
  /** Every option group where this line is not standard. */
  deviations: ConfigDeviation[];
  /** Product Limitations that have something to say about THIS line. */
  findings: LimitationFinding[];
  /** Rules with a bound this line's own values satisfy. */
  passedChecks: number;
  /** Family rules that say nothing about this line, kept readable in full. */
  quiet: ProductLimitation[];
  price: LinePrice;
  /** Everything a human has to accept before this line can be quoted. */
  confirmations: PendingConfirmation[];
  /** Those of them nobody has ticked yet. */
  pending: PendingConfirmation[];
  /** How many that is. */
  outstanding: number;
  /** True while a Not Suitable finding stands. */
  blocked: boolean;
}

export interface LineReviewInput {
  master: DecodificationMaster | null;
  /** The family's standard build — `initLineDecodification` before any edits. */
  suggested: LineDecodification | null;
  /** The line as it is actually configured now. */
  configured: LineDecodification | null;
  /** The line's datasheet, for reading the limitation rules against. */
  fields: Record<string, string>;
  itemGroupId: string;
  itemId: string;
  limitations: ProductLimitation[];
  listPrice: number;
  /** Sales users' own options, by option-group key. */
  customOptions: Record<string, CustomOption>;
  /** Option groups a sales user set directly. */
  optionEdits: Record<string, string>;
  /** Datasheet fields a sales user corrected — some of these move option groups. */
  datasheetEdits: Record<string, string>;
  /** Acknowledgement keys already ticked on this line. */
  acknowledged: Set<string>;
}

const EMPTY_PRICE: LinePrice = {
  listPrice: 0,
  components: [],
  uplift: 0,
  configured: 0,
  hasCustom: false,
};

/** Option groups this line's owner moved by hand, directly or via the datasheet. */
function userTouchedRows(
  master: DecodificationMaster | null,
  optionEdits: Record<string, string>,
  datasheetEdits: Record<string, string>
): Set<string> {
  const keys = new Set(Object.keys(optionEdits).filter((k) => optionEdits[k]));
  if (!master) return keys;
  for (const [fieldKey, value] of Object.entries(datasheetEdits)) {
    if (!value.trim()) continue;
    const hit = masterSelectionFor(master, fieldKey, value);
    if (hit) keys.add(hit.rowKey);
  }
  return keys;
}

export function reviewLine(input: LineReviewInput): LineReview {
  const {
    master,
    suggested,
    configured,
    fields,
    limitations,
    listPrice,
    customOptions,
    acknowledged,
  } = input;

  const touched = userTouchedRows(master, input.optionEdits, input.datasheetEdits);
  const deviations: ConfigDeviation[] = [];

  if (master && suggested && configured) {
    for (const row of selectRows(master)) {
      const custom = customOptions[row.key];
      const standardCode = suggested.values[row.key]?.optionCode;
      const standard = standardCode
        ? optionLabel(
            row.options.find((o: SpecOption) => o.code === standardCode) ?? {
              label: standardCode,
            }
          )
        : '—';

      if (custom?.label.trim()) {
        deviations.push({
          key: `dev:${row.key}:custom:${custom.label.trim()}`,
          rowKey: row.key,
          label: row.label,
          standard,
          requested: custom.label.trim(),
          origin: 'custom',
        });
        continue;
      }

      const code = configured.values[row.key]?.optionCode;
      if (!code || code === standardCode) continue;
      const option = row.options.find((o: SpecOption) => o.code === code);
      deviations.push({
        key: `dev:${row.key}:${code}`,
        rowKey: row.key,
        label: row.label,
        standard,
        requested: option ? optionLabel(option) : code,
        origin: touched.has(row.key) ? 'user' : 'enquiry',
      });
    }
  }

  const check = checkLimitations(
    limitations,
    { itemGroupId: input.itemGroupId, itemId: input.itemId },
    fields
  );

  const price = input.itemId
    ? priceLine(
        master,
        configured?.values ?? {},
        suggested?.values ?? {},
        listPrice,
        customOptions
      )
    : EMPTY_PRICE;

  const confirmations: PendingConfirmation[] = [];

  for (const d of deviations) {
    confirmations.push({
      key: d.key,
      kind: 'deviation',
      title: `${d.label}: ${d.requested}`,
      detail:
        d.origin === 'custom'
          ? `A custom option replaces the standard ${d.standard}.`
          : `Standard for this family is ${d.standard}. ${ORIGIN_LABEL[d.origin]}.`,
    });
  }

  for (const f of check.findings) {
    if (!f.mustConfirm) continue;
    confirmations.push({
      key: f.key,
      kind: 'limitation',
      title: f.limitation.title,
      detail: f.message,
    });
  }

  // Only a price a HUMAN typed needs accepting. An uplift that follows from a
  // deviation is already being accepted with the deviation itself — asking
  // twice for the same decision is how confirmation stops meaning anything.
  for (const c of price.components) {
    if (!c.custom) continue;
    confirmations.push({
      key: `${c.key}:${c.amount}`,
      kind: 'pricing',
      title: c.label,
      detail: `Manual price of ₹${new Intl.NumberFormat('en-IN').format(Math.round(c.amount))} entered by sales.`,
    });
  }

  const pending = confirmations.filter((c) => !acknowledged.has(c.key));

  return {
    suggestedModelNo: suggested?.composedModelNo ?? '',
    deviations,
    findings: check.findings,
    passedChecks: check.passed,
    quiet: check.quiet,
    price,
    confirmations,
    pending,
    outstanding: pending.length,
    blocked: check.blocking > 0,
  };
}
