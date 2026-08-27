import type { RoleDefinition, User } from '@/types';

// ---------------------------------------------------------------------------
// Who may reach Administration.
//
// Employee Master, Role Management and Email Management decide who can sign in,
// what every role is allowed to do, and which mailboxes the platform collects
// from. Any one of them is enough to hand yourself the rest of the platform, so
// the section-level View permission is not the whole gate: the acting user's
// ROLE must also sit in the ADMIN category.
//
// That is deliberately a role property rather than a per-employee checkbox. An
// Office Head who is given Employee Master View — several seeded templates
// still carry it from before Administration existed — does not thereby become
// an administrator; moving their role to the Admin category is an explicit,
// visible act performed in Role Management.
// ---------------------------------------------------------------------------

/** The Administration sections, in nav order. */
export const ADMINISTRATION_SECTIONS = ['employee_master', 'role_management', 'email_management'] as const;

/** Is this role an authorised administrator? */
export function isAdminRole(def: RoleDefinition | undefined): boolean {
  return def?.category === 'admin';
}

/**
 * May this employee reach Administration at all? Individual screens inside it
 * are still gated on their own section View.
 */
export function canAccessAdministration(user: User | undefined, roles: RoleDefinition[]): boolean {
  if (!user) return false;
  return isAdminRole(roles.find((r) => r.id === user.roleId));
}
