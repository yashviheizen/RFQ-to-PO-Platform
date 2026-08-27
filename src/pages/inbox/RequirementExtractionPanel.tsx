import { useState } from 'react';
import { ArrowRight, AlertTriangle, CheckCircle2, ChevronDown, Columns2, Columns3, ListChecks, OctagonAlert, Package, PackageSearch, Tag, TriangleAlert } from 'lucide-react';
import type { InboxEmail } from '@/types';
import type { RequirementItem, RequirementStatus } from '@/lib/requirementExtraction';
import { requirementExtraction } from '@/lib/requirementExtraction';
import { MATCH_QUALITY_LABEL } from '@/lib/itemMatch';
import { useMasterCatalog } from '@/lib/useMasterCatalog';
import { RequirementDetailDrawer } from '@/pages/inbox/RequirementDetailDrawer';
import { RequirementMatrixModal } from '@/pages/inbox/RequirementMatrixModal';
import { RequirementCompareModal } from '@/pages/inbox/RequirementCompareModal';
import { StatusBadge } from '@/components/ui';
import { classNames, formatINR } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import type { BadgeTone } from '@/lib/labels';

/**
 * AI Requirement Extraction — the line-level reading of an inquiry, shown in the
 * inbox's right workspace whenever an Inquiry email is open.
 *
 * The header answers "can I trust this reading at all" with one Overall Accuracy
 * score; the scrollable cards below answer it per line, so an incomplete or
 * low-confidence instrument is visible without opening anything.
 *
 * Three ways deeper, because there are three questions. A card is one target
 * end to end: clicking anywhere on it opens that line's datasheet in the detail
 * drawer — the place a gap is actually filled in. View Details opens the
 * comparison matrix, where every line of the enquiry is read side by side,
 * which is the only way to see that one tag out of twelve was never given a
 * flange rating. Compare with Source sets that same matrix beside the document
 * the enquiry arrived as, which is the only way to see that a figure was read
 * off the wrong row.
 */

const STATUS_META: Record<RequirementStatus, { label: string; tone: BadgeTone }> = {
  confirmed: { label: 'Confirmed', tone: 'green' },
  needs_review: { label: 'Needs Review', tone: 'amber' },
  error: { label: 'Error', tone: 'red' },
};

/**
 * The status reads as a left accent on an otherwise white card. A wash of
 * colour over the whole card says nothing about WHICH line is worst and drowns
 * out the missing fields it is meant to point at.
 */
const STATUS_ACCENT: Record<RequirementStatus, string> = {
  confirmed: 'border-l-emerald-500',
  needs_review: 'border-l-amber-500',
  error: 'border-l-rose-500',
};

/** Unresolved lines are the work; confirmed lines are the record of work done. */
const STATUS_ORDER: Record<RequirementStatus, number> = {
  error: 0,
  needs_review: 1,
  confirmed: 2,
};

type ReviewFilter = 'all' | 'needs_review' | 'confirmed' | 'missing';

const SCORE_META = {
  good: {
    label: 'Extraction reads reliably',
    ring: 'border-emerald-200 bg-emerald-50',
    text: 'text-emerald-700',
    bar: 'bg-emerald-500',
    icon: <CheckCircle2 className="h-4 w-4 text-emerald-600" />,
  },
  review: {
    label: 'Below 80% — review before quoting',
    ring: 'border-amber-200 bg-amber-50',
    text: 'text-amber-700',
    bar: 'bg-amber-500',
    icon: <AlertTriangle className="h-4 w-4 text-amber-600" />,
  },
  error: {
    label: 'Extraction errors — lines could not be read',
    ring: 'border-rose-200 bg-rose-50',
    text: 'text-rose-700',
    bar: 'bg-rose-500',
    icon: <OctagonAlert className="h-4 w-4 text-rose-600" />,
  },
} as const;

function confidenceClass(confidence: number): string {
  if (confidence >= 80) return 'text-emerald-700';
  if (confidence >= 55) return 'text-amber-700';
  return 'text-rose-700';
}

