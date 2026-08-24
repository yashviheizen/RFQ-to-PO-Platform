import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { Button, Modal, TextField } from '@/components/ui';
import type {
  ComponentOption,
  DecodificationMaster,
  ItemCode,
  SpecBlock,
  SpecOption,
  SpecRow,
} from '@/types';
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

/**
 * Authoring surface for a decodification master. Every change lands in local
 * draft state; nothing reaches the app until Publish, so one editing session
 * produces exactly one version bump rather than one per keystroke.
 */
export function DecodificationEditor({
  open,
  master,
  itemCodes,
  onPublish,
  onClose,
}: {
  open: boolean;
  master: DecodificationMaster | null;
  itemCodes: ItemCode[];
  onPublish: (m: DecodificationMaster) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<DecodificationMaster | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (open && master) {
      setDraft(structuredClone(master));
      setDirty(false);
    }
  }, [open, master]);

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

  const addRow = (blockId: string, kind: SpecRow['kind']) =>
    edit((d) => {
      block(d, blockId).rows.push(newRow(kind));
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
      // Exactly one default per option group.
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

  const codePositions = draft.blocks
    .flatMap((b) => b.rows)
    .filter((r) => r.kind === 'select' && r.codePosition !== undefined).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit — ${draft.name}`}
      subtitle={`v${draft.version} · ${codePositions} option groups contribute to the model number`}
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!dirty} onClick={() => onPublish(draft)}>
            {dirty ? `Publish as v${draft.version + 1}` : 'No changes'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextField
          label="Master name"
          value={draft.name}
          onChange={(e) => edit((d) => { d.name = e.target.value; })}
        />

        {draft.blocks.map((b) => (
          <div key={b.id} className="rounded-lg border border-surface-200">
            <div className="flex items-center gap-2 border-b border-surface-100 bg-surface-50 px-3 py-2">
              <input
                className="input h-7 flex-1 text-sm font-semibold"
                value={b.name}
                onChange={(e) => edit((d) => { block(d, b.id).name = e.target.value; })}
              />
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

            <div className="divide-y divide-surface-100">
              {b.rows.map((row) => (
                <RowEditor
                  key={row.id}
                  row={row}
                  itemCodes={itemCodes}
                  onLabel={(v) => setLabel(b.id, row.id, v)}
                  onPatchRow={(patch) => edit((d) => Object.assign(rowOf(d, b.id, row.id), patch))}
                  onAddOption={() => addOption(b.id, row.id)}
                  onPatchOption={(i, p) => patchOption(b.id, row.id, i, p)}
                  onRemoveOption={(i) => removeOption(b.id, row.id, i)}
                  onRemove={() => removeRow(b.id, row.id)}
                  onMove={(dir) => moveRow(b.id, row.id, dir)}
                />
              ))}
              {!b.rows.length && (
                <p className="px-3 py-4 text-sm text-surface-500">
                  No rows yet. Add a section, a field, an option group or a components list.
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5 border-t border-surface-100 px-3 py-2">
              {(['section', 'field', 'select', 'components'] as const).map((k) => (
                <Button key={k} size="sm" variant="secondary" onClick={() => addRow(b.id, k)}>
                  <Plus className="mr-1 h-3 w-3" />
                  {k === 'select' ? 'option group' : k}
                </Button>
              ))}
            </div>
          </div>
        ))}

        <Button size="sm" variant="secondary" onClick={addBlock}>
          <Plus className="mr-1 h-3 w-3" /> Add block (sub-assembly)
        </Button>
      </div>
    </Modal>
  );
}

function RowEditor({
  row,
  itemCodes,
  onLabel,
  onPatchRow,
  onAddOption,
  onPatchOption,
  onRemoveOption,
  onRemove,
  onMove,
}: {
  row: SpecRow;
  itemCodes: ItemCode[];
  onLabel: (v: string) => void;
  onPatchRow: (patch: Record<string, unknown>) => void;
  onAddOption: () => void;
  onPatchOption: (idx: number, patch: Partial<SpecOption & ComponentOption>) => void;
  onRemoveOption: (idx: number) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  const kindChip =
    row.kind === 'section'
      ? 'section'
      : row.kind === 'field'
        ? 'field'
        : row.kind === 'select'
          ? 'option group'
          : 'components';

  return (
    <div className="px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="chip text-[11px]">{kindChip}</span>
        <input
          className={classNames(
            'input h-7 flex-1 text-sm',
            row.kind === 'section' && 'font-semibold uppercase'
          )}
          value={row.label}
          onChange={(e) => onLabel(e.target.value)}
        />
        {row.kind === 'field' && (
          <select
            className="input h-7 w-28 text-sm"
            value={row.control}
            onChange={(e) => onPatchRow({ control: e.target.value })}
          >
            <option value="text">Text</option>
            <option value="boolean">Yes / No</option>
          </select>
        )}
        {row.kind === 'select' && (
          <label className="flex items-center gap-1 text-[11px] text-surface-500">
            <input
              type="checkbox"
              checked={row.codePosition !== undefined}
              onChange={(e) => onPatchRow({ codePosition: e.target.checked ? 1 : undefined })}
            />
            in code
          </label>
        )}
        <button type="button" title="Move up" onClick={() => onMove(-1)} className="rounded p-1 text-surface-400 hover:bg-surface-100">
          <ChevronUp className="h-4 w-4" />
        </button>
        <button type="button" title="Move down" onClick={() => onMove(1)} className="rounded p-1 text-surface-400 hover:bg-surface-100">
          <ChevronDown className="h-4 w-4" />
        </button>
        <button type="button" title="Remove row" onClick={onRemove} className="rounded p-1 text-surface-400 hover:bg-red-50 hover:text-red-600">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {row.kind === 'field' && row.control === 'text' && (
        <input
          className="input mt-1.5 h-7 text-sm"
          placeholder="Default value (optional)"
          value={row.defaultValue ?? ''}
          onChange={(e) => onPatchRow({ defaultValue: e.target.value })}
        />
      )}

      {(row.kind === 'select' || row.kind === 'components') && (
        <div className="mt-1.5 space-y-1">
          {row.options.map((o, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <input
                className="input h-7 w-20 text-sm font-medium"
                placeholder="Code"
                value={o.code}
                onChange={(e) => onPatchOption(i, { code: e.target.value })}
              />
              <input
                className="input h-7 flex-1 text-sm"
                placeholder="Description"
                value={o.label}
                onChange={(e) => onPatchOption(i, { label: e.target.value })}
              />
              {row.kind === 'components' && (
                <>
                  <input
                    type="number"
                    min={1}
                    className="input h-7 w-14 text-sm"
                    value={(o as ComponentOption).quantity ?? 1}
                    onChange={(e) => onPatchOption(i, { quantity: Math.max(1, Number(e.target.value)) })}
                  />
                  <select
                    className="input h-7 w-44 text-sm"
                    value={(o as ComponentOption).itemCodeId ?? ''}
                    onChange={(e) => onPatchOption(i, { itemCodeId: e.target.value || undefined })}
                  >
                    <option value="">No catalogue link</option>
                    {itemCodes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {row.kind === 'select' && (
                <label className="flex items-center gap-1 text-[11px] text-surface-500">
                  <input
                    type="checkbox"
                    checked={(o as SpecOption).requiresText ?? false}
                    onChange={(e) => onPatchOption(i, { requiresText: e.target.checked || undefined })}
                  />
                  custom
                </label>
              )}
              <label className="flex items-center gap-1 text-[11px] text-surface-500">
                <input
                  type="checkbox"
                  checked={o.isDefault}
                  onChange={(e) => onPatchOption(i, { isDefault: e.target.checked })}
                />
                default
              </label>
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
          <Button size="sm" variant="secondary" onClick={onAddOption}>
            <Plus className="mr-1 h-3 w-3" />
            {row.kind === 'components' ? 'Add component' : 'Add option'}
          </Button>
        </div>
      )}
    </div>
  );
}
