import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Filter,
  ListChecks,
  CalendarClock,
  RotateCcw,
  ChevronRight,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import { PageHeader } from '@/layout/PageHeader';
import { FilterSelect } from '@/components/ui';
import { NoOfficeAssigned } from '@/components/NoOfficeAssigned';
import { useApp, useOfficeScope, useNoOfficeAssigned } from '@/context/AppContext';
import { isUnquotedInquiry } from '@/lib/inquiry';
import { OFFICES } from '@/data/offices';
import {
  conversionFunnel,
  actionRequired,
  overdueTasks,
  scopeRecords,
  isValidRange,
  DEFAULT_SECTION_FILTER,
  type SectionFilter,
  type FunnelStage,
  type ActionRow,
  type OverdueRow,
} from '@/lib/metrics';
import { officeName } from '@/data/offices';
import { classNames, formatDate } from '@/lib/format';

// ---------------------------------------------------------------------------
// One GLOBAL Branch + From/To date filter for the whole console.
// Every section reads the same scope, so the operator sets it once in the page
// header instead of re-picking it in each card. Default Branch = All Branches,
// default range = full dataset (open).
// ---------------------------------------------------------------------------
function useSectionFilter() {
  const [branch, setBranch] = useState(DEFAULT_SECTION_FILTER.branch);
  const [from, setFrom] = useState(DEFAULT_SECTION_FILTER.from);
  const [to, setTo] = useState(DEFAULT_SECTION_FILTER.to);
  const filter: SectionFilter = { branch, from, to };
  const error = isValidRange(filter) ? '' : 'From date must be on or before To date.';
  const dirty = branch !== 'all' || from !== '' || to !== '';
  const reset = () => {
    setBranch('all');
    setFrom('');
    setTo('');
  };
  return { filter, branch, setBranch, from, setFrom, to, setTo, error, dirty, reset };
}

type SectionFilterState = ReturnType<typeof useSectionFilter>;

/** Human-readable "Branch · Date Range" summary of the active scope. */
function scopeLabel({ branch, from, to }: SectionFilter): string {
  const branchLabel = branch === 'all' ? 'All Branches' : officeName(branch);
  let rangeLabel = 'All dates';
  if (from && to) rangeLabel = `${formatDate(from)} – ${formatDate(to)}`;
  else if (from) rangeLabel = `From ${formatDate(from)}`;
  else if (to) rangeLabel = `Until ${formatDate(to)}`;
  return `${branchLabel} · ${rangeLabel}`;
}

// Compact date input — the global filter bar stays on one line at desktop width.
const DATE_INPUT =
  'h-full w-[112px] bg-transparent px-2 text-[12px] text-surface-700 focus:outline-none';

