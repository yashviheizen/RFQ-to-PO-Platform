import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Pencil, Eye, Download, Power, Sparkles, Search } from 'lucide-react';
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
  ConfirmDialog,
  DescList,
  type Column,
  type FilterChip,
} from '@/components/ui';
import { useApp } from '@/context/AppContext';
import { UNITS } from '@/lib/labels';
import type { GoodsType, ItemCode, ItemGroup } from '@/types';
import { describeSize } from '@/lib/size';
import { canReleaseItemCode, isSizeTaken, nextItemCode, resolveItemCode } from '@/lib/itemCoding';
import { classNames, downloadCSV, formatINR } from '@/lib/format';
import { usePaginated, useSimulatedLoading } from '@/lib/hooks';
import { NewProductFamily } from './NewProductFamily';
import { FamilyOverview } from './FamilyOverview';

// The editable shape. id and code are never user-supplied — releaseItemCode
// assigns them from the group's prefix and sequence (invariant R3).
interface ItemCodeDraft {
  itemGroupId: string;
  size: string;
  goodsType: GoodsType;
  name: string;
  hsnCode: string;
  unit: string;
  unitPrice: number;
  active: boolean;
}

const emptyDraft = (): ItemCodeDraft => ({
  itemGroupId: '',
  size: '',
  goodsType: 'finished',
  name: '',
  hsnCode: '',
  unit: 'Nos',
  unitPrice: 0,
  active: true,
});

