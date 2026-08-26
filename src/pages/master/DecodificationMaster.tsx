import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Droplet, Eye, Download, Check, Pencil, Plus, ScanSearch, ClipboardPaste } from 'lucide-react';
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
  DecodeModal,
  type Column,
  type FilterChip,
} from '@/components/ui';
import { useApp } from '@/context/AppContext';
import type { DecodificationMaster, ItemGroup, SpecOption } from '@/types';
import { classNames, downloadCSV } from '@/lib/format';
import { usePaginated, useSimulatedLoading } from '@/lib/hooks';
import { IconBtn } from './ItemMaster';
import { DecodificationEditor } from './DecodificationEditor';
import { TRAIT_LABEL } from '@/lib/decoder';
import { applyDefaults } from '@/lib/decodification';
import { composeModelNo } from '@/lib/itemCoding';
import { blankMaster, cloneMasterForGroup, templateCandidates } from '@/lib/masterTemplates';
import { NewProductFamily } from './NewProductFamily';
import { DecodificationBulkPaste } from './DecodificationBulkPaste';

function countRows(m: DecodificationMaster) {
  let fields = 0;
  let options = 0;
  for (const b of m.blocks)
    for (const r of b.rows) {
      if (r.kind === 'field' || r.kind === 'select') fields += 1;
      if (r.kind === 'select' || r.kind === 'components') options += r.options.length;
    }
  return { fields, options };
}

