import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Pencil, Eye, Download, Power, Sparkles, ScanSearch, Search, ClipboardPaste } from 'lucide-react';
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
  FormSection,
  TextField,
  SelectField,
  Toggle,
  ConfirmDialog,
  DescList,
  DecodeModal,
  ModelNo,
  SearchSelect,
  type SearchOption,
  type Column,
  type FilterChip,
} from '@/components/ui';
import { useApp } from '@/context/AppContext';
import { UNITS } from '@/lib/labels';
import type { DecodificationMaster, GoodsType, Hsn, ItemCode, ItemGroup } from '@/types';
import { describeVariant } from '@/lib/size';
import {
  canReleaseItemCode,
  composeItemName,
  isVariantTaken,
  nextItemCode,
  resolveItemCode,
  variantOptions,
} from '@/lib/itemCoding';
import { itemModelNo, varyingSegments } from '@/lib/decodification';
import { hsnForItem, hsnOptionLabel, totalGstPct } from '@/lib/hsn';
import { classNames, downloadCSV, formatINR } from '@/lib/format';
import { usePaginated, useSimulatedLoading } from '@/lib/hooks';
import { NewProductFamily } from './NewProductFamily';
import { ItemBulkPaste } from './ItemBulkPaste';
import { FamilyOverview } from './FamilyOverview';

/**
 * The bands the Add / Edit Item form folds into. Which band each validation
 * error belongs to is declared here so a failed submit can open the band
 * holding it — a required field nobody can see is a dead end.
 */
type ItemFormBand = 'identity' | 'commercial' | 'config';

const ERROR_BAND: Record<string, ItemFormBand> = {
  itemGroupId: 'identity',
  variantValue: 'identity',
  name: 'identity',
  hsnId: 'commercial',
  unitPrice: 'commercial',
};

// The editable shape. id and code are never user-supplied — releaseItemCode
// assigns them from the group's prefix and sequence (invariant R3).
interface ItemCodeDraft {
  itemGroupId: string;
  variantValue: string;
  /** Option groups this code standardises differently from the datasheet. */
  defaults: Record<string, string>;
  goodsType: GoodsType;
  name: string;
  /** The HSN Master record this code classifies under; `hsnCode` mirrors its number. */
  hsnId: string;
  hsnCode: string;
  unit: string;
  unitPrice: number;
  active: boolean;
}

