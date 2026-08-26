import { useMemo, useState } from 'react';
import { Plus, Pencil, Power, Mail, MailX, Inbox, Trash2 } from 'lucide-react';
import { PageHeader } from '@/layout/PageHeader';
import {
  Button,
  DataTable,
  StatusBadge,
  SearchInput,
  FilterBar,
  FilterSelect,
  Modal,
  TextField,
  TextAreaField,
  SelectField,
  Toggle,
  ConfirmDialog,
  KpiCard,
  type Column,
  type FilterChip,
} from '@/components/ui';
import { IconBtn } from '@/pages/master/ItemMaster';
import { useApp } from '@/context/AppContext';
import { formatDate, formatDateTime } from '@/lib/format';
import { useSimulatedLoading } from '@/lib/hooks';
import type { MailboxConnection, MailboxProvider } from '@/types';

// ---------------------------------------------------------------------------
// Administration → Email Management.
//
// The sales-office inboxes the platform collects from. Each row is a live
// connection: switch it off and collection stops, while every email it has
// already delivered stays in the Global Inbox. That is the whole point of an
// active flag rather than a delete — a closed office's history is still the
// company's record.
//
// Volumes and last-received times are read off the Global Inbox itself
// (InboxEmail.recipient), so a mailbox nobody writes to is visible as such
// rather than having to be taken on trust.
// ---------------------------------------------------------------------------

const PROVIDER_LABELS: Record<MailboxProvider, string> = {
  gmail: 'Google Workspace',
  outlook: 'Microsoft 365',
  imap: 'IMAP / SMTP',
};

const PROVIDER_OPTIONS = (Object.keys(PROVIDER_LABELS) as MailboxProvider[]).map((v) => ({
  value: v,
  label: PROVIDER_LABELS[v],
}));

const emptyMailbox = (seq: number): MailboxConnection => ({
  id: `mbx-new-${seq}`,
  address: '',
  label: '',
  officeId: '',
  provider: 'outlook',
  active: true,
  lastSyncAt: '',
  connectedBy: '',
  connectedAt: '',
});

