import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CornerDownRight,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { Button, FieldWrap, Modal, TextField } from '@/components/ui';
import type {
  ComponentOption,
  DecodificationMaster,
  MaterialTrait,
  PriceAdjust,
  SpecBlock,
  SpecOption,
  SpecRow,
} from '@/types';
import { TRAIT_LABEL } from '@/lib/decoder';
import { classNames } from '@/lib/format';

let seq = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq += 1)}`;

const slug = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || uid('key');

export function emptyMaster(itemGroupId: string, name: string): DecodificationMaster {
  return {
    id: uid('idec'),
    itemGroupId,
    name,
    version: 1,
    blocks: [{ id: uid('blk'), name, rows: [] }],
    active: true,
  };
}

function newRow(kind: SpecRow['kind']): SpecRow {
  const id = uid('row');
  if (kind === 'section') return { kind, id, label: 'NEW SECTION' };
  if (kind === 'field')
    return { kind, id, key: slug('new field'), label: 'New field', control: 'text' };
  if (kind === 'components') return { kind, id, label: 'ACCESSORIES', options: [] };
  return { kind: 'select', id, key: slug('new option group'), label: 'NEW OPTION GROUP', options: [] };
}

const KIND_LABEL: Record<SpecRow['kind'], string> = {
  section: 'section',
  field: 'field',
  select: 'option group',
  components: 'components',
};

/** Short enough to sit on one line in the badge column. */
const KIND_BADGE: Record<SpecRow['kind'], string> = {
  section: 'Section',
  field: 'Field',
  select: 'Options',
  components: 'Parts',
};

const KIND_TONE: Record<SpecRow['kind'], string> = {
  section: 'bg-surface-200 text-surface-600',
  field: 'bg-surface-100 text-surface-500',
  select: 'bg-brand-50 text-brand-700',
  components: 'bg-amber-50 text-amber-700',
};

/**
 * One column template for every row kind, so kind / label / type / default /
 * flags / tools line up straight down a 38-row datasheet. Rows that have no
 * type or default span the label across those columns rather than shifting
 * everything left, which is what made the sheet impossible to scan.
 */
const ROW_GRID = 'grid grid-cols-[92px_minmax(0,1fr)_136px_minmax(0,1fr)_176px_100px] items-center gap-1.5';
const SELECT_OPT_GRID =
  'grid grid-cols-[84px_minmax(0,1fr)_112px_98px_76px_76px_30px] items-center gap-1.5';
const COMPONENT_OPT_GRID =
  'grid grid-cols-[84px_minmax(0,1fr)_56px_72px_112px_98px_76px_30px] items-center gap-1.5';

/** Two mutually exclusive values read better as a segment than a dropdown. */
function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="group"
      className="flex h-8 items-center gap-0.5 rounded-lg border border-surface-200 bg-surface-100 p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={classNames(
            'flex-1 rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors',
            value === o.value
              ? 'bg-white text-surface-800 shadow-sm'
              : 'text-surface-500 hover:text-surface-800'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * A toggle for a boolean attribute. A chip rather than a 13px checkbox beside
 * 11px text: same information, a hit target you can actually land on, and the
 * on/off state readable while scanning a column of forty rows.
 */
function FlagChip({
  on,
  label,
  title,
  onToggle,
}: {
  on: boolean;
  label: string;
  title: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={on}
      onClick={onToggle}
      className={classNames(
        'h-7 w-full rounded-md border px-1.5 text-[11px] font-medium transition-colors',
        on
          ? 'border-brand-300 bg-brand-50 text-brand-700'
          : 'border-surface-200 bg-white text-surface-400 hover:border-surface-300 hover:text-surface-600'
      )}
    >
      {label}
    </button>
  );
}

/**
 * What this option adds to the unit price when a line takes it over the item
 * code's own build. Percent for anything that scales with the item — a
 * material upgrade costs more on a bigger body — and a flat amount for
 * anything that does not, like a junction box or a test certificate.
 *
 * Blank is the normal state: none of the 1,189 imported options carries a
 * price, and an option with no adjustment is simply free to choose.
 */
function PriceAdjustField({
  value,
  standard,
  onChange,
}: {
  value?: PriceAdjust;
  /** Supplied as standard, so it is inside the list price and never charged. */
  standard: boolean;
  onChange: (next: PriceAdjust | undefined) => void;
}) {
  const mode = value?.mode ?? 'percent';
  if (standard)
    return (
      <span
        title="Supplied as standard — already inside the item's list price"
        className="h-7 truncate rounded-md border border-dashed border-surface-200 px-1.5 text-[11px] leading-7 text-surface-300"
      >
        in base
      </span>
    );
  return (
    <div className="flex h-7 items-center gap-0.5">
      <button
        type="button"
        title={
          mode === 'percent'
            ? 'Percent of the base price. Click for a flat amount.'
            : 'Flat amount. Click for a percent of the base price.'
        }
        onClick={() => onChange({ ...(value ?? { value: 0 }), mode: mode === 'percent' ? 'amount' : 'percent' })}
        className="h-7 w-6 flex-none rounded-md border border-surface-200 bg-white text-[11px] font-semibold text-surface-500 hover:border-brand-300 hover:text-brand-700"
      >
        {mode === 'percent' ? '%' : '₹'}
      </button>
      <input
        type="number"
        placeholder="—"
        title="Added to the unit price when a line takes this over the standard option"
        value={value?.value ?? ''}
        onChange={(e) => {
          const raw = e.target.value.trim();
          onChange(raw === '' ? undefined : { mode, value: Number(raw), note: value?.note });
        }}
        className={classNames(
          'input h-7 min-w-0 flex-1 text-right font-mono text-[11px]',
          value && 'border-emerald-300 bg-emerald-50/60 text-emerald-800'
        )}
      />
    </div>
  );
}

const ALL_TRAITS: MaterialTrait[] = [
  'corrosion_prone',
  'chloride_sensitive',
  'corrosion_resistant',
  'chemically_inert',
  'temperature_limited',
  'brittle',
];

const TRAIT_TONE: Record<MaterialTrait, string> = {
  corrosion_prone: 'border-rose-300 bg-rose-50 text-rose-700',
  chloride_sensitive: 'border-amber-300 bg-amber-50 text-amber-700',
  temperature_limited: 'border-amber-300 bg-amber-50 text-amber-700',
  brittle: 'border-amber-300 bg-amber-50 text-amber-700',
  corrosion_resistant: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  chemically_inert: 'border-emerald-300 bg-emerald-50 text-emerald-700',
};

/**
 * How this material behaves in service. Only consulted on process-contact
 * groups, where
 * it drives the warning a quotation user sees before the quote goes out.
 */
/**
 * The editor body scrolls inside the dialog, so a popover anchored below its
 * trigger gets clipped once the trigger is near the bottom of that scroller.
 * Measure the room left inside the nearest scrolling ancestor and let the
 * caller flip the popover above the trigger when it will not fit.
 */
function roomBelow(el: HTMLElement) {
  let limit = window.innerHeight;
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if (oy === 'auto' || oy === 'scroll') {
      limit = Math.min(limit, p.getBoundingClientRect().bottom);
      break;
    }
  }
  return limit - el.getBoundingClientRect().bottom;
}

function TraitPicker({
  traits,
  onChange,
}: {
  traits: MaterialTrait[];
  onChange: (next: MaterialTrait[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const toggle = (t: MaterialTrait) =>
    onChange(traits.includes(t) ? traits.filter((x) => x !== t) : [...traits, t]);

  return (
    <div className="relative" ref={anchor}>
      <button
        type="button"
        title={traits.length ? traits.map((t) => TRAIT_LABEL[t]).join(', ') : 'Tag how this material behaves in service'}
        onClick={() => {
          // ~190px of menu; flip it up when that will not clear the scroller.
          if (!open && anchor.current) setDropUp(roomBelow(anchor.current) < 200);
          setOpen((v) => !v);
        }}
        className={classNames(
          'flex h-7 w-full items-center justify-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors',
          traits.length
            ? TRAIT_TONE[traits[0]]
            : 'border-surface-200 bg-white text-surface-400 hover:border-surface-300 hover:text-surface-600'
        )}
      >
        {traits.length ? `${traits.length} trait${traits.length === 1 ? '' : 's'}` : 'Traits'}
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Close traits"
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div
            className={classNames(
              'absolute right-0 z-20 w-52 rounded-lg border border-surface-200 bg-white p-1 shadow-lg',
              dropUp ? 'bottom-full mb-1' : 'top-8'
            )}
          >
            {ALL_TRAITS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => toggle(t)}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] text-surface-700 hover:bg-surface-50"
              >
                <span
                  className={classNames(
                    'h-3 w-3 shrink-0 rounded-sm border',
                    traits.includes(t) ? 'border-brand-500 bg-brand-500' : 'border-surface-300'
                  )}
                />
                {TRAIT_LABEL[t]}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** A section heading plus the rows that follow it, so 40 flat rows read as 8 groups. */
export interface Section {
  head: SpecRow | null;
  rows: SpecRow[];
}

export function groupIntoSections(rows: SpecRow[]): Section[] {
  const out: Section[] = [];
  for (const row of rows) {
    if (row.kind === 'section' || !out.length) {
      out.push({ head: row.kind === 'section' ? row : null, rows: row.kind === 'section' ? [] : [row] });
      continue;
    }
    out[out.length - 1].rows.push(row);
  }
  return out;
}

export function rowMatches(row: SpecRow, q: string): boolean {
  if (row.label.toLowerCase().includes(q)) return true;
  if (row.kind === 'select' || row.kind === 'components')
    return row.options.some(
      (o) => o.code.toLowerCase().includes(q) || o.label.toLowerCase().includes(q)
    );
  return false;
}

/**
 * Authoring surface for a decodification master. Every change lands in local
 * draft state; nothing reaches the app until Publish, so one editing session
 * produces exactly one version bump rather than one per keystroke.
 */
export function DecodificationEditor({
  open,
  master,
  onPublish,
  onClose,
}: {
  open: boolean;
  master: DecodificationMaster | null;
  onPublish: (m: DecodificationMaster) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<DecodificationMaster | null>(null);
  const [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  // Blocks fold too — a master with a sub-assembly block is two datasheets
  // stacked, and you are almost always editing one of them.
  const [blocksShut, setBlocksShut] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (open && master) {
      setDraft(structuredClone(master));
      setDirty(false);
      setSearch('');
      // A 40-row datasheet opens as its section headings, not as a wall of
      // inputs; expand the one you came to change.
      const next: Record<string, boolean> = {};
      for (const b of master.blocks)
        for (const s of groupIntoSections(b.rows)) if (s.head) next[s.head.id] = true;
      setCollapsed(next);
      setBlocksShut({});
    }
  }, [open, master]);

  const query = search.trim().toLowerCase();

  const stats = useMemo(() => {
    if (!draft)
      return {
        rows: 0,
        options: 0,
        positions: 0,
        ambiguous: [] as string[],
        priced: 0,
        pricedDefaults: [] as string[],
      };
    const all = draft.blocks.flatMap((b) => b.rows);
    const ambiguous: string[] = [];
    // Authored before the charge and the standard build were made exclusive.
    // The editor cannot produce this any more; imported data still can.
    const pricedDefaults: string[] = [];
    let options = 0;
    let priced = 0;
    for (const r of all) {
      if (r.kind !== 'select' && r.kind !== 'components') continue;
      options += r.options.length;
      for (const o of r.options) {
        if (!o.priceAdjust) continue;
        priced += 1;
        if (o.isDefault) pricedDefaults.push(`${r.label} — ${o.label || o.code}`);
      }
      if (r.kind === 'select' && r.options.filter((o) => o.isDefault).length > 1)
        ambiguous.push(r.label);
    }
    return {
      rows: all.length,
      options,
      positions: all.filter((r) => r.kind === 'select' && r.codePosition !== undefined).length,
      ambiguous,
      priced,
      pricedDefaults,
    };
  }, [draft]);

  if (!open || !draft) return null;

  const edit = (fn: (d: DecodificationMaster) => void) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
    setDirty(true);
  };

  const block = (d: DecodificationMaster, blockId: string) =>
    d.blocks.find((b) => b.id === blockId) as SpecBlock;

  const rowOf = (d: DecodificationMaster, blockId: string, rowId: string) =>
    block(d, blockId).rows.find((r) => r.id === rowId) as SpecRow;

  /** Append to the block, or insert directly below `afterId` when given. */
  const addRow = (blockId: string, kind: SpecRow['kind'], afterId?: string) =>
    edit((d) => {
      const b = block(d, blockId);
      const row = newRow(kind);
      const at = afterId ? b.rows.findIndex((r) => r.id === afterId) : -1;
      if (at < 0) b.rows.push(row);
      else b.rows.splice(at + 1, 0, row);
    });

  const removeRow = (blockId: string, rowId: string) =>
    edit((d) => {
      const b = block(d, blockId);
      b.rows = b.rows.filter((r) => r.id !== rowId);
    });

  const moveRow = (blockId: string, rowId: string, dir: -1 | 1) =>
    edit((d) => {
      const b = block(d, blockId);
      const i = b.rows.findIndex((r) => r.id === rowId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= b.rows.length) return;
      [b.rows[i], b.rows[j]] = [b.rows[j], b.rows[i]];
    });

  const setLabel = (blockId: string, rowId: string, label: string) =>
    edit((d) => {
      const r = rowOf(d, blockId, rowId);
      r.label = label;
      if (r.kind === 'field' || r.kind === 'select') r.key = slug(label);
    });

  const addOption = (blockId: string, rowId: string) =>
    edit((d) => {
      const r = rowOf(d, blockId, rowId);
      if (r.kind === 'select') r.options.push({ code: '', label: '', isDefault: false });
      if (r.kind === 'components')
        r.options.push({ code: '', label: '', isDefault: false, quantity: 1 });
    });

  const patchOption = (
    blockId: string,
    rowId: string,
    idx: number,
    patch: Partial<SpecOption & ComponentOption>
  ) =>
    edit((d) => {
      const r = rowOf(d, blockId, rowId);
      if (r.kind !== 'select' && r.kind !== 'components') return;
      Object.assign(r.options[idx], patch);
      // What the item ships as is inside its list price already, so a standard
      // option cannot also carry a charge. Clearing it here means the two can
      // never be set at once rather than being caught later by a warning.
      if (patch.isDefault) r.options[idx].priceAdjust = undefined;
      // A select holds at most one default; components are independent, since a
      // meter can ship with both a flange set and a gasket set as standard.
      if (patch.isDefault && r.kind === 'select')
        r.options.forEach((o, i) => {
          if (i !== idx) o.isDefault = false;
        });
    });

  const removeOption = (blockId: string, rowId: string, idx: number) =>
    edit((d) => {
      const r = rowOf(d, blockId, rowId);
      if (r.kind === 'select' || r.kind === 'components') r.options.splice(idx, 1);
    });

  const addBlock = () =>
    edit((d) => {
      d.blocks.push({ id: uid('blk'), name: `Block ${d.blocks.length + 1}`, rows: [] });
    });

  const removeBlock = (blockId: string) =>
    edit((d) => {
      if (d.blocks.length > 1) d.blocks = d.blocks.filter((b) => b.id !== blockId);
    });

  const setAllCollapsed = (v: boolean) => {
    setCollapsed(() => {
      const next: Record<string, boolean> = {};
      for (const b of draft.blocks)
        for (const s of groupIntoSections(b.rows)) if (s.head) next[s.head.id] = v;
      return next;
    });
    setBlocksShut(() => {
      const next: Record<string, boolean> = {};
      for (const b of draft.blocks) next[b.id] = v;
      return next;
    });
  };

  const rowProps = (b: SpecBlock, row: SpecRow) => ({
    row,
    onLabel: (v: string) => setLabel(b.id, row.id, v),
    onPatchRow: (patch: Record<string, unknown>) =>
      edit((d) => Object.assign(rowOf(d, b.id, row.id), patch)),
    onAddOption: () => addOption(b.id, row.id),
    onPatchOption: (i: number, p: Partial<SpecOption & ComponentOption>) =>
      patchOption(b.id, row.id, i, p),
    onRemoveOption: (i: number) => removeOption(b.id, row.id, i),
    onRemove: () => removeRow(b.id, row.id),
    onMove: (dir: -1 | 1) => moveRow(b.id, row.id, dir),
    onInsert: (kind: SpecRow['kind']) => addRow(b.id, kind, row.id),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit — ${draft.name}`}
      subtitle={`v${draft.version} · ${stats.rows} rows · ${stats.options} options · ${stats.positions} in the model number · ${stats.priced} priced`}
      size="xl"
      fitViewport
      footer={
        <>
          <span className="mr-auto text-xs text-surface-500">
            {dirty ? 'Unpublished changes' : 'No changes yet'}
          </span>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!dirty} onClick={() => onPublish(draft)}>
            {dirty ? `Publish as v${draft.version + 1}` : 'No changes'}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <TextField
            label="Master name"
            value={draft.name}
            onChange={(e) => edit((d) => { d.name = e.target.value; })}
          />
          <FieldWrap label="Find a row">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-surface-400" />
              <input
                className="input pl-8 text-sm"
                placeholder="Filter rows by label, code or option…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </FieldWrap>
          <FieldWrap label="Sections">
            <div className="flex items-center gap-2">
              <Button
                className="flex-1"
                variant="secondary"
                onClick={() => setAllCollapsed(false)}
              >
                Expand all
              </Button>
              <Button
                className="flex-1"
                variant="secondary"
                onClick={() => setAllCollapsed(true)}
              >
                Collapse all
              </Button>
            </div>
          </FieldWrap>
        </div>

        {stats.ambiguous.length > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="text-xs text-amber-900">
              <b>{stats.ambiguous.length} option group(s)</b> mark more than one option as
              default: {stats.ambiguous.slice(0, 4).join(', ')}
              {stats.ambiguous.length > 4 ? '…' : ''}. The sheet states these conditionally
              (&ldquo;default in PTFE lining&rdquo;), so a line takes the first one. Pick one
              here, or express the condition as a rule.
            </div>
          </div>
        )}

        {stats.pricedDefaults.length > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="text-xs text-amber-900">
              <b>{stats.pricedDefaults.length} standard option(s)</b> carry a price
              adjustment: {stats.pricedDefaults.slice(0, 3).join(', ')}
              {stats.pricedDefaults.length > 3 ? '…' : ''}. What the item ships as is
              already inside its list price, so these are never charged. Clear the
              adjustment, or make the option non-standard if it is genuinely an extra.
            </div>
          </div>
        )}

        {draft.blocks.map((b) => {
          const sections = groupIntoSections(b.rows);
          // A filter has to reach every match, so searching forces blocks open.
          const blockOpen = query ? true : !blocksShut[b.id];
          return (
            <div key={b.id} className="rounded-lg border border-surface-200">
              <div
                className={classNames(
                  'flex items-center gap-2 bg-surface-50 px-3 py-2',
                  blockOpen && 'border-b border-surface-200'
                )}
              >
                <button
                  type="button"
                  disabled={!!query}
                  title={blockOpen ? 'Collapse block' : 'Expand block'}
                  aria-expanded={blockOpen}
                  onClick={() => setBlocksShut((c) => ({ ...c, [b.id]: blockOpen }))}
                  className="rounded p-1 text-surface-400 hover:bg-surface-200 disabled:opacity-40"
                >
                  {blockOpen ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </button>
                <input
                  className="input h-8 flex-1 text-sm font-semibold"
                  value={b.name}
                  onChange={(e) => edit((d) => { block(d, b.id).name = e.target.value; })}
                />
                <span className="whitespace-nowrap text-xs text-surface-500">
                  {b.rows.length} rows
                </span>
                {draft.blocks.length > 1 && (
                  <button
                    type="button"
                    title="Remove block"
                    onClick={() => removeBlock(b.id)}
                    className="rounded p-1 text-surface-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>

              {blockOpen && (
                <>
              <div
                className={classNames(
                  ROW_GRID,
                  'border-b border-surface-100 px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-surface-400'
                )}
              >
                <span>Kind</span>
                <span>Label</span>
                <span>Type</span>
                <span>Default value</span>
                <span>Flags</span>
                <span className="text-right">Row</span>
              </div>

              {sections.map((sec, si) => {
                const visible = query
                  ? sec.rows.filter((r) => rowMatches(r, query))
                  : sec.rows;
                const headHit = query && sec.head ? rowMatches(sec.head, query) : false;
                if (query && !visible.length && !headHit) return null;
                const isOpen = query ? true : !(sec.head && collapsed[sec.head.id]);
                const key = sec.head?.id ?? `sec-${si}`;

                return (
                  <div key={key} className="border-b border-surface-100 last:border-b-0">
                    {sec.head ? (
                      <div className="flex items-center gap-1.5 bg-surface-50/70 px-2 py-1.5">
                        <button
                          type="button"
                          disabled={!!query}
                          title={isOpen ? 'Collapse' : 'Expand'}
                          onClick={() =>
                            setCollapsed((c) => ({ ...c, [sec.head!.id]: isOpen }))
                          }
                          className="rounded p-1 text-surface-400 hover:bg-surface-200 disabled:opacity-40"
                        >
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </button>
                        <input
                          className="input h-7 flex-1 text-sm font-semibold uppercase"
                          value={sec.head.label}
                          onChange={(e) => setLabel(b.id, sec.head!.id, e.target.value)}
                        />
                        <span className="whitespace-nowrap text-[11px] text-surface-400">
                          {sec.rows.length} row{sec.rows.length === 1 ? '' : 's'}
                        </span>
                        <RowTools
                          onMove={(d) => moveRow(b.id, sec.head!.id, d)}
                          onRemove={() => removeRow(b.id, sec.head!.id)}
                          onInsert={(k) => addRow(b.id, k, sec.head!.id)}
                        />
                      </div>
                    ) : (
                      sec.rows.length > 0 && (
                        <div className="px-3 pt-2 text-[11px] uppercase tracking-wide text-surface-400">
                          Before the first section
                        </div>
                      )
                    )}

                    {isOpen && (
                      <div className="divide-y divide-surface-100">
                        {visible.map((row) => (
                          <RowEditor key={row.id} {...rowProps(b, row)} />
                        ))}
                        {!visible.length && (
                          <p className="px-3 py-2 text-xs text-surface-400">
                            Nothing under this heading yet.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {!b.rows.length && (
                <p className="px-3 py-4 text-sm text-surface-500">
                  No rows yet. Add a section, a field, an option group or a components list.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-1.5 border-t border-surface-200 bg-surface-50 px-3 py-2">
                <span className="mr-1 text-xs text-surface-500">Append:</span>
                {(['section', 'field', 'select', 'components'] as const).map((k) => (
                  <Button key={k} size="sm" variant="secondary" onClick={() => addRow(b.id, k)}>
                    <Plus className="mr-1 h-3 w-3" />
                    {KIND_LABEL[k]}
                  </Button>
                ))}
              </div>
                </>
              )}
            </div>
          );
        })}

        <Button size="sm" variant="secondary" onClick={addBlock}>
          <Plus className="mr-1 h-3 w-3" /> Add block (sub-assembly)
        </Button>
      </div>
    </Modal>
  );
}

/** Move / insert-below / delete, shared by section headings and ordinary rows. */
function RowTools({
  onMove,
  onRemove,
  onInsert,
}: {
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onInsert: (kind: SpecRow['kind']) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  return (
    <div className="relative flex items-center" ref={anchor}>
      <button type="button" title="Move up" onClick={() => onMove(-1)} className="rounded p-1 text-surface-400 hover:bg-surface-100">
        <ChevronUp className="h-4 w-4" />
      </button>
      <button type="button" title="Move down" onClick={() => onMove(1)} className="rounded p-1 text-surface-400 hover:bg-surface-100">
        <ChevronDown className="h-4 w-4" />
      </button>
      <button
        type="button"
        title="Insert a row below this one"
        onClick={() => {
          // ~140px of menu; flip it up when that will not clear the scroller.
          if (!menu && anchor.current) setDropUp(roomBelow(anchor.current) < 150);
          setMenu((v) => !v);
        }}
        className="rounded p-1 text-surface-400 hover:bg-surface-100"
      >
        <CornerDownRight className="h-4 w-4" />
      </button>
      {menu && (
        <>
          <button
            type="button"
            aria-label="Close insert menu"
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setMenu(false)}
          />
          <div
            className={classNames(
              'absolute right-8 z-20 w-40 rounded-lg border border-surface-200 bg-white py-1 shadow-lg',
              dropUp ? 'bottom-full mb-1' : 'top-6'
            )}
          >
            {(['section', 'field', 'select', 'components'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  onInsert(k);
                  setMenu(false);
                }}
                className="block w-full px-3 py-1.5 text-left text-sm text-surface-700 hover:bg-surface-50"
              >
                Insert {KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </>
      )}
      <button type="button" title="Remove row" onClick={onRemove} className="rounded p-1 text-surface-400 hover:bg-red-50 hover:text-red-600">
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}

function RowEditor({
  row,
  onLabel,
  onPatchRow,
  onAddOption,
  onPatchOption,
  onRemoveOption,
  onRemove,
  onMove,
  onInsert,
}: {
  row: SpecRow;
  onLabel: (v: string) => void;
  onPatchRow: (patch: Record<string, unknown>) => void;
  onAddOption: () => void;
  onPatchOption: (idx: number, patch: Partial<SpecOption & ComponentOption>) => void;
  onRemoveOption: (idx: number) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  onInsert: (kind: SpecRow['kind']) => void;
}) {
  const hasOptions = row.kind === 'select' || row.kind === 'components';
  const defaults = hasOptions ? row.options.filter((o) => o.isDefault).length : 0;

  return (
    <div className="px-2 py-1.5 hover:bg-surface-50/60">
      <div className={ROW_GRID}>
        <span
          className={classNames(
            'rounded px-1.5 py-0.5 text-center text-[10px] font-medium uppercase tracking-wide',
            KIND_TONE[row.kind]
          )}
        >
          {KIND_BADGE[row.kind]}
        </span>

        <input
          className={classNames(
            'input h-8',
            row.kind === 'section' && 'font-semibold uppercase',
            // A row with no type or default keeps the label in its own column
            // and spans the empty ones, so the grid never shifts left.
            row.kind !== 'field' && 'col-span-3'
          )}
          value={row.label}
          onChange={(e) => onLabel(e.target.value)}
        />

        {row.kind === 'field' && (
          <>
            <Segmented
              value={row.control}
              options={[
                { value: 'text' as const, label: 'Text' },
                { value: 'boolean' as const, label: 'Yes / No' },
              ]}
              onChange={(v) => onPatchRow({ control: v })}
            />
            {row.control === 'text' ? (
              <input
                className="input h-8 text-surface-600"
                placeholder="No default"
                value={row.defaultValue ?? ''}
                onChange={(e) => onPatchRow({ defaultValue: e.target.value })}
              />
            ) : (
              <span className="px-1 text-[11px] text-surface-400">Answered on the line</span>
            )}
          </>
        )}

        {row.kind === 'select' ? (
          <div className="flex items-center gap-1.5">
            <FlagChip
              on={row.codePosition !== undefined}
              label="In code"
              title="Include this group's chosen code in the decodification number"
              onToggle={() =>
                onPatchRow({ codePosition: row.codePosition === undefined ? 1 : undefined })
              }
            />
            <FlagChip
              on={row.processContact === 'process_contact'}
              label={row.processContact === 'process_contact' ? 'In contact' : 'No contact'}
              title="Does the part this group describes touch the process medium? Only materials in contact with it are checked against the service. The trade calls these the wetted parts."
              onToggle={() =>
                onPatchRow({
                  processContact:
                    row.processContact === 'process_contact'
                      ? 'non_process_contact'
                      : 'process_contact',
                })
              }
            />
          </div>
        ) : (
          <span />
        )}

        <RowTools onMove={onMove} onRemove={onRemove} onInsert={onInsert} />
      </div>

      {hasOptions && (
        <div className="mt-1 space-y-1 pl-[98px]">
          {row.options.map((o, i) => (
            <div
              key={i}
              className={row.kind === 'components' ? COMPONENT_OPT_GRID : SELECT_OPT_GRID}
            >
              <input
                className="input h-7 font-mono text-[11px] font-medium"
                placeholder="Code"
                value={o.code}
                onChange={(e) => onPatchOption(i, { code: e.target.value })}
              />
              <input
                className="input h-7"
                placeholder="Description"
                value={o.label}
                onChange={(e) => onPatchOption(i, { label: e.target.value })}
              />

              {row.kind === 'components' && (
                <>
                  <input
                    type="number"
                    min={1}
                    title="Quantity supplied"
                    className="input h-7 text-right font-mono text-[11px]"
                    value={(o as ComponentOption).quantity ?? 1}
                    onChange={(e) => onPatchOption(i, { quantity: Math.max(1, Number(e.target.value)) })}
                  />
                  <input
                    className="input h-7"
                    placeholder="Unit"
                    value={(o as ComponentOption).unit ?? ''}
                    onChange={(e) => onPatchOption(i, { unit: e.target.value || undefined })}
                  />
                </>
              )}

              <TraitPicker
                traits={(o as SpecOption).traits ?? []}
                onChange={(traits) => onPatchOption(i, { traits: traits.length ? traits : undefined })}
              />

              <PriceAdjustField
                value={o.priceAdjust}
                standard={o.isDefault}
                onChange={(priceAdjust) => onPatchOption(i, { priceAdjust })}
              />

              {row.kind === 'select' && (
                <FlagChip
                  on={(o as SpecOption).requiresText ?? false}
                  label="Custom"
                  title="Choosing this option makes the user type a value"
                  onToggle={() =>
                    onPatchOption(i, {
                      requiresText: (o as SpecOption).requiresText ? undefined : true,
                    })
                  }
                />
              )}

              {/*
                A toggle, not a radio, even though a select holds only one
                default: an unnamed radio fires no change event when it is
                already on, so the default could be set but never cleared.
                Exclusivity is enforced in patchOption instead.
              */}
              <FlagChip
                on={o.isDefault}
                label={row.kind === 'components' ? 'Standard' : 'Default'}
                title={
                  row.kind === 'components'
                    ? 'Supplied as standard. Click again to make it optional.'
                    : 'Pre-selected on a new line. Click again to leave the group unset.'
                }
                onToggle={() => onPatchOption(i, { isDefault: !o.isDefault })}
              />

              <button
                type="button"
                title="Remove option"
                onClick={() => onRemoveOption(i)}
                className="rounded p-1 text-surface-400 hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}

          <div className="flex items-center gap-2 pt-0.5">
            <Button size="sm" variant="secondary" onClick={onAddOption}>
              <Plus className="mr-1 h-3 w-3" />
              {row.kind === 'components' ? 'Add component' : 'Add option'}
            </Button>
            {row.kind === 'select' && row.options.length > 0 && defaults === 0 && (
              <span className="text-[11px] text-surface-400">
                No default. Opens unset, and every pick is charged on its own.
              </span>
            )}
            {hasOptions && row.options.length > 0 && (
              <span className="text-[11px] text-surface-400">
                {row.options.filter((o) => o.priceAdjust).length} of {row.options.length} priced
              </span>
            )}
            {row.kind === 'select' && defaults > 1 && (
              <span className="text-[11px] text-amber-700">
                {defaults} defaults. A line takes the first.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