export default function ItemMaster() {
  const {
    itemCodes,
    itemGroups,
    decodificationMasters,
    hsn,
    upsertItemCode,
    releaseItemCode,
    can,
    addToast,
  } = useApp();
  const [search, setSearch] = useState('');
  const [groupId, setGroupId] = useState('');
  const [status, setStatus] = useState('');
  const [goods, setGoods] = useState('');

  const groupById = useMemo(() => new Map(itemGroups.map((g) => [g.id, g])), [itemGroups]);
  const masterById = useMemo(
    () => new Map(decodificationMasters.map((m) => [m.id, m])),
    [decodificationMasters]
  );
  const groupName = (id: string) => groupById.get(id)?.name ?? '—';

  // Invariant R2: only groups with an active master can release a code.
  const releasableGroups = useMemo(
    () => itemGroups.filter((g) => canReleaseItemCode(g, decodificationMasters).ok),
    [itemGroups, decodificationMasters]
  );

  /** Invariant R10: the group moved to a different master after release. */
  const hasMasterMismatch = (c: ItemCode): boolean => {
    const g = groupById.get(c.itemGroupId);
    return !!g?.decodificationMasterId && g.decodificationMasterId !== c.decodificationMasterId;
  };

  const [editing, setEditing] = useState<ItemCode | null>(null);
  const [viewing, setViewing] = useState<ItemCode | null>(null);
  const [confirmItem, setConfirmItem] = useState<ItemCode | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [wizard, setWizard] = useState(false);
  const [familyView, setFamilyView] = useState<ItemGroup | null>(null);
  const [params, setParams] = useSearchParams();
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupFamily, setLookupFamily] = useState('');
  const [lookupSize, setLookupSize] = useState('');

  // Given a detected family and size, which finished-good code applies?
  const lookup = useMemo(
    () =>
      lookupFamily.trim()
        ? resolveItemCode(itemGroups, itemCodes, { family: lookupFamily, size: lookupSize || undefined })
        : null,
    [itemGroups, itemCodes, lookupFamily, lookupSize]
  );

  // Arriving from a family view: pre-filter to that group, optionally open Add.
  useEffect(() => {
    const gid = params.get('group');
    if (!gid) return;
    setGroupId(gid);
    if (params.get('add')) {
      setEditing(null);
      setIsNew(true);
      setFormOpen(true);
    }
    params.delete('group');
    params.delete('add');
    setParams(params, { replace: true });
  }, [params, setParams]);

  const loading = useSimulatedLoading([]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return itemCodes.filter((it) => {
      if (groupId && it.itemGroupId !== groupId) return false;
      if (goods && it.goodsType !== goods) return false;
      if (status === 'active' && !it.active) return false;
      if (status === 'inactive' && it.active) return false;
      if (s && !`${it.code} ${it.name} ${it.hsnCode} ${it.size}`.toLowerCase().includes(s))
        return false;
      return true;
    });
  }, [itemCodes, search, groupId, status, goods]);

  const { page, pageSize, setPage, setPageSize, pageRows, total } = usePaginated(filtered);

  const chips: FilterChip[] = [];
  if (groupId) chips.push({ key: 'grp', label: `Group: ${groupName(groupId)}`, onRemove: () => setGroupId('') });
  if (status) chips.push({ key: 'st', label: `Status: ${status}`, onRemove: () => setStatus('') });
  if (search) chips.push({ key: 'q', label: `Search: "${search}"`, onRemove: () => setSearch('') });

  const clearAll = () => {
    setGroupId('');
    setGoods('');
    setStatus('');
    setSearch('');
  };

  const openNew = () => {
    setEditing(null);
    setIsNew(true);
    setFormOpen(true);
  };
  const openEdit = (it: ItemCode) => {
    setEditing({ ...it });
    setIsNew(false);
    setFormOpen(true);
  };

  const toggleActive = (it: ItemCode) => {
    upsertItemCode({ ...it, active: !it.active });
    addToast({
      type: 'success',
      title: it.active ? 'Item deactivated' : 'Item activated',
      message: `${it.code} — ${it.name}`,
    });
    setConfirmItem(null);
  };

  const exportCSV = () => {
    const header = ['Item Code', 'Item Name', 'Item Group', 'Size', 'Goods Type', 'HSN Code', 'Unit', 'Unit Price', 'Status'];
    const rows = filtered.map((it) => [
      it.code,
      it.name,
      groupName(it.itemGroupId),
      it.size,
      it.goodsType === 'finished' ? 'Finished' : 'Semi-finished',
      it.hsnCode,
      it.unit,
      it.unitPrice,
      it.active ? 'Active' : 'Inactive',
    ]);
    downloadCSV('item-master.csv', [header, ...rows]);
    addToast({ type: 'success', title: 'Export complete', message: `${filtered.length} items exported to CSV.` });
  };

  const columns: Column<ItemCode>[] = [
    {
      key: 'code',
      header: 'Item Code',
      width: '118px',
      sticky: 'left',
      sortValue: (r) => r.code,
      render: (r) => <span className="font-medium text-surface-800">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Item Name / Description',
      truncate: true,
      title: (r) => r.name,
      sortValue: (r) => r.name,
      render: (r) => (
        <span className="flex items-center gap-1.5">
          <span className="text-surface-700">{r.name}</span>
          {hasMasterMismatch(r) && (
            <span title="This code's group now points at a different decodification master.">
              <StatusBadge tone="amber" label="Master moved" />
            </span>
          )}
        </span>
      ),
    },
    { key: 'group', header: 'Item Group', width: '160px', truncate: true, title: (r) => groupName(r.itemGroupId), sortValue: (r) => groupName(r.itemGroupId), render: (r) => (
      <button
        type="button"
        className="chip hover:bg-surface-200"
        title="See this whole family — its codes, datasheet and rules"
        onClick={(e) => {
          e.stopPropagation();
          setFamilyView(groupById.get(r.itemGroupId) ?? null);
        }}
      >
        {groupName(r.itemGroupId)}
      </button>
    ) },
    { key: 'size', header: 'Size', width: '120px', sortValue: (r) => r.size, title: (r) => describeSize(r.size), render: (r) => <span className="text-surface-700">{describeSize(r.size)}</span> },
    { key: 'goods', header: 'Goods', width: '116px', sortValue: (r) => r.goodsType, render: (r) => r.goodsType === 'finished' ? <StatusBadge tone="green" label="Finished" /> : <StatusBadge tone="amber" label="Semi-finished" /> },
    { key: 'hsn', header: 'HSN', width: '76px', render: (r) => <span className="text-surface-500">{r.hsnCode}</span> },
    { key: 'unit', header: 'Unit', width: '68px', render: (r) => r.unit },
    {
      key: 'price',
      header: 'Unit Price',
      width: '104px',
      align: 'right',
      sortValue: (r) => r.unitPrice,
      render: (r) => <span className="font-medium text-surface-800">{formatINR(r.unitPrice)}</span>,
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
      width: '108px',
      align: 'right',
      sticky: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <IconBtn title="View" onClick={() => setViewing(r)}>
            <Eye className="h-4 w-4" />
          </IconBtn>
          {can('item_master', 'edit') && (
            <IconBtn title="Edit" onClick={() => openEdit(r)}>
              <Pencil className="h-4 w-4" />
            </IconBtn>
          )}
          {can('item_master', 'edit') && (
            <IconBtn title={r.active ? 'Deactivate' : 'Activate'} onClick={() => setConfirmItem(r)}>
              <Power className={classNames('h-4 w-4', r.active ? 'text-emerald-500' : 'text-surface-400')} />
            </IconBtn>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Item Master"
        description="Catalogue of items available for quotations and sales orders."
        crumbs={[{ label: 'Master' }, { label: 'Item Master' }]}
        actions={
          <>
            {can('item_master', 'download') && (
              <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportCSV}>
                Export CSV
              </Button>
            )}
            <Button
              variant="secondary"
              leftIcon={<Search className="h-4 w-4" />}
              onClick={() => setLookupOpen((v) => !v)}
            >
              Find code
            </Button>
            {can('item_master', 'create') && (
              <Button variant="secondary" leftIcon={<Sparkles className="h-4 w-4" />} onClick={() => setWizard(true)}>
                New Product Family
              </Button>
            )}
            {can('item_master', 'create') && (
              <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={openNew}>
                Add Item
              </Button>
            )}
          </>
        }
      />

      {lookupOpen && (
        <div className="card mb-4 p-4">
          <div className="mb-2 text-sm font-medium text-surface-800">
            Find the finished-good code for a product and size
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <TextField
              label="Product / family as written in the enquiry"
              value={lookupFamily}
              placeholder="e.g. orifice plate"
              onChange={(e) => setLookupFamily(e.target.value)}
            />
            <TextField
              label="Size"
              value={lookupSize}
              placeholder="e.g. 100 NB or DN100"
              onChange={(e) => setLookupSize(e.target.value)}
            />
            <div className="flex items-end pb-1">
              {lookup && (
                <div className="text-sm">
                  {lookup.code ? (
                    <span className="font-medium text-emerald-700">
                      {lookup.code.code} — {lookup.code.name}
                    </span>
                  ) : (
                    <span className="text-amber-700">{lookup.reason}</span>
                  )}
                </div>
              )}
            </div>
          </div>
          {lookup?.code && (
            <p className="mt-2 text-xs text-surface-500">{lookup.reason}</p>
          )}
        </div>
      )}

      <div className="card">
        <div className="border-b border-surface-100 p-4">
          <FilterBar chips={chips} onClearAll={clearAll}>
            <SearchInput value={search} onChange={setSearch} placeholder="Search code, name, HSN…" className="w-full sm:w-72" />
            <FilterSelect
              value={groupId}
              onChange={setGroupId}
              placeholder="All groups"
              options={itemGroups.map((g) => ({ value: g.id, label: g.name }))}
            />
            <FilterSelect
              value={goods}
              onChange={setGoods}
              placeholder="Finished or semi"
              options={[
                { value: 'finished', label: 'Finished goods' },
                { value: 'semi_finished', label: 'Semi-finished' },
              ]}
            />
            <FilterSelect
              value={status}
              onChange={setStatus}
              placeholder="All statuses"
              options={[
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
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
          emptyTitle="No items found"
          emptyMessage="Try adjusting filters, or add a new item to the catalogue."
          emptyAction={
            can('item_master', 'create') ? (
              <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openNew}>
                Add Item
              </Button>
            ) : undefined
          }
        />
        {!loading && total > 0 && (
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        )}
      </div>

      {/* View modal */}
      <Modal open={!!viewing} onClose={() => setViewing(null)} title={viewing?.name} subtitle={viewing?.code} size="lg">
        {viewing && (
          <DescList
            items={[
              { label: 'Item Code', value: viewing.code },
              { label: 'Item Group', value: groupName(viewing.itemGroupId) },
              { label: 'Size', value: viewing.size },
              { label: 'HSN Code', value: viewing.hsnCode },
              { label: 'Unit', value: viewing.unit },
              { label: 'Unit Price', value: formatINR(viewing.unitPrice) },
              {
                label: 'Status',
                value: <StatusBadge tone={viewing.active ? 'green' : 'gray'} label={viewing.active ? 'Active' : 'Inactive'} />,
              },
              { label: 'Description', value: viewing.name },
            ]}
          />
        )}
      </Modal>

      <FamilyOverview
        group={familyView}
        onClose={() => setFamilyView(null)}
        onAddItem={(gid) => {
          setFamilyView(null);
          setGroupId(gid);
          openNew();
        }}
      />

      <NewProductFamily open={wizard} onClose={() => setWizard(false)} />

      {/* Edit / New modal */}
      <ItemFormModal
        open={formOpen}
        editing={editing}
        isNew={isNew}
        groups={releasableGroups}
        allGroups={itemGroups}
        masterNameOf={(id) => masterById.get(id ?? '')?.name ?? '—'}
        itemCodes={itemCodes}
        hsnOptions={hsn.filter((h) => h.active).map((h) => ({ value: h.code, label: `${h.code} — ${h.description.slice(0, 30)}…` }))}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onRelease={releaseItemCode}
        onUpdate={upsertItemCode}
        onSaved={(it) => {
          addToast({
            type: 'success',
            title: isNew ? 'Item added' : 'Item updated',
            message: `${it.code} — ${it.name}`,
          });
          setFormOpen(false);
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={!!confirmItem}
        onClose={() => setConfirmItem(null)}
        onConfirm={() => confirmItem && toggleActive(confirmItem)}
        title={confirmItem?.active ? 'Deactivate item?' : 'Activate item?'}
        message={
          confirmItem?.active
            ? `${confirmItem?.code} will be hidden from new quotations and sales orders.`
            : `${confirmItem?.code} will be available again for selection.`
        }
        confirmLabel={confirmItem?.active ? 'Deactivate' : 'Activate'}
        danger={confirmItem?.active}
      />
    </>
  );
}

export function IconBtn({
  children,
  onClick,
  title,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      className="rounded-lg p-1.5 text-surface-500 hover:bg-surface-100 hover:text-surface-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function ItemFormModal({
  open,
  editing,
  isNew,
  groups,
  allGroups,
  masterNameOf,
  itemCodes,
  hsnOptions,
  onClose,
  onRelease,
  onUpdate,
  onSaved,
}: {
  open: boolean;
  editing: ItemCode | null;
  isNew: boolean;
  groups: ItemGroup[];
  allGroups: ItemGroup[];
  masterNameOf: (id: string | null) => string;
  itemCodes: ItemCode[];
  hsnOptions: { value: string; label: string }[];
  onClose: () => void;
  onRelease: (draft: Omit<ItemCode, 'id' | 'code'>) => ItemCode;
  onUpdate: (c: ItemCode) => void;
  onSaved: (saved: ItemCode) => void;
}) {
  const [form, setForm] = useState<ItemCodeDraft>(emptyDraft());
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(
      editing
        ? {
            itemGroupId: editing.itemGroupId,
            size: editing.size,
            goodsType: editing.goodsType,
            name: editing.name,
            hsnCode: editing.hsnCode,
            unit: editing.unit,
            unitPrice: editing.unitPrice,
            active: editing.active,
          }
        : emptyDraft()
    );
  }, [open, editing]);

  if (!open) return null;

  const set = <K extends keyof ItemCodeDraft>(k: K, v: ItemCodeDraft[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  // On edit the group is fixed, so look it up across all groups — a group whose
  // master was since deactivated must still render its existing codes.
  const selectedGroup =
    (isNew ? groups : allGroups).find((g) => g.id === form.itemGroupId) ?? null;

  const displayCode = isNew
    ? selectedGroup
      ? nextItemCode(selectedGroup)
      : '—'
    : editing?.code ?? '—';

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.itemGroupId) e.itemGroupId = 'Item group is required';
    if (!form.size.trim()) e.size = 'Size is required';
    else if (isSizeTaken(form.itemGroupId, form.size, itemCodes, editing?.id))
      e.size = 'This size already has an item code in this group';
    if (!form.name.trim()) e.name = 'Item name is required';
    if (!form.hsnCode.trim()) e.hsnCode = 'HSN code is required';
    if (form.unitPrice <= 0) e.unitPrice = 'Unit price must be greater than 0';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = () => {
    if (!validate()) return;
    if (isNew) {
      if (!selectedGroup?.decodificationMasterId) return;
      // releaseItemCode assigns id + code and consumes the group's sequence (R3).
      onSaved(
        onRelease({
          itemGroupId: form.itemGroupId,
          decodificationMasterId: selectedGroup.decodificationMasterId,
          size: form.size.trim(),
          goodsType: form.goodsType,
          name: form.name.trim(),
          hsnCode: form.hsnCode,
          unit: form.unit,
          unitPrice: form.unitPrice,
          active: form.active,
        })
      );
      return;
    }
    if (!editing) return;
    // id, code, itemGroupId and decodificationMasterId are immutable on edit.
    const updated: ItemCode = {
      ...editing,
      size: form.size.trim(),
      goodsType: form.goodsType,
      name: form.name.trim(),
      hsnCode: form.hsnCode,
      unit: form.unit,
      unitPrice: form.unitPrice,
      active: form.active,
    };
    onUpdate(updated);
    onSaved(updated);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isNew ? 'Add Item' : 'Edit Item'}
      subtitle={isNew ? 'Release a new finished-good size' : editing?.code}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={isNew && groups.length === 0}>
            {isNew ? 'Add Item' : 'Save Changes'}
          </Button>
        </>
      }
    >
      {isNew && groups.length === 0 ? (
        <p className="text-sm text-amber-700">
          No item group has an active decodification master yet. Create the group and its
          master before releasing item codes.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            wrapClassName="sm:col-span-2"
            label="Item Group"
            required
            value={form.itemGroupId}
            error={errors.itemGroupId}
            disabled={!isNew}
            options={(isNew ? groups : allGroups).map((g) => ({
              value: g.id,
              label: `${g.name} (${g.prefix})`,
            }))}
            placeholder="Select a product family…"
            onChange={(e) => set('itemGroupId', e.target.value)}
          />

          {selectedGroup && (
            <div className="rounded-lg border border-surface-200 bg-surface-50 p-3 sm:col-span-2">
              <DescList
                items={[
                  {
                    label: 'Item Code',
                    value: <span className="font-medium text-surface-800">{displayCode}</span>,
                  },
                  {
                    label: 'Decodification Master',
                    value: masterNameOf(selectedGroup.decodificationMasterId),
                  },
                ]}
              />
              <p className="mt-2 text-xs text-surface-500">
                Generated from the group prefix and the next number in the series. Not editable.
              </p>
            </div>
          )}

          <TextField
            label="Size"
            required
            value={form.size}
            error={errors.size}
            onChange={(e) => set('size', e.target.value)}
            placeholder="e.g. DN50"
          />
          <SelectField
            label="Goods type"
            required
            value={form.goodsType}
            options={[
              { value: 'finished', label: 'Finished good — sellable on a quotation' },
              { value: 'semi_finished', label: 'Semi-finished — an input, not quoted' },
            ]}
            onChange={(e) => set('goodsType', e.target.value as GoodsType)}
          />
          <SelectField
            label="Unit"
            required
            value={form.unit}
            onChange={(e) => set('unit', e.target.value)}
            options={UNITS.map((u) => ({ value: u, label: u }))}
          />
          <TextField
            wrapClassName="sm:col-span-2"
            label="Item Name / Description"
            required
            value={form.name}
            error={errors.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="Full item description"
          />
          <SelectField
            label="HSN Code"
            required
            value={form.hsnCode}
            error={errors.hsnCode}
            onChange={(e) => set('hsnCode', e.target.value)}
            options={hsnOptions}
            placeholder="Select HSN…"
          />
          <TextField
            label="Unit Price (₹)"
            required
            type="number"
            value={form.unitPrice}
            error={errors.unitPrice}
            onChange={(e) => set('unitPrice', Number(e.target.value))}
          />
          <div className="flex items-end pb-1">
            <Toggle
              checked={form.active}
              onChange={(v) => set('active', v)}
              label={form.active ? 'Active' : 'Inactive'}
            />
          </div>
        </div>
      )}
    </Modal>
  );
}
