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
import type { LimitationKind, ProductLimitation } from '@/types';
import { downloadCSV } from '@/lib/format';
import { usePaginated, useSimulatedLoading } from '@/lib/hooks';
import { IconBtn } from './ItemMaster';

const KIND_META: Record<LimitationKind, { label: string; tone: 'red' | 'amber' | 'blue' }> = {
  restriction: { label: 'Restriction', tone: 'red' },
  limitation: { label: 'Limitation', tone: 'amber' },
  recommendation: { label: 'Recommendation', tone: 'blue' },
};

const empty = (): ProductLimitation => ({
  id: '',
  scope: 'group',
  targetId: '',
  kind: 'limitation',
  title: '',
  detail: '',
  active: true,
  updatedAt: new Date().toISOString().slice(0, 10),
  updatedBy: '',
});

export default function ProductLimitations() {
  const {
    productLimitations,
    itemGroups,
    itemCodes,
    upsertProductLimitation,
    currentUser,
    can,
    addToast,
  } = useApp();

  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [scope, setScope] = useState('');
  const [editing, setEditing] = useState<ProductLimitation | null>(null);
  const [viewing, setViewing] = useState<ProductLimitation | null>(null);
  const [isNew, setIsNew] = useState(false);

  const loading = useSimulatedLoading([]);

  const groupById = useMemo(() => new Map(itemGroups.map((g) => [g.id, g])), [itemGroups]);
  const codeById = useMemo(() => new Map(itemCodes.map((c) => [c.id, c])), [itemCodes]);

  const targetName = (l: ProductLimitation) =>
    l.scope === 'group'
      ? groupById.get(l.targetId)?.name ?? '—'
      : (() => {
          const c = codeById.get(l.targetId);
          return c ? `${c.code} — ${c.name}` : '—';
        })();

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return productLimitations.filter((l) => {
      if (kind && l.kind !== kind) return false;
      if (scope && l.scope !== scope) return false;
      if (s && !`${l.title} ${l.detail} ${targetName(l)} ${l.parameter ?? ''}`.toLowerCase().includes(s))
        return false;
      return true;
    });
  }, [productLimitations, search, kind, scope, groupById, codeById]);

  const { page, pageSize, setPage, setPageSize, pageRows, total } = usePaginated(filtered);

  const chips: FilterChip[] = [];
  if (kind) chips.push({ key: 'k', label: `Type: ${kind}`, onRemove: () => setKind('') });
  if (scope) chips.push({ key: 's', label: `Applies to: ${scope}`, onRemove: () => setScope('') });
  if (search) chips.push({ key: 'q', label: `Search: "${search}"`, onRemove: () => setSearch('') });

  const exportCSV = () => {
    const header = ['Type', 'Title', 'Applies to', 'Target', 'Parameter', 'Min', 'Max', 'Unit', 'Detail', 'Status'];
    const rows = filtered.map((l) => [
      KIND_META[l.kind].label,
      l.title,
      l.scope,
      targetName(l),
      l.parameter ?? '',
      l.minValue ?? '',
      l.maxValue ?? '',
      l.unit ?? '',
      l.detail,
      l.active ? 'Active' : 'Retired',
    ]);
    downloadCSV('product-limitations.csv', [header, ...rows]);
    addToast({ type: 'success', title: 'Export complete', message: `${filtered.length} rules exported.` });
  };

  const columns: Column<ProductLimitation>[] = [
    {
      key: 'kind',
      header: 'Type',
      width: '132px',
      sticky: 'left',
      sortValue: (r) => r.kind,
      render: (r) => <StatusBadge tone={KIND_META[r.kind].tone} label={KIND_META[r.kind].label} />,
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
              <Paperclip className="h-3.5 w-3.5 text-surface-400" />
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'target',
      header: 'Applies to',
      width: '210px',
      truncate: true,
      title: (r) => targetName(r),
      render: (r) => (
        <span className="text-surface-700">
          <span className="chip mr-1 text-[11px]">{r.scope === 'group' ? 'Group' : 'Item'}</span>
          {targetName(r)}
        </span>
      ),
    },
    {
      key: 'param',
      header: 'Parameter',
      width: '150px',
      truncate: true,
      render: (r) => (
        <span className="text-surface-600">
          {r.parameter ?? '—'}
          {(r.minValue || r.maxValue) && (
            <span className="ml-1 text-surface-400">
              ({r.minValue ?? '…'}–{r.maxValue ?? '…'} {r.unit ?? ''})
            </span>
          )}
        </span>
      ),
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

  return (
    <>
      <PageHeader
        title="Product Limitations & Restrictions"
        description="The authoritative source for product suitability, substitution and rejection — used ahead of the catalogue, which may not be current."
        crumbs={[{ label: 'Master' }, { label: 'Product Limitations' }]}
        actions={
          <>
            {can('product_limitations', 'download') && (
              <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportCSV}>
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
        }
      />

      <div className="card">
        <div className="border-b border-surface-100 p-4">
          <FilterBar chips={chips} onClearAll={() => { setKind(''); setScope(''); setSearch(''); }}>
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
              options={Object.entries(KIND_META).map(([k, v]) => ({ value: k, label: v.label }))}
            />
            <FilterSelect
              value={scope}
              onChange={setScope}
              placeholder="Group or item"
              options={[
                { value: 'group', label: 'Item group' },
                { value: 'item', label: 'Item code' },
              ]}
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

      <Modal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing?.title}
        subtitle={viewing ? KIND_META[viewing.kind].label : ''}
        size="lg"
      >
        {viewing && (
          <DescList
            items={[
              { label: 'Applies to', value: targetName(viewing) },
              { label: 'Parameter', value: viewing.parameter ?? '—' },
              {
                label: 'Bounds',
                value:
                  viewing.minValue || viewing.maxValue
                    ? `${viewing.minValue ?? '…'} – ${viewing.maxValue ?? '…'} ${viewing.unit ?? ''}`
                    : '—',
              },
              { label: 'Detail', value: viewing.detail },
              { label: 'Suggested alternative', value: viewing.suggestedAlternative ?? '—' },
              { label: 'Document', value: viewing.documentName ?? 'None attached' },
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

  const submit = () => {
    const e: Record<string, string> = {};
    if (!form.title.trim()) e.title = 'Title is required';
    if (!form.targetId) e.targetId = 'Choose the group or item this applies to';
    if (!form.detail.trim()) e.detail = 'Describe the rule';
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
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField
          label="Type"
          required
          value={form.kind}
          options={Object.entries(KIND_META).map(([k, v]) => ({ value: k, label: v.label }))}
          onChange={(e) => set('kind', e.target.value as LimitationKind)}
        />
        <SelectField
          label="Applies to"
          required
          value={form.scope}
          options={[
            { value: 'group', label: 'An item group (whole family)' },
            { value: 'item', label: 'A single item code' },
          ]}
          onChange={(e) => {
            set('scope', e.target.value as 'group' | 'item');
            set('targetId', '');
          }}
        />
        <SelectField
          wrapClassName="sm:col-span-2"
          label={form.scope === 'group' ? 'Item Group' : 'Item Code'}
          required
          value={form.targetId}
          error={errors.targetId}
          placeholder="Select…"
          options={form.scope === 'group' ? groups : codes}
          onChange={(e) => set('targetId', e.target.value)}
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
          label="Unit"
          value={form.unit ?? ''}
          placeholder="e.g. µS/cm"
          onChange={(e) => set('unit', e.target.value)}
        />
        <TextField
          label="Minimum"
          value={form.minValue ?? ''}
          onChange={(e) => set('minValue', e.target.value)}
        />
        <TextField
          label="Maximum"
          value={form.maxValue ?? ''}
          onChange={(e) => set('maxValue', e.target.value)}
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
          placeholder="e.g. Flowtech Flow-Range Table.xlsx"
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
