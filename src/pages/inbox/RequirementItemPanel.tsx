import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronDown,
  Droplets,
  Info,
  Package,
  RotateCcw,
  Search,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { InboxEmail, ProductLimitation, SpecOption } from '@/types';
import type { RequirementItem } from '@/lib/requirementExtraction';
import { MATCH_QUALITY_LABEL, type MatchQuality } from '@/lib/itemMatch';
import { codedRows } from '@/lib/masterDatasheet';
import { initLineDecodification } from '@/lib/decodification';
import { optionLabel } from '@/lib/itemCoding';
import { suitabilityFlags, TRAIT_LABEL, wettedParts } from '@/lib/decoder';
import { LIMITATION_RANK } from '@/lib/limitations';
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
 * Everything here is a statement a human can overrule, because the ones that
 * matter commercially always are: the item code (the wording may name a product
 * we do not make in that variant) and any single option group (a customer who
 * asks for SS 316L gets SS 316L, and the number has to say so).
 */

const QUALITY_TONE: Record<MatchQuality, BadgeTone> = {
  exact: 'green',
  strong: 'green',
  partial: 'amber',
  family_only: 'amber',
  none: 'red',
};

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

// The guide gives a family up to two dozen rules. Most are read once at
// design-in; what a reviewer needs on the line is whatever could stop the
// quote, so lead with those and fold the rest away.
const COLLAPSED_LIMIT = 3;

