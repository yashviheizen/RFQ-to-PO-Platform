import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  Button,
  DataTable,
  FilterBar,
  FilterSelect,
  Pagination,
  SearchInput,
  StatusBadge,
  type Column,
  type FilterChip,
} from '@/components/ui';
import { useApp } from '@/context/AppContext';
import type { FlowSizingRange } from '@/types';
import { FLOW_UNIT_LABEL } from '@/lib/limitations';
import { downloadCSV } from '@/lib/format';
import { usePaginated } from '@/lib/hooks';

const PHASE_LABEL: Record<string, string> = {
  liquid: 'Liquid',
  gas: 'Gas',
  steam: 'Steam',
  solid: 'Solid',
};

/**
 * The flow-range bands the limitation guide defers to for "is this size right
 * for the duty". Read-only: it is a published reference table, and a band the
 * office can retype is a band that stops matching the manufacturer's.
 */
export function FlowSizingTable({ onExported }: { onExported: (count: number) => void }) {
  const { flowSizingRanges, itemGroups } = useApp();
  const [search, setSearch] = useState('');
  const [groupId, setGroupId] = useState('');
  const [phase, setPhase] = useState('');

  const groupById = useMemo(() => new Map(itemGroups.map((g) => [g.id, g])), [itemGroups]);

  // Only the eight families the sizing reference actually publishes.
  const sizedGroups = useMemo(() => {
    const ids = new Set(flowSizingRanges.map((r) => r.itemGroupId));
    return itemGroups.filter((g) => ids.has(g.id));
  }, [flowSizingRanges, itemGroups]);

  const phases = useMemo(
    () => [...new Set(flowSizingRanges.flatMap((r) => (r.phase ? [r.phase] : [])))],
    [flowSizingRanges]
  );

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return flowSizingRanges.filter((r) => {
      if (groupId && r.itemGroupId !== groupId) return false;
      if (phase && r.phase !== phase) return false;
      if (
        s &&
        !`${r.sizeLabel} ${r.variant ?? ''} ${groupById.get(r.itemGroupId)?.name ?? ''}`
          .toLowerCase()
          .includes(s)
      )
        return false;
      return true;
    });
  }, [flowSizingRanges, search, groupId, phase, groupById]);

  const { page, pageSize, setPage, setPageSize, pageRows, total } = usePaginated(filtered);

  const chips: FilterChip[] = [];
  if (groupId)
    chips.push({
      key: 'g',
      label: `Product: ${groupById.get(groupId)?.name ?? groupId}`,
      onRemove: () => setGroupId(''),
    });
  if (phase)
    chips.push({ key: 'p', label: `Service: ${PHASE_LABEL[phase]}`, onRemove: () => setPhase('') });
  if (search) chips.push({ key: 'q', label: `Search: "${search}"`, onRemove: () => setSearch('') });

  const exportCSV = () => {
    const header = [
      'Product',
      'Service',
      'Variant',
      'Size',
      'Condition',
      'Min flow',
      'Max flow',
      'Unit',
      'Min m3/h',
      'Max m3/h',
      'Temp °C',
      'Density kg/m³',
    ];
    const rows = filtered.map((r) => [
      groupById.get(r.itemGroupId)?.name ?? '',
      r.phase ? PHASE_LABEL[r.phase] : '',
      r.variant ?? '',
      r.sizeLabel,
      r.conditionLabel ?? '',
      r.minFlow,
      r.maxFlow,
      FLOW_UNIT_LABEL[r.flowUnit],
      r.minM3h ?? '',
      r.maxM3h ?? '',
      r.temperatureC ?? '',
      r.densityKgM3 ?? '',
    ]);
    downloadCSV('flow-sizing.csv', [header, ...rows]);
    onExported(filtered.length);
  };

  const columns: Column<FlowSizingRange>[] = [
    {
      key: 'group',
      header: 'Product',
      width: '190px',
      truncate: true,
      sticky: 'left',
      sortValue: (r) => groupById.get(r.itemGroupId)?.name ?? '',
      render: (r) => (
        <span className="text-surface-700">{groupById.get(r.itemGroupId)?.name ?? '—'}</span>
      ),
    },
    {
      key: 'size',
      header: 'Size',
      width: '150px',
      // Sort on the parsed bore, so 100NB does not land between 10NB and 15NB.
      sortValue: (r) => r.sizeNominalMm ?? Number.MAX_SAFE_INTEGER,
      render: (r) => <span className="font-medium text-surface-800">{r.sizeLabel}</span>,
    },
    {
      key: 'service',
      header: 'Service',
      width: '110px',
      render: (r) =>
        r.phase ? (
          <StatusBadge tone="teal" label={PHASE_LABEL[r.phase]} />
        ) : (
          <span className="text-surface-400">—</span>
        ),
    },
    {
      key: 'variant',
      header: 'Variant / condition',
      width: '190px',
      truncate: true,
      title: (r) => [r.variant, r.conditionLabel].filter(Boolean).join(' · '),
      render: (r) => (
        <span className="text-surface-600">
          {[r.variant, r.conditionLabel].filter(Boolean).join(' · ') || '—'}
        </span>
      ),
    },
    {
      key: 'range',
      header: 'Flow range',
      width: '190px',
      sortValue: (r) => r.minM3h ?? r.minFlow,
      render: (r) => (
        <span className="tabular-nums text-surface-800">
          {r.minFlow} – {r.maxFlow}{' '}
          <span className="text-surface-500">{FLOW_UNIT_LABEL[r.flowUnit]}</span>
        </span>
      ),
    },
    {
      key: 'conditions',
      header: 'At',
      width: '150px',
      render: (r) => (
        <span className="text-surface-500">
          {[
            r.temperatureC === undefined ? null : `${r.temperatureC} °C`,
            r.densityKgM3 === undefined ? null : `${r.densityKgM3} kg/m³`,
          ]
            .filter(Boolean)
            .join(', ') || '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-100 p-4">
        <FilterBar
          chips={chips}
          onClearAll={() => {
            setGroupId('');
            setPhase('');
            setSearch('');
          }}
        >
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search size or product…"
            className="w-full sm:w-72"
          />
          <FilterSelect
            value={groupId}
            onChange={setGroupId}
            placeholder="All products"
            options={sizedGroups.map((g) => ({ value: g.id, label: g.name }))}
          />
          <FilterSelect
            value={phase}
            onChange={setPhase}
            placeholder="All services"
            options={phases.map((p) => ({ value: p, label: PHASE_LABEL[p] }))}
          />
        </FilterBar>
        <Button
          variant="secondary"
          leftIcon={<Download className="h-4 w-4" />}
          onClick={exportCSV}
        >
          Export CSV
        </Button>
      </div>

      <p className="border-b border-surface-100 bg-surface-50 px-4 py-2 text-xs text-surface-600">
        Flowtech Flow Sizing Reference · {filtered.length} of {flowSizingRanges.length} bands.
        Steam bands are mass flow (kg/h) and carry the temperature and density they were rated at.
      </p>

      <DataTable
        columns={columns}
        rows={pageRows}
        rowKey={(r) => r.id}
        emptyTitle="No bands found"
        emptyMessage="No sizing band matches these filters."
      />
      {total > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      )}
    </div>
  );
}
