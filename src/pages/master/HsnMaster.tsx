import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Download, Power, Eye } from 'lucide-react';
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
  DescList,
  TextField,
  SelectField,
  TextAreaField,
  Toggle,
  ConfirmDialog,
  type Column,
  type FilterChip,
} from '@/components/ui';
import { IconBtn } from './ItemMaster';
import { useApp } from '@/context/AppContext';
import type { Hsn } from '@/types';
import { downloadCSV } from '@/lib/format';
import { usePaginated, useSimulatedLoading } from '@/lib/hooks';
import {
  EXCISE_REGISTERS,
  HSN_FIELD_BAND,
  emptyHsn,
  exciseRegisterLabel,
  glAccountSuggestions,
  hsnForItem,
  totalGstPct,
  validateHsn,
  type HsnBand,
} from '@/lib/hsn';

const GST_RATES = [0, 5, 12, 18, 28];
// id for the shared <datalist> of GL accounts already in use.
const GL_LIST_ID = 'hsn-gl-accounts';

export default function HsnMaster() {
  const { hsn, itemCodes, upsertHsn, can, addToast } = useApp();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [rate, setRate] = useState('');
  const [editing, setEditing] = useState<Hsn | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [viewing, setViewing] = useState<Hsn | null>(null);
  const [confirm, setConfirm] = useState<Hsn | null>(null);
  const loading = useSimulatedLoading([]);

  // How many item codes classify under each record — the reuse the master
  // exists for, and the warning worth showing before one is deactivated.
  const itemsPerHsn = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of itemCodes) {
      const h = hsnForItem(it, hsn);
      if (h) counts.set(h.id, (counts.get(h.id) ?? 0) + 1);
    }
    return counts;
  }, [itemCodes, hsn]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return hsn.filter((h) => {
      if (status === 'active' && !h.active) return false;
      if (status === 'inactive' && h.active) return false;
      if (rate && String(totalGstPct(h)) !== rate) return false;
      if (s && !`${h.internalCode} ${h.code} ${h.description}`.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [hsn, search, status, rate]);

  const { page, pageSize, setPage, setPageSize, pageRows, total } = usePaginated(filtered);

  const chips: FilterChip[] = [];
  if (status) chips.push({ key: 's', label: `Status: ${status}`, onRemove: () => setStatus('') });
  if (rate) chips.push({ key: 'r', label: `GST: ${rate}%`, onRemove: () => setRate('') });
  if (search) chips.push({ key: 'q', label: `Search: "${search}"`, onRemove: () => setSearch('') });

  // The export carries the accounting columns the table deliberately leaves out.
  const exportCSV = () => {
    const header = [
      'Internal Code', 'HSN/SAC No.', 'HSN/SAC Description', 'GL A/c',
      'CGST %', 'CGST GL A/c', 'SGST %', 'SGST GL A/c',
      'IGST %', 'IGST GL A/c', 'Cess %', 'Cess GL A/c',
      'Excise Register', 'Linked Items', 'Status',
    ];
    const rows = filtered.map((h) => [
      h.internalCode, h.code, h.description, h.glAccount,
      h.cgstPct, h.cgstGl, h.sgstPct, h.sgstGl,
      h.igstPct, h.igstGl, h.cessPct, h.cessGl,
      exciseRegisterLabel(h.exciseRegister), itemsPerHsn.get(h.id) ?? 0,
      h.active ? 'Active' : 'Inactive',
    ]);
    downloadCSV('hsn-master.csv', [header, ...rows]);
    addToast({ type: 'success', title: 'Export complete', message: `${filtered.length} HSN/SAC records exported.` });
  };

  const pct = (v: number) => <span className="tabular-nums text-surface-700">{v}%</span>;

  const columns: Column<Hsn>[] = [
    {
      key: 'internalCode',
      header: 'Code',
      width: '124px',
      sticky: 'left',
      sortValue: (r) => r.internalCode,
      render: (r) => <span className="font-medium text-surface-800">{r.internalCode}</span>,
    },
    {
      key: 'desc',
      header: 'HSN/SAC Description',
      truncate: true,
      title: (r) => r.description,
      render: (r) => <span className="text-surface-700">{r.description}</span>,
    },
    {
      key: 'code',
      header: 'HSN/SAC No.',
      width: '112px',
      sortValue: (r) => r.code,
      render: (r) => <span className="chip">{r.code}</span>,
    },
    { key: 'cgst', header: 'CGST', width: '78px', align: 'right', sortValue: (r) => r.cgstPct, render: (r) => pct(r.cgstPct) },
    { key: 'sgst', header: 'SGST', width: '78px', align: 'right', sortValue: (r) => r.sgstPct, render: (r) => pct(r.sgstPct) },
    { key: 'igst', header: 'IGST', width: '78px', align: 'right', sortValue: (r) => r.igstPct, render: (r) => pct(r.igstPct) },
    {
      key: 'cess',
      header: 'Cess',
      width: '78px',
      align: 'right',
      sortValue: (r) => r.cessPct,
      render: (r) => (r.cessPct ? pct(r.cessPct) : <span className="text-surface-300">—</span>),
    },
    {
      key: 'status',
      header: 'Status',
      width: '104px',
      render: (r) => <StatusBadge tone={r.active ? 'green' : 'gray'} label={r.active ? 'Active' : 'Inactive'} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '120px',
      align: 'right',
      sticky: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <IconBtn title="View details" onClick={() => setViewing(r)}>
            <Eye className="h-4 w-4" />
          </IconBtn>
          {can('hsn_master', 'edit') && (
            <IconBtn title="Edit" onClick={() => { setEditing({ ...r }); setIsNew(false); }}>
              <Pencil className="h-4 w-4" />
            </IconBtn>
          )}
          {can('hsn_master', 'edit') && (
            <IconBtn title={r.active ? 'Deactivate' : 'Activate'} onClick={() => setConfirm(r)}>
              <Power className={r.active ? 'h-4 w-4 text-emerald-500' : 'h-4 w-4 text-surface-400'} />
            </IconBtn>
          )}
        </div>
      ),
    },
  ];

  const confirmLinked = confirm ? itemsPerHsn.get(confirm.id) ?? 0 : 0;

  return (
    <>
      <PageHeader
        title="HSN Master"
        description="HSN/SAC classifications, the tax each attracts and the GL accounts it posts to. One record per number — every item that classifies under it links to the same record."
        crumbs={[{ label: 'Master' }, { label: 'HSN Master' }]}
        actions={
          <>
            {can('hsn_master', 'download') && (
              <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportCSV}>
                Export CSV
              </Button>
            )}
            {can('hsn_master', 'create') && (
              <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => { setEditing(emptyHsn()); setIsNew(true); }}>
                Add HSN
              </Button>
            )}
          </>
        }
      />

      <div className="card">
        <div className="border-b border-surface-100 p-4">
          <FilterBar chips={chips} onClearAll={() => { setStatus(''); setRate(''); setSearch(''); }}>
            <SearchInput value={search} onChange={setSearch} placeholder="Search code, HSN/SAC no. or description…" className="w-full sm:w-72" />
            <FilterSelect value={rate} onChange={setRate} placeholder="All GST rates" options={GST_RATES.map((r) => ({ value: String(r), label: `${r}%` }))} />
            <FilterSelect value={status} onChange={setStatus} placeholder="All statuses" options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
          </FilterBar>
        </div>
        <DataTable
          columns={columns}
          rows={pageRows}
          rowKey={(r) => r.id}
          loading={loading}
          onRowClick={(r) => setViewing(r)}
          emptyTitle="No HSN/SAC records found"
        />
        {!loading && total > 0 && <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </div>

      <HsnViewModal hsn={viewing} linkedItems={viewing ? itemsPerHsn.get(viewing.id) ?? 0 : 0} onClose={() => setViewing(null)} />

      <HsnForm
        hsn={editing}
        all={hsn}
        isNew={isNew}
        onClose={() => setEditing(null)}
        onSave={(h) => {
          upsertHsn(h);
          addToast({
            type: 'success',
            title: isNew ? 'HSN/SAC added' : 'HSN/SAC updated',
            message: `${h.code} • ${totalGstPct(h)}% GST${h.cessPct ? ` + ${h.cessPct}% cess` : ''}`,
          });
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) {
            upsertHsn({ ...confirm, active: !confirm.active });
            addToast({ type: 'success', title: confirm.active ? 'HSN/SAC deactivated' : 'HSN/SAC activated', message: confirm.code });
          }
        }}
        title={confirm?.active ? 'Deactivate HSN/SAC record?' : 'Activate HSN/SAC record?'}
        message={
          confirm?.active
            ? `${confirm?.code} won't be selectable for new items.${confirmLinked ? ` ${confirmLinked} existing item code(s) stay linked to it.` : ''}`
            : `${confirm?.code} will be available again.`
        }
        confirmLabel={confirm?.active ? 'Deactivate' : 'Activate'}
        danger={confirm?.active}
      />
    </>
  );
}

