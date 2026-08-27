import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import type { ActionKey, ModuleKey } from '@/types';
import { useApp } from '@/context/AppContext';
import { MODULE_LABELS } from '@/lib/labels';
import { canAccessAdministration } from '@/lib/administration';
import { Button } from '@/components/ui';

export function RequirePermission({
  module,
  action = 'view',
  children,
}: {
  module: ModuleKey;
  action?: ActionKey;
  children: ReactNode;
}) {
  const { can, currentUser, roleNameOf } = useApp();
  if (can(module, action)) return <>{children}</>;

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="max-w-md rounded-2xl border border-surface-200 bg-white p-8 text-center shadow-card">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-semibold text-surface-800">Access denied</h2>
        <p className="mt-2 text-sm text-surface-500">
          Your role{' '}
          {currentUser && <span className="font-medium text-surface-700">{roleNameOf(currentUser)}</span>}{' '}
          does not have permission to {action === 'view' ? 'view' : action}{' '}
          <span className="font-medium text-surface-700">{MODULE_LABELS[module]}</span>. Ask an
          administrator to grant access in Employee Master.
        </p>
        <div className="mt-5">
          <Link to="/dashboard">
            <Button variant="primary">Back to Dashboard</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

export function RequireInbox({ children }: { children: ReactNode }) {
  const { canInbox, currentUser, roleNameOf } = useApp();
  if (canInbox('view')) return <>{children}</>;

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="max-w-md rounded-2xl border border-surface-200 bg-white p-8 text-center shadow-card">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-semibold text-surface-800">Access denied</h2>
        <p className="mt-2 text-sm text-surface-500">
          Your role{' '}
          {currentUser && <span className="font-medium text-surface-700">{roleNameOf(currentUser)}</span>}{' '}
          does not have permission to view the{' '}
          <span className="font-medium text-surface-700">Global Inbox</span>. Ask an administrator to
          grant access in Employee Master.
        </p>
        <div className="mt-5">
          <Link to="/dashboard">
            <Button variant="primary">Back to Dashboard</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * Administration route guard. On top of the module View the section needs, the
 * acting user's ROLE must sit in the Admin category — Employee Master, Role
 * Management and Email Management each hand out the rest of the platform, so a
 * stray View flag is not enough to open one (see lib/administration.ts).
 */
export function RequireAdministration({
  module,
  children,
}: {
  module: ModuleKey;
  children: ReactNode;
}) {
  const { currentUser, roles, roleNameOf } = useApp();

  if (!canAccessAdministration(currentUser, roles)) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="max-w-md rounded-2xl border border-surface-200 bg-white p-8 text-center shadow-card">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-semibold text-surface-800">Administration is restricted</h2>
          <p className="mt-2 text-sm text-surface-500">
            {currentUser && <span className="font-medium text-surface-700">{roleNameOf(currentUser)}</span>} is a
            Stakeholder role.{' '}
            <span className="font-medium text-surface-700">{MODULE_LABELS[module]}</span> is reachable only by an
            Admin-category role. Ask an administrator to change your role's category in Role Management.
          </p>
          <div className="mt-5">
            <Link to="/dashboard">
              <Button variant="primary">Back to Dashboard</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <RequirePermission module={module}>{children}</RequirePermission>;
}
