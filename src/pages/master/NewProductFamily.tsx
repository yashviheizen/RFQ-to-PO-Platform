import { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { Button, Modal, SelectField, TextField } from '@/components/ui';
import { useApp } from '@/context/AppContext';
import { hsnForItem } from '@/lib/hsn';
import type { DecodificationMaster, ItemCode, VariantAxis } from '@/types';
import {
  blankMaster,
  cloneMasterForGroup,
  deriveModelPrefix,
  newGroupId,
  templateCandidates,
} from '@/lib/masterTemplates';
import { formatItemCode } from '@/lib/itemCoding';
import { VariantAxisFields } from './VariantAxisFields';
import { classNames, formatINR } from '@/lib/format';
import { UNITS } from '@/lib/labels';

interface VariantRow {
  id: string;
  variantValue: string;
  name: string;
  unitPrice: number;
}

const STEPS = ['Family', 'Datasheet', 'Variants'] as const;

const DEFAULT_AXIS: VariantAxis = { label: 'Line Size', kind: 'size', sizeStandard: 'DN' };

/**
 * Register a family, its datasheet and its first finished-good sizes in one
 * pass. The three masters are still the data model underneath; this exists so
 * onboarding is a single task instead of three ordered page visits.
 */
export function NewProductFamily({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone?: (groupName: string, codes: ItemCode[]) => void;
}) {
  const {
    itemCategories,
    itemGroups,
    decodificationMasters,
    hsn,
    createProductFamily,
    addToast,
  } = useApp();

  const [step, setStep] = useState(0);
  const [categoryId, setCategoryId] = useState('');
  const [name, setName] = useState('');
  const [prefix, setPrefix] = useState('');
  const [modelPrefix, setModelPrefix] = useState('');
  const [modelTouched, setModelTouched] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [hsnCode, setHsnCode] = useState('9026');
  const [unit, setUnit] = useState('Nos');
  const [axis, setAxis] = useState<VariantAxis>(DEFAULT_AXIS);
  const [rows, setRows] = useState<VariantRow[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const templates = useMemo(
    () => templateCandidates(itemGroups, decodificationMasters),
    [itemGroups, decodificationMasters]
  );

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setCategoryId(itemCategories[0]?.id ?? '');
    setName('');
    setPrefix('');
    setModelPrefix('');
    setModelTouched(false);
    setTemplateId('');
    setHsnCode('9026');
    setUnit('Nos');
    setAxis(DEFAULT_AXIS);
    setRows([{ id: 'var-1', variantValue: '', name: '', unitPrice: 0 }]);
    setErrors({});
  }, [open, itemCategories]);

  if (!open) return null;

  const cleanPrefix = prefix.trim().toUpperCase();
  const effectiveModelPrefix = modelTouched ? modelPrefix : deriveModelPrefix(cleanPrefix);

  const template = templates.find((t) => t.master.id === templateId) ?? null;

  const validateFamily = () => {
    const e: Record<string, string> = {};
    if (!categoryId) e.categoryId = 'Category is required';
    if (!name.trim()) e.name = 'Family name is required';
    if (!cleanPrefix) e.prefix = 'Prefix is required';
    else if (!/^[A-Z]{2,6}$/.test(cleanPrefix)) e.prefix = 'Prefix must be 2–6 letters';
    else if (itemGroups.some((g) => g.prefix.toUpperCase() === cleanPrefix))
      e.prefix = 'Prefix already in use';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const validateVariants = () => {
    const e: Record<string, string> = {};
    const low = axis.label.toLowerCase();
    const filled = rows.filter((r) => r.variantValue.trim());
    if (!axis.label.trim()) e.variants = 'Name the factor this family is catalogued by';
    else if (!filled.length) e.variants = `Add at least one ${low}`;
    const seen = new Set<string>();
    for (const r of filled) {
      const k = r.variantValue.trim().toLowerCase();
      if (seen.has(k)) e.variants = `Duplicate ${low}: ${r.variantValue}`;
      seen.add(k);
    }
    setErrors(e);
    return !Object.keys(e).length;
  };

  const next = () => {
    if (step === 0 && !validateFamily()) return;
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const submit = () => {
    if (!validateVariants()) return;
    const groupId = newGroupId(cleanPrefix);
    const master: DecodificationMaster = template
      ? cloneMasterForGroup(template.master, groupId, `${name.trim()} — Datasheet`)
      : blankMaster(groupId, `${name.trim()} — Datasheet`);

    const variants = rows
      .filter((r) => r.variantValue.trim())
      .map((r) => ({
        variantValue: r.variantValue.trim(),
        goodsType: 'finished' as const,
        name: r.name.trim() || `${name.trim()} ${r.variantValue.trim()}`,
        hsnId: hsnForItem({ hsnCode }, hsn)?.id,
        hsnCode,
        unit,
        unitPrice: r.unitPrice,
        active: true,
      }));

    const { codes } = createProductFamily({
      group: {
        categoryId,
        name: name.trim(),
        prefix: cleanPrefix,
        modelPrefix: effectiveModelPrefix,
        variantAxis: { ...axis, label: axis.label.trim() },
        active: true,
      },
      master,
      variants,
    });

    addToast({
      type: 'success',
      title: 'Product family registered',
      message: `${name.trim()} — ${codes.length} item code${codes.length === 1 ? '' : 's'} released`,
    });
    onDone?.(name.trim(), codes);
    onClose();
  };

  const addRow = () =>
    setRows((r) => [
      ...r,
      { id: `var-${r.length + 1}-${Date.now()}`, variantValue: '', name: '', unitPrice: 0 },
    ]);
  const patchRow = (id: string, patch: Partial<VariantRow>) =>
    setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const removeRow = (id: string) => setRows((r) => (r.length > 1 ? r.filter((x) => x.id !== id) : r));

  const filledCount = rows.filter((r) => r.variantValue.trim()).length;

  // When the axis is bound to a coded option group, the datasheet already lists
  // every value this family is made in — release one code per option.
  const boundOptions = (() => {
    if (!axis.masterKey || !template) return null;
    for (const b of template.master.blocks)
      for (const row of b.rows)
        if (row.kind === 'select' && row.key === axis.masterKey)
          return row.options.filter((o) => !o.requiresText);
    return null;
  })();

  const fillFromDatasheet = () => {
    if (!boundOptions) return;
    setRows(
      boundOptions.map((o, i) => ({
        id: `var-ds-${i}`,
        variantValue: o.label,
        name: '',
        unitPrice: 0,
      }))
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New Product Family"
      subtitle="Register the family, its datasheet and its first sizes in one go"
      size="xl"
      fitViewport
      footer={
        <>
          <Button variant="secondary" onClick={step === 0 ? onClose : () => setStep((s) => s - 1)}>
            {step === 0 ? 'Cancel' : 'Back'}
          </Button>
          {step < STEPS.length - 1 ? (
            <Button variant="primary" onClick={next}>
              Continue
            </Button>
          ) : (
            <Button variant="primary" onClick={submit} disabled={!filledCount}>
              Create family &amp; {filledCount} item code{filledCount === 1 ? '' : 's'}
            </Button>
          )}
        </>
      }
    >
      <ol className="mb-4 flex items-center gap-2 text-sm">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <span
              className={classNames(
                'flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium',
                i < step
                  ? 'bg-brand-600 text-white'
                  : i === step
                    ? 'bg-brand-100 text-brand-700 ring-1 ring-brand-400'
                    : 'bg-surface-100 text-surface-500'
              )}
            >
              {i < step ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <span className={i === step ? 'font-medium text-surface-800' : 'text-surface-500'}>
              {s}
            </span>
            {i < STEPS.length - 1 && <span className="mx-1 text-surface-300">→</span>}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            label="Category"
            required
            value={categoryId}
            error={errors.categoryId}
            options={itemCategories.map((c) => ({ value: c.id, label: c.name }))}
            onChange={(e) => setCategoryId(e.target.value)}
          />
          <TextField
            label="Product Family"
            required
            value={name}
            error={errors.name}
            placeholder="e.g. Coriolis flowmeter"
            onChange={(e) => setName(e.target.value)}
          />
          <div>
            <TextField
              label="Prefix"
              required
              value={prefix}
              error={errors.prefix}
              placeholder="e.g. CRFM"
              onChange={(e) => setPrefix(e.target.value.toUpperCase())}
            />
            <p className="mt-1 text-xs text-surface-500">
              Starts the item-code series{cleanPrefix ? `: ${formatItemCode(cleanPrefix, 1)}` : ''}.
            </p>
          </div>
          <div>
            <TextField
              label="Model Prefix"
              value={effectiveModelPrefix}
              onChange={(e) => {
                setModelTouched(true);
                setModelPrefix(e.target.value);
              }}
            />
            <p className="mt-1 text-xs text-surface-500">
              {modelTouched ? 'Overridden.' : 'Derived from the prefix — edit only if it differs.'}
            </p>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-3">
          <p className="text-sm text-surface-600">
            A datasheet averages 34 rows and 43 options. Start from a similar family and adjust
            rather than authoring it blank — you can edit it fully afterwards.
          </p>
          <SelectField
            label="Start from"
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            options={[
              { value: '', label: 'Blank datasheet' },
              ...templates.map((t) => ({
                value: t.master.id,
                label: `${t.group.name} (${t.group.prefix})`,
              })),
            ]}
          />
          {template ? (
            <div className="rounded-lg border border-surface-200 bg-surface-50 p-3 text-sm">
              <div className="font-medium text-surface-800">{template.master.name}</div>
              <div className="mt-1 text-surface-600">
                {template.master.blocks.reduce((n, b) => n + b.rows.length, 0)} rows ·{' '}
                {template.master.blocks.reduce(
                  (n, b) =>
                    n +
                    b.rows.reduce(
                      (m, r) => m + (r.kind === 'select' || r.kind === 'components' ? r.options.length : 0),
                      0
                    ),
                  0
                )}{' '}
                options · {template.master.blocks.length} block
                {template.master.blocks.length === 1 ? '' : 's'} will be copied.
              </div>
            </div>
          ) : (
            <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
              A blank datasheet means this family can be created, but you will need to author its
              rows before quotations show anything useful.
            </p>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label="HSN Code"
              value={hsnCode}
              options={hsn
                .filter((h) => h.active)
                .map((h) => ({ value: h.code, label: `${h.code} — ${h.description.slice(0, 28)}…` }))}
              onChange={(e) => setHsnCode(e.target.value)}
            />
            <SelectField
              label="Unit"
              value={unit}
              options={UNITS.map((u) => ({ value: u, label: u }))}
              onChange={(e) => setUnit(e.target.value)}
            />
          </div>
          <p className="text-xs text-surface-500">
            Shared by every row below. Each row becomes its own finished-good item code.
          </p>

          <div className="rounded-lg border border-surface-200 bg-surface-50 p-3">
            <h4 className="mb-1 text-sm font-semibold text-surface-800">Catalogued by</h4>
            <p className="mb-3 text-xs text-surface-500">
              What separates one code in this family from another. Most families release
              one code per line size, but a pressure transmitter is catalogued by pressure
              range and a displacer switch by its number of set points.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <VariantAxisFields
                value={axis}
                master={template?.master ?? null}
                onChange={setAxis}
              />
            </div>
            {boundOptions && (
              <div className="mt-3 flex items-center justify-between gap-3 border-t border-surface-200 pt-3">
                <span className="text-xs text-surface-600">
                  The datasheet lists {boundOptions.length} values on this axis.
                </span>
                <Button size="sm" variant="secondary" onClick={fillFromDatasheet}>
                  Release all {boundOptions.length} from datasheet
                </Button>
              </div>
            )}
          </div>

          {/*
            Releasing every value off the datasheet can drop twenty rows in here.
            They scroll under a pinned header instead of growing the dialog. The
            header is sticky on the cells, not on <thead>: a collapsed-border
            table leaves a sliver of the scrolled row above a sticky <thead>.
          */}
          <div className="max-h-[min(19rem,38vh)] overflow-y-auto rounded-lg border border-surface-200">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wide text-surface-500">
                <tr>
                  {[
                    { label: 'Code', className: 'w-28 text-left' },
                    { label: axis.label || 'Variant', className: 'w-40 text-left' },
                    { label: 'Name (optional)', className: 'text-left' },
                    { label: 'Unit Price', className: 'w-32 text-right' },
                    { label: '', className: 'w-8' },
                  ].map((h, i) => (
                    <th
                      key={i}
                      className={classNames(
                        'sticky top-0 z-10 bg-surface-50 px-2 py-2 shadow-[inset_0_-1px_0_#e5e5e2]',
                        h.className
                      )}
                    >
                      {h.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100">
                {rows.map((r, i) => (
                  <tr key={r.id}>
                    <td className="px-2 py-1.5 font-medium text-surface-500">
                      {cleanPrefix ? formatItemCode(cleanPrefix, i + 1) : '—'}
                    </td>
                    <td className="px-2 py-1.5">
                      {boundOptions ? (
                        <select
                          className="input h-8"
                          value={r.variantValue}
                          onChange={(e) => patchRow(r.id, { variantValue: e.target.value })}
                        >
                          <option value="">Select…</option>
                          {boundOptions.map((o) => (
                            <option key={o.code} value={o.label}>
                              {o.code} — {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          className="input h-8"
                          placeholder={axis.kind === 'size' ? 'DN50' : '0 to 50 Bar'}
                          value={r.variantValue}
                          onChange={(e) => patchRow(r.id, { variantValue: e.target.value })}
                        />
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        className="input h-8"
                        placeholder={
                          r.variantValue
                            ? `${name || 'Family'} ${r.variantValue}`
                            : `Auto from family + ${(axis.label || 'variant').toLowerCase()}`
                        }
                        value={r.name}
                        onChange={(e) => patchRow(r.id, { name: e.target.value })}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        className="input h-8 text-right"
                        value={r.unitPrice}
                        onChange={(e) => patchRow(r.id, { unitPrice: Number(e.target.value) })}
                      />
                    </td>
                    <td className="px-1">
                      <button
                        type="button"
                        title="Remove size"
                        onClick={() => removeRow(r.id)}
                        className="rounded p-1 text-surface-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {errors.variants && <p className="text-sm text-red-600">{errors.variants}</p>}

          <div className="flex items-center justify-between">
            <Button size="sm" variant="secondary" onClick={addRow}>
              <Plus className="mr-1 h-3 w-3" /> Add {(axis.label || 'variant').toLowerCase()}
            </Button>
            <span className="text-xs text-surface-500">
              {filledCount} code{filledCount === 1 ? '' : 's'} ·{' '}
              {formatINR(rows.reduce((n, r) => n + (r.variantValue.trim() ? r.unitPrice : 0), 0))} total
              list
            </span>
          </div>
        </div>
      )}
    </Modal>
  );
}
