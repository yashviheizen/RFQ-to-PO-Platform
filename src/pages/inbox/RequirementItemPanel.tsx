import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Droplets,
  IndianRupee,
  Info,
  Package,
  Pencil,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type { InboxEmail, ProductLimitation, SpecOption } from '@/types';
import type { RequirementItem } from '@/lib/requirementExtraction';
import { MATCH_QUALITY_LABEL, type MatchQuality } from '@/lib/itemMatch';
import { codedRows } from '@/lib/masterDatasheet';
import { optionLabel } from '@/lib/itemCoding';
import { formatPriceAdjust } from '@/lib/pricing';
import { processContactParts, suitabilityFlags, TRAIT_LABEL } from '@/lib/decoder';
import { LIMITATION_RANK } from '@/lib/limitations';
import { FINDING_LABEL, type FindingLevel } from '@/lib/limitationCheck';
import { ORIGIN_LABEL } from '@/lib/lineReview';
import type { CustomOption } from '@/lib/linePricing';
import { ModelNo } from '@/components/ui/ModelNo';
import { SectionCard, StatusBadge } from '@/components/ui';
import { classNames, formatINR } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { useMasterCatalog } from '@/lib/useMasterCatalog';
import type { BadgeTone } from '@/lib/labels';

/**
 * Item Master — the half of an enquiry line the catalogue answers.
 *
 * The extraction reads what the CUSTOMER asked for. This reads what WE would
 * supply against it: which released item code the wording resolves to, what the
 * decodification number of that build is, and every option group behind it.
 * Until these two halves are joined a line has no price, no model number and
 * nothing an ERP can receive — it is only a sentence from an email.
 *
 * The three masters all get a say here, in the order a sales engineer needs
 * them:
 *
 *   Decodification — the suggested build for this family, and every point where
 *   this line departs from it. Only the departures are listed. A screen showing
 *   forty option groups all reading "standard" is a screen nobody checks.
 *
 *   Product Limitations — the rules that bear on THIS line's datasheet, graded
 *   Recommendation / Warning / Not Suitable, with the rest of the family's guide
 *   still one click away.
 *
 *   Item Master — what the configuration costs, itemised, so a price that has
 *   moved off the catalogue figure says why it moved.
 *
 * Everything here is a statement a human can overrule, because the ones that
 * matter commercially always are: the item code (the wording may name a product
 * we do not make in that variant) and any single option group (a customer who
 * asks for SS 316L gets SS 316L, and the number has to say so) — including with
 * an option we do not list at all, at a price they set themselves.
 *
 * And every departure has to be ACCEPTED before the line counts as quotable.
 * Not because the reading is doubtful, but because a deviation, a tripped
 * limitation and a hand-typed price are all commitments the company makes to a
 * customer, and a person should make them knowingly.
 */

const QUALITY_TONE: Record<MatchQuality, BadgeTone> = {
  exact: 'green',
  strong: 'green',
  partial: 'amber',
  family_only: 'amber',
  none: 'red',
};

/** How a finding reads on the card — the three words a reviewer acts on. */
const FINDING_META: Record<FindingLevel, { tone: string; icon: JSX.Element }> = {
  not_suitable: {
    tone: 'border-rose-200 bg-rose-50 text-rose-700',
    icon: <XCircle className="mt-px h-3.5 w-3.5 flex-none" />,
  },
  warning: {
    tone: 'border-amber-200 bg-amber-50 text-amber-800',
    icon: <AlertTriangle className="mt-px h-3.5 w-3.5 flex-none" />,
  },
  recommendation: {
    tone: 'border-sky-200 bg-sky-50 text-sky-800',
    icon: <Info className="mt-px h-3.5 w-3.5 flex-none" />,
  },
};

/** The guide's own five kinds, for the rules that had nothing to say here. */
const KIND_META: Record<
  ProductLimitation['kind'],
  { tone: string; icon: JSX.Element; label: string }
