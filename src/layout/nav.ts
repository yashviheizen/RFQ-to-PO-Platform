import type { ModuleKey } from '@/types';
import {
  LayoutDashboard,
  Package,
  Building2,
  Landmark,
  FileText,
  ScrollText,
  FileSpreadsheet,
  ClipboardCheck,
  Inbox,
  ArrowLeftRight,
  BarChart3,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

export interface NavChild {
  label: string;
  to: string;
  /** Permission action required on the mapped section; defaults to View. */
  action?: 'view' | 'create';
  /**
   * Sub-heading this entry sits under. Master carries several screens, which
   * reads as an undifferentiated list; the heading separates the product spine
   * from the commercial records without adding a second level of collapsing to
   * click through.
   */
  section?: string;
  /**
   * Reachable only by an ADMIN-category role (see `adminOnly` on NavItem). Set
   * per child so a group can mix platform controls with an ordinary business
   * record that keeps its own section View gate.
   */
  adminOnly?: boolean;
}

export interface NavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  to?: string;
  module: ModuleKey | ModuleKey[]; // module(s) that gate visibility (view)
  children?: NavChild[];
  special?: 'inbox'; // gated on inbox permissions instead of the module matrix
  /**
   * Reachable only by an ADMIN-category role, on top of the usual module gate.
   * Administration decides who can sign in and what every role may do, so a
   * section View alone is not enough to open it (see lib/administration.ts).
   */
  adminOnly?: boolean;
}

export const NAV: NavItem[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    to: '/dashboard',
    module: 'dashboard',
  },
  {
    key: 'global_inbox',
    label: 'Global Inbox',
    icon: Inbox,
    to: '/inbox',
    module: 'dashboard', // placeholder; visibility gated via inbox permissions
    special: 'inbox',
  },
  {
    key: 'master',
    label: 'Master',
    icon: Landmark,
    module: ['item_group_master', 'item_master', 'decodification_master', 'product_limitations', 'party_master', 'hsn_master', 'tc_master'],
    children: [
      { section: 'Products', label: 'Item Group Master', to: '/master/item-groups' },
      { section: 'Products', label: 'Item Master', to: '/master/items' },
      { section: 'Products', label: 'Decodification Master', to: '/master/decodification' },
      { section: 'Products', label: 'Product Limitations', to: '/master/limitations' },
      { section: 'Commercial', label: 'Party Master', to: '/master/parties' },
      { section: 'Commercial', label: 'HSN Master', to: '/master/hsn' },
      { section: 'Commercial', label: 'T&C Master', to: '/master/terms' },
    ],
  },
  {
    key: 'quotations',
    label: 'Sales Quotations',
    icon: FileText,
    module: 'quotations',
    children: [
      { label: 'Create Quotation Manually', to: '/quotations/create', action: 'create' },
      { label: 'Quotes Pending to be Sent', to: '/quotations/pending' },
      { label: 'Quotes Needing Revision', to: '/quotations/revisions' },
      { label: 'List of Quotations', to: '/quotations' },
    ],
  },
  {
    key: 'sales_orders',
    label: 'Sales Orders',
    icon: FileSpreadsheet,
    module: 'sales_orders',
    children: [
      { label: 'PO vs Quote Verification', to: '/sales-orders/verification' },
      { label: 'List of Sales Orders', to: '/sales-orders' },
      { label: 'Sales Order Revision', to: '/sales-orders/revisions' },
      { label: 'Create SO Manually', to: '/sales-orders/create' },
    ],
  },
  {
    key: 'erp_handoff',
    label: 'ERP Handoff',
    icon: ArrowLeftRight,
    to: '/erp-handoff',
    module: 'erp_handoff',
  },
  {
    key: 'management',
    label: 'Management',
    icon: BarChart3,
    module: 'mis_reports',
    children: [{ label: 'MIS Reports', to: '/management/mis' }],
  },
  // Administration — the organisation and the platform's own controls: the sales
  // offices, who its users are, what their roles may do, and which mailboxes it
  // collects from.
  //
  // The three platform controls are admin-only (see lib/administration.ts), so
  // the flag sits on those children rather than the group: Sales Office Master
  // is an ordinary business record and keeps its own section View gate, which
  // several non-admin roles hold. Its route stays /master/offices — only its
  // place in the nav moved.
  {
    key: 'administration',
    label: 'Administration',
    icon: ShieldCheck,
    module: ['office_master', 'employee_master', 'role_management', 'email_management'],
    children: [
      { label: 'Sales Office Master', to: '/master/offices' },
      { label: 'Employee Master', to: '/administration/employees', adminOnly: true },
      { label: 'Role Management', to: '/administration/roles', adminOnly: true },
      { label: 'Email Management', to: '/administration/email', adminOnly: true },
    ],
  },
];

// Map every nav child route -> the fine-grained featurePermissions SECTION that
// gates its visibility. Unlike the coarse module matrix (one key per group), this
// lets the sidebar hide individual sub-routes the acting user has no View on
// (e.g. a Management Viewer sees the Sales Orders group but not "Create SO
// Manually"). Sections are the keys from PERMISSION_GROUPS in featurePermissions.
export const CHILD_SECTION: Record<string, string> = {
  '/master/item-groups': 'item_group_master',
  '/master/items': 'item_master',
  '/master/decodification': 'decodification_master',
  '/master/limitations': 'product_limitations',
  '/master/parties': 'party_master',
  '/master/offices': 'office_master',
  '/master/hsn': 'hsn_master',
  '/master/terms': 'tc_master',
  '/quotations/pending': 'quotes_pending',
  '/quotations/create': 'quotes_pending',
  '/quotations/revisions': 'quotes_revision',
  '/quotations': 'quotes_list',
  '/sales-orders/verification': 'po_verification',
  '/sales-orders': 'so_list',
  '/sales-orders/revisions': 'so_revision',
  '/sales-orders/create': 'so_create',
  '/management/mis': 'mis_reports',
  '/administration/employees': 'employee_master',
  '/administration/roles': 'role_management',
  '/administration/email': 'email_management',
};

export const ICONS = {
  Package,
  Building2,
  ScrollText,
  ClipboardCheck,
};