export function RequirementExtractionPanel({ email }: { email: InboxEmail }) {
  const { quotations, salesOrders } = useApp();
  const catalog = useMasterCatalog();
  const [activeId, setActiveId] = useState<string | null>(null);
  // The comparison matrix. Held separately from `activeId` because the drawer
  // opens ON TOP of the matrix: correcting a line found by comparison should
  // hand you straight back to the comparison.
  const [matrixOpen, setMatrixOpen] = useState(false);
  // The source comparison, which can be reached either straight from here or
  // from the matrix. When it was opened from the matrix the matrix stays
  // mounted underneath, so Back hands the review straight back to it.
  const [compareOpen, setCompareOpen] = useState(false);
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const extraction = requirementExtraction(email, quotations, salesOrders, catalog);
  // Looked up rather than held: the open line is re-derived on every render, so
  // a datasheet saved in the drawer is reflected by the drawer itself as well as
  // by the card behind it.
  const activeItem = extraction?.items.find((it) => it.id === activeId) ?? null;

  const closeAll = () => {
    setCompareOpen(false);
    setMatrixOpen(false);
  };

  if (!extraction) {
    return (
      <div className="flex h-full flex-col">
        <PanelHeader />
        <div className="min-h-0 flex-1 px-4 py-5 text-center text-[12px] text-surface-500">
          No itemised requirement was extracted from this enquiry.
        </div>
      </div>
    );
  }

  const meta = SCORE_META[extraction.state];
  // The score measures how well the enquiry READ; open lines are a separate
  // fact, so a reliable read with lines still to chase says both.
  const headline =
    extraction.state === 'good' && extraction.needsReview > 0
      ? `${meta.label} — ${extraction.needsReview} ${extraction.needsReview === 1 ? 'line still needs' : 'lines still need'} review`
      : meta.label;
  const orderedItems = [...extraction.items].sort(
    (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.lineNo - b.lineNo
  );
  const filteredItems = orderedItems.filter((item) => {
    if (filter === 'needs_review') return item.status === 'needs_review' || item.status === 'error';
    if (filter === 'confirmed') return item.status === 'confirmed';
    if (filter === 'missing') return item.missingFields.length > 0;
    return true;
  });
  const nextReviewItem = orderedItems.find((item) => item.status !== 'confirmed') ?? null;
  const filters: { key: ReviewFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: extraction.items.length },
    { key: 'needs_review', label: 'Needs Review', count: extraction.needsReview + extraction.errors },
    { key: 'confirmed', label: 'Confirmed', count: extraction.confirmed },
    { key: 'missing', label: 'Missing Fields', count: extraction.items.filter((item) => item.missingFields.length > 0).length },
  ];

  return (
    <div className="flex h-full flex-col">
      <PanelHeader />

      {/* Compact review summary: the score supports the task instead of
          dominating it. Source comparison remains one click away. */}
      <div className="flex-none px-3 pt-2.5">
        <div className="rounded-lg border border-surface-200 bg-white px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className={classNames('text-[17px] font-semibold leading-none tabular-nums', meta.text)}>
                {extraction.accuracy}%
              </span>
              <span className="text-[11px] font-medium text-surface-500">accuracy</span>
              <span className="text-surface-300">·</span>
              <span className="text-[11px] font-medium text-amber-700">{extraction.needsReview + extraction.errors} items need review</span>
              <span className="text-surface-300">·</span>
              <span className="text-[11px] text-surface-600">{extraction.missingTotal} fields missing</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                title="Read the extraction against the document the enquiry arrived as"
                className="inline-flex flex-none items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-surface-600 transition-colors hover:bg-surface-50 hover:text-brand-700"
              >
                <Columns2 className="h-3 w-3" /> Source
              </button>
              <button
                type="button"
                onClick={() => setMatrixOpen(true)}
                className="inline-flex flex-none items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-surface-600 transition-colors hover:bg-surface-50 hover:text-brand-700"
              >
                <Columns3 className="h-3 w-3" /> Details
              </button>
            </div>
          </div>
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-surface-100">
            <div className={classNames('h-full rounded-full', meta.bar)} style={{ width: `${extraction.accuracy}%` }} />
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-surface-500">
            <Package className="h-3 w-3 flex-none text-surface-400" />
            <span className={extraction.unmatched ? 'font-semibold text-amber-700' : undefined}>
              {extraction.matched} of {extraction.items.length} mapped to the item master
            </span>
            <span className="ml-auto flex items-center gap-1">{meta.icon}<span className={meta.text}>{headline}</span></span>
          </p>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-b border-surface-100 pb-2">
          {filters.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => setFilter(option.key)}
              aria-pressed={filter === option.key}
              className={classNames(
                'inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition-colors',
                filter === option.key
                  ? 'border-surface-700 bg-surface-800 text-white'
                  : 'border-surface-200 bg-white text-surface-600 hover:border-surface-300 hover:bg-surface-50'
              )}
            >
              {option.label}
              <span className={classNames('tabular-nums', filter === option.key ? 'text-white/75' : 'text-surface-400')}>
                {option.count}
              </span>
            </button>
          ))}
          {nextReviewItem && (
            <button
              type="button"
              onClick={() => setActiveId(nextReviewItem.id)}
              className="ml-auto inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-brand-700"
            >
              Review next · 1 of {extraction.needsReview + extraction.errors} pending <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Line items — compact cards, scrolled independently of the header.
          Everything still to resolve floats to the top, so the queue of work is
          the first thing in the scroller and confirmed lines stay as evidence
          below it rather than as spacing between the gaps. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5">
        <div className="space-y-1.5">
          {filteredItems.map((item) => (
              <RequirementCard
                key={item.id}
                item={item}
                expanded={expandedId === item.id}
                onToggle={() => setExpandedId((id) => id === item.id ? null : item.id)}
                onReview={() => setActiveId(item.id)}
              />
            ))}
          {filteredItems.length === 0 && (
            <div className="rounded-lg border border-dashed border-surface-200 px-3 py-6 text-center text-[12px] text-surface-500">
              No line items in this view.
            </div>
          )}
        </div>
      </div>

      {/* Both overlay the inbox — the mail behind them stays open. Edits live on
          the email, so closing either keeps every correction and confirmation. */}
      {matrixOpen && (
        <RequirementMatrixModal
          email={email}
          extraction={extraction}
          focusId={null}
          blocked={activeId !== null || compareOpen}
          onOpenItem={setActiveId}
          onCompareSource={() => setCompareOpen(true)}
          onClose={() => setMatrixOpen(false)}
        />
      )}
      {compareOpen && (
        <RequirementCompareModal
          email={email}
          extraction={extraction}
          focusId={null}
          blocked={activeId !== null}
          fromMatrix={matrixOpen}
          onOpenItem={setActiveId}
          onBack={() => setCompareOpen(false)}
          onClose={closeAll}
        />
      )}
      {activeItem && (
        <RequirementDetailDrawer
          key={activeItem.id}
          email={email}
          item={activeItem}
          onClose={() => setActiveId(null)}
          onConfirmed={() => {
            const next = orderedItems.find((item) => item.id !== activeItem.id && item.status !== 'confirmed');
            setActiveId(next?.id ?? null);
          }}
        />
      )}
    </div>
  );
}

