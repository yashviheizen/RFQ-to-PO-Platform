import { useMemo, useState, type ReactNode } from 'react';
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
// 1 — CONVERSION PIPELINE
// ===========================================================================
// A real horizontal conversion funnel: one connected slab per stage, its height
// set by that stage's share of total inquiries received. Neighbouring slabs
// share an edge, so the taper between two stages IS the drop-off. Label, count
// and share sit directly above each slab, which keeps even a 3% stage readable.
const FUNNEL_BAND_H = 116; // px — height of a 100% stage
const FUNNEL_MIN_H = 6; // px — floor so the smallest stage stays visible
const FUNNEL_PLATEAU = 60; // % of a column held flat before it tapers to the next stage

const slabHeight = (pct: number) =>
  Math.max(FUNNEL_MIN_H, Math.round((Math.min(100, Math.max(0, pct)) / 100) * FUNNEL_BAND_H));

// One hue only — Flowtech red — with intensity tracking volume, so the funnel
// reads as a single family of tints instead of seven unrelated colours.
const FUNNEL_TINT_LIGHT = [223, 126, 130];
const FUNNEL_TINT_DEEP = [172, 37, 42];
function funnelTintRgb(pct: number): number[] {
  const t = Math.sqrt(Math.min(100, Math.max(0, pct)) / 100);
  return FUNNEL_TINT_DEEP.map((deep, i) =>
    Math.round(FUNNEL_TINT_LIGHT[i] + (deep - FUNNEL_TINT_LIGHT[i]) * t)
  );
}
function funnelTint(pct: number): string {
  const [r, g, b] = funnelTintRgb(pct);
  return `rgb(${r}, ${g}, ${b})`;
}
function funnelTintA(pct: number, alpha: number): string {
  const [r, g, b] = funnelTintRgb(pct);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const stageAria = (stage: FunnelStage) =>
  `${stage.label}: ${stage.count}. ${stage.overallPct}% of total inquiries. Open filtered list.`;

/**
 * One segment: a flat plateau at this stage's own height under its label, then a
 * taper down (or up) to the next stage's height, so the slope between two labels
 * is exactly the drop-off between them.
 */
function FunnelSlab({
  pct,
  nextPct,
  last,
}: {
  pct: number;
  nextPct: number;
  last: boolean;
}) {
  const hl = slabHeight(pct);
  const hr = slabHeight(nextPct);
  const top = (h: number) => (FUNNEL_BAND_H - h) / 2;
  const bottom = (h: number) => (FUNNEL_BAND_H + h) / 2;
  return (
    <span className="mt-1.5 block flex-none" style={{ height: FUNNEL_BAND_H }}>
      <span
        className="block h-full w-full transition duration-150 group-hover:brightness-110"
        style={{
          background: funnelTint(pct),
          // Hairline gap between segments; clipped to the slab, so the funnel
          // still reads as one continuous shape.
          borderRight: last ? undefined : '2px solid #ffffff',
          clipPath:
            `polygon(0 ${top(hl)}px, ${FUNNEL_PLATEAU}% ${top(hl)}px, 100% ${top(hr)}px, ` +
            `100% ${bottom(hr)}px, ${FUNNEL_PLATEAU}% ${bottom(hl)}px, 0 ${bottom(hl)}px)`,
        }}
      />
    </span>
  );
}

function FunnelStageColumn({
  stage,
  nextPct,
  last,
  onOpen,
}: {
  stage: FunnelStage;
  nextPct: number;
  last: boolean;
  onOpen: (to: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(stage.to)}
      title={stage.hint}
      aria-label={stageAria(stage)}
      // justify-end bottom-anchors every column, so slabs (and the numbers just
      // above them) line up even when a long label wraps to an extra line.
      className="group flex h-full min-w-0 flex-col justify-end pt-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40"
    >
      <span className="block px-1.5 text-center">
        <span className="mx-auto block text-[10px] font-semibold uppercase leading-[13px] tracking-wide text-surface-500 transition-colors group-hover:text-surface-700">
          {stage.label}
        </span>
        <span className="mt-0.5 flex h-6 items-baseline justify-center gap-1">
          <span className="text-[18px] font-bold leading-6 tabular-nums text-surface-900">
            {stage.count}
          </span>
          <span className="text-[10px] font-semibold leading-4 tabular-nums text-surface-400">
            {stage.overallPct}%
          </span>
        </span>
      </span>
      <FunnelSlab pct={stage.overallPct} nextPct={nextPct} last={last} />
    </button>
  );
}

/** Narrow screens: the same funnel read as stacked bars — no horizontal scroll. */
function FunnelBarRow({ stage, onOpen }: { stage: FunnelStage; onOpen: (to: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(stage.to)}
      title={stage.hint}
      aria-label={stageAria(stage)}
      className="group flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-surface-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40"
    >
      <span className="w-[40%] min-w-0 truncate text-[10px] font-semibold uppercase tracking-wide text-surface-500">
        {stage.label}
      </span>
      <span className="relative h-3.5 flex-1 bg-surface-100">
        <span
          className="absolute inset-y-0 left-0 transition duration-150 group-hover:brightness-110"
          style={{ width: `${stage.overallPct}%`, background: funnelTint(stage.overallPct) }}
        />
      </span>
      <span className="flex flex-none items-baseline justify-end gap-1">
        <span className="text-[13px] font-bold leading-5 tabular-nums text-surface-900">
          {stage.count}
        </span>
        <span className="w-8 text-right text-[10px] font-semibold tabular-nums text-surface-400">
          {stage.overallPct}%
        </span>
      </span>
    </button>
  );
}

function ConversionPipelineFunnel({ stages, onOpen }: { stages: FunnelStage[]; onOpen: (to: string) => void }) {
  return (
    <>
      <div
        className="hidden px-2 pb-3 pt-1 sm:grid"
        style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}
      >
        {stages.map((stage, i) => (
          <FunnelStageColumn
            key={stage.key}
            stage={stage}
            nextPct={stages[i + 1]?.overallPct ?? stage.overallPct}
            last={i === stages.length - 1}
            onOpen={onOpen}
          />
        ))}
      </div>
      <div className="divide-y divide-surface-100 py-1 sm:hidden">
        {stages.map((stage) => (
          <FunnelBarRow key={stage.key} stage={stage} onOpen={onOpen} />
        ))}
      </div>
    </>
  );
}