const emptyDraft = (): ItemCodeDraft => ({
  itemGroupId: '',
  variantValue: '',
  defaults: {},
  goodsType: 'finished',
  name: '',
  hsnId: '',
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

  /**
   * The decodification number every released code carries at its datasheet
   * defaults, plus which segments its own family varies on. Computed once for
   * the whole catalogue rather than per row.
   */
  const decoded = useMemo(() => {
    const byItem = new Map<string, string>();
    const byGroup = new Map<string, string[]>();
    for (const c of itemCodes) {
      const g = groupById.get(c.itemGroupId);
      const m = masterById.get(c.decodificationMasterId);
      if (!g || !m) continue;
      const no = itemModelNo(g, m, c);
      byItem.set(c.id, no);
      byGroup.set(c.itemGroupId, [...(byGroup.get(c.itemGroupId) ?? []), no]);
    }
    const varying = new Map<string, Set<number>>();
    for (const [gid, nos] of byGroup) varying.set(gid, varyingSegments(nos));
    return { byItem, varying };
  }, [itemCodes, groupById, masterById]);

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
  const [decoding, setDecoding] = useState<string | null>(null);
  const [confirmItem, setConfirmItem] = useState<ItemCode | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [wizard, setWizard] = useState(false);
  const [familyView, setFamilyView] = useState<ItemGroup | null>(null);
  const [params, setParams] = useSearchParams();
  const [lookupOpen, setLookupOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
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

  // Only active classifications can be linked to a new item; the number and its
  // description both match, since people search by either.
  const hsnPickerOptions: SearchOption[] = useMemo(
    () =>
      hsn
        .filter((h) => h.active)
        .map((h) => ({
          value: h.id,
          label: hsnOptionLabel(h),
          sublabel: h.internalCode,
          meta: `${totalGstPct(h)}%`,
          keywords: `${h.code} ${h.internalCode} ${h.description}`,
        })),
    [hsn]
  );

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return itemCodes.filter((it) => {
      if (groupId && it.itemGroupId !== groupId) return false;
      if (goods && it.goodsType !== goods) return false;
      if (status === 'active' && !it.active) return false;
      if (status === 'inactive' && it.active) return false;
      if (s && !`${it.code} ${it.name} ${it.hsnCode} ${it.variantValue} ${decoded.byItem.get(it.id) ?? ''}`.toLowerCase().includes(s))
        return false;
      return true;
    });
  }, [itemCodes, search, groupId, status, goods, decoded]);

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
    const header = ['Item Code', 'Item Name', 'Item Group', 'Variant', 'Axis', 'Decodification No.', 'Goods Type', 'HSN Code', 'Unit', 'Unit Price', 'Status'];
    const rows = filtered.map((it) => [
      it.code,
      it.name,
      groupName(it.itemGroupId),
      it.variantValue,
      groupById.get(it.itemGroupId)?.variantAxis.label ?? '',
      decoded.byItem.get(it.id) ?? '',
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
    { key: 'variant', header: 'Variant', width: '150px', sortValue: (r) => r.variantValue, title: (r) => {
      const g = groupById.get(r.itemGroupId);
      return g ? `${g.variantAxis.label}: ${describeVariant(g, r.variantValue)}` : r.variantValue;
    }, render: (r) => {
      const g = groupById.get(r.itemGroupId);
      return (
        <div className="leading-tight">
          <div className="text-surface-700">{g ? describeVariant(g, r.variantValue) : r.variantValue}</div>
          {g && <div className="text-[11px] text-surface-400">{g.variantAxis.label}</div>}
        </div>
      );
    } },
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
      width: '134px',
      align: 'right',
      sticky: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <IconBtn title="View" onClick={() => setViewing(r)}>
            <Eye className="h-4 w-4" />
          </IconBtn>
          <IconBtn
            title="Break down this decodification"
            onClick={() => setDecoding(decoded.byItem.get(r.id) ?? '')}
          >
            <ScanSearch className="h-4 w-4" />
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
              <Button
                variant="secondary"
                leftIcon={<ClipboardPaste className="h-4 w-4" />}
                onClick={() => setBulkOpen(true)}
              >
                Bulk Paste from Excel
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

      <DecodeModal
        open={decoding !== null}
        initial={decoding ?? ''}
        onClose={() => setDecoding(null)}
      />

      {/* View modal */}
      <ItemViewModal
        item={viewing}
        onClose={() => setViewing(null)}
        groupName={viewing ? groupName(viewing.itemGroupId) : ''}
        axisLabel={
          (viewing && groupById.get(viewing.itemGroupId)?.variantAxis.label) || 'Variant'
        }
        modelNo={(viewing && decoded.byItem.get(viewing.id)) || null}
        varying={viewing ? decoded.varying.get(viewing.itemGroupId) : undefined}
        hsnRecord={viewing ? hsnForItem(viewing, hsn) : undefined}
      />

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

      <ItemBulkPaste open={bulkOpen} onClose={() => setBulkOpen(false)} />

      {/* Edit / New modal */}
      <ItemFormModal
        open={formOpen}
        editing={editing}
        isNew={isNew}
        groups={releasableGroups}
        allGroups={itemGroups}
        masterNameOf={(id) => masterById.get(id ?? '')?.name ?? '—'}
        masters={decodificationMasters}
        itemCodes={itemCodes}
        hsnOptions={hsnPickerOptions}
        hsnRecords={hsn}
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

/**
 * Read-only view of one item code. The same three bands as the edit form, in the
 * same order, so the two screens read alike: what the code IS first, what it
 * costs second, and the sixty-character decodification number folded away until
 * asked for — it is the one field that used to push this dialog past the fold.
 */
function ItemViewModal({
  item,
  onClose,
  groupName,
  axisLabel,
  modelNo,
  varying,
  hsnRecord,
}: {
  item: ItemCode | null;
  onClose: () => void;
  groupName: string;
  axisLabel: string;
  modelNo: string | null;
  varying?: Set<number>;
  /** The linked HSN Master record, resolved by the page. */
  hsnRecord?: Hsn;
}) {
  const [bands, setBands] = useState({ identity: true, commercial: true, decode: false });
  const toggle = (k: keyof typeof bands) => setBands((b) => ({ ...b, [k]: !b[k] }));

  // Each item opens at the same starting shape rather than inheriting whatever
  // the previous one was left folded to.
  useEffect(() => {
    if (item) setBands({ identity: true, commercial: true, decode: false });
  }, [item?.id]);

  return (
    <Modal
      open={!!item}
      onClose={onClose}
      title={item?.name}
      subtitle={item?.code}
      size="lg"
      fitViewport
    >
      {item && (
        <div className="space-y-2">
          <FormSection
            title="Identity"
            summary={`${item.code} · ${groupName}`}
            open={bands.identity}
            onToggle={() => toggle('identity')}
            bodyClassName="p-3"
          >
            <DescList
              items={[
                { label: 'Item Code', value: item.code },
                { label: 'Item Group', value: groupName },
                { label: axisLabel, value: item.variantValue },
                {
                  label: 'Status',
                  value: (
                    <StatusBadge
                      tone={item.active ? 'green' : 'gray'}
                      label={item.active ? 'Active' : 'Inactive'}
                    />
                  ),
                },
              ]}
            />
            <div className="mt-3 border-t border-surface-100 pt-2">
              <div className="text-[11px] font-medium uppercase tracking-wide text-surface-400">
                Description
              </div>
              <p className="mt-0.5 text-[12px] text-surface-800">{item.name}</p>
            </div>
          </FormSection>

          <FormSection
            title="Classification &amp; pricing"
            summary={`${item.hsnCode}${hsnRecord ? ` · ${totalGstPct(hsnRecord)}% GST` : ''} · ${formatINR(item.unitPrice)} / ${item.unit}`}
            open={bands.commercial}
            onToggle={() => toggle('commercial')}
            bodyClassName="p-3"
          >
            <DescList
              items={[
                { label: 'HSN/SAC No.', value: item.hsnCode || '—' },
                {
                  label: 'HSN/SAC Description',
                  value: hsnRecord ? hsnRecord.description : <span className="text-surface-300">Not linked to the HSN master</span>,
                },
                {
                  label: 'Applicable Tax',
                  value: hsnRecord
                    ? `${totalGstPct(hsnRecord)}% GST${hsnRecord.cessPct ? ` + ${hsnRecord.cessPct}% cess` : ''}`
                    : '—',
                },
                { label: 'Unit', value: item.unit },
                { label: 'Unit Price', value: formatINR(item.unitPrice) },
              ]}
            />
          </FormSection>

          <FormSection
            title="Decodification"
            summary={modelNo ? 'Model number from the datasheet defaults' : 'Not decoded'}
            open={bands.decode}
            onToggle={() => toggle('decode')}
            bodyClassName="p-3"
          >
            <div className="text-[11px] font-medium uppercase tracking-wide text-surface-400">
              Decodification No.
            </div>
            <div className="mt-1">
              {modelNo ? (
                <ModelNo value={modelNo} varying={varying} />
              ) : (
                <span className="text-[12px] text-surface-800">—</span>
              )}
            </div>
          </FormSection>
        </div>
      )}
    </Modal>
  );
}

function ItemFormModal({
  open,
  editing,
  isNew,
  groups,
  allGroups,
  masterNameOf,
  masters,
  itemCodes,
  hsnOptions,
  hsnRecords,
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
  masters: DecodificationMaster[];
  itemCodes: ItemCode[];
  hsnOptions: SearchOption[];
  hsnRecords: Hsn[];
  onClose: () => void;
  onRelease: (draft: Omit<ItemCode, 'id' | 'code'>) => ItemCode;
  onUpdate: (c: ItemCode) => void;
  onSaved: (saved: ItemCode) => void;
}) {
  const [form, setForm] = useState<ItemCodeDraft>(emptyDraft());
  const [errors, setErrors] = useState<Record<string, string>>({});
  // The name follows the group and the variant until someone edits it.
  const [nameEdited, setNameEdited] = useState(false);
  const [bands, setBands] = useState<Record<ItemFormBand, boolean>>({
    identity: true,
    commercial: true,
    config: false,
  });
  const toggleBand = (k: ItemFormBand) => setBands((b) => ({ ...b, [k]: !b[k] }));

  /**
   * Coded option groups this code may standardise differently. The axis is
   * excluded: that one is settled by the variant, not by configuration.
   *
   * Declared here, above the early return, because hooks have to run on every
   * render — the group it reads is resolved from form state, which is already
   * available at this point.
   */
  const configurableRows = useMemo(() => {
    const group = (isNew ? groups : allGroups).find((g) => g.id === form.itemGroupId) ?? null;
    const master = group
      ? masters.find((m) => m.id === group.decodificationMasterId) ?? null
      : null;
    if (!master) return [];
    const axisKey = group?.variantAxis.masterKey;
    return master.blocks
      .flatMap((b) => b.rows)
      .filter((r) => r.kind === 'select' && r.codePosition !== undefined && r.key !== axisKey)
      .sort((a, b) =>
        a.kind === 'select' && b.kind === 'select'
          ? (a.codePosition ?? 0) - (b.codePosition ?? 0)
          : 0
      );
  }, [form.itemGroupId, isNew, groups, allGroups, masters]);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setNameEdited(!!editing);
    setBands({
      identity: true,
      commercial: true,
      // Only worth unfolding when this code already standardises something.
      config: !!editing?.defaults && Object.keys(editing.defaults).length > 0,
    });
    setForm(
      editing
        ? {
            itemGroupId: editing.itemGroupId,
            variantValue: editing.variantValue,
            defaults: { ...(editing.defaults ?? {}) },
            goodsType: editing.goodsType,
            name: editing.name,
            hsnId: hsnForItem(editing, hsnRecords)?.id ?? '',
            hsnCode: editing.hsnCode,
            unit: editing.unit,
            unitPrice: editing.unitPrice,
            active: editing.active,
          }
        : emptyDraft()
    );
  }, [open, editing]);

  if (!open) return null;

  const selectedHsn = hsnRecords.find((h) => h.id === form.hsnId);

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

  const overrideCount = Object.keys(form.defaults).length;

  /** How many outstanding errors sit inside one collapsible band. */
  const bandErrors = (band: ItemFormBand) =>
    Object.keys(errors).filter((k) => ERROR_BAND[k] === band).length;

  const setDefault = (key: string, optionCode: string) =>
    setForm((f) => {
      const next = { ...f.defaults };
      if (optionCode) next[key] = optionCode;
      else delete next[key];
      return { ...f, defaults: next };
    });

  const axis = selectedGroup?.variantAxis ?? null;
  // A group bound to a coded option group releases codes from the datasheet's
  // own values; an unbound axis is typed.
  const axisOptions = selectedGroup
    ? variantOptions(
        selectedGroup,
        masters.find((m) => m.id === selectedGroup.decodificationMasterId) ?? null
      )
    : null;

  const setVariant = (v: string) =>
    setForm((f) => ({
      ...f,
      variantValue: v,
      name: nameEdited || !selectedGroup ? f.name : composeItemName(selectedGroup, v),
    }));

  const setGroup = (id: string) =>
    setForm((f) => {
      const g = (isNew ? groups : allGroups).find((x) => x.id === id) ?? null;
      return {
        ...f,
        itemGroupId: id,
        variantValue: '',
        defaults: {},
        name: nameEdited || !g ? f.name : '',
      };
    });

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.itemGroupId) e.itemGroupId = 'Item group is required';
    const axisLabel = axis?.label ?? 'Variant';
    if (!form.variantValue.trim()) e.variantValue = `${axisLabel} is required`;
    else if (isVariantTaken(form.itemGroupId, form.variantValue, itemCodes, editing?.id))
      e.variantValue = `This ${axisLabel.toLowerCase()} already has an item code in this group`;
    if (!form.name.trim()) e.name = 'Item name is required';
    if (!form.hsnId) e.hsnId = 'HSN/SAC classification is required';
    if (form.unitPrice <= 0) e.unitPrice = 'Unit price must be greater than 0';
    setErrors(e);
    const failed = Object.keys(e);
    if (failed.length) {
      // Never leave an error folded away behind a collapsed heading.
      setBands((b) => {
        const next = { ...b };
        for (const k of failed) {
          const band = ERROR_BAND[k];
          if (band) next[band] = true;
        }
        return next;
      });
    }
    return failed.length === 0;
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
          variantValue: form.variantValue.trim(),
          defaults: Object.keys(form.defaults).length ? form.defaults : undefined,
          goodsType: form.goodsType,
          name: form.name.trim(),
          hsnId: form.hsnId,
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
      variantValue: form.variantValue.trim(),
      defaults: Object.keys(form.defaults).length ? form.defaults : undefined,
      goodsType: form.goodsType,
      name: form.name.trim(),
      hsnId: form.hsnId,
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
      size="xl"
      fitViewport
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
        <div className="space-y-2">
          <FormSection
            title="Identity"
            summary={
              bandErrors('identity')
                ? `${bandErrors('identity')} to fix`
                : selectedGroup
                  ? `${displayCode} · ${selectedGroup.name}`
                  : 'Family, size and description'
            }
            tone={bandErrors('identity') ? 'alert' : 'default'}
            open={bands.identity}
            onToggle={() => toggleBand('identity')}
            bodyClassName="grid grid-cols-1 gap-x-3 gap-y-2.5 p-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            <SelectField
              wrapClassName="lg:col-span-2"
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
              onChange={(e) => setGroup(e.target.value)}
            />

            {axisOptions ? (
              <SelectField
                label={axis?.label ?? 'Variant'}
                required
                value={form.variantValue}
                error={errors.variantValue}
                onChange={(e) => setVariant(e.target.value)}
                options={axisOptions.map((o) => ({ value: o.label, label: `${o.code} — ${o.label}` }))}
                placeholder={`Select ${(axis?.label ?? 'variant').toLowerCase()}…`}
                hint="From this family's datasheet"
              />
            ) : (
              <TextField
                label={axis?.label ?? 'Variant'}
                required
                value={form.variantValue}
                error={errors.variantValue}
                onChange={(e) => setVariant(e.target.value)}
                placeholder={axis?.kind === 'size' ? 'e.g. DN50' : 'e.g. 0 to 50 Bar'}
              />
            )}

            {selectedGroup && (
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-lg border border-surface-200 bg-surface-50 px-3 py-2 text-[12px] sm:col-span-2 lg:col-span-3">
                <span className="text-[11px] font-medium uppercase tracking-wide text-surface-400">
                  Item Code
                </span>
                <span className="font-medium text-surface-800">{displayCode}</span>
                <span className="text-surface-300">·</span>
                <span className="text-[11px] font-medium uppercase tracking-wide text-surface-400">
                  Decodification Master
                </span>
                <span className="text-surface-800">
                  {masterNameOf(selectedGroup.decodificationMasterId)}
                </span>
                <span className="w-full text-xs text-surface-500">
                  Generated from the group prefix and the next number in the series. Not editable.
                </span>
              </div>
            )}

            <TextField
              wrapClassName="sm:col-span-2 lg:col-span-3"
              label="Item Name / Description"
              required
              value={form.name}
              error={errors.name}
              onChange={(e) => {
                setNameEdited(true);
                set('name', e.target.value);
              }}
              placeholder={
                selectedGroup ? composeItemName(selectedGroup, form.variantValue || '…') : 'Full item description'
              }
              hint={
                nameEdited
                  ? 'Edited by hand — no longer follows the group and variant.'
                  : `Composed from the group name and ${(axis?.label ?? 'variant').toLowerCase()}.`
              }
            />
          </FormSection>

          <FormSection
            title="Classification & pricing"
            summary={
              bandErrors('commercial')
                ? `${bandErrors('commercial')} to fix`
                : `${form.goodsType === 'finished' ? 'Finished' : 'Semi-finished'} · ${
                    form.hsnCode || 'no HSN'
                  } · ${form.unitPrice > 0 ? formatINR(form.unitPrice) : 'no price'} / ${form.unit}`
            }
            tone={bandErrors('commercial') ? 'alert' : 'default'}
            open={bands.commercial}
            onToggle={() => toggleBand('commercial')}
            bodyClassName="grid grid-cols-1 gap-x-3 gap-y-2.5 p-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            <SelectField
              wrapClassName="sm:col-span-2"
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
            <SearchSelect
              label="HSN/SAC"
              required
              value={form.hsnId}
              error={errors.hsnId}
              onChange={(id) =>
                setForm((f) => ({
                  ...f,
                  hsnId: id,
                  // Mirror the number onto the item so document lines and
                  // exports keep reading one field; the rates stay on the
                  // linked record, never copied per product.
                  hsnCode: hsnRecords.find((h) => h.id === id)?.code ?? '',
                }))
              }
              options={hsnOptions}
              placeholder="Select HSN/SAC…"
              searchPlaceholder="Search number or description…"
              hint={errors.hsnId ? undefined : selectedHsn ? `${totalGstPct(selectedHsn)}% GST applies to this classification` : 'Shared with every other item under this number'}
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
          </FormSection>

          {selectedGroup && configurableRows.length > 0 && (
            <FormSection
              title="Standard configuration"
              summary={
                overrideCount
                  ? `${overrideCount} differ${overrideCount === 1 ? 's' : ''} from the datasheet`
                  : 'Follows the datasheet defaults'
              }
              open={bands.config}
              onToggle={() => toggleBand('config')}
              bodyClassName="space-y-2 p-3"
            >
              <p className="text-xs text-surface-500">
                What this code is built to when nothing else is stated on a line. Leave a
                group on the datasheet default unless this code is genuinely standardised
                on something else.
              </p>
              {/*
                A flowmeter datasheet carries twenty-odd coded groups. Unfolded in
                full they were a second screenful under the form; capped, they
                scroll here and the Save button stays where it was.
              */}
              <div className="grid max-h-[min(17rem,34vh)] grid-cols-1 gap-x-4 gap-y-2 overflow-y-auto pr-1 lg:grid-cols-2">
                {configurableRows.map((row) =>
                  row.kind === 'select' ? (
                    <div
                      key={row.id}
                      className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-center gap-3"
                    >
                      <span className="truncate text-[13px] text-surface-700" title={row.label}>
                        {row.label}
                      </span>
                      <select
                        className="input h-8 text-sm"
                        value={form.defaults[row.key] ?? ''}
                        onChange={(e) => setDefault(row.key, e.target.value)}
                      >
                        <option value="">
                          Datasheet default
                          {row.options.find((o) => o.isDefault)
                            ? ` — ${row.options.find((o) => o.isDefault)?.label}`
                            : ' — none'}
                        </option>
                        {row.options.map((o) => (
                          <option key={o.code} value={o.code}>
                            {o.code} — {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null
                )}
              </div>
              {overrideCount > 0 && (
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, defaults: {} }))}
                  className="text-xs text-surface-500 underline hover:text-surface-800"
                >
                  Reset all to the datasheet
                </button>
              )}
            </FormSection>
          )}
        </div>
      )}
    </Modal>
  );
}
