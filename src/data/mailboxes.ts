import type { MailboxConnection } from '@/types';

// ---------------------------------------------------------------------------
// Connected mailboxes — the seed for Administration → Email Management.
//
// These are the addresses the Global Inbox actually collects from: every
// `InboxEmail.recipient` in the seeded data is one of them, so the counts and
// last-received times shown on the Email Management page are read off real
// records rather than invented.
//
// A mailbox is NOT the office's contact address (SalesOffice.email) — that is
// what a quotation prints. One office can carry more than one connection, and
// `sales@` belongs to the company rather than to any single office.
// ---------------------------------------------------------------------------

export const MAILBOXES: MailboxConnection[] = [
  {
    id: 'mbx-sales',
    address: 'sales@flowtech-instruments.com',
    label: 'Company — Sales',
    officeId: '',
    provider: 'outlook',
    active: true,
    lastSyncAt: '2024-06-14T09:40:00',
    connectedBy: 'Aarav Mehta',
    connectedAt: '2023-04-02',
    notes: 'Catch-all address printed on the website. Routed to an office on classification.',
  },
  {
    id: 'mbx-mum',
    address: 'sales.mumbai@flowtech-instruments.com',
    label: 'Mumbai — Sales',
    officeId: 'off-mum',
    provider: 'outlook',
    active: true,
    lastSyncAt: '2024-06-14T09:44:00',
    connectedBy: 'Aarav Mehta',
    connectedAt: '2023-04-02',
  },
  {
    id: 'mbx-del',
    address: 'sales.delhi@flowtech-instruments.com',
    label: 'Delhi NCR — Sales',
    officeId: 'off-del',
    provider: 'outlook',
    active: true,
    lastSyncAt: '2024-06-14T09:41:00',
    connectedBy: 'Aarav Mehta',
    connectedAt: '2023-04-12',
  },
  {
    id: 'mbx-blr',
    address: 'sales.bengaluru@flowtech-instruments.com',
    label: 'Bengaluru — Sales',
    officeId: 'off-blr',
    provider: 'gmail',
    active: true,
    lastSyncAt: '2024-06-14T09:38:00',
    connectedBy: 'Aarav Mehta',
    connectedAt: '2023-06-05',
  },
  {
    id: 'mbx-ahm',
    address: 'sales.ahmedabad@flowtech-instruments.com',
    label: 'Ahmedabad — Sales',
    officeId: 'off-ahm',
    provider: 'gmail',
    active: true,
    lastSyncAt: '2024-06-14T09:37:00',
    connectedBy: 'Aarav Mehta',
    connectedAt: '2023-08-21',
  },
  // Chennai is an inactive office, and its mailbox was switched off with it —
  // the mail already collected stays in the Global Inbox.
  {
    id: 'mbx-che',
    address: 'sales.chennai@flowtech-instruments.com',
    label: 'Chennai — Sales',
    officeId: 'off-che',
    provider: 'imap',
    active: false,
    lastSyncAt: '2024-03-29T18:05:00',
    connectedBy: 'Aarav Mehta',
    connectedAt: '2023-09-14',
    notes: 'Paused while the Chennai office is inactive.',
  },
  {
    id: 'mbx-projects',
    address: 'projects@flowtech-instruments.com',
    label: 'Company — Projects & Tenders',
    officeId: '',
    provider: 'imap',
    active: false,
    lastSyncAt: '2024-05-02T11:20:00',
    connectedBy: 'Aarav Mehta',
    connectedAt: '2024-04-18',
    notes: 'Connected for the tender pilot; not collecting yet.',
  },
];
