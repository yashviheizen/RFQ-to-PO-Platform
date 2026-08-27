import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Eye, Download, Power, Paperclip } from 'lucide-react';
import { PageHeader } from '@/layout/PageHeader';
import {
  Button,
  DataTable,
  StatusBadge,
  SearchInput,
  FilterBar,
  FilterSelect,
  Pagination,
  Modal,
  TextField,
  TextAreaField,
  SelectField,
  Toggle,
  DescList,
  type Column,
  type FilterChip,
} from '@/components/ui';
import { useApp } from '@/context/AppContext';
import type { LimitationKind, LimitOperator, ProductLimitation } from '@/types';
import { downloadCSV } from '@/lib/format';
import { usePaginated, useSimulatedLoading } from '@/lib/hooks';
import {
  formatBound,
  LIMITATION_LABEL,
  LIMITATION_RANK,
  LIMITATION_TONE,
} from '@/lib/limitations';
import { IconBtn } from './ItemMaster';
import { FlowSizingTable } from './FlowSizingTable';

const KIND_OPTIONS = (Object.keys(LIMITATION_LABEL) as LimitationKind[])
  .sort((a, b) => LIMITATION_RANK[a] - LIMITATION_RANK[b])
  .map((k) => ({ value: k, label: LIMITATION_LABEL[k] }));

const OPERATOR_LABEL: Record<LimitOperator, string> = {
  gte: 'At least (≥)',
  gt: 'Greater than (>)',
  lte: 'At most (≤)',
  lt: 'Less than (<)',
  range: 'Between (min–max)',
  max_only: 'Upper limit only',
  fixed: 'Fixed value',
  categorical: 'A named set of values',
  unspecified: 'Stated, but not quantified',
};

const empty = (): ProductLimitation => ({
  id: '',
  itemGroupId: '',
  kind: 'limitation',
  title: '',
  detail: '',
  active: true,
  updatedAt: new Date().toISOString().slice(0, 10),
  updatedBy: '',
});

type Tab = 'rules' | 'sizing';

