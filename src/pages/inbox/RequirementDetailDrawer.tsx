import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CircleAlert, Package, Tag } from 'lucide-react';
import type { InboxEmail } from '@/types';
import type { RequirementItem } from '@/lib/requirementExtraction';
import type { Domain, FieldSpec } from '@/lib/requirementFields';
import {
  FIELD_SPECS,
  REQUIREMENT_SECTIONS,
  fieldLabel,
  fieldOptions,
  missingKeysOf,
  validateFields,
} from '@/lib/requirementFields';
import { Button, Drawer, SectionCard, StatusBadge } from '@/components/ui';
import { classNames } from '@/lib/format';
import { useApp } from '@/context/AppContext';
import { RequirementItemPanel } from '@/pages/inbox/RequirementItemPanel';
import {
  PART_FIELDS,
  masterCoveredFields,
  masterFieldOptions,
  subsumedFields,
} from '@/lib/masterDatasheet';

/**
 * Single Line-item Detail — the datasheet behind one extracted enquiry line.
 *
 * Opens as a wide overlay ON TOP of the Global Inbox rather than as its own
 * route: the sales engineer is still working the mail, and filling a gap in a
 * datasheet should not cost them the conversation they were reading.
 *
 * Everything the AI read is editable, including what it never read at all. The
 * two failure modes are kept visually distinct because they are chased
 * differently: a field the enquiry never stated is amber (ask the customer), a
 * stated value that cannot be true is rose (the enquiry contradicts itself).
 * Nothing is committed until Save Changes / Confirm Item, so a half-typed
 * datasheet never moves the card behind the drawer.
 */