function GlobalFilters({
  state,
  branchOptions,
}: {
  state: SectionFilterState;
  branchOptions: { value: string; label: string }[];
}) {
  const { branch, setBranch, from, setFrom, to, setTo, error, dirty, reset } = state;
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-0.5 hidden text-[11px] font-semibold uppercase tracking-wide text-surface-400 sm:inline">
          Scope
        </span>
        <FilterSelect
          value={branch === 'all' ? '' : branch}
          onChange={(v) => setBranch(v || 'all')}
          placeholder="All Branches"
          options={branchOptions}
          className="!h-8 min-w-[132px] flex-none !text-[12px]"
        />
        {/* From/To grouped into a single compact date-range control. */}
        <div
          className={classNames(
            'flex h-8 flex-none items-center rounded-md border bg-white shadow-sm transition',
            error
              ? 'border-rose-400'
              : 'border-surface-200 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20'
          )}
        >
          <input
            type="date"
            aria-label="From date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
            className={classNames(DATE_INPUT, 'rounded-l-md')}
          />
          <span className="flex-none text-xs text-surface-300">–</span>
          <input
            type="date"
            aria-label="To date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            className={classNames(DATE_INPUT, 'rounded-r-md')}
          />
        </div>
        {dirty && (
          <button
            onClick={reset}
            className="inline-flex flex-none items-center gap-1 rounded text-[11px] font-semibold text-surface-500 transition hover:text-brand-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        )}
      </div>
      {error && <p className="text-[11px] font-medium text-rose-600">{error}</p>}
    </div>
  );
}

/**
 * Console panel: a thin titled band over a flush body. Squarer corners, a hair
 * of padding and a 13px title — the panel should frame the data, not compete
 * with it.
 */
function DashSection({
  title,
  icon,
  meta,
  id,
  className,
  bodyClassName,
  children,
}: {
  title: string;
  icon: ReactNode;
  /** right-aligned summary text/controls on the title band */
  meta?: ReactNode;
  id?: string;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={classNames(
        'flex flex-col overflow-hidden rounded-md border border-surface-200 bg-white shadow-sm',
        className
      )}
    >
      <div className="flex flex-none items-center justify-between gap-3 border-b border-surface-200 bg-surface-50/70 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {icon}
          <h2 className="truncate text-[13px] font-semibold leading-5 text-surface-800">{title}</h2>
        </div>
        {meta && <div className="flex-none text-[11px] text-surface-500">{meta}</div>}
      </div>
      <div className={classNames('flex-1', bodyClassName)}>{children}</div>
    </section>
  );
}

// ===========================================================================
// 0 — KPI SUMMARY ROW
// ===========================================================================
// Five headline numbers, all lifted from the sections below so a KPI can never
// disagree with the panel it summarises. Red is reserved for the one figure
// that is genuinely a problem (overdue); everything else is neutral ink.
interface KpiItem {
  key: string;
  label: string;
  value: number;
  hint: string;
  tone: 'neutral' | 'warn' | 'danger';
  onOpen: () => void;
}

const KPI_VALUE_TONE: Record<KpiItem['tone'], string> = {
  neutral: 'text-surface-900',
  warn: 'text-amber-600',
  danger: 'text-rose-600',
};

function KpiStrip({ items }: { items: KpiItem[] }) {
  return (
    <div className="grid grid-cols-2 divide-surface-200 overflow-hidden rounded-md border border-surface-200 bg-white shadow-sm sm:grid-cols-3 sm:divide-x lg:grid-cols-5">
      {items.map((k) => (
        <button
          key={k.key}
          type="button"
          onClick={k.onOpen}
          title={k.hint}
          aria-label={`${k.label}: ${k.value}. ${k.hint}`}
          className="group flex items-center justify-between gap-2 border-b border-r border-surface-200 px-3 py-2 text-left transition-colors last:border-r-0 [&:nth-child(2n)]:border-r-0 hover:bg-surface-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40 sm:border-b-0 sm:border-r-0 sm:[&:nth-child(2n)]:border-r-0"
        >
          <span className="min-w-0">
            <span className="block truncate text-[11px] font-semibold uppercase tracking-wide text-surface-400">
              {k.label}
            </span>
            <span
              className={classNames(
                'mt-0.5 block text-[22px] font-bold leading-7 tabular-nums',
                KPI_VALUE_TONE[k.tone]
              )}
            >
              {k.value}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 flex-none text-surface-300 transition group-hover:translate-x-0.5 group-hover:text-surface-500" />
        </button>
      ))}
    </div>
  );
}

// ===========================================================================
// 1 — CONVERSION PIPELINE
// ===========================================================================
// A stepped horizontal pipeline: one cell per stage carrying its name, count
// and share of total inquiries, with a thin brand bar for the visual read.
// Neutral surfaces throughout — the taper lives in the bars, not in seven
// blocks of red.
function PipelineStep({
  stage,
  onOpen,
}: {
  stage: FunnelStage;
  onOpen: (to: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(stage.to)}
      title={stage.hint}
      aria-label={`${stage.label}: ${stage.count}. ${stage.overallPct}% of total inquiries. Open filtered list.`}
      className="group flex min-w-0 flex-1 flex-col justify-between gap-1.5 px-3 py-2 text-left transition-colors hover:bg-surface-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40"
    >
      <span className="flex items-start gap-1">
        <span className="min-h-[26px] text-[11px] font-semibold uppercase leading-[13px] tracking-wide text-surface-500">
          {stage.label}
        </span>
        <ChevronRight className="ml-auto h-3.5 w-3.5 flex-none text-surface-300 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
      </span>
      <span className="flex items-baseline gap-1.5">
        <span className="text-[20px] font-bold leading-6 tabular-nums text-surface-900">
          {stage.count}
        </span>
        <span className="text-[11px] font-semibold tabular-nums text-surface-400">
          {stage.overallPct}%
        </span>
      </span>
      <span className="block h-1 w-full overflow-hidden rounded-full bg-surface-100">
        <span
          className="block h-1 rounded-full bg-brand-500"
          style={{ width: `var(--pct)` } as CSSProperties & Record<'--pct', string>}
        />
      </span>
    </button>
  );
}

function ConversionPipeline({ stages, onOpen }: { stages: FunnelStage[]; onOpen: (to: string) => void }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
      {stages.map((stage) => (
        <div
          key={stage.key}
          className="flex min-w-0 border-b border-r border-surface-200 last:border-r-0 [&:nth-child(2n)]:border-r-0 sm:[&:nth-child(2n)]:border-r sm:[&:nth-child(4n)]:border-r-0 lg:border-b-0 lg:[&:nth-child(2n)]:border-r lg:[&:nth-child(4n)]:border-r lg:[&:nth-child(7n)]:border-r-0"
          style={{ '--pct': `${stage.overallPct}%` } as CSSProperties & Record<'--pct', string>}
        >
          <PipelineStep stage={stage} onOpen={onOpen} />
        </div>
      ))}
    </div>
  );
}