> = {
  restriction: {
    tone: 'border-rose-200 bg-rose-50 text-rose-700',
    icon: <Ban className="mt-px h-3.5 w-3.5 flex-none" />,
    label: 'Restriction',
  },
  limitation: {
    tone: 'border-amber-200 bg-amber-50 text-amber-800',
    icon: <AlertTriangle className="mt-px h-3.5 w-3.5 flex-none" />,
    label: 'Limitation',
  },
  recommendation: {
    tone: 'border-sky-200 bg-sky-50 text-sky-800',
    icon: <Info className="mt-px h-3.5 w-3.5 flex-none" />,
    label: 'Recommendation',
  },
  not_suitable: {
    tone: 'border-rose-200 bg-rose-50 text-rose-700',
    icon: <XCircle className="mt-px h-3.5 w-3.5 flex-none" />,
    label: 'Not suitable for',
  },
  installation: {
    tone: 'border-surface-200 bg-surface-50 text-surface-700',
    icon: <Wrench className="mt-px h-3.5 w-3.5 flex-none" />,
    label: 'Installation',
  },
};

/** Sentinel select value that opens the custom-option editor. */
const CUSTOM = '__custom__';

export function RequirementItemPanel({
  email,
  item,
}: {
  email: InboxEmail;
  item: RequirementItem;
}) {
  const { updateEmail, addToast } = useApp();
  const catalog = useMasterCatalog();
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [showAllOptions, setShowAllOptions] = useState(false);
  const [showAllRules, setShowAllRules] = useState(false);
  const [showPricing, setShowPricing] = useState(false);

  const { match, decodification, review } = item;
  const master = match.master;
  const price = review.price;

  const chosen = useMemo(
    () =>
      Object.entries(decodification?.values ?? {}).flatMap(([rowKey, v]) =>
        v.optionCode ? [{ rowKey, optionCode: v.optionCode }] : []
      ),
    [decodification]
  );

  const rows = useMemo(() => (master ? codedRows(master) : []), [master]);
  const flags = useMemo(() => (master ? suitabilityFlags(master, chosen) : []), [master, chosen]);
  const contactParts = useMemo(
    () => (master ? processContactParts(master, chosen) : []),
    [master, chosen]
  );

  // The family's rules that had nothing to say about this line's datasheet.
  // They are still the guide, so they stay readable — just not in the way of
  // the ones that did.
  const quiet = useMemo(
    () => [...review.quiet].sort((a, b) => LIMITATION_RANK[a.kind] - LIMITATION_RANK[b.kind]),
    [review.quiet]
  );

  const optionEdits = email.requirementOptions?.[item.id] ?? {};
  const customOptions = (email.requirementCustomOptions?.[item.id] ?? {}) as Record<
    string,
    CustomOption
  >;
  const acknowledged = useMemo(
    () => new Set(email.requirementAcknowledged?.[item.id] ?? []),
    [email.requirementAcknowledged, item.id]
  );

  const setItemMatch = (itemId: string) => {
    updateEmail(email.id, {
      requirementItemMatch: { ...(email.requirementItemMatch ?? {}), [item.id]: itemId },
      // The previous code's option groups do not exist on the new family, so
      // carrying them over would silently drop segments from the number. Nor do
      // its deviations, warnings and prices — every acceptance was about a
      // product this line is no longer being quoted as.
      requirementOptions: { ...(email.requirementOptions ?? {}), [item.id]: {} },
      requirementCustomOptions: { ...(email.requirementCustomOptions ?? {}), [item.id]: {} },
      requirementAcknowledged: { ...(email.requirementAcknowledged ?? {}), [item.id]: [] },
    });
    const picked = catalog.codes.find((c) => c.id === itemId);
    addToast({
      type: 'success',
      title: `Line ${item.lineNo} mapped`,
      message: picked ? `${picked.code} · ${picked.name}` : 'Item match updated.',
    });
    setPicking(false);
    setSearch('');
  };

  const setOption = (rowKey: string, optionCode: string) => {
    const next = { ...optionEdits };
    if (optionCode) next[rowKey] = optionCode;
    else delete next[rowKey];
    updateEmail(email.id, {
      requirementOptions: { ...(email.requirementOptions ?? {}), [item.id]: next },
    });
  };

  const setCustomOption = (rowKey: string, custom: CustomOption | null) => {
    const next = { ...customOptions };
    if (custom) next[rowKey] = custom;
    else delete next[rowKey];
    updateEmail(email.id, {
      requirementCustomOptions: { ...(email.requirementCustomOptions ?? {}), [item.id]: next },
    });
  };

  const toggleAck = (key: string) => {
    const next = new Set(acknowledged);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    updateEmail(email.id, {
      requirementAcknowledged: {
        ...(email.requirementAcknowledged ?? {}),
        [item.id]: [...next],
      },
    });
  };

  const acceptAll = () => {
    updateEmail(email.id, {
      requirementAcknowledged: {
        ...(email.requirementAcknowledged ?? {}),
        [item.id]: review.confirmations.map((c) => c.key),
      },
    });
    addToast({
      type: 'success',
      title: `Line ${item.lineNo} accepted`,
      message: `${review.confirmations.length} ${
        review.confirmations.length === 1 ? 'item' : 'items'
      } confirmed for quotation.`,
    });
  };

  const resetOptions = () => {
    const options = { ...(email.requirementOptions ?? {}) };
    const customs = { ...(email.requirementCustomOptions ?? {}) };
    delete options[item.id];
    delete customs[item.id];
    updateEmail(email.id, {
      requirementOptions: options,
      requirementCustomOptions: customs,
    });
    addToast({
      type: 'info',
      title: 'Configuration reset',
      message: `Line ${item.lineNo} is back to the ${match.group?.name ?? 'catalogue'} standard build.`,
    });
  };

  const changedCount = Object.keys(optionEdits).length + Object.keys(customOptions).length;
  // What the master's own authored adjustments add to the list price. Zero
  // where the master carries none, and the label-estimated `configuredPrice`
  // is then the only thing that can speak to what the build costs.
  const uplift = item.pricing ? item.pricing.suggested - item.pricing.base : 0;
  const configuredPrice = uplift !== 0 ? item.pricing!.suggested : item.configuredPrice;

  return (
    <SectionCard
      title="Item Master"
      description="Which catalogue item this line is quoted as, and the build behind its decodification number."
    >
      {/* --- The match ------------------------------------------------------ */}
      <div
        className={classNames(
          'rounded-xl border px-3 py-2.5',
          item.itemId ? 'border-surface-200 bg-white' : 'border-amber-300 bg-amber-50/70'
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5">
              {item.code ? (
                <span className="rounded-md bg-surface-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white">
                  {item.code}
                </span>
              ) : (
                <span className="rounded-md bg-amber-200 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                  No item code
                </span>
              )}
              <span className="truncate text-[13px] font-semibold text-surface-900">
                {item.itemId ? item.name : item.sourceName}
              </span>
              {configuredPrice !== null && (
                <span className="text-[12px] font-semibold tabular-nums text-surface-600">
                  {formatINR(configuredPrice)}
                </span>
              )}
              {/* The list price is what the code is released at; the line is
                  quoted at what it was configured to. Showing the uplift beside
                  the figure is what stops it reading as a price that changed
                  for no stated reason. */}
              {uplift !== 0 && item.pricing && (
                <span
                  title={`List ${formatINR(item.pricing.base)} + ${formatINR(uplift)} of options`}
                  className="rounded bg-emerald-50 px-1 py-px text-[10px] font-semibold text-emerald-700"
                >
                  incl. {formatINR(uplift)} options
                </span>
              )}
            </p>
            <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-4 text-surface-500">
              {item.matchedByUser ? (
                <Check className="mt-px h-3 w-3 flex-none text-emerald-600" />
              ) : (
                <Sparkles className="mt-px h-3 w-3 flex-none text-brand-500" />
              )}
              <span>{match.reason}</span>
            </p>
          </div>
          <div className="flex flex-none items-center gap-1.5">
            <StatusBadge
              tone={item.matchedByUser ? 'green' : QUALITY_TONE[match.quality]}
              label={item.matchedByUser ? 'Set by hand' : MATCH_QUALITY_LABEL[match.quality]}
            />
            <button
              type="button"
              onClick={() => setPicking((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg border border-surface-200 bg-white px-2 py-1 text-[11px] font-semibold text-brand-700 transition-colors hover:border-brand-200 hover:bg-brand-50"
            >
              <Package className="h-3 w-3" />
              {item.itemId ? 'Change item' : 'Pick item'}
              <ChevronDown
                className={classNames('h-3 w-3 transition-transform', picking && 'rotate-180')}
              />
            </button>
          </div>
        </div>

        {item.modelNo && (
          <div className="mt-2 border-t border-surface-100 pt-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-surface-400">
              Decodification No.
            </p>
            <ModelNo value={item.modelNo} className="mt-0.5 text-[11px]" />
          </div>
        )}

        {picking && (
          <ItemPicker
            suggestions={match.suggestions}
            totalCandidates={match.totalCandidates}
            catalog={catalog}
            search={search}
            onSearch={setSearch}
            currentId={item.itemId}
            onPick={setItemMatch}
          />
        )}
      </div>

      {/* --- Outstanding acceptances ---------------------------------------- */}
      {review.outstanding > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2">
          <p className="flex items-start gap-1.5 text-[11px] leading-4 text-amber-900">
            <AlertTriangle className="mt-px h-3.5 w-3.5 flex-none" />
            <span>
              <span className="font-semibold">
                {review.outstanding} {review.outstanding === 1 ? 'item needs' : 'items need'}{' '}
                confirming
              </span>{' '}
              before this line can be quoted — deviations, limitation warnings and any price
              entered by hand.
            </span>
          </p>
          <button
            type="button"
            onClick={acceptAll}
            className="inline-flex flex-none items-center gap-1 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-100"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Confirm all
          </button>
        </div>
      )}

      {/* --- The suggested build, and where this line leaves it -------------- */}
      {master && decodification && (
        <div className="mt-2.5 rounded-xl border border-surface-200 bg-surface-50/60 px-3 py-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-surface-400">
              Suggested configuration
            </p>
            <p className="text-[10px] text-surface-500">
              {match.group?.name ?? 'Family'} standard build
              {match.item?.variantValue ? ` · ${match.item.variantValue}` : ''}
            </p>
          </div>
          {review.suggestedModelNo && (
            <ModelNo value={review.suggestedModelNo} className="mt-1 text-[11px]" />
          )}

          {review.deviations.length === 0 ? (
            <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-4 text-emerald-700">
              <Check className="mt-px h-3.5 w-3.5 flex-none" />
              This line is quoted exactly as standard — nothing deviates from the suggested build.
            </p>
          ) : (
            <div className="mt-2 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-surface-400">
                {review.deviations.length}{' '}
                {review.deviations.length === 1 ? 'deviation' : 'deviations'} from standard
              </p>
              {review.deviations.map((d) => (
                <div
                  key={d.key}
                  className="flex items-start justify-between gap-2 rounded-lg border border-brand-200 bg-white px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-semibold text-surface-800" title={d.label}>
                      {d.label}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] leading-4">
                      <span className="text-surface-400 line-through">{d.standard}</span>
                      <ArrowRight className="h-3 w-3 flex-none text-surface-400" />
                      <span className="font-semibold text-brand-700">{d.requested}</span>
                    </p>
                    <p className="mt-0.5 text-[10px] text-surface-400">{ORIGIN_LABEL[d.origin]}</p>
                  </div>
                  <AckButton on={acknowledged.has(d.key)} onClick={() => toggleAck(d.key)} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* --- What the masters say about this service ------------------------ */}
      {(review.findings.length > 0 ||
        review.passedChecks > 0 ||
        flags.length > 0 ||
        quiet.length > 0) && (
        <div className="mt-2.5 space-y-1.5">
          {review.findings.map((f) => {
            const meta = FINDING_META[f.level];
            return (
              <div
                key={f.key}
                className={classNames(
                  'flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] leading-4',
                  meta.tone
                )}
              >
                {meta.icon}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {FINDING_LABEL[f.level]}: {f.limitation.title}
                  </p>
                  <p className="mt-0.5 opacity-90">{f.message}</p>
                  {f.limitation.suggestedAlternative && (
                    <p className="mt-0.5 opacity-90">
                      Alternative: {f.limitation.suggestedAlternative}
                    </p>
                  )}
                </div>
                {f.mustConfirm && (
                  <AckButton
                    on={acknowledged.has(f.key)}
                    onClick={() => toggleAck(f.key)}
                    label="Accept"
                  />
                )}
              </div>
            );
          })}

          {review.passedChecks > 0 && (
            <p className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] leading-4 text-emerald-700">
              <ShieldCheck className="mt-px h-3.5 w-3.5 flex-none" />
              <span>
                {review.passedChecks} product{' '}
                {review.passedChecks === 1 ? 'limitation' : 'limitations'} checked against this
                line&apos;s datasheet and cleared.
              </span>
            </p>
          )}

          {flags.map((f, i) => (
            <p
              key={`${f.rowLabel}-${i}`}
              className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-4 text-amber-800"
            >
              <Droplets className="mt-px h-3.5 w-3.5 flex-none" />
              <span>
                <span className="font-semibold">{TRAIT_LABEL[f.trait]}</span> — {f.message}
              </span>
            </p>
          ))}

          {quiet.length > 0 && (
            <>
              {showAllRules &&
                quiet.map((l) => {
                  const meta = KIND_META[l.kind];
                  return (
                    <p
                      key={l.id}
                      className={classNames(
                        'flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] leading-4',
                        meta.tone
                      )}
                    >
                      {meta.icon}
                      <span>
                        <span className="font-semibold">
                          {meta.label}: {l.title}
                        </span>
                        {l.detail !== l.title && <> — {l.detail}</>}
                        {l.suggestedAlternative && (
                          <span className="block opacity-90">
                            Alternative: {l.suggestedAlternative}
                          </span>
                        )}
                      </span>
                    </p>
                  );
                })}
              <button
                type="button"
                onClick={() => setShowAllRules((v) => !v)}
                className="text-[11px] font-medium text-brand-700 hover:underline"
              >
                {showAllRules
                  ? 'Show fewer rules'
                  : `Show ${quiet.length} more ${
                      quiet.length === 1 ? 'rule' : 'rules'
                    } for this family`}
              </button>
            </>
          )}
        </div>
      )}

      {/* --- The build ------------------------------------------------------ */}
      {master && decodification ? (
        <div className="mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-surface-400">
              Decodification breakdown
              <span className="ml-1.5 font-normal normal-case tracking-normal text-surface-400">
                {rows.length} coded {rows.length === 1 ? 'position' : 'positions'}
                {contactParts.length > 0 && ` · ${contactParts.length} in contact`}
              </span>
            </p>
            <div className="flex items-center gap-1.5">
              {item.pricing && item.pricing.adjustments.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPricing((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <IndianRupee className="h-3 w-3" />
                  {formatINR(uplift)} from {item.pricing.adjustments.length}{' '}
                  {item.pricing.adjustments.length === 1 ? 'option' : 'options'}
                  <ChevronDown
                    className={classNames('h-3 w-3 transition-transform', showPricing && 'rotate-180')}
                  />
                </button>
              )}
              {changedCount > 0 && (
                <button
                  type="button"
                  onClick={resetOptions}
                  className="inline-flex items-center gap-1 rounded-lg border border-surface-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-surface-600 hover:bg-surface-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset {changedCount} option {changedCount === 1 ? 'change' : 'changes'}
                </button>
              )}
            </div>
          </div>

          {/* Itemised, because "the price went up" is not a thing anyone can
              check. Every rupee here names the option that put it there. */}
          {showPricing && item.pricing && (
            <div className="mt-1.5 overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/50">
              <div className="flex items-center justify-between px-2.5 py-1 text-[11px] text-emerald-900">
                <span>List price · {item.code}</span>
                <span className="font-mono tabular-nums">{formatINR(item.pricing.base)}</span>
              </div>
              {item.pricing.adjustments.map((a) => (
                <div
                  key={`${a.key}-${a.detail}`}
                  className="flex items-center justify-between gap-2 border-t border-emerald-100 px-2.5 py-1 text-[11px] text-emerald-900"
                >
                  <span className="min-w-0 truncate" title={a.note ?? `${a.label} — ${a.detail}`}>
                    {a.label} — <span className="font-medium">{a.detail}</span>
                    <span className="ml-1 font-mono text-emerald-700">{formatPriceAdjust(a)}</span>
                  </span>
                  <span className="flex-none font-mono tabular-nums">{formatINR(a.amount)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-emerald-200 bg-emerald-100/60 px-2.5 py-1 text-[11px] font-semibold text-emerald-900">
                <span>Configured unit price</span>
                <span className="font-mono tabular-nums">{formatINR(item.pricing.suggested)}</span>
              </div>
            </div>
          )}

          <div className="mt-1.5 overflow-hidden rounded-xl border border-surface-200">
            {(showAllOptions ? rows : rows.slice(0, 8)).map((row, i) => (
              <OptionRow
                key={row.key}
                position={row.codePosition ?? i + 1}
                label={row.label}
                options={row.options}
                processContactPart={row.processContact === 'process_contact'}
                ambiguous={row.options.filter((o) => o.isDefault).length > 1}
                value={decodification.values[row.key]?.optionCode ?? ''}
                custom={customOptions[row.key]}
                changed={
                  (decodification.values[row.key]?.optionCode ?? '') !==
                  (item.suggested?.values[row.key]?.optionCode ?? '')
                }
                pinned={match.group?.variantAxis.masterKey === row.key}
                onChange={(code) => setOption(row.key, code)}
                onCustom={(custom) => setCustomOption(row.key, custom)}
              />
            ))}
            {rows.length > 8 && (
              <button
                type="button"
                onClick={() => setShowAllOptions((v) => !v)}
                className="w-full border-t border-surface-100 bg-surface-50/60 py-1.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-50"
              >
                {showAllOptions ? 'Show fewer' : `Show all ${rows.length} positions`}
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-2.5 rounded-lg border border-surface-200 bg-surface-50 px-2.5 py-2 text-[11px] leading-4 text-surface-500">
          {match.group
            ? `${match.group.name} has no decodification master authored yet, so this line carries no model number.`
            : 'Map this line to an item code to configure it and give it a decodification number.'}
        </p>
      )}

      {/* --- What the configuration costs ----------------------------------- */}
      {item.itemId && (
        <div className="mt-3 overflow-hidden rounded-xl border border-surface-200">
          <div className="flex items-baseline justify-between gap-2 border-b border-surface-100 bg-surface-50/60 px-2.5 py-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-surface-400">
              Configured unit price
            </p>
            <p className="text-[13px] font-semibold tabular-nums text-surface-900">
              {formatINR(price.configured)}
            </p>
          </div>
          <PriceRow label="Catalogue list price" reason={item.code} amount={price.listPrice} />
          {price.components.map((c) => (
            <PriceRow
              key={c.key}
              label={c.label}
              reason={c.reason}
              amount={c.amount}
              signed
              estimated={c.estimated}
              action={
                c.custom ? (
                  <AckButton
                    on={acknowledged.has(`${c.key}:${c.amount}`)}
                    onClick={() => toggleAck(`${c.key}:${c.amount}`)}
                    label="Accept"
                  />
                ) : undefined
              }
            />
          ))}
          {price.components.length === 0 && (
            <p className="px-2.5 py-1.5 text-[11px] leading-4 text-surface-400">
              Nothing on this line moves it off the catalogue price.
            </p>
          )}
        </div>
      )}
    </SectionCard>
  );
}

/** One line of the price build-up. */
function PriceRow({
  label,
  reason,
  amount,
  signed,
  estimated,
  action,
}: {
  label: string;
  reason?: string;
  amount: number;
  signed?: boolean;
  /** Derived from the option rather than priced in the master — say so. */
  estimated?: boolean;
  action?: JSX.Element;
}) {
  return (
    <div className="flex items-start justify-between gap-2 border-b border-surface-100 px-2.5 py-1.5 last:border-b-0 odd:bg-surface-50/40">
      <div className="min-w-0">
        <p className="truncate text-[11px] font-medium text-surface-700" title={label}>
          {label}
        </p>
        {reason && (
          <p className="mt-0.5 truncate text-[10px] text-surface-400">
            {reason}
            {estimated && ' · estimated'}
          </p>
        )}
      </div>
      <div className="flex flex-none items-center gap-2">
        {action}
        <span className="text-[11px] font-semibold tabular-nums text-surface-700">
          {signed && amount >= 0 ? '+' : ''}
          {formatINR(amount)}
        </span>
      </div>
    </div>
  );
}

/** The tick that turns a departure into a decision somebody made. */
function AckButton({
  on,
  onClick,
  label = 'Confirm',
}: {
  on: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={classNames(
        'inline-flex flex-none items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors',
        on
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
          : 'border-surface-300 bg-white text-surface-600 hover:border-brand-300 hover:text-brand-700'
      )}
      aria-pressed={on}
    >
      {on ? <CheckCircle2 className="h-3 w-3" /> : <Circle className="h-3 w-3" />}
      {on ? 'Confirmed' : label}
    </button>
  );
}

/** One coded option group — the position, what it answers, and what was picked. */
function OptionRow({
  position,
  label,
  options,
  value,
  custom,
  processContactPart,
  ambiguous,
  changed,
  pinned,
  onChange,
  onCustom,
}: {
  position: number;
  label: string;
  options: SpecOption[];
  value: string;
  /** A sales user's own option on this group, priced by hand. */
  custom?: CustomOption;
  processContactPart: boolean;
  /** The family marks more than one option as standard — a real decision. */
  ambiguous: boolean;
  changed: boolean;
  pinned: boolean;
  onChange: (code: string) => void;
  onCustom: (custom: CustomOption | null) => void;
}) {
  // Only a departure from the item code's own build is charged, which is
  // exactly what `changed` already means here.
  const adjust = changed ? options.find((o) => o.code === value)?.priceAdjust : undefined;
  return (
    <div className="border-b border-surface-100 px-2 py-1 last:border-b-0 odd:bg-surface-50/40">
      <div className="grid grid-cols-[28px_minmax(0,1fr)_minmax(0,150px)_44px_54px] items-center gap-2">
        <span className="text-center text-[10px] font-semibold tabular-nums text-surface-400">
          {position}
        </span>
        <span className="flex min-w-0 items-center gap-1 text-[11px] leading-4 text-surface-600">
          <span className="truncate" title={label}>
            {label}
          </span>
          {processContactPart && (
            <span
              title="In contact with the process medium — its material has to survive the service"
              className="flex-none rounded bg-sky-100 px-1 text-[9px] font-semibold uppercase text-sky-700"
            >
              contact
            </span>
          )}
          {/* The datasheet marks two options as standard here, so the one shown
              was taken in list order, not decided. Saying so is the difference
              between a default and a coin-flip nobody was told about. */}
          {ambiguous && (
            <span
              title="This family marks more than one option as standard — confirm which applies before quoting"
              className="flex-none rounded bg-amber-100 px-1 text-[9px] font-semibold uppercase text-amber-700"
            >
              pick
            </span>
          )}
        </span>
        {/* The variant axis is what the item code IS. Changing it here would mean
            quoting a different code under this one's name, so it is shown, not
            offered — the item picker above is the way to move it. */}
        {pinned ? (
          <span className="truncate rounded-lg bg-surface-100 px-2 py-1 text-[11px] font-medium text-surface-700">
            {(() => {
              const opt = options.find((o) => o.code === value);
              return opt ? optionLabel(opt) : '—';
            })()}
          </span>
        ) : custom ? (
          <span className="flex items-center gap-1 truncate rounded-lg border border-violet-300 bg-violet-50 px-2 py-1 text-[11px] font-medium text-violet-800">
            <Pencil className="h-3 w-3 flex-none" />
            <span className="truncate">Custom</span>
          </span>
        ) : (
          <select
            value={value}
            onChange={(e) =>
              e.target.value === CUSTOM ? onCustom({ label: '', price: 0 }) : onChange(e.target.value)
            }
            aria-label={label}
            className={classNames(
              'input h-7 px-1.5 text-[11px]',
              changed && 'border-brand-400 bg-brand-50/60'
            )}
          >
            <option value="">Not selected</option>
            {options.map((o) => (
              <option key={o.code} value={o.code}>
                {optionLabel(o)}
              </option>
            ))}
            {/* The catalogue is not the limit of what we can supply — it is the
                limit of what we have priced. A special goes on the quotation
                with the number the engineer stands behind. */}
            <option value={CUSTOM}>Custom option…</option>
          </select>
        )}
        <span
          className={classNames(
            'text-center font-mono text-[10px]',
            custom ? 'text-violet-600' : value ? 'text-surface-500' : 'text-surface-300'
          )}
        >
          {custom ? 'SPL' : value || '—'}
        </span>
        {/* What this departure costs, beside the choice that causes it — a price
            visible only in the total is one nobody weighs while choosing. */}
        <span
          title={
            adjust
              ? adjust.note ?? 'Added to the unit price for taking this over the standard option'
              : undefined
          }
          className="text-right font-mono text-[10px] font-semibold text-emerald-700"
        >
          {adjust ? formatPriceAdjust(adjust) : ''}
        </span>
      </div>

      {custom && (
        <div className="mt-1 flex items-center gap-1.5 pl-[36px]">
          <input
            value={custom.label}
            onChange={(e) => onCustom({ ...custom, label: e.target.value })}
            placeholder="Describe the option supplied…"
            aria-label={`${label} — custom option`}
            className="input h-7 flex-1 px-1.5 text-[11px]"
          />
          <input
            value={custom.price === 0 ? '' : String(custom.price)}
            onChange={(e) => onCustom({ ...custom, price: Number(e.target.value) || 0 })}
            inputMode="numeric"
            placeholder="Price ₹"
            aria-label={`${label} — custom price`}
            className="input h-7 w-24 px-1.5 text-right text-[11px] tabular-nums"
          />
          <button
            type="button"
            onClick={() => onCustom(null)}
            title="Remove the custom option and go back to the catalogue list"
            className="flex-none rounded-lg border border-surface-200 bg-white p-1 text-surface-500 hover:border-rose-200 hover:text-rose-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The candidates the wording produced, then the whole catalogue by search. The
 * suggestions come first because they are the answer nine times in ten; the
 * search is there for the tenth, where the enquiry named something the family
 * list never reaches.
 */
function ItemPicker({
  suggestions,
  totalCandidates,
  catalog,
  search,
  onSearch,
  currentId,
  onPick,
}: {
  suggestions: RequirementItem['match']['suggestions'];
  /** Candidates before the display cap — so the trim can be admitted. */
  totalCandidates: number;
  catalog: ReturnType<typeof useMasterCatalog>;
  search: string;
  onSearch: (v: string) => void;
  currentId: string;
  onPick: (id: string) => void;
}) {
  const q = search.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q) return [];
    return catalog.codes
      .filter((c) => `${c.code} ${c.name}`.toLowerCase().includes(q))
      .slice(0, 12);
  }, [catalog.codes, q]);

  const hidden = Math.max(0, totalCandidates - suggestions.length);

  return (
    <div className="mt-2.5 rounded-xl border border-surface-200 bg-surface-50/70 p-2">
      {!q && suggestions.length > 0 && (
        <>
          <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-surface-400">
            Nearest to the enquiry wording
          </p>
          <div className="space-y-1">
            {suggestions.map((s) => (
              <button
                key={s.item.id}
                type="button"
                onClick={() => onPick(s.item.id)}
                className="flex w-full items-center gap-2 rounded-lg border border-surface-200 bg-white px-2 py-1.5 text-left transition-colors hover:border-brand-300 hover:bg-brand-50"
              >
                <span className="flex-none rounded bg-surface-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-surface-700">
                  {s.item.code}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium text-surface-800">
                    {s.item.name}
                  </span>
                  <span className="block truncate text-[10px] text-surface-500">{s.reason}</span>
                </span>
                {/* What separates this row from the one above it. A score would
                    read the same on every row of a same-family list and say
                    nothing; "above the DN65 asked" is the reason to pick it. */}
                {s.delta && (
                  <span className="flex-none text-[10px] text-surface-400">{s.delta}</span>
                )}
                {s.item.id === currentId && <Check className="h-3.5 w-3.5 flex-none text-emerald-600" />}
              </button>
            ))}
          </div>
          {hidden > 0 && (
            <p className="px-1 pt-1 text-[10px] text-surface-400">
              {hidden} further {hidden === 1 ? 'code' : 'codes'} not shown — search below.
            </p>
          )}
        </>
      )}

      <div className="relative mt-1.5">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-surface-400" />
        <input
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Search the whole item master by code or name…"
          className="input h-8 pl-7 text-[12px]"
          aria-label="Search the item master"
        />
      </div>

      {q && (
        <div className="mt-1.5 space-y-1">
          {results.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onPick(c.id)}
              className="flex w-full items-center gap-2 rounded-lg border border-surface-200 bg-white px-2 py-1.5 text-left transition-colors hover:border-brand-300 hover:bg-brand-50"
            >
              <span className="flex-none rounded bg-surface-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-surface-700">
                {c.code}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-surface-800">
                {c.name}
              </span>
              <span className="flex-none text-[10px] tabular-nums text-surface-500">
                {formatINR(c.unitPrice)}
              </span>
            </button>
          ))}
          {results.length === 0 && (
            <p className="px-1 py-2 text-center text-[11px] text-surface-400">
              No released item code matches “{search}”.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
