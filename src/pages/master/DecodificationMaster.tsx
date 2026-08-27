import { Fragment, useEffect, useMemo, useState } from 'react';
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
  FormSection,
  DecodeModal,
  type Column,
  type FilterChip,
} from '@/components/ui';
import { useApp } from '@/context/AppContext';
import type { DecodificationMaster, ItemGroup, SpecOption, SpecRow } from '@/types';
import { classNames, downloadCSV } from '@/lib/format';
import { usePaginated, useSimulatedLoading } from '@/lib/hooks';
import { IconBtn } from './ItemMaster';
import { DecodificationEditor, groupIntoSections } from './DecodificationEditor';
import { TRAIT_LABEL } from '@/lib/decoder';
import { formatPriceAdjust } from '@/lib/pricing';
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

      <MasterViewModal
        master={viewing}
        group={viewing ? groupById.get(viewing.itemGroupId) : undefined}
        canEdit={canEdit}
        onClose={() => setViewingId(null)}
        onEdit={() => {
          if (!viewing) return;
          setEditing(viewing);
          setViewingId(null);
        }}
        onToggleDefault={toggleDefaultOption}
      />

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

/* ------------------------------------------------------------------ *
 * View — the same master, read-only, but folded down to one screen.
 *
 * A datasheet is 40-odd rows deep; laid out flat it was several screens of
 * scrolling. The number pattern (the thing people open this for) stays pinned
 * at the top, and everything under it is grouped by the datasheet's own
 * section headings into accordions, shut except the first. Short text fields
 * inside a section go two or three to a line instead of one each.
 * ------------------------------------------------------------------ */

/** Consecutive rows of the same shape, so a stretch of short fields can be
 *  gridded while option groups keep their own label-and-chips layout. */
type Run = { fields: boolean; rows: SpecRow[] };

function splitRuns(rows: SpecRow[]): Run[] {
  const out: Run[] = [];
  for (const row of rows) {
    if (row.kind === 'section') continue;
    const fields = row.kind === 'field';
    const last = out[out.length - 1];
    if (last && last.fields === fields) last.rows.push(row);
    else out.push({ fields, rows: [row] });
  }
  return out;
}

const FIELD_RUN_GRID = 'grid grid-cols-1 gap-x-2 gap-y-1 sm:grid-cols-2 lg:grid-cols-3';
const OPTION_ROW_GRID =
  'grid grid-cols-1 gap-x-3 gap-y-1 px-2 py-1.5 sm:grid-cols-[minmax(8rem,13rem)_minmax(0,1fr)] sm:items-baseline';

