import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Copy, Trash2, Lock, Users, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/layout/PageHeader';
import {
  Button,
  StatusBadge,
  SearchInput,
  Modal,
  TextField,
  TextAreaField,
  SelectField,
  ConfirmDialog,
  EmptyState,
  PermissionMatrixEditor,
} from '@/components/ui';
import { IconBtn } from '@/pages/master/ItemMaster';
import { useApp } from '@/context/AppContext';
import { classNames } from '@/lib/format';
import { CATEGORY_LABELS, enabledCount, isProtectedRole, isSuperAdminRole } from '@/lib/roleHelpers';
import {
  cloneFeature,
  emptyFeaturePermissions,
  equalsFeature,
  deriveLegacyPermissions,
  deriveInbox,
} from '@/lib/featurePermissions';
import type { RoleCategory, RoleDefinition } from '@/types';

// ---------------------------------------------------------------------------
// Administration → Role Management.
//
// The role register: create, copy, rename and delete roles, and edit the
// default permission template each one hands to the employees on it. Employee
// Master assigns these roles and holds per-employee overrides; this screen owns
// what a role MEANS.
//
// Editing a role's defaults propagates to every employee still on those
// defaults. Employees who were given individual overrides keep them — a
// deliberate change to one person's access is not something a role edit should
// silently undo.
// ---------------------------------------------------------------------------

// A brand-new role starts from nothing rather than from a copy of Super Admin:
// permissions should be granted deliberately, not switched off after the fact.
const blankRole = (seq: number): RoleDefinition => ({
  id: `role-custom-${seq}`,
  name: '',
  category: 'stakeholder',
  description: '',
  system: false,
  baseRole: 'sales_user',
  featurePermissions: emptyFeaturePermissions(),
});