// ===========================================================================
// 1b — CONVERSION PIPELINE · VARIANT 2  (connected step / journey)
// ===========================================================================
// Same seven stages, read as a chain of interlocking chevrons: each step nests
// into the next, so the eye follows the journey left to right. Magnitude lives
// in the fill bar at the foot of each step; the change from the previous stage
// is called out explicitly, which is what makes the drop-off scannable.
const STEP_NOTCH = 12; // px — depth of the chevron point (and matching notch)
const STEP_H = 84; // px — fixed step height, so the row stays compact

/** Chevron outline: pointed right, notched left (except the first step). */
function stepClipPath(first: boolean): string {
  const n = `${STEP_NOTCH}px`;
  const points = [
    `0 0`,
    `calc(100% - ${n}) 0`,
    `100% 50%`,
    `calc(100% - ${n}) 100%`,
    `0 100%`,
  ];
  if (!first) points.push(`${n} 50%`);
  return `polygon(${points.join(', ')})`;
}

const stepIndex = (i: number) => String(i + 1).padStart(2, '0');

/** "30 fewer than Total Quotes Sent" — arithmetic on the numbers already shown. */
function stepDelta(stage: FunnelStage, prev?: FunnelStage) {
  if (!prev) return null;
  const diff = stage.count - prev.count;
  if (diff === 0) return { text: '±0', title: `Same as ${prev.label}` };
  return diff < 0
    ? {
        text: `▼ ${Math.abs(diff)}`,
        title: `${Math.abs(diff)} fewer than ${prev.label}`,
      }
    : { text: `▲ ${diff}`, title: `${diff} more than ${prev.label}` };
}

