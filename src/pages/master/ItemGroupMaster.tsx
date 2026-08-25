import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Pencil, Eye, Download, Sparkles } from 'lucide-react';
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
  SelectField,
  Toggle,
  type Column,
  type FilterChip,
} from '@/components/ui';
import { useApp } from '@/context/AppContext';
import type { DecodificationMaster, ItemGroup } from '@/types';
import { groupHasItemCodes, isPrefixTaken, nextItemCode } from '@/lib/itemCoding';
import { downloadCSV } from '@/lib/format';
import { NewProductFamily } from './NewProductFamily';
import { FamilyOverview } from './FamilyOverview';
import { usePaginated, useSimulatedLoading } from '@/lib/hooks';
import { IconBtn } from './ItemMaster';
import { VariantAxisFields } from './VariantAxisFields';

const emptyGroup = (): ItemGroup => ({
  id: '',
  categoryId: '',
  name: '',
  prefix: '',
  modelPrefix: '',
  nextSequence: 1,
  decodificationMasterId: null,
  variantAxis: { label: 'Line Size', kind: 'size', sizeStandard: 'DN' },
  active: true,
});

export default function ItemGroupMaster() {
  const {
    itemGroups,
    itemCategories,
    decodificationMasters,
    itemCodes,
    upsertItemGroup,
    can,
    addToast,
  } = useApp();

  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<ItemGroup | null>(null);
  const [viewing, setViewing] = useState<ItemGroup | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [wizard, setWizard] = useState(false);

  const loading = useSimulatedLoading([]);

  const categoryById = useMemo(
    () => new Map(itemCategories.map((c) => [c.id, c])),
    [itemCategories]
  );
  const masterById = useMemo(
    () => new Map(decodificationMasters.map((m) => [m.id, m])),
    [decodificationMasters]
  );
  const countByGroup = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of itemCodes) m.set(c.itemGroupId, (m.get(c.itemGroupId) ?? 0) + 1);
    return m;
  }, [itemCodes]);

  const categoryName = (id: string) => categoryById.get(id)?.name ?? '—';

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return itemGroups.filter((g) => {
      if (categoryId && g.categoryId !== categoryId) return false;
      if (status === 'active' && !g.active) return false;
      if (status === 'inactive' && g.active) return false;
      if (status === 'no_master' && g.decodificationMasterId) return false;
      if (s && !`${g.prefix} ${g.name} ${g.modelPrefix}`.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [itemGroups, search, categoryId, status]);

  const { page, pageSize, setPage, setPageSize, pageRows, total } = usePaginated(filtered);

  const chips: FilterChip[] = [];
  if (categoryId)
    chips.push({
      key: 'cat',
      label: `Category: ${categoryName(categoryId)}`,
      onRemove: () => setCategoryId(''),
    });
  if (status) chips.push({ key: 'st', label: `Status: ${status}`, onRemove: () => setStatus('') });
  if (search) chips.push({ key: 'q', label: `Search: "${search}"`, onRemove: () => setSearch('') });

  const clearAll = () => {
    setCategoryId('');
    setStatus('');
    setSearch('');
  };

  const exportCSV = () => {
    const header = ['Prefix', 'Product Family', 'Category', 'Catalogued By', 'Variant Type', 'Values From', 'Model Prefix', 'Item Codes', 'Next Code', 'Status'];
    const rows = filtered.map((g) => [
      g.prefix,
      g.name,
      categoryName(g.categoryId),
      g.variantAxis.label,
      g.variantAxis.kind,
      g.variantAxis.masterKey ? 'Datasheet' : 'Typed',
      g.modelPrefix,
      countByGroup.get(g.id) ?? 0,
      nextItemCode(g),
      g.active ? 'Active' : 'Inactive',
    ]);
    downloadCSV('item-group-master.csv', [header, ...rows]);
    addToast({ type: 'success', title: 'Export complete', message: `${filtered.length} groups exported to CSV.` });
  };

  const columns: Column<ItemGroup>[] = [
    {
      key: 'prefix',
      header: 'Prefix',
      width: '92px',
      sticky: 'left',
      sortValue: (r) => r.prefix,
      render: (r) => <span className="font-medium text-surface-800">{r.prefix}</span>,
    },
    {
      key: 'name',
      header: 'Product Family',
      truncate: true,
      title: (r) => r.name,
      sortValue: (r) => r.name,
      render: (r) => <span className="text-surface-700">{r.name}</span>,
    },
    {
      key: 'category',
      header: 'Category',
      width: '150px',
      truncate: true,
      sortValue: (r) => categoryName(r.categoryId),
      render: (r) => <span className="chip">{categoryName(r.categoryId)}</span>,
    },
    {
      key: 'axis',
      header: 'Catalogued By',
      width: '176px',
      truncate: true,
      sortValue: (r) => r.variantAxis.label,
      title: (r) =>
        `One item code per ${r.variantAxis.label.toLowerCase()} — ${
          r.variantAxis.masterKey
            ? "values come from this family's datasheet"
            : 'values are typed in by hand'
        }`,
      render: (r) => (
        <div className="leading-tight">
          <div className="text-surface-700">{r.variantAxis.label}</div>
          <div className="text-[11px] text-surface-400">
            {r.variantAxis.kind}
            {r.variantAxis.masterKey ? ' · from datasheet' : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'master',
      header: 'Decodification Master',
      width: '200px',
      truncate: true,
      render: (r) =>
        r.decodificationMasterId ? (
          <span className="text-surface-700">
            {masterById.get(r.decodificationMasterId)?.name ?? '—'}
          </span>
        ) : (
          <a
            href={`#/master/decodification?group=${r.id}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              navigate(`/master/decodification?group=${r.id}`);
            }}
            title="Author this family's datasheet"
            className="inline-flex"
          >
            <StatusBadge tone="amber" label="Author datasheet →" />
          </a>
        ),
    },
    {
      key: 'codes',
      header: 'Item Codes',
      width: '96px',
      align: 'right',
      sortValue: (r) => countByGroup.get(r.id) ?? 0,
      render: (r) => <span className="text-surface-600">{countByGroup.get(r.id) ?? 0}</span>,
    },
    {
      key: 'next',
      header: 'Next Code',
      width: '110px',
      render: (r) => <span className="text-surface-500">{nextItemCode(r)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      width: '104px',
      render: (r) => (
        <StatusBadge tone={r.active ? 'green' : 'gray'} label={r.active ? 'Active' : 'Inactive'} />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '84px',
      align: 'right',
      sticky: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <IconBtn title="View" onClick={() => setViewing(r)}>
            <Eye className="h-4 w-4" />
          </IconBtn>
          {can('item_group_master', 'edit') && (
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
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Item Group Master"
        description="Product families. Each owns its item-code series and the decodification master its codes inherit."
        crumbs={[{ label: 'Master' }, { label: 'Item Group Master' }]}
        actions={
          <>
            {can('item_group_master', 'download') && (
              <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportCSV}>
                Export CSV
              </Button>
            )}
            {can('item_group_master', 'create') && (
              <Button
                variant="secondary"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  setEditing(emptyGroup());
                  setIsNew(true);
                }}
              >
                Group only
              </Button>
            )}
            {can('item_group_master', 'create') && (
              <Button
                variant="primary"
                leftIcon={<Sparkles className="h-4 w-4" />}
                onClick={() => setWizard(true)}
              >
                New Product Family
              </Button>
            )}
          </>
        }
      />

      <div className="card">
        <div className="border-b border-surface-100 p-4">
          <FilterBar chips={chips} onClearAll={clearAll}>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search prefix, family…"
              className="w-full sm:w-72"
            />
            <FilterSelect
              value={categoryId}
              onChange={setCategoryId}
              placeholder="All categories"
              options={itemCategories.map((c) => ({ value: c.id, label: c.name }))}
            />
            <FilterSelect
              value={status}
              onChange={setStatus}
              placeholder="All statuses"
              options={[
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
                { value: 'no_master', label: 'Master not authored' },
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
          emptyTitle="No item groups found"
          emptyMessage="Try adjusting filters, or add a new product family."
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

      <FamilyOverview
        group={viewing}
        onClose={() => setViewing(null)}
        onEditMaster={(gid) => {
          setViewing(null);
          navigate(`/master/decodification?group=${gid}&edit=1`);
        }}
        onAddItem={(gid) => {
          setViewing(null);
          navigate(`/master/items?group=${gid}&add=1`);
        }}
      />

      <NewProductFamily open={wizard} onClose={() => setWizard(false)} />

      <GroupFormModal
        group={editing}
        isNew={isNew}
        categories={itemCategories.map((c) => ({ value: c.id, label: c.name }))}
        groups={itemGroups}
        masters={decodificationMasters}
        locked={editing ? groupHasItemCodes(editing.id, itemCodes) : false}
        onClose={() => setEditing(null)}
        onSave={(g) => {
          upsertItemGroup(g);
          addToast({
            type: 'success',
            title: isNew ? 'Item group added' : 'Item group updated',
            message: `${g.prefix} — ${g.name}`,
          });
          setEditing(null);
        }}
      />
    </>
  );
}

function GroupFormModal({
  group,
  isNew,
  categories,
  groups,
  masters,
  locked,
  onClose,
  onSave,
}: {
  group: ItemGroup | null;
  isNew: boolean;
  categories: { value: string; label: string }[];
  groups: ItemGroup[];
  masters: DecodificationMaster[];
  locked: boolean;
  onClose: () => void;
  onSave: (g: ItemGroup) => void;
}) {
  const [form, setForm] = useState<ItemGroup>(emptyGroup());
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (group) {
      setForm(group);
      setErrors({});
    }
  }, [group]);

  if (!group) return null;

  const set = <K extends keyof ItemGroup>(k: K, v: ItemGroup[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.name.trim()) e.name = 'Product family name is required';
    if (!form.categoryId) e.categoryId = 'Category is required';
    const prefix = form.prefix.trim().toUpperCase();
    if (!prefix) e.prefix = 'Prefix is required';
    else if (!/^[A-Z]{2,6}$/.test(prefix)) e.prefix = 'Prefix must be 2–6 letters';
    else if (isPrefixTaken(prefix, groups, form.id)) e.prefix = 'Prefix already in use';
    if (!form.modelPrefix.trim()) e.modelPrefix = 'Model prefix is required';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = () => {
    if (!validate()) return;
    const prefix = form.prefix.trim().toUpperCase();
    onSave({
      ...form,
      prefix,
      name: form.name.trim(),
      modelPrefix: form.modelPrefix.trim(),
      id: form.id || `igrp-${prefix.toLowerCase()}`,
    });
  };

  return (
    <Modal
      open={!!group}
      onClose={onClose}
      title={isNew ? 'Add Item Group' : 'Edit Item Group'}
      subtitle={isNew ? 'Create a new product family' : form.name}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit}>
            {isNew ? 'Add Group' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField
          label="Category"
          required
          value={form.categoryId}
          error={errors.categoryId}
          options={categories}
          placeholder="Select a category…"
          onChange={(e) => set('categoryId', e.target.value)}
        />
        <TextField
          label="Product Family"
          required
          value={form.name}
          error={errors.name}
          onChange={(e) => set('name', e.target.value)}
          placeholder="e.g. Vortex flowmeter"
        />
        <div>
          <TextField
            label="Prefix"
            required
            value={form.prefix}
            error={errors.prefix}
            disabled={!isNew && locked}
            onChange={(e) => set('prefix', e.target.value.toUpperCase())}
            placeholder="e.g. VTFM"
          />
          <p className="mt-1 text-xs text-surface-500">
            {!isNew && locked
              ? 'Locked — this series already has item codes.'
              : 'Two to six letters. Starts the item-code series.'}
          </p>
        </div>
        <div>
          <TextField
            label="Model Prefix"
            required
            value={form.modelPrefix}
            error={errors.modelPrefix}
            onChange={(e) => set('modelPrefix', e.target.value)}
            placeholder="e.g. FMIPL-VTFM-"
          />
          <p className="mt-1 text-xs text-surface-500">
            Head of the decodification number built on a quotation line.
          </p>
        </div>
        <div className="sm:col-span-2">
          <h4 className="mb-1 text-sm font-semibold text-surface-800">Item code variants</h4>
          <p className="mb-3 text-xs text-surface-500">
            What makes one item code in this family different from another. Every code
            released here is stamped on this factor, and its name is built from it.
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <VariantAxisFields
              value={form.variantAxis}
              master={masters.find((m) => m.id === form.decodificationMasterId) ?? null}
              locked={!isNew && locked}
              onChange={(v) => set('variantAxis', v)}
            />
          </div>
        </div>

        <div className="flex items-end pb-1">
          <Toggle
            checked={form.active}
            onChange={(v) => set('active', v)}
            label={form.active ? 'Active' : 'Inactive'}
          />
        </div>
      </div>
    </Modal>
  );
}