export function RequirementItemPanel({
  email,
  item,
}: {
  email: InboxEmail;
  item: RequirementItem;
}) {
  const { updateEmail, addToast, productLimitations } = useApp();
  const catalog = useMasterCatalog();
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [showAllOptions, setShowAllOptions] = useState(false);
  const [showAllRules, setShowAllRules] = useState(false);

  const { match, decodification } = item;
  const master = match.master;

  const chosen = useMemo(
    () =>
      Object.entries(decodification?.values ?? {}).flatMap(([rowKey, v]) =>
        v.optionCode ? [{ rowKey, optionCode: v.optionCode }] : []
      ),
    [decodification]
  );

  const rows = useMemo(() => (master ? codedRows(master) : []), [master]);

  // The build the item code ships as. A row is worth marking when it differs
  // from this, whichever surface moved it — an option set here and a material
  // corrected in the datasheet below are the same departure from standard, and
  // showing only one of them would misread the number.
  const standard = useMemo(
    () =>
      match.item && match.group && master
        ? initLineDecodification(match.group, master, match.item).values
        : {},
    [match.item, match.group, master]
  );
  const flags = useMemo(() => (master ? suitabilityFlags(master, chosen) : []), [master, chosen]);
  const wetted = useMemo(() => (master ? wettedParts(master, chosen) : []), [master, chosen]);

  // A limitation on the family applies to every code in it; one on a code
  // applies only to the code that was actually matched.
  const limitations = useMemo(
    () =>
      productLimitations
        .filter(
          (l) =>
            l.active &&
            (l.itemGroupId === item.itemGroupId || l.itemCodeId === item.itemId)
        )
        .sort((a, b) => LIMITATION_RANK[a.kind] - LIMITATION_RANK[b.kind]),
    [productLimitations, item.itemGroupId, item.itemId]
  );

  const optionEdits = email.requirementOptions?.[item.id] ?? {};

  const setItemMatch = (itemId: string) => {
    updateEmail(email.id, {
      requirementItemMatch: { ...(email.requirementItemMatch ?? {}), [item.id]: itemId },
      // The previous code's option groups do not exist on the new family, so
      // carrying them over would silently drop segments from the number.
      requirementOptions: { ...(email.requirementOptions ?? {}), [item.id]: {} },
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

  const resetOptions = () => {
    const all = { ...(email.requirementOptions ?? {}) };
    delete all[item.id];
    updateEmail(email.id, { requirementOptions: all });
    addToast({
      type: 'info',
      title: 'Configuration reset',
      message: `Line ${item.lineNo} is back to the ${match.group?.name ?? 'catalogue'} standard build.`,
    });
  };

  const changedCount = Object.keys(optionEdits).length;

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
              {item.unitPrice !== null && (
                <span className="text-[12px] font-semibold tabular-nums text-surface-600">
                  {formatINR(item.unitPrice)}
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

      {/* --- What the choice means for this service ------------------------- */}
      {(flags.length > 0 || limitations.length > 0) && (
        <div className="mt-2.5 space-y-1.5">
          {(showAllRules ? limitations : limitations.slice(0, COLLAPSED_LIMIT)).map((l) => {
            const meta = KIND_META[l.kind];
            return (
              <p
                key={l.id}
                className={classNames('flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] leading-4', meta.tone)}
              >
                {meta.icon}
                <span>
                  <span className="font-semibold">{meta.label}: {l.title}</span>
                  {l.detail !== l.title && <> — {l.detail}</>}
                  {l.suggestedAlternative && (
                    <span className="block opacity-90">Alternative: {l.suggestedAlternative}</span>
                  )}
                </span>
              </p>
            );
          })}
          {limitations.length > COLLAPSED_LIMIT && (
            <button
              type="button"
              onClick={() => setShowAllRules((v) => !v)}
              className="text-[11px] font-medium text-brand-700 hover:underline"
            >
              {showAllRules
                ? 'Show fewer rules'
                : `Show ${limitations.length - COLLAPSED_LIMIT} more rules for this family`}
            </button>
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
                {wetted.length > 0 && ` · ${wetted.length} wetted`}
              </span>
            </p>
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

          <div className="mt-1.5 overflow-hidden rounded-xl border border-surface-200">
            {(showAllOptions ? rows : rows.slice(0, 8)).map((row, i) => (
              <OptionRow
                key={row.key}
                position={row.codePosition ?? i + 1}
                label={row.label}
                options={row.options}
                wettedPart={row.contact === 'wetted'}
                ambiguous={row.options.filter((o) => o.isDefault).length > 1}
                value={decodification.values[row.key]?.optionCode ?? ''}
                changed={
                  (decodification.values[row.key]?.optionCode ?? '') !==
                  (standard[row.key]?.optionCode ?? '')
                }
                pinned={match.group?.variantAxis.masterKey === row.key}
                onChange={(code) => setOption(row.key, code)}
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
    </SectionCard>
  );
}

/** One coded option group — the position, what it answers, and what was picked. */
function OptionRow({
  position,
  label,
  options,
  value,
  wettedPart,
  ambiguous,
  changed,
  pinned,
  onChange,
}: {
  position: number;
  label: string;
  options: SpecOption[];
  value: string;
  wettedPart: boolean;
  /** The family marks more than one option as standard — a real decision. */
  ambiguous: boolean;
  changed: boolean;
  pinned: boolean;
  onChange: (code: string) => void;
}) {
  return (
    <div className="grid grid-cols-[28px_minmax(0,1fr)_minmax(0,150px)_44px] items-center gap-2 border-b border-surface-100 px-2 py-1 last:border-b-0 odd:bg-surface-50/40">
      <span className="text-center text-[10px] font-semibold tabular-nums text-surface-400">
        {position}
      </span>
      <span className="flex min-w-0 items-center gap-1 text-[11px] leading-4 text-surface-600">
        <span className="truncate" title={label}>
          {label}
        </span>
        {wettedPart && (
          <span
            title="Wetted part — in contact with the medium"
            className="flex-none rounded bg-sky-100 px-1 text-[9px] font-semibold uppercase text-sky-700"
          >
            wet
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
      ) : (
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          className={classNames('input h-7 px-1.5 text-[11px]', changed && 'border-brand-400 bg-brand-50/60')}
        >
          <option value="">Not selected</option>
          {options.map((o) => (
            <option key={o.code} value={o.code}>
              {optionLabel(o)}
            </option>
          ))}
        </select>
      )}
      <span
        className={classNames(
          'text-center font-mono text-[10px]',
          value ? 'text-surface-500' : 'text-surface-300'
        )}
      >
        {value || '—'}
      </span>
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