function StepChevron({
  stage,
  prev,
  index,
  onOpen,
}: {
  stage: FunnelStage;
  prev?: FunnelStage;
  index: number;
  onOpen: (to: string) => void;
}) {
  const first = index === 0;
  const delta = stepDelta(stage, prev);
  return (
    <button
      type="button"
      onClick={() => onOpen(stage.to)}
      title={stage.hint}
      aria-label={stageAria(stage)}
      className={classNames(
        'group relative min-w-0 flex-1 basis-0 text-left transition duration-150 hover:brightness-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40',
        !first && '-ml-2.5', // nests into the previous point, leaving a 2px seam
      )}
      style={{
        clipPath: stepClipPath(first),
        // Wash strengthens with volume, so the row fades out as the funnel does.
        background: funnelTintA(
          stage.overallPct,
          0.07 + 0.13 * Math.sqrt(stage.overallPct / 100),
        ),
      }}
    >
      <span
        className={classNames(
          'flex flex-col justify-center gap-1 py-2 pr-5',
          first ? 'pl-3' : 'pl-5',
        )}
        style={{ height: STEP_H }}
      >
        <span className="flex items-start gap-1.5">
          <span className="flex-none pt-px text-[9px] font-bold tabular-nums text-surface-400">
            {stepIndex(index)}
          </span>
          <span className="min-w-0 text-[10px] font-semibold uppercase leading-[13px] tracking-wide text-surface-600">
            {stage.label}
          </span>
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="text-[18px] font-bold leading-6 tabular-nums text-surface-900">
            {stage.count}
          </span>
          <span className="text-[10px] font-semibold leading-4 tabular-nums text-surface-500">
            {stage.overallPct}%
          </span>
          {delta && (
            <span
              title={delta.title}
              className="ml-auto flex-none pl-1 text-[10px] font-semibold tabular-nums text-surface-400"
            >
              {delta.text}
            </span>
          )}
        </span>
        <span className="block h-1 w-full bg-white/70">
          <span
            className="block h-1"
            style={{
              width: `${stage.overallPct}%`,
              background: funnelTint(stage.overallPct),
            }}
          />
        </span>
      </span>
    </button>
  );
}