// ---------- View details ----------
// GL accounts and the excise register live here rather than in the table: they
// are read a few times a year, and eight more columns would make the list
// unreadable for the rates people actually scan.
function HsnViewModal({ hsn, linkedItems, onClose }: { hsn: Hsn | null; linkedItems: number; onClose: () => void }) {
  const [bands, setBands] = useState<Record<HsnBand, boolean>>({ basic: true, rates: true, accounting: true });
  const toggle = (k: HsnBand) => setBands((b) => ({ ...b, [k]: !b[k] }));
  if (!hsn) return null;

  const gl = (v: string) => (v.trim() ? v : <span className="text-surface-300">—</span>);

  return (
    <Modal open={!!hsn} onClose={onClose} title={`${hsn.code} — HSN/SAC details`} subtitle={hsn.internalCode} size="lg" fitViewport>
      <div className="space-y-2">
        <FormSection
          title="Basic Details"
          summary={`${hsn.code} · ${linkedItems} linked item${linkedItems === 1 ? '' : 's'}`}
          open={bands.basic}
          onToggle={() => toggle('basic')}
          bodyClassName="p-3"
        >
          <DescList
            items={[
              { label: 'Internal Code', value: hsn.internalCode },
              { label: 'HSN/SAC No.', value: hsn.code },
              { label: 'Linked Items', value: `${linkedItems}` },
              {
                label: 'Status',
                value: <StatusBadge tone={hsn.active ? 'green' : 'gray'} label={hsn.active ? 'Active' : 'Inactive'} />,
              },
            ]}
          />
          <div className="mt-3 border-t border-surface-100 pt-2">
            <div className="text-[11px] font-medium uppercase tracking-wide text-surface-400">HSN/SAC Description</div>
            <p className="mt-0.5 text-[12px] text-surface-800">{hsn.description}</p>
          </div>
        </FormSection>

        <FormSection
          title="Tax Rates"
          summary={`${totalGstPct(hsn)}% GST${hsn.cessPct ? ` + ${hsn.cessPct}% cess` : ''}`}
          open={bands.rates}
          onToggle={() => toggle('rates')}
          bodyClassName="p-3"
        >
          <DescList
            items={[
              { label: 'CGST', value: `${hsn.cgstPct}%` },
              { label: 'SGST', value: `${hsn.sgstPct}%` },
              { label: 'IGST', value: `${hsn.igstPct}%` },
              { label: 'Cess', value: `${hsn.cessPct}%` },
            ]}
          />
        </FormSection>

        <FormSection
          title="Accounting Details"
          summary={hsn.glAccount || 'No GL account set'}
          open={bands.accounting}
          onToggle={() => toggle('accounting')}
          bodyClassName="p-3"
        >
          <DescList
            items={[
              { label: 'GL A/c', value: gl(hsn.glAccount) },
              { label: 'Excise Register', value: exciseRegisterLabel(hsn.exciseRegister) },
              { label: 'CGST GL A/c', value: gl(hsn.cgstGl) },
              { label: 'SGST GL A/c', value: gl(hsn.sgstGl) },
              { label: 'IGST GL A/c', value: gl(hsn.igstGl) },
              { label: 'Cess GL A/c', value: gl(hsn.cessGl) },
            ]}
          />
        </FormSection>
      </div>
    </Modal>
  );
}