export default function DecodificationMasterPage() {
  const {
    decodificationMasters,
    itemGroups,
    itemCodes,
    upsertDecodificationMaster,
    upsertItemGroup,
    can,
    addToast,
  } = useApp();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [decoding, setDecoding] = useState<string | null>(null);
  const [editing, setEditing] = useState<DecodificationMaster | null>(null);
  const [creatingFor, setCreatingFor] = useState<string>('');
  const [templateId, setTemplateId] = useState<string>('');
  const [wizard, setWizard] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [params, setParams] = useSearchParams();

  const templates = useMemo(
    () => templateCandidates(itemGroups, decodificationMasters),
    [itemGroups, decodificationMasters]
  );

  // Arriving from the "Author datasheet" badge lands straight in the editor.
  useEffect(() => {
    const gid = params.get('group');
    if (!gid) return;
    const g = itemGroups.find((x) => x.id === gid);
    if (g && !g.decodificationMasterId) {
      setEditing(blankMaster(g.id, `${g.name} — Datasheet`));
    } else if (g?.decodificationMasterId) {
      const existing = decodificationMasters.find((m) => m.id === g.decodificationMasterId);
      if (existing) {
        if (params.get('edit')) setEditing(existing);
        else setViewingId(existing.id);
      }
    }
    params.delete('group');
    params.delete('edit');
    setParams(params, { replace: true });
  }, [params, itemGroups, decodificationMasters, setParams]);

  // Invariant R2 in reverse: a family with no master can release nothing, so
  // authoring one is the only way to unblock it.
  const groupsWithoutMaster = itemGroups.filter((g) => !g.decodificationMasterId && g.active);

  const publish = (m: DecodificationMaster) => {
    const isNew = !decodificationMasters.some((x) => x.id === m.id);
    upsertDecodificationMaster(m);
    if (isNew) {
      const g = itemGroups.find((x) => x.id === m.itemGroupId);
      if (g) upsertItemGroup({ ...g, decodificationMasterId: m.id });
    }
    addToast({
      type: 'success',
      title: isNew ? 'Decodification master created' : `Published v${m.version + 1}`,
      message: m.name,
    });
    setEditing(null);
  };

  const loading = useSimulatedLoading([]);

  const groupById = useMemo(() => new Map(itemGroups.map((g) => [g.id, g])), [itemGroups]);
  // Read the live record so an edit re-renders the open drawer with its new version.
  const viewing = viewingId ? decodificationMasters.find((m) => m.id === viewingId) ?? null : null;

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return decodificationMasters.filter((m) => {
      if (status === 'active' && !m.active) return false;
      if (status === 'inactive' && m.active) return false;
      const groupName = groupById.get(m.itemGroupId)?.name ?? '';
      if (s && !`${m.name} ${groupName}`.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [decodificationMasters, search, status, groupById]);

  const { page, pageSize, setPage, setPageSize, pageRows, total } = usePaginated(filtered);

  const chips: FilterChip[] = [];
  if (status) chips.push({ key: 'st', label: `Status: ${status}`, onRemove: () => setStatus('') });
  if (search) chips.push({ key: 'q', label: `Search: "${search}"`, onRemove: () => setSearch('') });

  const exportCSV = () => {
    const header = ['Master', 'Item Group', 'Version', 'Fields', 'Options', 'Status'];
    const rows = filtered.map((m) => {
      const c = countRows(m);
      return [
        m.name,
        groupById.get(m.itemGroupId)?.name ?? '—',
        m.version,
        c.fields,
        c.options,
        m.active ? 'Active' : 'Inactive',
      ];
    });
    downloadCSV('decodification-master.csv', [header, ...rows]);
    addToast({ type: 'success', title: 'Export complete', message: `${filtered.length} masters exported to CSV.` });
  };

  /**
   * Toggle an option's default. A select holds at most one, so picking a new
   * one clears its siblings — but clicking the current default clears it, since
   * plenty of groups legitimately have none. Components are independent: a
   * meter can ship with both a flange set and a gasket set as standard.
   */
  const toggleDefaultOption = (blockId: string, rowId: string, code: string) => {
    if (!viewing) return;
    let message = '';
    upsertDecodificationMaster({
      ...viewing,
      blocks: viewing.blocks.map((b) =>
        b.id !== blockId
          ? b
          : {
              ...b,
              rows: b.rows.map((r) => {
                if (r.id !== rowId || (r.kind !== 'select' && r.kind !== 'components')) return r;
                const hit = r.options.find((o) => o.code === code);
                const on = !hit?.isDefault;
                message = on
                  ? `${code} is now ${r.kind === 'components' ? 'supplied as standard' : 'the default'}.`
                  : `${code} is no longer ${r.kind === 'components' ? 'standard' : 'the default'}.`;
                return {
                  ...r,
                  options: r.options.map((o) =>
                    o.code === code
                      ? { ...o, isDefault: on }
                      : r.kind === 'select' && on
                        ? { ...o, isDefault: false }
                        : o
                  ),
                } as typeof r;
              }),
            }
      ),
    });
    addToast({ type: 'success', title: 'Datasheet updated', message });
  };

  const columns: Column<DecodificationMaster>[] = [
    {
      key: 'name',
      header: 'Master',
      truncate: true,
      sticky: 'left',
      title: (r) => r.name,
      sortValue: (r) => r.name,
      render: (r) => <span className="font-medium text-surface-800">{r.name}</span>,
    },
    {
      key: 'group',
      header: 'Item Group',
      width: '200px',
      truncate: true,
      sortValue: (r) => groupById.get(r.itemGroupId)?.name ?? '',
      render: (r) => (
        <span className="text-surface-700">{groupById.get(r.itemGroupId)?.name ?? '—'}</span>
      ),
    },
    {
      key: 'blocks',
      header: 'Blocks',
      width: '80px',
      align: 'right',
      sortValue: (r) => r.blocks.length,
      render: (r) => <span className="text-surface-600">{r.blocks.length}</span>,
    },
    {
      key: 'version',
      header: 'Version',
      width: '88px',
      sortValue: (r) => r.version,
      render: (r) => <span className="chip">v{r.version}</span>,
    },
    {
      key: 'fields',
      header: 'Fields',
      width: '80px',
      align: 'right',
      sortValue: (r) => countRows(r).fields,
      render: (r) => <span className="text-surface-600">{countRows(r).fields}</span>,
    },
    {
      key: 'options',
      header: 'Options',
      width: '88px',
      align: 'right',
      sortValue: (r) => countRows(r).options,
      render: (r) => <span className="text-surface-600">{countRows(r).options}</span>,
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
      width: '118px',
      align: 'right',
      sticky: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <IconBtn title="View" onClick={() => setViewingId(r.id)}>
            <Eye className="h-4 w-4" />
          </IconBtn>
          <IconBtn
            title="Break down this family's decodification"
            onClick={() => {
              const g = groupById.get(r.itemGroupId);
              if (g) setDecoding(composeModelNo(g, r, applyDefaults(r), []));
            }}
          >
            <ScanSearch className="h-4 w-4" />
          </IconBtn>
          {can('decodification_master', 'edit') && (
            <IconBtn title="Edit" onClick={() => setEditing(r)}>
              <Pencil className="h-4 w-4" />
            </IconBtn>
          )}
        </div>
      ),
    },
  ];

  const canEdit = can('decodification_master', 'edit');

  return (
    <>
      <PageHeader
        title="Decodification Master"
        description="The reusable datasheet fields and selectable options behind each product family."
        crumbs={[{ label: 'Master' }, { label: 'Decodification Master' }]}
        actions={
          <>
            <Button
              variant="secondary"
              leftIcon={<ScanSearch className="h-4 w-4" />}
              onClick={() => setDecoding('')}
            >
              Decode a number
            </Button>
            {can('decodification_master', 'create') && (
              <Button variant="secondary" onClick={() => setWizard(true)}>
                New Product Family
              </Button>
            )}
            {can('decodification_master', 'create') && (
              <Button
                variant="secondary"
                leftIcon={<ClipboardPaste className="h-4 w-4" />}
                onClick={() => setBulkOpen(true)}
              >
                Bulk Paste from Excel
              </Button>
            )}
            {can('decodification_master', 'download') && (
              <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportCSV}>
                Export CSV
              </Button>
            )}
            {can('decodification_master', 'create') && groupsWithoutMaster.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  className="input h-9 w-56 text-sm"
                  value={creatingFor}
                  onChange={(e) => setCreatingFor(e.target.value)}
                >
                  <option value="">Family without a master…</option>
                  {groupsWithoutMaster.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <select
                  className="input h-9 w-52 text-sm"
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                  title="Copy an existing family's datasheet"
                >
                  <option value="">Start blank</option>
                  {templates.map((t) => (
                    <option key={t.master.id} value={t.master.id}>
                      Copy from {t.group.name}
                    </option>
                  ))}
                </select>
                <Button
                  variant="primary"
                  leftIcon={<Plus className="h-4 w-4" />}
                  disabled={!creatingFor}
                  onClick={() => {
                    const g = itemGroups.find((x) => x.id === creatingFor);
                    if (!g) return;
                    const src = templates.find((t) => t.master.id === templateId);
                    const name = `${g.name} — Datasheet`;
                    setEditing(
                      src ? cloneMasterForGroup(src.master, g.id, name) : blankMaster(g.id, name)
                    );
                    setCreatingFor('');
                    setTemplateId('');
                  }}
                >
                  New Master
                </Button>
              </div>
            )}
          </>
        }
      />

      <div className="card">
        <div className="border-b border-surface-100 p-4">
          <FilterBar chips={chips} onClearAll={() => { setSearch(''); setStatus(''); }}>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search master or family…"
              className="w-full sm:w-72"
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
          onRowClick={(r) => setViewingId(r.id)}
          emptyTitle="No decodification masters found"
          emptyMessage="Every product family with an authored datasheet appears here."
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
        onClose={() => setViewingId(null)}
        title={viewing?.name}
        subtitle={viewing ? `v${viewing.version} · ${groupById.get(viewing.itemGroupId)?.modelPrefix ?? ''}` : ''}
        size="xl"
      >
        {viewing && <ModelNoPattern master={viewing} group={groupById.get(viewing.itemGroupId)} />}

        {viewing?.blocks.map((block) => (
          <div key={block.id} className="mb-6">
            {viewing.blocks.length > 1 && (
              <h3 className="mb-2 text-sm font-semibold text-surface-800">{block.name}</h3>
            )}
            <div className="divide-y divide-surface-100 rounded-lg border border-surface-200">
              {block.rows.map((row) => {
                if (row.kind === 'section')
                  return (
                    <div
                      key={row.id}
                      className="bg-surface-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-surface-500"
                    >
                      {row.label}
                    </div>
                  );
                if (row.kind === 'field')
                  return (
                    <div key={row.id} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="text-surface-700">{row.label}</span>
                      <span className="text-surface-500">
                        {row.control === 'boolean' ? 'Yes / No' : row.defaultValue || '—'}
                      </span>
                    </div>
                  );
                return (
                  <div key={row.id} className="px-3 py-2">
                    <div className="mb-1 flex items-center gap-2 text-sm text-surface-700">
                      <span>{row.label}</span>
                      {row.kind === 'select' && row.codePosition !== undefined && (
                        <span className="chip">pos {row.codePosition}</span>
                      )}
                      {row.kind === 'components' && <span className="chip">components</span>}
                      {row.kind === 'select' && row.contact === 'wetted' && (
                        <span
                          title="This part touches the process medium, so its material has to survive the service"
                          className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700"
                        >
                          <Droplet className="h-3 w-3" /> Wetted
                        </span>
                      )}
                      {row.kind === 'select' && row.contact === 'non_wetted' && (
                        <span className="chip text-[10px] text-surface-400">Non-wetted</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {row.options.map((o: SpecOption) => (
                        <button
                          key={o.code}
                          type="button"
                          disabled={!canEdit}
                          title={
                            o.note ??
                            (canEdit
                              ? o.isDefault
                                ? 'Click to clear'
                                : row.kind === 'components'
                                  ? 'Supply as standard'
                                  : 'Set as default'
                              : undefined)
                          }
                          onClick={() => toggleDefaultOption(block.id, row.id, o.code)}
                          className={classNames(
                            'chip',
                            o.isDefault && 'ring-1 ring-brand-400',
                            o.requiresText && 'italic',
                            canEdit && 'cursor-pointer hover:bg-surface-200'
                          )}
                        >
                          {o.isDefault && <Check className="mr-0.5 inline h-3 w-3 text-brand-600" />}
                          <span className="font-medium">{o.code}</span> — {o.label}
                          {o.traits?.length ? (
                            <span
                              title={o.traits.map((t) => TRAIT_LABEL[t]).join(', ')}
                              className={classNames(
                                'ml-1 h-1.5 w-1.5 rounded-full',
                                o.traits.some((t) => t === 'corrosion_prone')
                                  ? 'bg-rose-500'
                                  : o.traits.some((t) => t === 'chloride_sensitive' || t === 'temperature_limited' || t === 'brittle')
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                              )}
                            />
                          ) : null}
                          {o.note ? ' *' : ''}
                        </button>
                      ))}
                    </div>
                    {row.kind === 'select' && row.note && (
                      <p className="mt-1 text-xs text-surface-500">{row.note}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {canEdit && viewing && (
          <Button
            variant="secondary"
            leftIcon={<Pencil className="h-4 w-4" />}
            onClick={() => {
              setEditing(viewing);
              setViewingId(null);
            }}
          >
            Edit this master
          </Button>
        )}
        {canEdit && (
          <p className="mt-2 text-xs text-surface-500">
            Click an option to make it the default. Quotation users choose from these options
            without changing the master.
          </p>
        )}
      </Modal>

      <NewProductFamily open={wizard} onClose={() => setWizard(false)} />
      <DecodificationBulkPaste open={bulkOpen} onClose={() => setBulkOpen(false)} />

      <DecodeModal
        open={decoding !== null}
        initial={decoding ?? ''}
        onClose={() => setDecoding(null)}
      />

      <DecodificationEditor
        open={!!editing}
        master={editing}
        onPublish={publish}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

/**
 * The whole decodification number this family builds: the model prefix, then
 * every option group that contributes a code, in position order. The option
 * lists further down say what each position can hold; this says what the
 * number is made of, which is the thing you cannot see by scrolling forty rows.
 */
function ModelNoPattern({
  master,
  group,
}: {
  master: DecodificationMaster;
  group?: ItemGroup;
}) {
  const rows = master.blocks
    .flatMap((b) => b.rows)
    .flatMap((r) => (r.kind === 'select' && r.codePosition !== undefined ? [r] : []))
    .sort((a, b) => (a.codePosition ?? 0) - (b.codePosition ?? 0));

  const components = master.blocks
    .flatMap((b) => b.rows)
    .flatMap((r) => (r.kind === 'components' ? r.options.filter((o) => o.isDefault) : []));

  if (!group) return null;
  const head = group.modelPrefix.replace(/-+$/, '');
  const example = composeModelNo(group, master, applyDefaults(master), []);

  return (
    <div className="mb-5 rounded-lg border border-surface-200">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b border-surface-100 bg-surface-50 px-3 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-surface-500">
          Decodification number
        </span>
        <span className="text-[11px] text-surface-400">
          {head} + {rows.length} position{rows.length === 1 ? '' : 's'}
          {components.length > 0 && ` + ${components.length} standard component${components.length === 1 ? '' : 's'}`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1 px-3 py-2.5">
        <span className="rounded bg-surface-800 px-1.5 py-1 font-mono text-[11px] font-medium text-white">
          {head}
        </span>
        {rows.map((row) =>
          row.kind === 'select' ? (
            <span key={row.id} className="flex items-center gap-1">
              <span className="font-mono text-surface-300">-</span>
              <span
                title={`${row.options.length} options${row.contact ? ` · ${row.contact === 'wetted' ? 'wetted' : 'non-wetted'}` : ''}`}
                className={classNames(
                  'rounded border px-1.5 py-1 text-[11px]',
                  row.contact === 'wetted'
                    ? 'border-blue-200 bg-blue-50 text-blue-800'
                    : 'border-surface-200 bg-white text-surface-600'
                )}
              >
                <span className="mr-1 font-mono text-[10px] text-surface-400">
                  {row.codePosition}
                </span>
                {row.label}
              </span>
            </span>
          ) : null
        )}
        {components.map((c) => (
          <span key={c.code} className="flex items-center gap-1">
            <span className="font-mono text-surface-300">-</span>
            <span
              title="Supplied as standard"
              className="rounded border border-amber-200 bg-amber-50 px-1.5 py-1 text-[11px] text-amber-800"
            >
              {c.label}
            </span>
          </span>
        ))}
      </div>

      <div className="border-t border-surface-100 px-3 py-2">
        <div className="mb-0.5 text-[10px] uppercase tracking-wide text-surface-400">
          At datasheet defaults
        </div>
        <div className="break-all font-mono text-[12px] text-surface-700">{example}</div>
      </div>
    </div>
  );
}
