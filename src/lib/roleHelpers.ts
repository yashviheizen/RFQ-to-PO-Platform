import type { FeaturePermissions, RoleCategory, RoleDefinition, User } from '@/types';
import { ALL_SECTIONS, deriveInbox, deriveLegacyPermissions, templateSuperAdmin } from './featurePermissions';
import { SUPER_ADMIN_ROLE_ID } from '@/data/roles';

// ---------------------------------------------------------------------------
// Shared role vocabulary — used by Administration → Employee Master (assigning
// a role) and Administration → Role Management (defining one).
// ---------------------------------------------------------------------------

export const CATEGORY_LABELS: Record<RoleCategory, string> = {
  admin: 'Admin',
  stakeholder: 'Stakeholder',
};

/**
 * A platform fixture that can never be deleted: the system Super Admin and the
 * system Developer role. The condition mirrors AppContext.removeRole exactly,
 * so the UI never reports a deletion the store then refuses.
 */
export const isProtectedRole = (r: RoleDefinition) => r.system && r.baseRole === 'super_admin';

/**
 * Super Admin is the platform's permission FLOOR — the one role guaranteed to
 * be able to open Administration and hand access back out. Its matrix is
 * therefore fixed at full and is never editable: without that, an administrator
 * can untick Role Management / Employee Master View on their own role and lock
 * every user, themselves included, out of the only screens that could undo it.
 * Nothing in the UI can restore it afterwards.
 *
 * The system Developer role is deliberately NOT covered. Its permissions are
 * configurable by design (see data/roles.ts) precisely because Super Admin
 * stays as the way back in.
 */
export const isSuperAdminRole = (r: RoleDefinition | undefined) => r?.id === SUPER_ADMIN_ROLE_ID;

/** Everything a Super Admin holds, in each shape the app stores permissions in. */
export function superAdminGrants(): Pick<User, 'featurePermissions' | 'permissions' | 'inboxPermissions'> {
  const featurePermissions = templateSuperAdmin();
  return {
    featurePermissions,
    permissions: deriveLegacyPermissions(featurePermissions),
    inboxPermissions: deriveInbox(featurePermissions),
  };
}

/** Role picker groups — 'Stakeholder' is a category heading, never a role. */
export function roleGroups(roles: RoleDefinition[]) {
  const opt = (r: RoleDefinition) => ({ value: r.id, label: r.name });
  return [
    { label: CATEGORY_LABELS.admin, options: roles.filter((r) => r.category === 'admin').map(opt) },
    { label: CATEGORY_LABELS.stakeholder, options: roles.filter((r) => r.category === 'stakeholder').map(opt) },
  ].filter((g) => g.options.length > 0);
}

/** How much of the permission matrix a template actually switches on. */
export function enabledCount(fp: FeaturePermissions): { on: number; total: number } {
  let on = 0;
  let total = 0;
  for (const s of ALL_SECTIONS)
    for (const a of s.actions) {
      total += 1;
      if (fp[s.key]?.[a]) on += 1;
    }
  return { on, total };
}