function OptionChips({
  blockId,
  row,
  canEdit,
  onToggleDefault,
}: {
  blockId: string;
  row: SpecRow;
  canEdit: boolean;
  onToggleDefault: (blockId: string, rowId: string, code: string) => void;
}) {
  if (row.kind !== 'select' && row.kind !== 'components') return null;
  return (
    <div className={OPTION_ROW_GRID}>
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-surface-700">
        <span>{row.label}</span>
        {row.kind === 'select' && row.codePosition !== undefined && (
          <span className="chip">pos {row.codePosition}</span>
        )}
        {row.kind === 'components' && <span className="chip">components</span>}
        {row.kind === 'select' && row.processContact === 'process_contact' && (
          <span
            title="This part touches the process medium, so its material has to survive the service"
            className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700"
          >
            <Droplet className="h-3 w-3" /> Process contact
          </span>
        )}
        {row.kind === 'select' && row.processContact === 'non_process_contact' && (
          <span className="chip text-[10px] text-surface-400">Non-process contact</span>
        )}
      </div>
      <div>
        <div className="flex flex-wrap gap-1">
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
              onClick={() => onToggleDefault(blockId, row.id, o.code)}
              className={classNames(
                'chip',
                o.isDefault && 'ring-1 ring-brand-400',
                o.requiresText && 'italic',
                canEdit && 'cursor-pointer hover:bg-surface-200'
              )}
            >
              {o.isDefault && <Check className="mr-0.5 inline h-3 w-3 text-brand-600" />}
              <span className="font-medium">{o.code}</span> — {o.label}
              {/* What this option costs over the standard one — the master is
                  where that is authored, so it is also where it belongs. */}
              {o.priceAdjust && (
                <span className="ml-1 font-mono font-semibold text-emerald-700">
                  {formatPriceAdjust(o.priceAdjust)}
                </span>
              )}
              {o.traits?.length ? (
                <span
                  title={o.traits.map((t) => TRAIT_LABEL[t]).join(', ')}
                  className={classNames(
                    'ml-1 h-1.5 w-1.5 rounded-full',
                    o.traits.some((t) => t === 'corrosion_prone')
                      ? 'bg-rose-500'
                      : o.traits.some(
                            (t) => t === 'chloride_sensitive' || t === 'temperature_limited' || t === 'brittle'
                          )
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
          <p className="mt-1 text-[11px] text-surface-500">{row.note}</p>
        )}
      </div>
    </div>
  );
}

function SectionBody({
  blockId,
  rows,
  canEdit,
  onToggleDefault,
}: {
  blockId: string;
  rows: SpecRow[];
  canEdit: boolean;
  onToggleDefault: (blockId: string, rowId: string, code: string) => void;
}) {
  const runs = splitRuns(rows);
  if (!runs.length)
    return <p className="text-[12px] italic text-surface-400">Nothing under this heading.</p>;

  return (
    <div className="space-y-1.5">
      {runs.map((run, i) =>
        run.fields ? (
          <div key={i} className={FIELD_RUN_GRID}>
            {run.rows.map((r) =>
              r.kind === 'field' ? (
                <div
                  key={r.id}
                  className="flex items-baseline justify-between gap-2 rounded bg-surface-50 px-2 py-1"
                >
                  <span
                    title={r.label}
                    className="truncate text-[11px] font-medium uppercase tracking-wide text-surface-500"
                  >
                    {r.label}
                  </span>
                  <span className="shrink-0 text-[12px] text-surface-800">
                    {r.control === 'boolean' ? 'Yes / No' : r.defaultValue || '—'}
                  </span>
                </div>
              ) : null
            )}
          </div>
        ) : (
          <div key={i} className="divide-y divide-surface-100 rounded border border-surface-200">
            {run.rows.map((r) => (
              <OptionChips
                key={r.id}
                blockId={blockId}
                row={r}
                canEdit={canEdit}
                onToggleDefault={onToggleDefault}
              />
            ))}
          </div>
        )
      )}
    </div>
  );
}

function MasterViewModal({
  master,
  group,
  canEdit,
  onClose,
  onEdit,
  onToggleDefault,
}: {
  master: DecodificationMaster | null;
  group?: ItemGroup;
  canEdit: boolean;
  onClose: () => void;
  onEdit: () => void;
  onToggleDefault: (blockId: string, rowId: string, code: string) => void;
}) {
  const [openKeys, setOpenKeys] = useState<Record<string, boolean>>({});

  const groups = useMemo(
    () =>
      master
        ? master.blocks.map((block) => ({ block, sections: groupIntoSections(block.rows) }))
        : [],
    [master]
  );

  // Opening a different master starts fresh: first section of the first block
  // expanded, the rest shut.
  useEffect(() => {
    const first = groups[0];
    setOpenKeys(first && first.sections.length ? { [`${first.block.id}::0`]: true } : {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [master?.id]);

  const allKeys = groups.flatMap(({ block, sections }) =>
    sections.map((_, i) => `${block.id}::${i}`)
  );
  const setAll = (v: boolean) => setOpenKeys(Object.fromEntries(allKeys.map((k) => [k, v])));
  const openCount = allKeys.filter((k) => openKeys[k]).length;

  const stats = master ? countRows(master) : null;

  return (
    <Modal
      open={!!master}
      onClose={onClose}
      title={master?.name}
      subtitle={master ? `v${master.version} · ${group?.modelPrefix ?? ''}` : ''}
      size="xl"
      fitViewport
      footer={
        canEdit ? (
          <>
            <p className="mr-auto max-w-[26rem] text-[11px] leading-snug text-surface-500">
              Click an option to make it the default. Quotation users choose from these options
              without changing the master.
            </p>
            <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={onEdit}>
              Edit this master
            </Button>
          </>
        ) : undefined
      }
    >
      {master && (
        <div className="space-y-2">
          <ModelNoPattern master={master} group={group} />

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-surface-500">
            <span>
              {stats?.fields} field{stats?.fields === 1 ? '' : 's'} · {stats?.options} option
              {stats?.options === 1 ? '' : 's'} · {allKeys.length} section
              {allKeys.length === 1 ? '' : 's'}
            </span>
            <span className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAll(true)}
                disabled={openCount === allKeys.length}
                className="text-surface-500 underline-offset-2 hover:text-surface-800 hover:underline disabled:opacity-40 disabled:no-underline"
              >
                Expand all
              </button>
              <button
                type="button"
                onClick={() => setAll(false)}
                disabled={openCount === 0}
                className="text-surface-500 underline-offset-2 hover:text-surface-800 hover:underline disabled:opacity-40 disabled:no-underline"
              >
                Collapse all
              </button>
            </span>
          </div>

          {groups.map(({ block, sections }) => (
            <Fragment key={block.id}>
              {master.blocks.length > 1 && (
                <h3 className="pt-1 text-sm font-semibold text-surface-800">{block.name}</h3>
              )}
              <div className="space-y-1.5">
                {sections.map((sec, i) => {
                  const key = `${block.id}::${i}`;
                  const fields = sec.rows.filter((r) => r.kind === 'field').length;
                  const picks = sec.rows.length - fields;
                  return (
                    <FormSection
                      key={key}
                      title={sec.head?.label ?? 'Details'}
                      summary={
                        [
                          fields ? `${fields} field${fields === 1 ? '' : 's'}` : '',
                          picks ? `${picks} choice${picks === 1 ? '' : 's'}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'empty'
                      }
                      open={!!openKeys[key]}
                      onToggle={() => setOpenKeys((p) => ({ ...p, [key]: !p[key] }))}
                      bodyClassName="p-2"
                    >
                      <SectionBody
                        blockId={block.id}
                        rows={sec.rows}
                        canEdit={canEdit}
                        onToggleDefault={onToggleDefault}
                      />
                    </FormSection>
                  );
                })}
              </div>
            </Fragment>
          ))}
        </div>
      )}
    </Modal>
  );
}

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

  // Two of these families are pure field datasheets with no coded options at
  // all. Rendering a lone prefix followed by nothing reads as a broken number
  // rather than as a family that does not build one.
  if (rows.length === 0)
    return (
      <div className="mb-5 rounded-lg border border-dashed border-surface-200 bg-surface-50 px-3 py-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-surface-500">
          Decodification number
        </span>
        <p className="mt-0.5 text-xs text-surface-500">
          This datasheet has no coded option groups, so {group.name} builds no decodification
          number — its codes carry the {head} prefix alone.
        </p>
      </div>
    );

  return (
    <div className="rounded-lg border border-surface-200">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b border-surface-100 bg-surface-50 px-3 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-surface-500">
          Decodification number
        </span>
        <span className="text-[11px] text-surface-400">
          {head} + {rows.length} position{rows.length === 1 ? '' : 's'}
          {components.length > 0 && ` + ${components.length} standard component${components.length === 1 ? '' : 's'}`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1 px-3 py-2">
        <span className="rounded bg-surface-800 px-1.5 py-1 font-mono text-[11px] font-medium text-white">
          {head}
        </span>
        {rows.map((row) =>
          row.kind === 'select' ? (
            <span key={row.id} className="flex items-center gap-1">
              <span className="font-mono text-surface-300">-</span>
              <span
                title={`${row.options.length} options${row.processContact ? ` · ${row.processContact === 'process_contact' ? 'in contact with the medium' : 'no medium contact'}` : ''}`}
                className={classNames(
                  'rounded border px-1.5 py-1 text-[11px]',
                  row.processContact === 'process_contact'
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