function PanelHeader() {
  return (
    <div className="flex flex-none items-center gap-1.5 border-b border-surface-100 px-3 py-2">
      <ListChecks className="h-4 w-4 flex-none text-brand-600" />
      <h2 className="text-[14px] font-semibold text-surface-800">AI Requirement Extraction</h2>
    </div>
  );
}

/**
 * What is still waiting on a person for this line, in the words the Item Master
 * card uses for it. Counted by kind rather than totalled, because "3 items" and
 * "a limitation this service trips" are not the same news.
 */
function pendingSummary(item: RequirementItem): string {
  const count = (kind: string) => item.review.pending.filter((c) => c.kind === kind).length;
  const parts: string[] = [];
  const dev = count('deviation');
  const lim = count('limitation');
  const price = count('pricing');
  if (dev) parts.push(`${dev} ${dev === 1 ? 'deviation' : 'deviations'} from standard`);
  if (lim)
    parts.push(
      item.review.blocked
        ? `${lim} product ${lim === 1 ? 'limitation' : 'limitations'}`
        : `${lim} limitation ${lim === 1 ? 'warning' : 'warnings'}`
    );
  if (price) parts.push(`${price} custom ${price === 1 ? 'price' : 'prices'}`);
  return parts.join(', ');
}

function RequirementCard({
  item,
  expanded,
  onToggle,
  onReview,
}: {
  item: RequirementItem;
  expanded: boolean;
  onToggle: () => void;
  onReview: () => void;
}) {
  const status = STATUS_META[item.status];

  return (
    <div
      className={classNames(
        'overflow-hidden rounded-lg border border-l-[3px] border-surface-200 bg-white transition-colors',
        STATUS_ACCENT[item.status],
        expanded && 'border-surface-300 shadow-sm'
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-label={`Line ${item.lineNo} — ${item.name}. ${status.label}. ${expanded ? 'Collapse' : 'Expand'} details.`}
        className="group flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-surface-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400"
      >
        <span className="flex h-5 w-5 flex-none items-center justify-center rounded-md bg-surface-100 text-[11px] font-semibold tabular-nums text-surface-600">{item.lineNo}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold leading-5 text-surface-900" title={item.name}>{item.name}</span>
          <span className="flex flex-wrap items-center gap-x-2 text-[11px] text-surface-500">
            <span>Qty <strong className="font-semibold text-surface-700">{item.quantity === null ? '—' : `${item.quantity} ${item.unit}`}</strong></span>
            <span className={item.missingFields.length ? 'font-medium text-amber-700' : undefined}>{item.missingFields.length} missing</span>
          </span>
        </span>
        <StatusBadge tone={status.tone} label={status.label} className="flex-none" />
        <ChevronDown className={classNames('h-3.5 w-3.5 flex-none text-surface-400 transition-transform', expanded && 'rotate-180')} />
      </button>

      {expanded && (
        <div className="border-t border-surface-100 bg-surface-50/40 px-3 py-2.5">
          {item.itemId ? (
            <p className="flex items-center gap-1.5 text-[11px] leading-4">
              <Package className="h-3 w-3 flex-none text-surface-400" />
              <span className="flex-none rounded bg-white px-1 font-mono text-[10px] font-semibold text-surface-700">{item.code}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-surface-400" title={item.modelNo}>{item.modelNo}</span>
              {item.configuredPrice !== null && <span className="flex-none tabular-nums text-surface-600">{formatINR(item.configuredPrice)}</span>}
            </p>
          ) : (
            <p className="flex items-center gap-1.5 text-[11px] text-amber-700">
              <PackageSearch className="h-3 w-3" /> {MATCH_QUALITY_LABEL[item.match.quality]}
            </p>
          )}

          <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-surface-500">
            <Tag className="h-3 w-3" />
            <span className="font-medium text-surface-700">{item.tag}</span>
            <span>·</span><span className="min-w-0 truncate">{item.service}</span>
            <span className="ml-auto">Confidence <strong className={confidenceClass(item.confidence)}>{item.confidence}%</strong></span>
          </p>

          {item.errorNote && (
            <p className="mt-1.5 flex items-start gap-1 text-[11px] leading-4 text-rose-700">
              <OctagonAlert className="mt-px h-3 w-3 flex-none" /><span>{item.errorNote}</span>
            </p>
          )}
          {!item.errorNote && item.missingFields.length > 0 && (
            <p className="mt-1.5 text-[11px] leading-4 text-amber-700">Missing: {item.missingFields.join(', ')}</p>
          )}
          {item.review.outstanding > 0 && (
            <p className={classNames('mt-1.5 flex items-start gap-1 text-[11px] leading-4', item.review.blocked ? 'text-rose-700' : 'text-amber-700')}>
              {item.review.blocked ? <OctagonAlert className="mt-px h-3 w-3 flex-none" /> : <TriangleAlert className="mt-px h-3 w-3 flex-none" />}
              <span>{pendingSummary(item)} to confirm</span>
            </p>
          )}

          <div className="mt-2 flex justify-end">
            <button type="button" onClick={onReview} className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-brand-700 ring-1 ring-inset ring-surface-200 transition-colors hover:bg-brand-50">
              Review item <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