// ===========================================================================
// 2 — ACTION REQUIRED  (dense clickable rows)
// ===========================================================================
const ACTION_TONE: Record<ActionRow['tone'], { edge: string; count: string }> = {
  red: { edge: 'border-l-rose-500', count: 'text-rose-600' },
  orange: { edge: 'border-l-amber-500', count: 'text-amber-600' },
  purple: { edge: 'border-l-violet-500', count: 'text-violet-600' },
  blue: { edge: 'border-l-sky-500', count: 'text-sky-600' },
};

function ActionRowItem({ row, onOpen }: { row: ActionRow; onOpen: (to: string) => void }) {
  const tone = ACTION_TONE[row.tone];
  return (
    <button
      type="button"
      onClick={() => onOpen(row.to)}
      title={row.description}
      aria-label={`${row.label}: ${row.count}. ${row.description}`}
      className={classNames(
        'group flex w-full items-center gap-2 border-l-[3px] px-2.5 py-1.5 text-left transition-colors hover:bg-surface-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40',
        tone.edge
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-semibold leading-4 text-surface-800">
          {row.label}
        </span>
        <span className="block truncate text-[11px] leading-4 text-surface-400">
          {row.description}
        </span>
      </span>
      <span className={classNames('flex-none text-[16px] font-bold leading-5 tabular-nums', tone.count)}>
        {row.count}
      </span>
      <ChevronRight className="h-3.5 w-3.5 flex-none text-surface-300 transition group-hover:translate-x-0.5 group-hover:text-surface-500" />
    </button>
  );
}

function ActionList({ rows, onOpen }: { rows: ActionRow[]; onOpen: (to: string) => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 divide-y divide-surface-100">
        {rows.map((row) => (
          <ActionRowItem key={row.key} row={row} onOpen={onOpen} />
        ))}
      </div>
      <button
        type="button"
        onClick={() => onOpen('/inbox')}
        className="mt-auto inline-flex items-center gap-1 self-start rounded border-t border-transparent px-2.5 py-1.5 text-[11px] font-semibold text-brand-600 transition hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
      >
        View all actions <ArrowRight className="h-3 w-3" />
      </button>
    </div>
  );
}

// ===========================================================================
// 3 — OVERDUE TASKS  (one ERP-style table, grouped by owner)
// ===========================================================================
type OverdueTableRow = OverdueRow & { group: string };

function OverdueTable({ rows, onOpen }: { rows: OverdueTableRow[]; onOpen: (to: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr className="border-b border-surface-200 bg-surface-50/70 text-[10px] font-semibold uppercase tracking-wide text-surface-400">
            <th className="px-3 py-1.5 text-left">Task</th>
            <th className="hidden px-3 py-1.5 text-left md:table-cell">Detail</th>
            <th className="px-3 py-1.5 text-left">Owner</th>
            <th className="px-3 py-1.5 text-right">Overdue</th>
            <th className="w-7 px-1 py-1.5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-100">
          {rows.map((row) => (
            <tr
              key={row.key}
              tabIndex={0}
              role="link"
              onClick={() => onOpen(row.to)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpen(row.to);
                }
              }}
              aria-label={`${row.label}: ${row.count} overdue. ${row.note}`}
              className="group cursor-pointer transition-colors hover:bg-surface-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40"
            >
              <td className="px-3 py-1.5 font-medium text-surface-800">{row.label}</td>
              <td className="hidden px-3 py-1.5 text-surface-500 md:table-cell">{row.note}</td>
              <td className="px-3 py-1.5">
                <span className="chip !py-0 !text-[10px]">{row.group}</span>
              </td>
              <td className="px-3 py-1.5 text-right">
                <span
                  className={classNames(
                    'text-[13px] font-bold tabular-nums',
                    row.count > 0 ? 'text-rose-600' : 'text-surface-300'
                  )}
                >
                  {row.count}
                </span>
              </td>
              <td className="px-1 py-1.5">
                <ChevronRight className="h-3.5 w-3.5 text-surface-300 transition group-hover:translate-x-0.5 group-hover:text-surface-500" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Dashboard() {
  const { quotations, salesOrders, emails, role, visibleOffices } = useApp();
  const inScope = useOfficeScope();
  const noOffice = useNoOfficeAssigned();
  const navigate = useNavigate();
  const onOpen = (to: string) => navigate(to);

  // Branch options mirror the Sales Office Master; office-scoped roles only see
  // their own office.
  const branchOptions = useMemo(
    () =>
      (role === 'super_admin' ? OFFICES : visibleOffices).map((o) => ({
        value: o.id,
        label: o.name,
      })),
    [role, visibleOffices]
  );

  // Role-scoped base lists — the global filter applies on top of these.
  const baseQuotations = useMemo(
    () => quotations.filter((q) => inScope(q.officeId)),
    [quotations, inScope]
  );
  const baseSalesOrders = useMemo(
    () => salesOrders.filter((s) => inScope(s.officeId)),
    [salesOrders, inScope]
  );
  // Enquiries that have not been quoted at all. They are half of the Quotes
  // Pending to be Sent queue and they live on the emails, not the quotations,
  // so they are scoped separately and counted alongside them.
  const baseUnquoted = useMemo(
    () => emails.filter((e) => inScope(e.officeId) && isUnquotedInquiry(e, quotations, salesOrders)),
    [emails, quotations, salesOrders, inScope]
  );

  // One filter for the whole console, set in the page header.
  const globalF = useSectionFilter();

  const qBy = (q: (typeof baseQuotations)[number]) => ({ officeId: q.officeId, date: q.createdDate });
  const soBy = (s: (typeof baseSalesOrders)[number]) => ({ officeId: s.officeId, date: s.createdDate });
  const mailBy = (e: (typeof baseUnquoted)[number]) => ({
    officeId: e.officeId,
    date: e.receivedAt.slice(0, 10),
  });

  // The pipeline shows the client-approved counts (fixed sample numbers, not
  // derived from the seed dataset). So do the first three Action Required rows
  // — but Quotes Pending to be Sent is counted live, so it is scoped by the
  // global Branch + date filter like every other live figure.
  const funnel = useMemo(() => conversionFunnel(), []);
  const actions = useMemo(
    () =>
      actionRequired(
        scopeRecords(baseQuotations, globalF.filter, qBy),
        scopeRecords(baseUnquoted, globalF.filter, mailBy).length
      ),
    [baseQuotations, baseUnquoted, globalF.filter]
  );
  const actionTotal = useMemo(() => actions.reduce((n, r) => n + r.count, 0), [actions]);

  const overdue = useMemo(() => {
    const q = scopeRecords(baseQuotations, globalF.filter, qBy);
    const so = scopeRecords(baseSalesOrders, globalF.filter, soBy);
    return overdueTasks(q, so);
  }, [baseQuotations, baseSalesOrders, globalF.filter]);

  // Both overdue groups in one table, each tagged with the team that owns it.
  const overdueRows = useMemo<OverdueTableRow[]>(
    () => [
      ...overdue.internalOps.map((r) => ({ ...r, group: 'Internal Ops' })),
      ...overdue.salesTeam.map((r) => ({ ...r, group: 'Sales Team' })),
    ],
    [overdue]
  );

  // KPI headlines — every value is read straight off the panels below.
  const stageCountOf = (key: string) => funnel.find((s) => s.key === key)?.count ?? 0;
  const stageRouteOf = (key: string) => funnel.find((s) => s.key === key)?.to ?? '/quotations';
  const kpis: KpiItem[] = [
    {
      key: 'inquiries',
      label: 'Inquiries',
      value: stageCountOf('inquiries'),
      hint: 'Every customer RFQ / inquiry received',
      tone: 'neutral',
      onOpen: () => onOpen(stageRouteOf('inquiries')),
    },
    {
      key: 'quotes_sent',
      label: 'Quotes Sent',
      value: stageCountOf('quotes_sent'),
      hint: 'Quotations dispatched to customers',
      tone: 'neutral',
      onOpen: () => onOpen(stageRouteOf('quotes_sent')),
    },
    {
      key: 'so_sent',
      label: 'SO Sent',
      value: stageCountOf('so_sent'),
      hint: 'Sales orders dispatched to customers',
      tone: 'neutral',
      onOpen: () => onOpen(stageRouteOf('so_sent')),
    },
    {
      key: 'actions',
      label: 'Action Required',
      value: actionTotal,
      hint: `${actionTotal} ${actionTotal === 1 ? 'item needs' : 'items need'} attention`,
      tone: 'warn',
      onOpen: () => onOpen('/inbox'),
    },
    {
      key: 'overdue',
      label: 'Overdue Tasks',
      value: overdue.total,
      hint: `Internal Ops ${overdue.internalTotal} · Sales Team ${overdue.salesTotal}`,
      tone: overdue.total > 0 ? 'danger' : 'neutral',
      onOpen: () =>
        document.getElementById('overdue-tasks')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
    },
  ];

  return (
    <>
      <PageHeader
        title="Operations Dashboard"
        description={`Pipeline health and tasks requiring attention · ${scopeLabel(globalF.filter)}`}
        actions={<GlobalFilters state={globalF} branchOptions={branchOptions} />}
      />

      {noOffice ? (
        <NoOfficeAssigned />
      ) : (
        <div className="flex flex-col gap-3">
          {/* 0 — KPI SUMMARY */}
          <KpiStrip items={kpis} />

          {/* 1 — CONVERSION PIPELINE (full width, stepped) */}
          <DashSection
            title="Conversion Pipeline"
            icon={<Filter className="h-3.5 w-3.5 text-brand-500" />}
            meta={<span className="tabular-nums">% of total inquiries received</span>}
          >
            <ConversionPipeline stages={funnel} onOpen={onOpen} />
          </DashSection>

          {/* 2 — OVERDUE TASKS + 3 — ACTION REQUIRED */}
          <div className="grid grid-cols-1 gap-3 min-[1180px]:grid-cols-[62fr_38fr]">
            <DashSection
              id="overdue-tasks"
              title="Overdue Tasks"
              icon={<CalendarClock className="h-3.5 w-3.5 text-rose-500" />}
              meta={
                <span className="flex items-center gap-2">
                  <span
                    className={classNames(
                      'inline-flex items-center gap-1 font-semibold',
                      overdue.total > 0 ? 'text-rose-600' : 'text-emerald-600'
                    )}
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {overdue.total} overdue
                  </span>
                  <span className="hidden text-surface-300 sm:inline">|</span>
                  <span className="hidden sm:inline">
                    Internal Ops <span className="font-semibold text-surface-700">{overdue.internalTotal}</span>
                    <span className="mx-1 text-surface-300">·</span>
                    Sales Team <span className="font-semibold text-surface-700">{overdue.salesTotal}</span>
                  </span>
                </span>
              }
            >
              <OverdueTable rows={overdueRows} onOpen={onOpen} />
            </DashSection>

            <DashSection
              title="Action Required"
              icon={<ListChecks className="h-3.5 w-3.5 text-amber-500" />}
              meta={
                <span>
                  <span className="font-semibold text-surface-700">{actionTotal}</span>{' '}
                  {actionTotal === 1 ? 'item' : 'items'}
                </span>
              }
            >
              <ActionList rows={actions} onOpen={onOpen} />
            </DashSection>
          </div>
        </div>
      )}
    </>
  );
}