export function RequirementDetailDrawer({
  email,
  item,
  onClose,
  onConfirmed,
}: {
  email: InboxEmail;
  item: RequirementItem;
  onClose: () => void;
  onConfirmed?: () => void;
}) {
  const { updateEmail, addToast } = useApp();

  // The datasheet as it stood when the drawer opened (or was last saved) — what
  // "unsaved changes" is measured against.
  const [baseline, setBaseline] = useState<Record<string, string>>(item.fields);
  const [draft, setDraft] = useState<Record<string, string>>(item.fields);

  const set = (key: string, value: string) => setDraft((d) => ({ ...d, [key]: value }));

  // Mapping the line to a different item code, or changing one of its option
  // groups, re-derives what the family is offered as — and the datasheet has to
  // follow, or it would keep describing the build that was replaced. Only the
  // fields the user has NOT touched are re-seeded: half-typed work is theirs.
  //
  // The dirty set is computed HERE and not inside a setDraft updater: React runs
  // an updater during the next render, by which point the baseline it would
  // compare against has already moved on and every field reads as hand-edited.
  const derived = `${item.itemId}|${item.modelNo}`;
  const lastDerived = useRef(derived);
  useEffect(() => {
    if (lastDerived.current === derived) return;
    lastDerived.current = derived;
    const next = { ...item.fields };
    for (const key of Object.keys({ ...baseline, ...draft })) {
      if ((baseline[key] ?? '') !== (draft[key] ?? '')) next[key] = draft[key] ?? '';
    }
    setDraft(next);
    setBaseline(item.fields);
  }, [derived, item.fields, baseline, draft]);

  // A part the matched family does not have — and a field it already states
  // through another one — cannot be specified separately on this line.
  const covered = useMemo(() => masterCoveredFields(item.match.master), [item.match.master]);
  const subsumed = useMemo(() => new Set(subsumedFields(item.match.master)), [item.match.master]);
  const absent = (key: string) =>
    Boolean(item.itemId) &&
    ((PART_FIELDS.includes(key) && !covered.has(key)) || subsumed.has(key));
  // ...and a required field that cannot be specified is not a required field
  // this line is still missing, or Confirm Item would never come off its lock.
  const notApplicable = useMemo(
    () => new Set(FIELD_SPECS.map((s) => s.key).filter(absent)),
    [item.itemId, covered, subsumed] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Validated live, so a corrected value stops being red as it is typed rather
  // than only once it is saved.
  const invalid = useMemo(() => validateFields(draft, item.domain), [draft, item.domain]);
  const missingKeys = useMemo(
    () => new Set(missingKeysOf(draft, item.domain, notApplicable)),
    [draft, item.domain, notApplicable]
  );
  const invalidCount = Object.keys(invalid).length;

  const dirty = useMemo(
    () => Object.keys({ ...baseline, ...draft }).some((k) => (baseline[k] ?? '') !== (draft[k] ?? '')),
    [baseline, draft]
  );

  const persist = (confirm: boolean) => {
    const edits = { ...(email.requirementEdits ?? {}), [item.id]: draft };
    const confirmed = new Set(email.requirementConfirmed ?? []);
    if (confirm) confirmed.add(item.id);
    updateEmail(email.id, { requirementEdits: edits, requirementConfirmed: Array.from(confirmed) });
    setBaseline(draft);
  };

  const onSave = () => {
    persist(false);
    addToast({
      type: 'success',
      title: `Line ${item.lineNo} saved`,
      message: missingKeys.size
        ? `${missingKeys.size} required ${missingKeys.size === 1 ? 'field is' : 'fields are'} still unstated.`
        : 'Every field this line needs is now stated.',
    });
  };

  // Confirming is a statement that this line is ready to be quoted, so it can
  // only be made once the datasheet supports it: nothing contradictory, nothing
  // a quotation needs left blank, and nothing on the Item Master card still
  // waiting to be accepted — a deviation from the standard build, a product
  // limitation this service trips, or a price somebody typed in by hand. Save
  // Changes stays open regardless, so partial work is never lost on the way to
  // chasing the customer.
  const outstanding = item.review.outstanding;
  const confirmBlocked = invalidCount > 0 || missingKeys.size > 0 || outstanding > 0;

  const onConfirm = () => {
    persist(true);
    addToast({
      type: 'success',
      title: `Line ${item.lineNo} confirmed`,
      message: `${item.tag} — ${item.name} is ready to quote.`,
    });
    if (onConfirmed) onConfirmed();
    else onClose();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      width="2xl"
      title={
        <span className="flex items-baseline gap-2">
          <span className="text-[12px] font-semibold tabular-nums text-surface-400">Line {item.lineNo}</span>
          <span className="truncate">{item.name}</span>
        </span>
      }
      subtitle={<DrawerSubtitle item={item} missing={missingKeys.size} invalid={invalidCount} />}
      headerExtra={<StatusBadge tone={item.status === 'error' ? 'red' : item.status === 'confirmed' ? 'green' : 'amber'} label={item.status === 'error' ? 'Error' : item.status === 'confirmed' ? 'Confirmed' : 'Needs Review'} />}
      footer={
        <>
          <span className="mr-auto text-[11px] text-surface-500">
            {invalidCount > 0
              ? `${invalidCount} ${invalidCount === 1 ? 'value cannot' : 'values cannot'} be right — fix before confirming`
              : missingKeys.size > 0
              ? `${missingKeys.size} required ${missingKeys.size === 1 ? 'field' : 'fields'} still unstated`
              : outstanding > 0
              ? `${outstanding} ${outstanding === 1 ? 'deviation or warning' : 'deviations and warnings'} still to confirm`
              : dirty
              ? 'Unsaved changes'
              : 'Datasheet complete'}
          </span>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="secondary" size="sm" onClick={onSave} disabled={!dirty}>
            Save Changes
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={onConfirm}
            disabled={confirmBlocked}
            title={
              invalidCount > 0
                ? 'Fix the values that cannot be right before confirming.'
                : missingKeys.size > 0
                ? 'Complete every required field before confirming this line.'
                : outstanding > 0
                ? 'Accept every deviation, limitation warning and custom price on the Item Master card first.'
                : undefined
            }
          >
            Confirm Item
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {item.errorNote && (
          <p className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
            <CircleAlert className="mt-px h-4 w-4 flex-none" />
            <span>{item.errorNote}</span>
          </p>
        )}

        {/* The Item Master half of the line comes first: which catalogue item is
            being quoted decides what the rest of this datasheet can even say. */}
        <RequirementItemPanel email={email} item={item} />

        {REQUIREMENT_SECTIONS.map((section) => {
          const grouped = section.fields.filter((f) => f.group);
          const plain = section.fields.filter((f) => !f.group);
          const groupName = grouped[0]?.group;
          return (
            <SectionCard key={section.id} title={section.title} description={section.description}>
              <div className="grid grid-cols-1 gap-x-3 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
                {plain.map((spec) => (
                  <DatasheetField
                    key={spec.key}
                    spec={spec}
                    domain={item.domain}
                    value={draft[spec.key] ?? ''}
                    unit={unitOf(spec, draft)}
                    missing={missingKeys.has(spec.key)}
                    error={invalid[spec.key]}
                    // Where the family has an opinion, it is the only opinion:
                    // offering Hastelloy on a rotameter that is built in three
                    // stainless grades would produce a quotation we cannot make.
                    masterOptions={masterFieldOptions(item.match.master, spec.key)}
                    standard={item.standardFields[spec.key]}
                    stated={Boolean((item.sourceFields[spec.key] ?? '').trim())}
                    notApplicable={absent(spec.key)}
                    familyName={item.match.group?.name}
                    onChange={(v) => set(spec.key, v)}
                  />
                ))}
              </div>

              {grouped.length > 0 && (
                <div className="mt-3 rounded-xl border border-surface-200 bg-surface-50/60 px-3 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-surface-400">{groupName}</p>
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2.5">
                    {grouped.map((spec) => (
                      <YesNo
                        key={spec.key}
                        label={fieldLabel(spec, item.domain)}
                        value={draft[spec.key] ?? ''}
                        error={invalid[spec.key]}
                        onChange={(v) => set(spec.key, v)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </SectionCard>
          );
        })}
      </div>
    </Drawer>
  );
}

function DrawerSubtitle({ item, missing, invalid }: { item: RequirementItem; missing: number; invalid: number }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span className="inline-flex items-center gap-1 font-medium text-surface-700">
        <Tag className="h-3 w-3" />
        {item.tag}
      </span>
      <span aria-hidden>·</span>
      <span className="truncate">{item.instrumentType || 'Instrument type not stated'}</span>
      <span aria-hidden>·</span>
      <span>
        Confidence{' '}
        <span
          className={classNames(
            'font-semibold tabular-nums',
            item.confidence >= 80 ? 'text-emerald-700' : item.confidence >= 55 ? 'text-amber-700' : 'text-rose-700'
          )}
        >
          {item.confidence}%
        </span>
      </span>
      <span aria-hidden>·</span>
      <span className={missing ? 'font-semibold text-amber-700' : undefined}>
        {missing} missing {missing === 1 ? 'field' : 'fields'}
      </span>
      {invalid > 0 && (
        <>
          <span aria-hidden>·</span>
          <span className="font-semibold text-rose-700">
            {invalid} invalid {invalid === 1 ? 'value' : 'values'}
          </span>
        </>
      )}
    </span>
  );
}

/** The unit shown inside a control — fixed, or taken from the datasheet's own
 *  flow / pressure unit so the numbers read in the units the enquiry used. */
function unitOf(spec: FieldSpec, fields: Record<string, string>): string {
  if (spec.unit) return spec.unit;
  if (spec.unitFrom) return fields[spec.unitFrom] ?? '';
  return '';
}

function DatasheetField({
  spec,
  domain,
  value,
  unit,
  missing,
  error,
  masterOptions,
  standard,
  stated,
  notApplicable,
  familyName,
  onChange,
}: {
  spec: FieldSpec;
  domain: Domain;
  value: string;
  unit: string;
  missing: boolean;
  error?: string;
  /** What the matched family is actually offered in, when it constrains this. */
  masterOptions?: string[] | null;
  /** The family's standard build for this field. */
  standard?: string;
  /** The enquiry itself stated a value here. */
  stated?: boolean;
  /** The matched family has no such part — nothing can be specified. */
  notApplicable?: boolean;
  familyName?: string;
  onChange: (v: string) => void;
}) {
  const label = fieldLabel(spec, domain);
  // Standing on the family's default is not the same as the customer having
  // said so, and the difference is worth a quotation: the second is a
  // commitment, the first is an assumption nobody has confirmed.
  const fromStandard = !stated && !!standard && value === standard;
  const tone = error
    ? 'border-rose-400 bg-rose-50/70 focus:border-rose-500 focus:ring-rose-500/20'
    : missing
    ? 'border-amber-300 bg-amber-50/70 focus:border-amber-500 focus:ring-amber-500/20'
    : '';

  if (notApplicable) {
    return (
      <div className={classNames(spec.wide && 'sm:col-span-2 xl:col-span-3')}>
        <p className="truncate text-[11px] font-medium leading-4 text-surface-400">{label}</p>
        <p className="mt-1 truncate rounded-lg border border-dashed border-surface-200 bg-surface-50 px-2.5 py-1.5 text-[12px] text-surface-400">
          Not applicable{familyName ? ` to a ${familyName.toLowerCase()}` : ''}
        </p>
      </div>
    );
  }

  // A standalone datasheet flag still reads as a flag, not as a text box.
  if (spec.kind === 'toggle') {
    return (
      <div className={classNames(spec.wide && 'sm:col-span-2 xl:col-span-3')}>
        <YesNo label={label} value={value} error={error} onChange={onChange} />
      </div>
    );
  }

  return (
    <div className={classNames(spec.wide && 'sm:col-span-2 xl:col-span-3')}>
      <label className="flex items-center gap-1 text-[11px] font-medium leading-4 text-surface-500">
        <span className="truncate">{label}</span>
        {missing && <span className="flex-none text-[10px] font-semibold uppercase text-amber-600">Required</span>}
      </label>
      <div className="relative mt-1">
        {spec.kind === 'select' ? (
          (() => {
            const options = masterOptions ?? fieldOptions(spec, domain);
            return (
              <select
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className={classNames('input appearance-none pr-7', tone)}
              >
                <option value="">Not stated</option>
                {options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
                {/* An edited value the option list does not carry still has to show. */}
                {value && !options.includes(value) && <option value={value}>{value}</option>}
              </select>
            );
          })()
        ) : (
          <input
            type="text"
            inputMode={spec.kind === 'number' ? 'decimal' : undefined}
            value={value}
            placeholder={spec.placeholder ?? 'Not stated'}
            onChange={(e) => onChange(e.target.value)}
            className={classNames('input', tone, unit && 'pr-12')}
          />
        )}
        {unit && spec.kind !== 'select' && (
          <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-surface-400">
            {unit}
          </span>
        )}
      </div>
      {error ? (
        <p className="mt-1 flex items-start gap-1 text-[11px] font-medium text-rose-600">
          <AlertTriangle className="mt-px h-3 w-3 flex-none" />
          <span>{error}</span>
        </p>
      ) : missing ? (
        <p className="mt-1 text-[11px] text-amber-700">Not stated in the enquiry</p>
      ) : fromStandard ? (
        <p className="mt-1 flex items-center gap-1 text-[11px] text-surface-400">
          <Package className="h-3 w-3 flex-none" />
          Item master standard — not stated in the enquiry
        </p>
      ) : null}
    </div>
  );
}

/** A datasheet flag. Left unset when the enquiry never said either way, so
 *  "not stated" never silently reads as "no". */
function YesNo({
  label,
  value,
  error,
  onChange,
}: {
  label: string;
  value: string;
  error?: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <p className="text-[11px] font-medium leading-4 text-surface-500">{label}</p>
      <div
        className={classNames(
          'mt-1 inline-flex overflow-hidden rounded-lg border bg-white',
          error ? 'border-rose-400' : 'border-surface-200'
        )}
      >
        {(['yes', 'no'] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onChange(value === option ? '' : option)}
            className={classNames(
              'px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors',
              value !== option
                ? 'text-surface-500 hover:bg-surface-50'
                : // A flag that IS set is worth the eye; a plain "no" is not, and
                  // must not read as an error next to the genuinely red fields.
                  option === 'yes'
                ? 'bg-brand-600 text-white'
                : 'bg-surface-600 text-white'
            )}
          >
            {option}
          </button>
        ))}
      </div>
      {error && <p className="mt-1 max-w-[220px] text-[11px] font-medium text-rose-600">{error}</p>}
      {!error && !value && <p className="mt-1 text-[11px] text-surface-400">Not stated</p>}
    </div>
  );
}