export default function EmailManagement() {
  const { mailboxes, upsertMailbox, removeMailbox, offices, emails, currentUser, can, addToast } = useApp();

  const [search, setSearch] = useState('');
  const [officeF, setOfficeF] = useState('');
  const [statusF, setStatusF] = useState('');
  const [editing, setEditing] = useState<MailboxConnection | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState<MailboxConnection | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<MailboxConnection | null>(null);

  const loading = useSimulatedLoading([]);
  const canCreate = can('email_management', 'create');
  const canEdit = can('email_management', 'edit');
  const canDelete = can('email_management', 'delete');

  // What each mailbox has actually received, straight off the Global Inbox.
  const traffic = useMemo(() => {
    const map = new Map<string, { count: number; last: string }>();
    for (const e of emails) {
      if (e.sent) continue;
      const key = (e.recipient ?? '').toLowerCase();
      if (!key) continue;
      const prev = map.get(key);
      map.set(key, {
        count: (prev?.count ?? 0) + 1,
        last: !prev || e.receivedAt > prev.last ? e.receivedAt : prev.last,
      });
    }
    return map;
  }, [emails]);

  const trafficFor = (m: MailboxConnection) => traffic.get(m.address.toLowerCase()) ?? { count: 0, last: '' };

  const officeLabel = (id: string) => (id ? offices.find((o) => o.id === id)?.name ?? '—' : 'Company-wide');

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return mailboxes.filter((m) => {
      if (officeF && m.officeId !== officeF) return false;
      if (statusF === 'active' && !m.active) return false;
      if (statusF === 'inactive' && m.active) return false;
      if (s && !`${m.address} ${m.label}`.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [mailboxes, search, officeF, statusF]);

  const stats = useMemo(() => {
    const active = mailboxes.filter((m) => m.active);
    return {
      active: active.length,
      inactive: mailboxes.length - active.length,
      // Mail that arrived at an address the platform no longer collects from —
      // worth surfacing, because it is the quiet failure mode here.
      orphaned: [...traffic.keys()].filter((addr) => !mailboxes.some((m) => m.address.toLowerCase() === addr)).length,
    };
  }, [mailboxes, traffic]);

  const chips: FilterChip[] = [];
  if (officeF) chips.push({ key: 'office', label: `Office: ${officeLabel(officeF)}`, onRemove: () => setOfficeF('') });
  if (statusF) chips.push({ key: 'st', label: `Status: ${statusF}`, onRemove: () => setStatusF('') });
  if (search) chips.push({ key: 'q', label: `Search: "${search}"`, onRemove: () => setSearch('') });
  const clearAll = () => {
    setOfficeF('');
    setStatusF('');
    setSearch('');
  };

  const openNew = () => {
    setEditing(emptyMailbox(mailboxes.length + 1));
    setIsNew(true);
  };

  const toggleActive = (m: MailboxConnection) => {
    upsertMailbox({ ...m, active: !m.active });
    addToast({
      type: 'success',
      title: m.active ? 'Mailbox deactivated' : 'Mailbox activated',
      message: m.active
        ? `${m.address} — collection stopped. Mail already received stays in the Global Inbox.`
        : `${m.address} — collection resumed.`,
    });
    setConfirmToggle(null);
  };

  const columns: Column<MailboxConnection>[] = [
    {
      key: 'address',
      header: 'Mailbox',
      sticky: 'left',
      width: '300px',
      sortValue: (r) => r.address,
      render: (r) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {r.active ? (
              <Mail className="h-4 w-4 flex-none text-brand-500" />
            ) : (
              <MailX className="h-4 w-4 flex-none text-surface-300" />
            )}
            <span className="truncate font-medium text-surface-800">{r.address}</span>
          </div>
          <p className="mt-0.5 truncate pl-6 text-[11px] text-surface-400">{r.label}</p>
        </div>
      ),
    },
    {
      key: 'office',
      header: 'Sales Office',
      width: '150px',
      sortValue: (r) => officeLabel(r.officeId),
      render: (r) =>
        r.officeId ? (
          <span className="text-surface-600">{officeLabel(r.officeId)}</span>
        ) : (
          <span className="text-[11px] font-medium text-surface-400">Company-wide</span>
        ),
    },
    {
      key: 'provider',
      header: 'Provider',
      width: '150px',
      sortValue: (r) => PROVIDER_LABELS[r.provider],
      render: (r) => <span className="text-surface-600">{PROVIDER_LABELS[r.provider]}</span>,
    },
    {
      key: 'received',
      header: 'Received',
      width: '160px',
      sortValue: (r) => trafficFor(r).count,
      render: (r) => {
        const t = trafficFor(r);
        return t.count === 0 ? (
          <span className="text-[11px] text-surface-400">No mail yet</span>
        ) : (
          <div>
            <span className="font-medium text-surface-700">{t.count}</span>
            <span className="text-surface-400"> email{t.count === 1 ? '' : 's'}</span>
            <p className="text-[11px] text-surface-400">last {formatDate(t.last, { short: true })}</p>
          </div>
        );
      },
    },
    {
      key: 'sync',
      header: 'Last Sync',
      width: '160px',
      sortValue: (r) => r.lastSyncAt,
      render: (r) =>
        r.active ? (
          <span className="text-[12px] text-surface-600">{formatDateTime(r.lastSyncAt)}</span>
        ) : (
          <span className="text-[11px] text-surface-400">Paused</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      width: '110px',
      sortValue: (r) => (r.active ? 1 : 0),
      render: (r) => <StatusBadge tone={r.active ? 'green' : 'gray'} label={r.active ? 'Active' : 'Inactive'} />,
    },
    {
      key: 'actions',
      header: '',
      width: '120px',
      sticky: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-0.5">
          {canEdit && (
            <>
              <IconBtn
                title="Edit connection"
                onClick={() => {
                  setEditing(r);
                  setIsNew(false);
                }}
              >
                <Pencil className="h-4 w-4" />
              </IconBtn>
              <IconBtn title={r.active ? 'Deactivate' : 'Activate'} onClick={() => setConfirmToggle(r)}>
                <Power className={r.active ? 'h-4 w-4 text-amber-500' : 'h-4 w-4 text-emerald-500'} />
              </IconBtn>
            </>
          )}
          {canDelete && (
            <IconBtn title="Disconnect" onClick={() => setConfirmRemove(r)}>
              <Trash2 className="h-4 w-4 text-rose-500" />
            </IconBtn>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Email Management"
        description="Sales-office inboxes the platform collects from. Deactivating a mailbox stops collection; mail already received stays in the Global Inbox."
        crumbs={[{ label: 'Administration' }, { label: 'Email Management' }]}
        actions={
          canCreate ? (
            <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={openNew}>
              Connect Mailbox
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard
          label="Active mailboxes"
          value={stats.active}
          icon={<Mail className="h-5 w-5" />}
          accent="emerald"
          sub="Collecting into the Global Inbox"
        />
        <KpiCard
          label="Inactive"
          value={stats.inactive}
          icon={<MailX className="h-5 w-5" />}
          accent="slate"
          sub="Paused — history retained"
        />
        <KpiCard
          label="Unregistered recipients"
          value={stats.orphaned}
          icon={<Inbox className="h-5 w-5" />}
          accent={stats.orphaned > 0 ? 'amber' : 'slate'}
          sub="Delivered mail, but not connected here"
        />
      </div>

      <div className="card">
        <div className="border-b border-surface-100 p-4">
          <FilterBar chips={chips} onClearAll={clearAll}>
            <SearchInput value={search} onChange={setSearch} placeholder="Search address or label…" className="w-full sm:w-64" />
            <FilterSelect
              value={officeF}
              onChange={setOfficeF}
              placeholder="All offices"
              options={offices.map((o) => ({ value: o.id, label: o.name }))}
            />
            <FilterSelect
              value={statusF}
              onChange={setStatusF}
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
          rows={filtered}
          rowKey={(r) => r.id}
          loading={loading}
          emptyTitle="No mailboxes found"
          emptyMessage="Connect a sales-office inbox to start collecting mail into the Global Inbox."
          emptyAction={
            canCreate ? (
              <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={openNew}>
                Connect Mailbox
              </Button>
            ) : undefined
          }
        />
      </div>

      {editing && (
        <MailboxFormModal
          mailbox={editing}
          isNew={isNew}
          mailboxes={mailboxes}
          offices={offices.map((o) => ({ value: o.id, label: `${o.name} (${o.code})` }))}
          onClose={() => setEditing(null)}
          onSave={(m) => {
            upsertMailbox(
              isNew ? { ...m, connectedBy: currentUser.fullName, connectedAt: new Date().toISOString().slice(0, 10) } : m
            );
            addToast({
              type: 'success',
              title: isNew ? 'Mailbox connected' : 'Mailbox updated',
              message: m.address,
            });
            setEditing(null);
          }}
        />
      )}

      <ConfirmDialog
        open={!!confirmToggle}
        onClose={() => setConfirmToggle(null)}
        onConfirm={() => confirmToggle && toggleActive(confirmToggle)}
        title={confirmToggle?.active ? 'Deactivate mailbox?' : 'Activate mailbox?'}
        message={
          confirmToggle?.active
            ? `The platform will stop collecting from ${confirmToggle?.address}. Mail already received stays in the Global Inbox.`
            : `The platform will resume collecting from ${confirmToggle?.address}.`
        }
        confirmLabel={confirmToggle?.active ? 'Deactivate' : 'Activate'}
        danger={confirmToggle?.active}
      />

      <ConfirmDialog
        open={!!confirmRemove}
        onClose={() => setConfirmRemove(null)}
        onConfirm={() => {
          if (confirmRemove) {
            removeMailbox(confirmRemove.id);
            addToast({ type: 'success', title: 'Mailbox disconnected', message: confirmRemove.address });
          }
          setConfirmRemove(null);
        }}
        title="Disconnect mailbox?"
        message={`${confirmRemove?.address} will be removed from Email Management. Mail it already delivered stays in the Global Inbox. To pause collection without removing the record, deactivate it instead.`}
        confirmLabel="Disconnect"
        danger
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Connect / edit a mailbox. No credentials are handled here — the prototype
// records WHICH inbox is connected and whether it is collecting, not how it
// authenticates.
// ---------------------------------------------------------------------------
function MailboxFormModal({
  mailbox,
  isNew,
  mailboxes,
  offices,
  onClose,
  onSave,
}: {
  mailbox: MailboxConnection;
  isNew: boolean;
  mailboxes: MailboxConnection[];
  offices: { value: string; label: string }[];
  onClose: () => void;
  onSave: (m: MailboxConnection) => void;
}) {
  const [form, setForm] = useState<MailboxConnection>(mailbox);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof MailboxConnection>(key: K, value: MailboxConnection[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const submit = () => {
    const e: Record<string, string> = {};
    const address = form.address.trim().toLowerCase();
    if (!address) e.address = 'Mailbox address is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) e.address = 'Enter a valid email address';
    else if (mailboxes.some((m) => m.id !== form.id && m.address.toLowerCase() === address))
      e.address = 'This mailbox is already connected';
    if (!form.label.trim()) e.label = 'A label is required';
    setErrors(e);
    if (Object.keys(e).length) return;
    onSave({ ...form, address, label: form.label.trim() });
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={isNew ? 'Connect Mailbox' : `Edit — ${mailbox.address}`}
      subtitle="Mail arriving at this address is collected into the Global Inbox and scoped to the office below."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit}>
            {isNew ? 'Connect Mailbox' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label="Mailbox Address"
            required
            value={form.address}
            error={errors.address}
            onChange={(e) => set('address', e.target.value)}
            placeholder="sales.mumbai@flowtech-instruments.com"
          />
          <TextField
            label="Label"
            required
            value={form.label}
            error={errors.label}
            onChange={(e) => set('label', e.target.value)}
            placeholder="Mumbai — Sales"
          />
          <SelectField
            label="Sales Office"
            value={form.officeId}
            onChange={(e) => set('officeId', e.target.value)}
            options={[{ value: '', label: 'Company-wide (no office)' }, ...offices]}
            hint="Scopes the mail this inbox delivers to one office"
          />
          <SelectField
            label="Provider"
            value={form.provider}
            onChange={(e) => set('provider', e.target.value as MailboxProvider)}
            options={PROVIDER_OPTIONS}
          />
        </div>

        <TextAreaField
          label="Notes"
          rows={2}
          value={form.notes ?? ''}
          onChange={(e) => set('notes', e.target.value)}
          placeholder="Anything the next administrator should know…"
        />

        <div className="rounded-xl border border-surface-200 p-3">
          <Toggle checked={form.active} onChange={(v) => set('active', v)} label="Collecting" />
          <p className="mt-1.5 text-[11px] text-surface-400">
            Off pauses collection from this address. Mail already received stays in the Global Inbox.
          </p>
        </div>

        {!isNew && (form.connectedBy || form.connectedAt) && (
          <p className="text-[11px] text-surface-400">
            Connected by {form.connectedBy || '—'} on {form.connectedAt ? formatDate(form.connectedAt) : '—'}.
          </p>
        )}
      </div>
    </Modal>
  );
}