export default function RoleManagement() {
  const { roles, users, upsertRole, removeRole, upsertUser, can, addToast } = useApp();
  const [search, setSearch] = useState('');
  // editor: null = list; { def, prev } = editing existing; { def } = create / copy
  const [editor, setEditor] = useState<{ def: RoleDefinition; prev?: RoleDefinition } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<RoleDefinition | null>(null);

  const canCreate = can('role_management', 'create');
  const canEdit = can('role_management', 'edit');
  const canDelete = can('role_management', 'delete');

  const employeeCount = (id: string) => users.filter((u) => u.roleId === id).length;

  // Ids are minted from the register's own size so a new role is deterministic
  // across renders — the prototype holds no clock-driven state.
  const nextSeq = roles.length + 1;

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return roles;
    return roles.filter((r) => `${r.name} ${r.description}`.toLowerCase().includes(s));
  }, [roles, search]);

  // Save an edited role definition; when its default template changed,
  // propagate the new defaults to every employee still ON the defaults
  // (individual overrides are preserved untouched).
  const saveRole = (def: RoleDefinition, prev?: RoleDefinition) => {
    upsertRole(def);
    if (prev) {
      let touched = 0;
      for (const u of users) {
        if (u.roleId !== def.id) continue;
        const onDefaults = equalsFeature(u.featurePermissions, prev.featurePermissions);
        const fp = onDefaults ? cloneFeature(def.featurePermissions) : u.featurePermissions;
        if (onDefaults || u.role !== def.baseRole) {
          upsertUser({
            ...u,
            role: def.baseRole,
            featurePermissions: fp,
            permissions: deriveLegacyPermissions(fp),
            inboxPermissions: deriveInbox(fp),
          });
          if (onDefaults) touched += 1;
        }
      }
      addToast({
        type: 'success',
        title: 'Role updated',
        message:
          touched > 0
            ? `${def.name} — new defaults applied to ${touched} employee${touched === 1 ? '' : 's'} without overrides.`
            : `${def.name} saved.`,
      });
    } else {
      addToast({ type: 'success', title: 'Role created', message: `${def.name} (${CATEGORY_LABELS[def.category]})` });
    }
  };

  const deleteRole = (def: RoleDefinition) => {
    if (isProtectedRole(def)) {
      addToast({ type: 'error', title: 'Protected role', message: `${def.name} is a system role and cannot be deleted.` });
      return;
    }
    const inUse = employeeCount(def.id);
    if (inUse > 0) {
      addToast({
        type: 'error',
        title: 'Role is in use',
        message: `${def.name} is assigned to ${inUse} employee${inUse === 1 ? '' : 's'}. Reassign them first.`,
      });
      return;
    }
    removeRole(def.id);
    addToast({ type: 'success', title: 'Role deleted', message: def.name });
  };

  const startCreate = () => setEditor({ def: blankRole(nextSeq) });

  const startCopy = (src: RoleDefinition) =>
    setEditor({
      def: {
        ...blankRole(nextSeq),
        name: `Copy of ${src.name}`,
        category: src.category,
        description: src.description,
        baseRole: src.baseRole,
        featurePermissions: cloneFeature(src.featurePermissions),
        copiedFrom: src.id,
      },
    });

  const startEdit = (def: RoleDefinition) =>
    setEditor({ def: { ...def, featurePermissions: cloneFeature(def.featurePermissions) }, prev: def });

  const section = (category: RoleCategory) => {
    const list = filtered.filter((r) => r.category === category);
    if (list.length === 0) return null;
    return (
      <section key={category} className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-surface-100 px-4 py-3">
          <h3 className="text-[13px] font-bold text-surface-800">{CATEGORY_LABELS[category]}</h3>
          <p className="text-[11px] text-surface-400">
            {category === 'admin'
              ? 'Platform roles — the only category that can reach Administration'
              : 'Category — groups the operational roles; not a selectable role'}
          </p>
          <span className="ml-auto text-[11px] font-medium text-surface-400">
            {list.length} role{list.length === 1 ? '' : 's'}
          </span>
        </div>
        <div>
          {list.map((r, i) => {
            const count = employeeCount(r.id);
            const { on, total } = enabledCount(r.featurePermissions);
            const locked = isProtectedRole(r);
            return (
              <div
                key={r.id}
                className={classNames('flex flex-wrap items-center gap-3 px-4 py-3', i > 0 && 'border-t border-surface-100')}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[13px] font-semibold text-surface-800">{r.name}</span>
                    {r.system ? (
                      <StatusBadge tone="slate" dot={false} label="System" />
                    ) : (
                      <StatusBadge tone="teal" dot={false} label="Custom" />
                    )}
                    {locked && (
                      <span
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-surface-400"
                        title={`${r.name} is a system role and cannot be deleted`}
                      >
                        <Lock className="h-3 w-3" /> Protected
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[12px] text-surface-500" title={r.description}>
                    {r.description || '—'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-surface-400">
                    <Link to="/administration/employees" className="inline-flex items-center gap-1 hover:text-surface-600">
                      <Users className="h-3 w-3" />
                      {count} employee{count === 1 ? '' : 's'}
                    </Link>
                    {' • '}
                    {on} of {total} permissions enabled
                    {r.copiedFrom ? ` • copied from ${roles.find((x) => x.id === r.copiedFrom)?.name ?? 'a deleted role'}` : ''}
                  </p>
                </div>
                <div className="flex flex-none items-center gap-0.5">
                  <IconBtn
                    title={canEdit ? (locked ? 'Edit default permissions' : 'Edit / rename') : 'View permissions'}
                    onClick={() => startEdit(r)}
                  >
                    <Pencil className="h-4 w-4" />
                  </IconBtn>
                  {canCreate && (
                    <IconBtn title="Copy role" onClick={() => startCopy(r)}>
                      <Copy className="h-4 w-4" />
                    </IconBtn>
                  )}
                  {canDelete &&
                    (locked ? (
                      <span
                        className="inline-flex h-8 w-8 cursor-not-allowed items-center justify-center text-surface-300"
                        title={`${r.name} is a system role and cannot be deleted`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </span>
                    ) : (
                      <IconBtn title="Delete role" onClick={() => setConfirmDelete(r)}>
                        <Trash2 className="h-4 w-4 text-rose-500" />
                      </IconBtn>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  const sections = [section('admin'), section('stakeholder')].filter(Boolean);

  return (
    <>
      <PageHeader
        title="Role Management"
        description="Create, copy and rename roles, and set the default permissions each one gives the employees assigned to it."
        crumbs={[{ label: 'Administration' }, { label: 'Role Management' }]}
        actions={
          canCreate ? (
            <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={startCreate}>
              Create Custom Role
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Search roles…" className="w-full sm:w-72" />
      </div>

      <div className="space-y-4">
        {sections.length > 0 ? (
          sections
        ) : (
          <div className="card p-6">
            <EmptyState
              title="No roles found"
              message={search ? `Nothing matches "${search}".` : 'The role register is empty.'}
            />
          </div>
        )}
      </div>

      {editor && (
        <RoleEditModal
          def={editor.def}
          isNew={!editor.prev}
          roles={roles}
          readOnly={!canEdit && !!editor.prev}
          onClose={() => setEditor(null)}
          onSave={(d) => {
            saveRole(d, editor.prev);
            setEditor(null);
          }}
        />
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => {
          if (confirmDelete) deleteRole(confirmDelete);
          setConfirmDelete(null);
        }}
        title="Delete role?"
        message={
          confirmDelete
            ? employeeCount(confirmDelete.id) > 0
              ? `${confirmDelete.name} is assigned to ${employeeCount(confirmDelete.id)} employee(s) — deletion will be refused until they are reassigned.`
              : `${confirmDelete.name} will be permanently removed from the role register.`
            : ''
        }
        confirmLabel="Delete"
        danger
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Role editor — create / copy / rename a role and edit its default permission
// template. System platform roles keep their name and category.
// ---------------------------------------------------------------------------
function RoleEditModal({
  def,
  isNew,
  roles,
  readOnly,
  onClose,
  onSave,
}: {
  def: RoleDefinition;
  isNew: boolean;
  roles: RoleDefinition[];
  readOnly?: boolean;
  onClose: () => void;
  onSave: (d: RoleDefinition) => void;
}) {
  const [form, setForm] = useState<RoleDefinition>(def);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setForm(def);
    setErrors({});
  }, [def]);

  const locked = isProtectedRole(def);
  const nameLocked = readOnly || locked; // system platform roles cannot be renamed
  const categoryLocked = readOnly || def.system; // system roles keep their category
  // Super Admin's matrix is the platform floor and is never editable — see
  // lib/roleHelpers.isSuperAdminRole. The store enforces this too, so an edit
  // that slipped through here would be discarded rather than saved.
  const permissionsLocked = readOnly || isSuperAdminRole(def);

  const submit = () => {
    const e: Record<string, string> = {};
    const name = form.name.trim();
    if (!name) e.name = 'Role name is required';
    else if (roles.some((r) => r.id !== form.id && r.name.trim().toLowerCase() === name.toLowerCase()))
      e.name = 'A role with this name already exists';
    setErrors(e);
    if (Object.keys(e).length) return;

    // Category drives the scope archetype for custom roles: Admin-category
    // roles see all offices; Stakeholder roles are office-scoped. Copies keep
    // their source archetype unless the category was changed.
    let baseRole = form.baseRole;
    if (!form.system) {
      if (form.category === 'admin') baseRole = 'super_admin';
      else if (baseRole === 'super_admin') baseRole = 'sales_user';
    }
    onSave({ ...form, name, baseRole });
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={isNew ? (def.copiedFrom ? 'Copy Role' : 'Create Custom Role') : `Edit Role — ${def.name}`}
      subtitle={
        readOnly
          ? 'Read-only — you do not have Edit on Role Management'
          : isNew
            ? 'Name the role, pick its category and set its default permissions'
            : def.system
              ? 'System role — edit its default permissions'
              : 'Custom role — rename or edit its default permissions'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {readOnly ? 'Close' : 'Cancel'}
          </Button>
          {!readOnly && (
            <Button variant="primary" onClick={submit}>
              {isNew ? 'Create Role' : 'Save Role'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label="Role Name"
            required
            value={form.name}
            error={errors.name}
            disabled={nameLocked}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. Regional Sales Head"
            hint={locked ? `${def.name} is a system role and cannot be renamed` : undefined}
          />
          <SelectField
            label="Category"
            required
            value={form.category}
            disabled={categoryLocked}
            onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as RoleCategory }))}
            options={[
              { value: 'admin', label: CATEGORY_LABELS.admin },
              { value: 'stakeholder', label: CATEGORY_LABELS.stakeholder },
            ]}
            hint={
              categoryLocked
                ? 'System roles keep their category'
                : 'Admin roles see all offices and can reach Administration; Stakeholder roles are scoped to their assigned office'
            }
          />
        </div>
        <TextAreaField
          label="Description"
          rows={2}
          value={form.description}
          disabled={readOnly}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          placeholder="What this role is for…"
        />

        <div>
          <h4 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-surface-500">Default Permissions</h4>
          {isSuperAdminRole(def) && (
            <div className="mb-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-700">
              <ShieldCheck className="mt-0.5 h-4 w-4 flex-none" />
              <span>
                <span className="font-semibold">{def.name} always holds every permission.</span> It is the only role
                guaranteed to reach Administration, so it cannot be narrowed — otherwise the last administrator could
                remove their own access to the screens that would give it back.
              </span>
            </div>
          )}
          <PermissionMatrixEditor
            value={form.featurePermissions}
            onChange={(fp) => setForm((f) => ({ ...f, featurePermissions: fp }))}
            readOnly={permissionsLocked}
          />
          {form.category === 'stakeholder' && (
            <p className="mt-2 text-[12px] text-surface-400">
              Administration permissions granted here stay dormant: only Admin-category roles can open Employee
              Master, Role Management and Email Management.
            </p>
          )}
          {!isNew && (
            <p className="mt-2 text-[12px] text-surface-400">
              Saving applies the new defaults to employees on this role who have no custom overrides. Employees with
              overrides keep them.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
