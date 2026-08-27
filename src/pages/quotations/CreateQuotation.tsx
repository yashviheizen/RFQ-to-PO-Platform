import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, FilePlus2, Link2 } from 'lucide-react';
import { PageHeader } from '@/layout/PageHeader';
import {
  Button,
  ItemLineEditor,
  SearchSelect,
  SelectField,
  TextAreaField,
  TextField,
  type SearchOption,
} from '@/components/ui';
import { NoOfficeAssigned } from '@/components/NoOfficeAssigned';
import { useApp, useNoOfficeAssigned } from '@/context/AppContext';
import { officeName } from '@/data/offices';
import { computeTotals, formatINR } from '@/lib/format';
import { inquiryIdOfEmail, inquiryNumberForEmail } from '@/lib/inquiry';
import type { LineItem, Quotation } from '@/types';

type InquirySource = 'verbal' | 'email';

function nextSequence(quotations: Quotation[]): number {
  return quotations.reduce((max, q) => {
    const match = /(\d+)\s*$/.exec(q.id);
    return Math.max(max, match ? Number(match[1]) : 0);
  }, 0) + 1;
}

export default function CreateQuotation() {
  const {
    quotations,
    salesOrders,
    emails,
    parties,
    offices,
    users,
    itemCodes,
    itemGroups,
    decodificationMasters,
    currentUser,
    role,
    addQuotation,
    updateEmail,
    addToast,
  } = useApp();
  const navigate = useNavigate();
  const noOffice = useNoOfficeAssigned();
  const initialOffice = role === 'super_admin' ? '' : currentUser.officeId;
  const today = new Date().toISOString().slice(0, 10);

  const [source, setSource] = useState<InquirySource>('verbal');
  const [inquiryEmailId, setInquiryEmailId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [officeId, setOfficeId] = useState(initialOffice);
  const [owner, setOwner] = useState('');
  const [inquiryReference, setInquiryReference] = useState('Verbal / phone inquiry');
  const [inquirySummary, setInquirySummary] = useState('');
  const [quoteDate, setQuoteDate] = useState(today);
  const [reviewDate, setReviewDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('100% advance along with purchase order');
  const [deliveryTerms, setDeliveryTerms] = useState('Ex Works — Vadodara');
  const [warranty, setWarranty] = useState('12 months against manufacturing defects');
  const [packingCharges, setPackingCharges] = useState(0);
  const [otherTerms, setOtherTerms] = useState('');
  const [items, setItems] = useState<LineItem[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const availableParties = useMemo(
    () => parties.filter((p) => p.active && (role === 'super_admin' || p.officeId === currentUser.officeId)),
    [parties, role, currentUser.officeId]
  );

  const unquotedEmails = useMemo(
    () =>
      emails.filter(
        (e) =>
          !e.sent &&
          e.classification === 'inquiry' &&
          !!e.partyId &&
          inquiryIdOfEmail(e, quotations, salesOrders) === null &&
          (role === 'super_admin' || e.officeId === currentUser.officeId)
      ),
    [emails, quotations, salesOrders, role, currentUser.officeId]
  );

  const partyOptions: SearchOption[] = availableParties.map((p) => ({
    value: p.id,
    label: `${p.companyName} (${p.code})`,
    sublabel: `${p.contactPerson} · ${p.phone || p.email}`,
    keywords: `${p.gstin} ${p.email} ${p.billingAddress}`,
  }));

  const inquiryOptions: SearchOption[] = unquotedEmails.map((e) => ({
    value: e.id,
    label: `${inquiryNumberForEmail(e)} — ${e.customerName ?? e.senderName}`,
    sublabel: e.subject,
    meta: new Date(e.receivedAt).toLocaleDateString('en-IN'),
    keywords: `${e.senderEmail} ${e.customerCode ?? ''} ${officeName(e.officeId)}`,
  }));

  const ownerOptions = users
    .filter((u) => u.active && u.officeId === officeId)
    .map((u) => ({ value: u.fullName, label: `${u.fullName} — ${u.designation}` }));

  const officeOptions = offices
    .filter((o) => o.active && (role === 'super_admin' || o.id === currentUser.officeId))
    .map((o) => ({ value: o.id, label: `${o.name} (${o.code})` }));

  const selectedParty = parties.find((p) => p.id === partyId);
  const totals = computeTotals(items, packingCharges);

  const chooseSource = (next: InquirySource) => {
    setSource(next);
    setInquiryEmailId('');
    setErrors({});
    if (next === 'verbal') setInquiryReference('Verbal / phone inquiry');
  };

  const chooseParty = (id: string) => {
    const party = parties.find((p) => p.id === id);
    setPartyId(id);
    if (party) {
      setOfficeId(party.officeId);
      setOwner('');
    }
  };

  const chooseInquiry = (id: string) => {
    const email = emails.find((e) => e.id === id);
    setInquiryEmailId(id);
    if (!email) return;
    setPartyId(email.partyId ?? '');
    setOfficeId(email.officeId);
    setOwner(email.owner || '');
    setInquiryReference(inquiryNumberForEmail(email));
    setInquirySummary(email.subject);
  };

  const chooseOffice = (id: string) => {
    setOfficeId(id);
    setOwner('');
    if (partyId && parties.find((p) => p.id === partyId)?.officeId !== id) setPartyId('');
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (source === 'email' && !inquiryEmailId) next.inquiry = 'Select an existing inquiry';
    if (!partyId) next.party = 'Select a customer from Party Master';
    if (!officeId) next.office = 'Assign a sales office first';
    if (!owner) next.owner = 'Assign an owner from the selected office';
    if (!quoteDate) next.quoteDate = 'Quotation date is required';
    if (!inquirySummary.trim()) next.summary = 'Add a short requirement summary';
    if (!items.length) next.items = 'Add at least one item';
    else if (items.some((line) => !line.itemId)) next.items = 'Select an Item Master record for every line';
    else if (items.some((line) => line.quantity <= 0 || line.unitPrice <= 0)) next.items = 'Quantity and unit price must be greater than zero';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const createQuotation = () => {
    if (!validate()) {
      addToast({ type: 'error', title: 'Quotation not created', message: 'Please complete the highlighted fields.' });
      return;
    }
    const party = parties.find((p) => p.id === partyId)!;
    const seq = nextSequence(quotations);
    const id = `qtn-${String(seq).padStart(3, '0')}`;
    const number = `QTN/${new Date(quoteDate).getFullYear()}/${String(1000 + seq).padStart(4, '0')}`;
    const linkedEmail = emails.find((e) => e.id === inquiryEmailId);
    const inquiryNo = linkedEmail
      ? inquiryNumberForEmail(linkedEmail)
      : `INQ/${offices.find((o) => o.id === officeId)?.code ?? 'MAN'}/${new Date(quoteDate).getFullYear()}/${String(seq).padStart(5, '0')}`;
    const now = new Date().toISOString();
    const quotation: Quotation = {
      id,
      number,
      inquiryId: id,
      sourceInquiryEmailId: linkedEmail?.id,
      inquiryNo,
      inquirySource: source,
      inquirySummary: inquirySummary.trim(),
      partyId: party.id,
      customerName: party.companyName,
      customerCode: party.code,
      officeId,
      owner,
      status: 'open',
      stage: 'no_followup',
      workState: 'pending_send',
      deliveryState: 'draft_ready',
      value: totals.grandTotal,
      quoteDate,
      reviewDate,
      createdDate: quoteDate,
      lastUpdated: quoteDate,
      items,
      paymentTerms: paymentTerms.trim(),
      deliveryTerms: deliveryTerms.trim(),
      warranty: warranty.trim(),
      packingCharges,
      otherTerms: otherTerms.trim() || undefined,
      revisions: [],
      activity: [
        {
          id: `act-${id}-created`,
          date: now,
          actor: currentUser.fullName,
          action: 'Manual quotation created',
          detail: source === 'email' ? `Linked to ${inquiryNo}` : `Recorded from ${inquiryReference.trim()}`,
        },
        {
          id: `act-${id}-assigned`,
          date: now,
          actor: currentUser.fullName,
          action: 'Quotation assigned',
          detail: `${officeName(officeId)} → ${owner}`,
        },
      ],
    };
    addQuotation(quotation);
    if (linkedEmail) {
      updateEmail(linkedEmail.id, {
        inquiryId: id,
        inquiryNo,
        linkedQuotation: number,
        partyId: party.id,
        customerName: party.companyName,
        customerCode: party.code,
        officeId,
        owner,
      });
    }
    addToast({ type: 'success', title: 'Quotation created', message: `${number} is ready for review and sending.` });
    navigate('/quotations/pending');
  };

  if (noOffice) {
    return (
      <>
        <PageHeader title="Create Quotation Manually" crumbs={[{ label: 'Sales Quotations' }, { label: 'Create Quotation' }]} />
        <NoOfficeAssigned />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Create Quotation Manually"
        description="Record a verbal inquiry or link an existing inbox inquiry, then prepare the quotation."
        crumbs={[{ label: 'Sales Quotations', to: '/quotations' }, { label: 'Create Quotation' }]}
        actions={<Button variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />} onClick={() => navigate('/quotations')}>Back to Quotations</Button>}
      />

      <div className="space-y-4">
        <section className="card p-4">
          <div className="mb-4 flex items-center gap-2">
            <Link2 className="h-4 w-4 text-brand-600" />
            <h2 className="text-sm font-semibold text-surface-900">Inquiry & Customer Link</h2>
          </div>
          <div className="mb-4 flex gap-2">
            <Button size="sm" variant={source === 'verbal' ? 'primary' : 'secondary'} onClick={() => chooseSource('verbal')}>Verbal Inquiry</Button>
            <Button size="sm" variant={source === 'email' ? 'primary' : 'secondary'} onClick={() => chooseSource('email')}>Existing Inbox Inquiry</Button>
          </div>
          {source === 'email' && (
            <div className="mb-4">
              <SearchSelect label="Existing Inquiry" required value={inquiryEmailId} onChange={chooseInquiry} options={inquiryOptions} error={errors.inquiry} placeholder="Search inquiry number, customer or subject…" emptyText="No unquoted inquiries found" />
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SearchSelect label="Customer — Party Master" required value={partyId} onChange={chooseParty} options={partyOptions} error={errors.party} placeholder="Search customer name or code…" disabled={source === 'email' && !!inquiryEmailId} />
            <TextField label="Inquiry Reference" value={inquiryReference} onChange={(e) => setInquiryReference(e.target.value)} disabled={source === 'email'} />
            <TextAreaField label="Requirement Summary" required rows={3} value={inquirySummary} error={errors.summary} onChange={(e) => setInquirySummary(e.target.value)} wrapClassName="md:col-span-2" placeholder="What did the customer request?" />
          </div>
          {selectedParty && (
            <div className="mt-3 rounded-lg bg-surface-50 px-3 py-2 text-xs text-surface-600">
              <span className="font-semibold text-surface-800">{selectedParty.companyName}</span> · {selectedParty.contactPerson} · {selectedParty.phone || selectedParty.email} · GSTIN {selectedParty.gstin}
            </div>
          )}
        </section>

        <section className="card p-4">
          <h2 className="mb-1 text-sm font-semibold text-surface-900">Assignment</h2>
          <p className="mb-4 text-xs text-surface-500">Assign the office first. The Owner dropdown then shows only active employees from that office.</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SelectField label="Sales Office" required value={officeId} error={errors.office} onChange={(e) => chooseOffice(e.target.value)} options={officeOptions} placeholder="Select office first…" />
            <SelectField label="Owner" required value={owner} error={errors.owner} onChange={(e) => setOwner(e.target.value)} options={ownerOptions} placeholder={officeId ? 'Select owner…' : 'Select office first'} disabled={!officeId} />
          </div>
        </section>

        <section className="card p-4">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-surface-900">Quotation Items</h2>
              <p className="text-xs text-surface-500">HSN/SAC is inherited from each selected Item Master record.</p>
            </div>
            <span className="text-sm font-semibold text-surface-900">{formatINR(totals.grandTotal)}</span>
          </div>
          <ItemLineEditor items={items} catalog={itemCodes} groups={itemGroups} masters={decodificationMasters} onChange={setItems} expandable />
          {errors.items && <p className="mt-2 text-xs font-medium text-rose-600">{errors.items}</p>}
        </section>

        <section className="card p-4">
          <h2 className="mb-4 text-sm font-semibold text-surface-900">Commercial Details</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <TextField label="Quotation Date" required type="date" value={quoteDate} error={errors.quoteDate} onChange={(e) => setQuoteDate(e.target.value)} />
            <TextField label="Next Review Date" type="date" value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} />
            <TextField label="Payment Terms" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
            <TextField label="Delivery Terms" value={deliveryTerms} onChange={(e) => setDeliveryTerms(e.target.value)} />
            <TextField label="Warranty" value={warranty} onChange={(e) => setWarranty(e.target.value)} />
            <TextField label="Packing Charges (₹)" type="number" min={0} value={packingCharges} onChange={(e) => setPackingCharges(Math.max(0, Number(e.target.value)))} />
            <TextAreaField label="Other Terms" rows={3} value={otherTerms} onChange={(e) => setOtherTerms(e.target.value)} wrapClassName="md:col-span-2" />
          </div>
        </section>

        <div className="sticky bottom-3 flex items-center justify-between gap-4 rounded-xl border border-surface-200 bg-white/95 p-3 shadow-pop backdrop-blur">
          <div className="text-sm text-surface-600"><span className="font-semibold text-surface-900">{items.length}</span> item(s) · Total <span className="font-semibold text-surface-900">{formatINR(totals.grandTotal)}</span></div>
          <Button variant="primary" leftIcon={<FilePlus2 className="h-4 w-4" />} onClick={createQuotation}>Create Quotation</Button>
        </div>
      </div>
    </>
  );
}