export default function ProductLimitations() {
  const {
    productLimitations,
    flowSizingRanges,
    itemGroups,
    itemCodes,
    upsertProductLimitation,
    currentUser,
    can,
    addToast,
  } = useApp();

  const [tab, setTab] = useState<Tab>('rules');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [groupId, setGroupId] = useState('');
  const [editing, setEditing] = useState<ProductLimitation | null>(null);
  const [viewing, setViewing] = useState<ProductLimitation | null>(null);
  const [isNew, setIsNew] = useState(false);

  const loading = useSimulatedLoading([]);

  const groupById = useMemo(() => new Map(itemGroups.map((g) => [g.id, g])), [itemGroups]);
  const codeById = useMemo(() => new Map(itemCodes.map((c) => [c.id, c])), [itemCodes]);

  const targetName = (l: ProductLimitation) => {
    if (l.itemCodeId !== undefined) {
      const c = codeById.get(l.itemCodeId);
      return c ? `${c.code} — ${c.name}` : '—';
    }
    return l.itemGroupId === undefined ? '—' : groupById.get(l.itemGroupId)?.name ?? '—';
  };

  // Only the families that actually carry a rule — 18 of 35, since the guide
  // covers the measuring products and not their companions.
  const ruledGroups = useMemo(() => {
    const ids = new Set(productLimitations.flatMap((l) => (l.itemGroupId ? [l.itemGroupId] : [])));
    return itemGroups.filter((g) => ids.has(g.id));
  }, [productLimitations, itemGroups]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return productLimitations
      .filter((l) => {
        if (kind && l.kind !== kind) return false;
        if (groupId && l.itemGroupId !== groupId) return false;
        if (
          s &&
          !`${l.title} ${l.detail} ${targetName(l)} ${l.parameter ?? ''} ${l.qualifier ?? ''}`
            .toLowerCase()
            .includes(s)
        )
          return false;
        return true;
      })
      .sort(
        (a, b) =>
          LIMITATION_RANK[a.kind] - LIMITATION_RANK[b.kind] ||
          targetName(a).localeCompare(targetName(b))
      );
  }, [productLimitations, search, kind, groupId, groupById, codeById]);

  const { page, pageSize, setPage, setPageSize, pageRows, total } = usePaginated(filtered);

  const chips: FilterChip[] = [];
  if (kind)
    chips.push({
      key: 'k',
      label: `Type: ${LIMITATION_LABEL[kind as LimitationKind]}`,
      onRemove: () => setKind(''),
    });
  if (groupId)
    chips.push({
      key: 'g',
      label: `Product: ${groupById.get(groupId)?.name ?? groupId}`,
      onRemove: () => setGroupId(''),
    });
  if (search) chips.push({ key: 'q', label: `Search: "${search}"`, onRemove: () => setSearch('') });

  const exportCSV = () => {
    const header = [
      'Type',
      'Title',
      'Applies to',
      'Parameter',
      'Qualifier',
      'Bound',
      'Detail',
      'Source',
      'Status',
    ];
    const rows = filtered.map((l) => [
      LIMITATION_LABEL[l.kind],
      l.title,
      targetName(l),
      l.parameter ?? '',
      l.qualifier ?? '',
      formatBound(l) ?? '',
      l.detail,
      l.documentName ?? '',
      l.active ? 'Active' : 'Retired',
    ]);
    downloadCSV('product-limitations.csv', [header, ...rows]);
    addToast({
      type: 'success',
      title: 'Export complete',
      message: `${filtered.length} rules exported.`,
    });
  };

  const columns: Column<ProductLimitation>[] = [
    {
      key: 'kind',
      header: 'Type',
      width: '138px',
      sticky: 'left',
      sortValue: (r) => LIMITATION_RANK[r.kind],
      render: (r) => <StatusBadge tone={LIMITATION_TONE[r.kind]} label={LIMITATION_LABEL[r.kind]} />,
    },
    {
      key: 'title',
      header: 'Rule',
      truncate: true,
      title: (r) => r.title,
      sortValue: (r) => r.title,
      render: (r) => (
        <span className="flex items-center gap-1.5">
          <span className="font-medium text-surface-800">{r.title}</span>
          {r.documentName && (
            <span title={r.documentName}>
              <Paperclip className="h-3.5 w-3.5 flex-none text-surface-400" />
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'target',
      header: 'Applies to',
      width: '230px',
      truncate: true,
      title: (r) => targetName(r),
      // Nearly every rule is a family rule, so only the exception is marked.
      render: (r) => (
        <span className="text-surface-700">
          {r.itemCodeId !== undefined && <span className="chip mr-1 text-[11px]">Item</span>}
          {targetName(r)}
        </span>
      ),
    },
    {
      key: 'param',
      header: 'Bound',
      width: '200px',
      truncate: true,
      title: (r) => [r.parameter, r.qualifier, formatBound(r)].filter(Boolean).join(' · '),
      // The title column already carries 'parameter — qualifier' for every
      // rule that has one, so repeat it here only when it does not.
      render: (r) => {
        const bound = formatBound(r);
        const label = r.parameter !== undefined && !r.title.startsWith(r.parameter) ? r.parameter : null;
        if (bound === null && label === null) return <span className="text-surface-400">—</span>;
        return (
          <span className="text-surface-600">
            {label && <span className="mr-1">{label}</span>}
            {bound && <span className="tabular-nums font-medium text-surface-800">{bound}</span>}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      width: '96px',
      render: (r) => (
        <StatusBadge tone={r.active ? 'green' : 'gray'} label={r.active ? 'Active' : 'Retired'} />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '108px',
      align: 'right',
      sticky: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <IconBtn title="View" onClick={() => setViewing(r)}>
            <Eye className="h-4 w-4" />
          </IconBtn>
          {can('product_limitations', 'edit') && (
            <IconBtn
              title="Edit"
              onClick={() => {
                setEditing({ ...r });
                setIsNew(false);
              }}
            >
              <Pencil className="h-4 w-4" />
            </IconBtn>
          )}
          {can('product_limitations', 'edit') && (
            <IconBtn
              title={r.active ? 'Retire' : 'Reinstate'}
              onClick={() => {
                upsertProductLimitation({ ...r, active: !r.active });
                addToast({
                  type: 'success',
                  title: r.active ? 'Rule retired' : 'Rule reinstated',
                  message: r.title,
                });
              }}
            >
              <Power className="h-4 w-4" />
            </IconBtn>
          )}
        </div>
      ),
    },
  ];

  const TABS: { key: Tab; label: string; count: number }[] = [
    { key: 'rules', label: 'Rules', count: productLimitations.length },
    { key: 'sizing', label: 'Flow sizing', count: flowSizingRanges.length },
  ];

  return (
    <>
      <PageHeader
        title="Product Limitations & Restrictions"
        description="The authoritative source for product suitability, substitution and rejection — used ahead of the catalogue, which may not be current."
        crumbs={[{ label: 'Master' }, { label: 'Product Limitations' }]}
        actions={
          tab === 'rules' ? (
            <>
              {can('product_limitations', 'download') && (
                <Button
                  variant="secondary"
                  leftIcon={<Download className="h-4 w-4" />}
                  onClick={exportCSV}
                >
                  Export CSV
                </Button>
              )}
              {can('product_limitations', 'create') && (
                <Button
                  variant="primary"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => {
                    setEditing(empty());
                    setIsNew(true);
                  }}
                >
                  Add Rule
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      <div className="mb-4 flex gap-1 border-b border-surface-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={
              t.key === tab
                ? '-mb-px border-b-2 border-brand-600 px-3 py-2 text-sm font-medium text-brand-700'
                : '-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-surface-600 hover:text-surface-800'
            }
          >
            {t.label}
            <span className="ml-1.5 text-xs text-surface-400">{t.count}</span>
          </button>
        ))}
      </div>

      {tab === 'sizing' ? (
        <FlowSizingTable
          onExported={(count) =>
            addToast({
              type: 'success',
              title: 'Export complete',
              message: `${count} sizing bands exported.`,
            })
          }
        />
      ) : (
        <div className="card">
          <div className="border-b border-surface-100 p-4">
            <FilterBar
              chips={chips}
              onClearAll={() => {
                setKind('');
                setGroupId('');
                setSearch('');
              }}
            >
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Search rule, product, parameter…"
                className="w-full sm:w-80"
              />
              <FilterSelect
                value={kind}
                onChange={setKind}
                placeholder="All types"
                options={KIND_OPTIONS}
              />
              <FilterSelect
                value={groupId}
                onChange={setGroupId}
                placeholder="All products"
                options={ruledGroups.map((g) => ({ value: g.id, label: g.name }))}
              />
            </FilterBar>
          </div>

          <DataTable
            columns={columns}
            rows={pageRows}
            rowKey={(r) => r.id}
            loading={loading}
            onRowClick={(r) => setViewing(r)}
            emptyTitle="No rules found"
            emptyMessage="Add the limitations and restrictions that govern product selection."
          />
          {!loading && total > 0 && (
            <Pagination
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          )}
        </div>
      )}

      <Modal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing?.title}
        subtitle={viewing ? LIMITATION_LABEL[viewing.kind] : ''}
        size="lg"
      >
        {viewing && (
          <DescList
            items={[
              { label: 'Applies to', value: targetName(viewing) },
              { label: 'Parameter', value: viewing.parameter ?? '—' },
              { label: 'Applies when', value: viewing.qualifier ?? 'Always' },
              { label: 'Bound', value: formatBound(viewing) ?? '—' },
              { label: 'Detail', value: viewing.detail },
              { label: 'Suggested alternative', value: viewing.suggestedAlternative ?? '—' },
              { label: 'Source', value: viewing.documentName ?? 'None attached' },
              { label: 'Last updated', value: `${viewing.updatedAt} by ${viewing.updatedBy}` },
            ]}
          />
        )}
      </Modal>

      <RuleFormModal
        rule={editing}
        isNew={isNew}
        groups={itemGroups.map((g) => ({ value: g.id, label: g.name }))}
        codes={itemCodes.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` }))}
        onClose={() => setEditing(null)}
        onSave={(r) => {
          upsertProductLimitation({
            ...r,
            id: r.id || `lim-${Date.now()}`,
            updatedAt: new Date().toISOString().slice(0, 10),
            updatedBy: currentUser.fullName,
          });
          addToast({
            type: 'success',
            title: isNew ? 'Rule added' : 'Rule updated',
            message: r.title,
          });
          setEditing(null);
        }}
      />
    </>
  );
}

function RuleFormModal({
  rule,
  isNew,
  groups,
  codes,
  onClose,
  onSave,
}: {
  rule: ProductLimitation | null;
  isNew: boolean;
  groups: { value: string; label: string }[];
  codes: { value: string; label: string }[];
  onClose: () => void;
  onSave: (r: ProductLimitation) => void;
}) {
  const [form, setForm] = useState<ProductLimitation>(empty());
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (rule) {
      setForm(rule);
      setErrors({});
    }
  }, [rule]);

  if (!rule) return null;

  const set = <K extends keyof ProductLimitation>(k: K, v: ProductLimitation[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  // One target, chosen by which field is set — the form owns the exclusivity so
  // the saved rule can never name both.
  const scope: 'group' | 'item' = form.itemCodeId === undefined ? 'group' : 'item';
  const targetId = (scope === 'group' ? form.itemGroupId : form.itemCodeId) ?? '';
  const setScope = (next: 'group' | 'item') =>
    setForm((f) => ({
      ...f,
      itemGroupId: next === 'group' ? '' : undefined,
      itemCodeId: next === 'item' ? '' : undefined,
    }));
  const setTarget = (id: string) =>
    setForm((f) => ({
      ...f,
      itemGroupId: scope === 'group' ? id : undefined,
      itemCodeId: scope === 'item' ? id : undefined,
    }));

  // A number field that keeps '' distinct from 0 — a bound of zero is real.
  const setNumber = (k: 'minValue' | 'maxValue', raw: string) =>
    set(k, raw.trim() === '' ? undefined : Number(raw));

  const submit = () => {
    const e: Record<string, string> = {};
    if (!form.title.trim()) e.title = 'Title is required';
    if (!targetId) e.targetId = 'Choose the group or item this applies to';
    if (!form.detail.trim()) e.detail = 'Describe the rule';
    if (form.minValue !== undefined && Number.isNaN(form.minValue)) e.minValue = 'Not a number';
    if (form.maxValue !== undefined && Number.isNaN(form.maxValue)) e.maxValue = 'Not a number';
    setErrors(e);
    if (Object.keys(e).length) return;
    onSave({ ...form, title: form.title.trim(), detail: form.detail.trim() });
  };

  return (
    <Modal
      open={!!rule}
      onClose={onClose}
      title={isNew ? 'Add Rule' : 'Edit Rule'}
      subtitle={isNew ? 'A limitation, restriction or recommendation' : form.title}
      size="lg"
      // The rule form is longer than a short viewport: cap the dialog and scroll
      // the fields, so the title bar and Cancel / Save stay put instead of the
      // page scrolling behind the overlay. Add and Edit share this component.
      fitViewport
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit}>
            {isNew ? 'Add Rule' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
        <SelectField
          label="Type"
          required
          value={form.kind}
          options={KIND_OPTIONS}
          onChange={(e) => set('kind', e.target.value as LimitationKind)}
        />
        <SelectField
          label="Applies to"
          required
          value={scope}
          options={[
            { value: 'group', label: 'An item group (whole family)' },
            { value: 'item', label: 'A single item code' },
          ]}
          onChange={(e) => setScope(e.target.value as 'group' | 'item')}
        />
        <SelectField
          wrapClassName="sm:col-span-2"
          label={scope === 'group' ? 'Item Group' : 'Item Code'}
          required
          value={targetId}
          error={errors.targetId}
          placeholder="Select…"
          options={scope === 'group' ? groups : codes}
          onChange={(e) => setTarget(e.target.value)}
        />
        <TextField
          wrapClassName="sm:col-span-2"
          label="Title"
          required
          value={form.title}
          error={errors.title}
          placeholder="e.g. Requires a conductive fluid"
          onChange={(e) => set('title', e.target.value)}
        />
        <TextAreaField
          wrapClassName="sm:col-span-2"
          label="Detail"
          required
          rows={3}
          value={form.detail}
          error={errors.detail}
          placeholder="What the rule is, and what to do when it applies."
          onChange={(e) => set('detail', e.target.value)}
        />
        <TextField
          label="Parameter"
          value={form.parameter ?? ''}
          placeholder="e.g. Conductivity"
          onChange={(e) => set('parameter', e.target.value)}
        />
        <TextField
          label="Applies when"
          value={form.qualifier ?? ''}
          placeholder="e.g. PTFE-Lined, or Liquid service"
          onChange={(e) => set('qualifier', e.target.value)}
        />
        <SelectField
          label="Bound type"
          value={form.operator ?? ''}
          placeholder="No numeric bound"
          options={Object.entries(OPERATOR_LABEL).map(([v, label]) => ({ value: v, label }))}
          onChange={(e) =>
            set('operator', e.target.value === '' ? undefined : (e.target.value as LimitOperator))
          }
        />
        <TextField
          label="Unit"
          value={form.unit ?? ''}
          placeholder="e.g. µS/cm"
          onChange={(e) => set('unit', e.target.value)}
        />
        <TextField
          label="Minimum"
          type="number"
          value={form.minValue === undefined ? '' : String(form.minValue)}
          error={errors.minValue}
          onChange={(e) => setNumber('minValue', e.target.value)}
        />
        <TextField
          label="Maximum"
          type="number"
          value={form.maxValue === undefined ? '' : String(form.maxValue)}
          error={errors.maxValue}
          onChange={(e) => setNumber('maxValue', e.target.value)}
        />
        <TextField
          wrapClassName="sm:col-span-2"
          label="Bound in words"
          value={form.textValue ?? ''}
          placeholder="When the bound is not a number — 'VERTICAL ONLY, bottom-to-top flow'"
          onChange={(e) => set('textValue', e.target.value)}
        />
        <TextField
          wrapClassName="sm:col-span-2"
          label="Suggested alternative"
          value={form.suggestedAlternative ?? ''}
          placeholder="What to offer instead when this rules the product out"
          onChange={(e) => set('suggestedAlternative', e.target.value)}
        />
        <TextField
          wrapClassName="sm:col-span-2"
          label="Supporting document"
          value={form.documentName ?? ''}
          placeholder="e.g. Flowtech Product Limitations & Restrictions Guide"
          onChange={(e) => set('documentName', e.target.value)}
        />
        <div className="flex items-end pb-1">
          <Toggle
            checked={form.active}
            onChange={(v) => set('active', v)}
            label={form.active ? 'Active' : 'Retired'}
          />
        </div>
      </div>
    </Modal>
  );
}