// ---------- Add / Edit ----------
function HsnForm({
  hsn,
  all,
  isNew,
  onClose,
  onSave,
}: {
  hsn: Hsn | null;
  all: Hsn[];
  isNew: boolean;
  onClose: () => void;
  onSave: (h: Hsn) => void;
}) {
  const [form, setForm] = useState<Hsn>(emptyHsn());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [bands, setBands] = useState<Record<HsnBand, boolean>>({ basic: true, rates: true, accounting: false });

  useEffect(() => {
    if (hsn) {
      setForm(hsn);
      setErrors({});
      setBands({ basic: true, rates: true, accounting: false });
    }
  }, [hsn]);

  const glOptions = useMemo(() => glAccountSuggestions(all), [all]);

  if (!hsn) return null;

  const toggle = (k: HsnBand) => setBands((b) => ({ ...b, [k]: !b[k] }));
  const set = <K extends keyof Hsn>(k: K, v: Hsn[K]) => setForm((f) => ({ ...f, [k]: v }));

  // Percentages are typed, so an empty box must read as 0 rather than NaN.
  const setPct = (k: 'cgstPct' | 'sgstPct' | 'igstPct' | 'cessPct', raw: string) => {
    const v = raw === '' ? 0 : Number(raw);
    if (Number.isNaN(v)) return;
    setForm((f) => {
      const next = { ...f, [k]: v };
      // IGST is CGST + SGST unless someone has deliberately moved it off that
      // sum; keep the two in step until they do, then leave the override alone.
      if ((k === 'cgstPct' || k === 'sgstPct') && f.igstPct === f.cgstPct + f.sgstPct) {
        next.igstPct = next.cgstPct + next.sgstPct;
      }
      return next;
    });
  };

  const submit = () => {
    const e = validateHsn(form, all);
    setErrors(e);
    const failed = Object.keys(e);
    if (failed.length) {
      // Never leave an error folded away behind a collapsed heading.
      setBands((b) => {
        const next = { ...b };
        for (const k of failed) {
          const band = HSN_FIELD_BAND[k];
          if (band) next[band] = true;
        }
        return next;
      });
      return;
    }
    onSave({
      ...form,
      internalCode: form.internalCode.trim(),
      code: form.code.trim(),
      description: form.description.trim(),
      glAccount: form.glAccount.trim(),
      cgstGl: form.cgstGl.trim(),
      sgstGl: form.sgstGl.trim(),
      igstGl: form.igstGl.trim(),
      cessGl: form.cessGl.trim(),
      id: form.id || `hsn-${Date.now()}`,
    });
  };

  const bandTone = (k: HsnBand) =>
    Object.keys(errors).some((f) => HSN_FIELD_BAND[f] === k) ? ('alert' as const) : ('default' as const);

  const grid = 'grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2';

  return (
    <Modal
      open={!!hsn}
      onClose={onClose}
      title={isNew ? 'Add HSN/SAC Code' : 'Edit HSN/SAC Code'}
      subtitle={isNew ? 'One record per HSN/SAC number, reused by every item under it' : form.code}
      size="lg"
      fitViewport
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit}>{isNew ? 'Add HSN' : 'Save Changes'}</Button>
        </>
      }
    >
      {/* Shared suggestions for every GL field — searchable text, since this
          prototype has no GL Account Master to point at. */}
      <datalist id={GL_LIST_ID}>
        {glOptions.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>

      <div className="space-y-2">
        <FormSection
          title="Basic Details"
          summary={form.code || 'Not classified yet'}
          tone={bandTone('basic')}
          open={bands.basic}
          onToggle={() => toggle('basic')}
          bodyClassName="p-3"
        >
          <div className={grid}>
            <TextField
              label="Internal Code"
              required
              value={form.internalCode}
              error={errors.internalCode}
              onChange={(e) => set('internalCode', e.target.value)}
              placeholder="e.g. HSN-INST-01"
            />
            <TextField
              label="HSN/SAC No."
              required
              value={form.code}
              error={errors.code}
              onChange={(e) => set('code', e.target.value)}
              placeholder="e.g. 9026"
              hint={errors.code ? undefined : '4-8 digits, unique across the master'}
            />
            <TextAreaField
              label="HSN/SAC Description"
              required
              rows={2}
              wrapClassName="sm:col-span-2"
              value={form.description}
              error={errors.description}
              onChange={(e) => set('description', e.target.value)}
            />
            <Toggle
              checked={form.active}
              onChange={(v) => set('active', v)}
              label={form.active ? 'Active' : 'Inactive'}
            />
          </div>
        </FormSection>

        <FormSection
          title="Tax Rates"
          summary={`${totalGstPct(form)}% GST${form.cessPct ? ` + ${form.cessPct}% cess` : ''}`}
          tone={bandTone('rates')}
          open={bands.rates}
          onToggle={() => toggle('rates')}
          bodyClassName="p-3"
        >
          <div className={grid}>
            <TextField
              label="CGST (%)"
              required
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={String(form.cgstPct)}
              error={errors.cgstPct}
              onChange={(e) => setPct('cgstPct', e.target.value)}
            />
            <TextField
              label="SGST (%)"
              required
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={String(form.sgstPct)}
              error={errors.sgstPct}
              onChange={(e) => setPct('sgstPct', e.target.value)}
            />
            <TextField
              label="IGST (%)"
              required
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={String(form.igstPct)}
              error={errors.igstPct}
              onChange={(e) => setPct('igstPct', e.target.value)}
              hint={errors.igstPct ? undefined : 'Follows CGST + SGST until you override it'}
            />
            <TextField
              label="Cess (%)"
              required
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={String(form.cessPct)}
              error={errors.cessPct}
              onChange={(e) => setPct('cessPct', e.target.value)}
            />
          </div>
        </FormSection>

        <FormSection
          title="Accounting Details"
          summary={form.glAccount || 'GL accounts and excise register'}
          tone={bandTone('accounting')}
          open={bands.accounting}
          onToggle={() => toggle('accounting')}
          bodyClassName="p-3"
        >
          <div className={grid}>
            <TextField
              label="GL A/c"
              required
              list={GL_LIST_ID}
              value={form.glAccount}
              error={errors.glAccount}
              onChange={(e) => set('glAccount', e.target.value)}
              placeholder="e.g. 410101 · Sales – Instrumentation"
              wrapClassName="sm:col-span-2"
            />
            <TextField
              label="CGST GL A/c"
              list={GL_LIST_ID}
              value={form.cgstGl}
              error={errors.cgstGl}
              onChange={(e) => set('cgstGl', e.target.value)}
              placeholder="e.g. 210301 · CGST Payable"
            />
            <TextField
              label="SGST GL A/c"
              list={GL_LIST_ID}
              value={form.sgstGl}
              error={errors.sgstGl}
              onChange={(e) => set('sgstGl', e.target.value)}
              placeholder="e.g. 210302 · SGST Payable"
            />
            <TextField
              label="IGST GL A/c"
              list={GL_LIST_ID}
              value={form.igstGl}
              error={errors.igstGl}
              onChange={(e) => set('igstGl', e.target.value)}
              placeholder="e.g. 210303 · IGST Payable"
            />
            <TextField
              label="Cess GL A/c"
              list={GL_LIST_ID}
              value={form.cessGl}
              error={errors.cessGl}
              onChange={(e) => set('cessGl', e.target.value)}
              placeholder="e.g. 210304 · GST Cess Payable"
              hint={errors.cessGl ? undefined : 'Required only when cess applies'}
            />
            <SelectField
              label="Excise Register"
              value={form.exciseRegister}
              onChange={(e) => set('exciseRegister', e.target.value as Hsn['exciseRegister'])}
              options={EXCISE_REGISTERS}
              wrapClassName="sm:col-span-2"
            />
          </div>
        </FormSection>
      </div>
    </Modal>
  );
}