/** Narrow screens: the same journey as a numbered vertical step list. */
function StepListRow({
  stage,
  prev,
  index,
  last,
  onOpen,
}: {
  stage: FunnelStage;
  prev?: FunnelStage;
  index: number;
  last: boolean;
  onOpen: (to: string) => void;
}) {
  const delta = stepDelta(stage, prev);
  return (
    <button
      type="button"
      onClick={() => onOpen(stage.to)}
      title={stage.hint}
      aria-label={stageAria(stage)}
      className="group flex w-full items-stretch gap-2.5 px-3 text-left transition-colors hover:bg-surface-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40"
    >
      <span className="relative flex w-4 flex-none flex-col items-center pt-2">
        <span
          className="flex h-4 w-4 flex-none items-center justify-center rounded-full text-[8px] font-bold tabular-nums text-white"
          style={{ background: funnelTint(stage.overallPct) }}
        >
          {index + 1}
        </span>
        {!last && <span className="w-px flex-1 bg-surface-200" />}
      </span>
      <span className="min-w-0 flex-1 pb-2 pt-2">
        <span className="flex items-baseline gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[10px] font-semibold uppercase tracking-wide text-surface-600">
            {stage.label}
          </span>
          <span className="text-[13px] font-bold leading-4 tabular-nums text-surface-900">
            {stage.count}
          </span>
          <span className="w-8 text-right text-[10px] font-semibold tabular-nums text-surface-500">
            {stage.overallPct}%
          </span>
        </span>
        <span className="mt-1 flex items-center gap-2">
          <span className="block h-1 flex-1 bg-surface-100">
            <span
              className="block h-1"
              style={{
                width: `${stage.overallPct}%`,
                background: funnelTint(stage.overallPct),
              }}
            />
          </span>
          {delta && (
            <span
              title={delta.title}
              className="flex-none text-[10px] font-semibold tabular-nums text-surface-400"
            >
              {delta.text}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

function ConversionPipelineSteps({
  stages,
  onOpen,
}: {
  stages: FunnelStage[];
  onOpen: (to: string) => void;
}) {
  return (
    <>
      <div className="hidden items-stretch px-2 py-2.5 md:flex">
        {stages.map((stage, i) => (
          <StepChevron
            key={stage.key}
            stage={stage}
            prev={stages[i - 1]}
            index={i}
            onOpen={onOpen}
          />
        ))}
      </div>
      <div className="py-1 md:hidden">
        {stages.map((stage, i) => (
          <StepListRow
            key={stage.key}
            stage={stage}
            prev={stages[i - 1]}
            index={i}
            last={i === stages.length - 1}
            onOpen={onOpen}
          />
        ))}
      </div>
    </>
  );
}

// ===========================================================================
// 1c — CONVERSION PIPELINE · VARIANT 3  (centered classic funnel)
// ===========================================================================
// A classic stacked funnel: one rounded bar per stage, centred and narrowing as
// the funnel descends. Bar width is driven by the stage's own percentage on a
// square-root scale with a floor, so every bar can still carry its label and
// count inline — the numbers printed are the exact, unmodified values.
const BAR_H = 32; // px — one bar; seven of them stay compact
const BAR_MIN_W = 46; // % — floor so the smallest stage still holds its label

const barWidth = (pct: number) =>
  BAR_MIN_W +
  (100 - BAR_MIN_W) * Math.sqrt(Math.min(100, Math.max(0, pct)) / 100);

// The head of the funnel is the baseline everything else is measured against, so
// it takes the deep neutral; the rest of the body stays in one red family.
const BAR_HEAD = '#202020';
const BAR_BODY_LIGHT = [206, 52, 56]; // brand-500 — the thinnest stages
const BAR_BODY_DEEP = [138, 30, 34]; // brand-800 — the fullest stages

function barColor(pct: number, first: boolean): string {
  if (first) return BAR_HEAD;
  const t = Math.sqrt(Math.min(100, Math.max(0, pct)) / 100);
  const [r, g, b] = BAR_BODY_DEEP.map((deep, i) =>
    Math.round(BAR_BODY_LIGHT[i] + (deep - BAR_BODY_LIGHT[i]) * t),
  );
  return `rgb(${r}, ${g}, ${b})`;
}

function FunnelBarStage({
  stage,
  first,
  onOpen,
}: {
  stage: FunnelStage;
  first: boolean;
  onOpen: (to: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(stage.to)}
      title={stage.hint}
      aria-label={stageAria(stage)}
      className="group relative flex w-full items-center justify-center px-6 py-[3px] focus-visible:outline-none sm:px-7"
    >
      <span
        className="flex items-center justify-between rounded-lg px-3 transition duration-150 group-hover:brightness-110 group-focus-visible:ring-2 group-focus-visible:ring-brand-500/50 group-focus-visible:ring-offset-1 sm:px-3.5"
        style={{
          width: `${barWidth(stage.overallPct)}%`,
          height: BAR_H,
          background: barColor(stage.overallPct, first),
        }}
      >
        <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-white sm:text-[11px]">
          {stage.label}
        </span>
        <span className="ml-3 flex flex-none flex-col items-end">
          <span className="text-[14px] font-bold leading-4 tabular-nums text-white">
            {stage.count}
          </span>
          <span className="text-[9px] font-semibold leading-3 tabular-nums text-white/70">
            {stage.overallPct}%
          </span>
        </span>
      </span>
      <ChevronRight className="pointer-events-none absolute right-1.5 h-3.5 w-3.5 text-surface-300 transition group-hover:translate-x-0.5 group-hover:text-surface-500 sm:right-2" />
    </button>
  );
}

function ConversionPipelineLayers({
  stages,
  onOpen,
}: {
  stages: FunnelStage[];
  onOpen: (to: string) => void;
}) {
  return (
    <div className="py-3">
      {stages.map((stage, i) => (
        <FunnelBarStage
          key={stage.key}
          stage={stage}
          first={i === 0}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Variant switch — prototype only. Every variant renders the SAME stages array
// with the same click-through targets; only the drawing changes.
// ---------------------------------------------------------------------------
const DASHBOARD_VARIANTS = ['1', '2', '3'] as const;
type DashboardVariant = (typeof DASHBOARD_VARIANTS)[number];

// Dashboard 1 is the default. The pick is remembered for the browser session
// only, so clicking a stage through to its list and coming back keeps the
// variant under review instead of snapping back to 1.
const VARIANT_KEY = 'flowtech.dashboard.variant';
function readVariant(): DashboardVariant {
  try {
    const stored = window.sessionStorage.getItem(VARIANT_KEY);
    if (DASHBOARD_VARIANTS.includes(stored as DashboardVariant))
      return stored as DashboardVariant;
  } catch {
    // sessionStorage can be unavailable (private mode) — fall through to default.
  }
  return '1';
}

function ConversionPipelineView({
  variant,
  stages,
  onOpen,
}: {
  variant: DashboardVariant;
  stages: FunnelStage[];
  onOpen: (to: string) => void;
}) {
  if (variant === '2')
    return <ConversionPipelineSteps stages={stages} onOpen={onOpen} />;
  if (variant === '3')
    return <ConversionPipelineLayers stages={stages} onOpen={onOpen} />;
  return <ConversionPipelineFunnel stages={stages} onOpen={onOpen} />;
}

/** Compact segmented control — deliberately quiet, this is a review aid. */
function VariantTabs({
  value,
  onChange,
}: {
  value: DashboardVariant;
  onChange: (v: DashboardVariant) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Dashboard layout variant"
      className="inline-flex items-center gap-0.5 self-start rounded-md border border-surface-200 bg-white p-0.5 shadow-sm"
    >
      {DASHBOARD_VARIANTS.map((v) => {
        const active = v === value;
        return (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(v)}
            className={classNames(
              'rounded px-2.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
              active
                ? 'bg-brand-500 text-white'
                : 'text-surface-500 hover:bg-surface-50 hover:text-surface-800'
            )}
          >
            Dashboard {v}
          </button>
        );
      })}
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
  // Prototype-only: which pipeline visualisation to draw. Data is identical
  // across all three — only the rendering differs.
  const [variant, setVariantState] = useState<DashboardVariant>(readVariant);
  const setVariant = (v: DashboardVariant) => {
    setVariantState(v);
    try {
      window.sessionStorage.setItem(VARIANT_KEY, v);
    } catch {
      // Non-fatal — the switcher still works, it just will not be remembered.
    }
  };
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

  const funnelCard = (
    <DashSection
      title="Conversion Pipeline"
      icon={<Filter className="h-3.5 w-3.5 text-brand-500" />}
      meta={<span className="tabular-nums">% of total inquiries received</span>}
    >
      <ConversionPipelineView variant={variant} stages={funnel} onOpen={onOpen} />
    </DashSection>
  );

  const overdueCard = (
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
  );

  const actionCard = (
    <DashSection
      title="Action Required"
      icon={<ListChecks className="h-3.5 w-3.5 text-amber-500" />}
      meta={
        <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
          <AlertTriangle className="h-3.5 w-3.5" />
          {actionTotal} {actionTotal === 1 ? 'item' : 'items'} pending
        </span>
      }
    >
      <ActionList rows={actions} onOpen={onOpen} />
    </DashSection>
  );

  return (
    <>
      <PageHeader
        dense
        title="Operations Dashboard"
        description={`Pipeline health and tasks requiring attention · ${scopeLabel(globalF.filter)}`}
        actions={<GlobalFilters state={globalF} branchOptions={branchOptions} />}
      />

      {noOffice ? (
        <NoOfficeAssigned />
      ) : (
        <div className="flex flex-col gap-3">
          {/* Prototype layout switcher — UI variants only, same data throughout. */}
          <VariantTabs value={variant} onChange={setVariant} />

          {variant === '3' ? (
            <>
              {/* 1 — CONVERSION PIPELINE + 3 — ACTION REQUIRED, side by side. */}
              <div className="grid grid-cols-1 gap-3 min-[1180px]:grid-cols-[67fr_33fr]">
                {funnelCard}
                {actionCard}
              </div>

              {/* 2 — OVERDUE TASKS, full width beneath both. */}
              {overdueCard}
            </>
          ) : (
            <>
              {/* 1 — CONVERSION PIPELINE — the primary view, first on the page. */}
              {funnelCard}

              {/* 2 — OVERDUE TASKS + 3 — ACTION REQUIRED */}
              <div className="grid grid-cols-1 gap-3 min-[1180px]:grid-cols-[62fr_38fr]">
                {overdueCard}
                {actionCard}
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
