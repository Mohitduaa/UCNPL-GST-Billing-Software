// src/utils/stateMachines.js
// Canonical State Machine Engine for UCNPL Free GST Billing Software
// Unifies UX (smart badges, action permissions, contextual tooltips),
// DX (centralized pure transition guards, single source of truth),
// and AX (agent introspection, safe automated transitions).
// ZERO BREAKING CHANGES: Pure derivation from existing data fields.

import {
  amountDue,
  isCancelledBill,
  localToday,
  paymentStatusFor,
  SALES_INVOICE_TYPES,
} from '../utils.js';

import { poRemainingItems } from './purchaseOrders.js';

// ============================================================================
// 1. SALES DOCUMENT LIFECYCLE STATE MACHINE
// ============================================================================

export const DOCUMENT_STATES = {
  DRAFT: 'DRAFT',
  OPEN: 'OPEN',
  CONVERTED: 'CONVERTED',
  ISSUED_UNPAID: 'ISSUED_UNPAID',
  ISSUED_PARTIAL: 'ISSUED_PARTIAL',
  ISSUED_PAID: 'ISSUED_PAID',
  OVERDUE: 'OVERDUE',
  CANCELLED: 'CANCELLED',
  CREDIT_NOTE_ACTIVE: 'CREDIT_NOTE_ACTIVE',
  DEBIT_NOTE_ACTIVE: 'DEBIT_NOTE_ACTIVE',
};

export const DOCUMENT_ACTIONS = {
  VIEW: 'VIEW',
  EDIT: 'EDIT',
  PRINT: 'PRINT',
  DUPLICATE: 'DUPLICATE',
  RECORD_PAYMENT: 'RECORD_PAYMENT',
  MARK_PAID: 'MARK_PAID',
  MARK_UNPAID: 'MARK_UNPAID',
  CONVERT_TO_INVOICE: 'CONVERT_TO_INVOICE',
  GENERATE_EINVOICE: 'GENERATE_EINVOICE',
  GENERATE_EWAYBILL: 'GENERATE_EWAYBILL',
  CANCEL_DOCUMENT: 'CANCEL_DOCUMENT',
  UNDO_CANCEL: 'UNDO_CANCEL',
  DELETE: 'DELETE',
};

/**
 * Returns canonical state and capabilities for a sales or commercial document
 */
export function getDocumentState(bill, { today = localToday() } = {}) {
  if (!bill) {
    return {
      state: DOCUMENT_STATES.DRAFT,
      label: 'Draft',
      badgeClass: 'badge-draft',
      color: '#64748b',
      isTerminal: false,
      isReadOnly: false,
      isSale: false,
      dueAmount: 0,
      paidAmount: 0,
      allowedActions: [DOCUMENT_ACTIONS.EDIT, DOCUMENT_ACTIONS.PRINT],
      can: (action) => canPerformDocumentAction(null, action),
    };
  }

  const type = bill.invoiceType || bill.data?.invoiceType || 'tax-invoice';
  const isCancelled = isCancelledBill(bill);
  const isConverted = Boolean(bill.convertedTo);
  const isQuotationOrChallan = ['quotation', 'proforma', 'delivery-challan', 'sales-order'].includes(type);
  const isCredit = type === 'credit-note';
  const isDebit = type === 'debit-note';
  const isSale = SALES_INVOICE_TYPES.includes(type);

  const due = amountDue(bill);
  const paid = (bill.payments || bill.data?.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const rawStatus = bill.status || '';

  // 1. Cancelled
  if (isCancelled) {
    return {
      state: DOCUMENT_STATES.CANCELLED,
      label: 'Cancelled',
      badgeClass: 'badge-cancelled',
      color: '#ef4444',
      isTerminal: false, // Can be undone via UNDO_CANCEL
      isReadOnly: true,
      isSale,
      dueAmount: 0,
      paidAmount: paid,
      allowedActions: [
        DOCUMENT_ACTIONS.VIEW,
        DOCUMENT_ACTIONS.PRINT,
        DOCUMENT_ACTIONS.DUPLICATE,
        DOCUMENT_ACTIONS.UNDO_CANCEL,
        DOCUMENT_ACTIONS.DELETE,
      ],
      can: (action) => canPerformDocumentAction(bill, action, { today }),
    };
  }

  // 2. Converted (Quotation / Proforma / Challan converted to Tax Invoice)
  if (isConverted) {
    return {
      state: DOCUMENT_STATES.CONVERTED,
      label: `Converted to ${bill.convertedTo}`,
      shortLabel: 'Converted',
      badgeClass: 'badge-converted',
      color: '#6366f1',
      isTerminal: true,
      isReadOnly: true,
      isSale: false,
      dueAmount: 0,
      paidAmount: paid,
      convertedTo: bill.convertedTo,
      allowedActions: [
        DOCUMENT_ACTIONS.VIEW,
        DOCUMENT_ACTIONS.PRINT,
        DOCUMENT_ACTIONS.DUPLICATE,
        DOCUMENT_ACTIONS.DELETE,
      ],
      can: (action) => canPerformDocumentAction(bill, action, { today }),
    };
  }

  // 3. Open Quotation / Proforma / Delivery Challan
  if (isQuotationOrChallan) {
    return {
      state: DOCUMENT_STATES.OPEN,
      label: 'Open',
      badgeClass: 'badge-open',
      color: '#0ea5e9',
      isTerminal: false,
      isReadOnly: false,
      isSale: false,
      dueAmount: due,
      paidAmount: paid,
      allowedActions: [
        DOCUMENT_ACTIONS.VIEW,
        DOCUMENT_ACTIONS.EDIT,
        DOCUMENT_ACTIONS.PRINT,
        DOCUMENT_ACTIONS.DUPLICATE,
        DOCUMENT_ACTIONS.CONVERT_TO_INVOICE,
        DOCUMENT_ACTIONS.CANCEL_DOCUMENT,
        DOCUMENT_ACTIONS.DELETE,
      ],
      can: (action) => canPerformDocumentAction(bill, action, { today }),
    };
  }

  // 4. Credit Note
  if (isCredit) {
    return {
      state: DOCUMENT_STATES.CREDIT_NOTE_ACTIVE,
      label: 'Credit Issued',
      badgeClass: 'badge-credit',
      color: '#8b5cf6',
      isTerminal: false,
      isReadOnly: false,
      isSale: false,
      dueAmount: due,
      paidAmount: paid,
      allowedActions: [
        DOCUMENT_ACTIONS.VIEW,
        DOCUMENT_ACTIONS.EDIT,
        DOCUMENT_ACTIONS.PRINT,
        DOCUMENT_ACTIONS.DUPLICATE,
        DOCUMENT_ACTIONS.CANCEL_DOCUMENT,
        DOCUMENT_ACTIONS.DELETE,
      ],
      can: (action) => canPerformDocumentAction(bill, action, { today }),
    };
  }

  // 5. Debit Note
  if (isDebit) {
    const isPaid = paid >= due - 0.005 && due > 0;
    const isPartial = paid > 0.005 && !isPaid;
    return {
      state: DOCUMENT_STATES.DEBIT_NOTE_ACTIVE,
      label: isPaid ? 'Debit Settled' : (isPartial ? 'Partly Paid' : 'Debit Owed'),
      badgeClass: isPaid ? 'badge-paid' : 'badge-debit',
      color: isPaid ? '#10b981' : '#f59e0b',
      isTerminal: false,
      isReadOnly: false,
      isSale: true,
      dueAmount: Math.max(0, due - paid),
      paidAmount: paid,
      allowedActions: [
        DOCUMENT_ACTIONS.VIEW,
        DOCUMENT_ACTIONS.EDIT,
        DOCUMENT_ACTIONS.PRINT,
        DOCUMENT_ACTIONS.DUPLICATE,
        DOCUMENT_ACTIONS.RECORD_PAYMENT,
        ...(isPaid ? [DOCUMENT_ACTIONS.MARK_UNPAID] : [DOCUMENT_ACTIONS.MARK_PAID]),
        DOCUMENT_ACTIONS.GENERATE_EINVOICE,
        DOCUMENT_ACTIONS.CANCEL_DOCUMENT,
        DOCUMENT_ACTIONS.DELETE,
      ],
      can: (action) => canPerformDocumentAction(bill, action, { today }),
    };
  }

  // 6. Regular Sales Invoices (tax-invoice, bill-of-supply, composition)
  const computedPaymentStatus = paymentStatusFor(bill, paid);
  const isOverdue = computedPaymentStatus !== 'paid' && Boolean(bill.dueDate && bill.dueDate < today);

  let state = DOCUMENT_STATES.ISSUED_UNPAID;
  let label = 'Unpaid';
  let badgeClass = 'badge-unpaid';
  let color = '#f97316';

  if (computedPaymentStatus === 'paid') {
    state = DOCUMENT_STATES.ISSUED_PAID;
    label = 'Paid';
    badgeClass = 'badge-paid';
    color = '#10b981';
  } else if (computedPaymentStatus === 'partial') {
    state = DOCUMENT_STATES.ISSUED_PARTIAL;
    label = 'Partly Paid';
    badgeClass = 'badge-partial';
    color = '#eab308';
  } else if (isOverdue || rawStatus === 'overdue') {
    state = DOCUMENT_STATES.OVERDUE;
    label = 'Overdue';
    badgeClass = 'badge-overdue';
    color = '#ef4444';
  }

  const allowedActions = [
    DOCUMENT_ACTIONS.VIEW,
    DOCUMENT_ACTIONS.EDIT,
    DOCUMENT_ACTIONS.PRINT,
    DOCUMENT_ACTIONS.DUPLICATE,
    DOCUMENT_ACTIONS.RECORD_PAYMENT,
    ...(state === DOCUMENT_STATES.ISSUED_PAID
      ? [DOCUMENT_ACTIONS.MARK_UNPAID]
      : [DOCUMENT_ACTIONS.MARK_PAID]),
    DOCUMENT_ACTIONS.GENERATE_EINVOICE,
    DOCUMENT_ACTIONS.GENERATE_EWAYBILL,
    DOCUMENT_ACTIONS.CANCEL_DOCUMENT,
    DOCUMENT_ACTIONS.DELETE,
  ];

  return {
    state,
    label,
    badgeClass,
    color,
    isTerminal: false,
    isReadOnly: false,
    isSale: true,
    dueAmount: Math.max(0, due - paid),
    paidAmount: paid,
    allowedActions,
    can: (action) => canPerformDocumentAction(bill, action, { today }),
  };
}

/**
 * Evaluates whether an action is permitted on a document, returning a boolean and human-friendly reason
 */
export function canPerformDocumentAction(bill, action, { today = localToday() } = {}) { // eslint-disable-line no-unused-vars
  if (!bill) {
    if (action === DOCUMENT_ACTIONS.EDIT || action === DOCUMENT_ACTIONS.PRINT) {
      return { allowed: true };
    }
    return { allowed: false, reason: 'Document does not exist' };
  }

  const type = bill.invoiceType || bill.data?.invoiceType || 'tax-invoice';
  const isCancelled = isCancelledBill(bill);
  const isConverted = Boolean(bill.convertedTo);
  const isQuotationOrChallan = ['quotation', 'proforma', 'delivery-challan', 'sales-order'].includes(type);

  switch (action) {
    case DOCUMENT_ACTIONS.VIEW:
    case DOCUMENT_ACTIONS.PRINT:
    case DOCUMENT_ACTIONS.DUPLICATE:
      return { allowed: true };

    case DOCUMENT_ACTIONS.EDIT:
      if (isCancelled) {
        return { allowed: false, reason: 'Cancelled documents cannot be edited. Undo cancellation first.' };
      }
      if (isConverted) {
        return { allowed: false, reason: `This document was converted to ${bill.convertedTo} and is now locked.` };
      }
      return { allowed: true };

    case DOCUMENT_ACTIONS.CONVERT_TO_INVOICE:
      if (!isQuotationOrChallan) {
        return { allowed: false, reason: 'Only quotations, proformas, delivery challans, and sales orders can be converted to tax invoices.' };
      }
      if (isCancelled) {
        return { allowed: false, reason: 'Cancelled documents cannot be converted.' };
      }
      if (isConverted) {
        return { allowed: false, reason: `Already converted to ${bill.convertedTo}.` };
      }
      return { allowed: true };

    case DOCUMENT_ACTIONS.RECORD_PAYMENT:
    case DOCUMENT_ACTIONS.MARK_PAID:
      if (isCancelled) {
        return { allowed: false, reason: 'Cannot record payment on a cancelled document.' };
      }
      if (isConverted) {
        return { allowed: false, reason: 'Cannot record payment on a converted document. Record payment on the converted tax invoice.' };
      }
      if (isQuotationOrChallan) {
        return { allowed: false, reason: 'Quotations and challans do not carry receivable balances. Convert to invoice to record payment.' };
      }
      if (type === 'credit-note') {
        return { allowed: false, reason: 'Credit notes are applied to invoices or refunded, not marked as paid.' };
      }
      return { allowed: true };

    case DOCUMENT_ACTIONS.MARK_UNPAID:
      if (isCancelled) {
        return { allowed: false, reason: 'Cancelled documents cannot be marked unpaid.' };
      }
      return { allowed: true };

    case DOCUMENT_ACTIONS.GENERATE_EINVOICE:
      if (isCancelled) {
        return { allowed: false, reason: 'Cannot generate an e-invoice for a cancelled invoice.' };
      }
      if (bill.einvoice?.irn) {
        return { allowed: false, reason: 'E-Invoice IRN has already been generated.' };
      }
      if (!['tax-invoice', 'credit-note', 'debit-note'].includes(type)) {
        return { allowed: false, reason: 'Only Tax Invoices, Credit Notes, and Debit Notes are eligible for E-Invoicing.' };
      }
      if (!bill.data?.client?.gstin && !String(bill.data?.client?.country || '').trim().toLowerCase().match(/^(?!india).*$/)) {
        return { allowed: false, reason: 'E-Invoices require a registered client GSTIN or an export client.' };
      }
      return { allowed: true };

    case DOCUMENT_ACTIONS.GENERATE_EWAYBILL:
      if (isCancelled) {
        return { allowed: false, reason: 'Cannot generate an e-way bill for a cancelled invoice.' };
      }
      return { allowed: true };

    case DOCUMENT_ACTIONS.CANCEL_DOCUMENT:
      if (isCancelled) {
        return { allowed: false, reason: 'Document is already cancelled.' };
      }
      if (isConverted) {
        return { allowed: false, reason: `Cannot cancel: This document has already been converted to ${bill.convertedTo}.` };
      }
      return { allowed: true };

    case DOCUMENT_ACTIONS.UNDO_CANCEL:
      if (!isCancelled) {
        return { allowed: false, reason: 'Document is not cancelled.' };
      }
      return { allowed: true };

    case DOCUMENT_ACTIONS.DELETE:
      return { allowed: true };

    default:
      return { allowed: false, reason: `Unknown action: ${action}` };
  }
}

// ============================================================================
// 2. GST E-INVOICE (IRP) LIFECYCLE STATE MACHINE
// ============================================================================

export const EINVOICE_STATES = {
  NOT_APPLICABLE: 'NOT_APPLICABLE',
  PENDING: 'PENDING',
  IRN_ACTIVE_CANCELLABLE: 'IRN_ACTIVE_CANCELLABLE',
  IRN_ACTIVE_LOCKED: 'IRN_ACTIVE_LOCKED',
  IRN_CANCELLED: 'IRN_CANCELLED',
};

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

/**
 * Returns canonical E-Invoice state with government 24-hour window compliance
 */
export function getEInvoiceState(bill, { asOf = Date.now() } = {}) {
  if (!bill) return { state: EINVOICE_STATES.NOT_APPLICABLE, label: 'N/A' };

  const type = bill.invoiceType || bill.data?.invoiceType || 'tax-invoice';
  const isCancelled = isCancelledBill(bill);
  const einv = bill.einvoice || {};
  const hasIrn = Boolean(einv.irn);

  if (einv.cancelled || einv.status === 'cancelled') {
    return {
      state: EINVOICE_STATES.IRN_CANCELLED,
      label: 'IRN Cancelled',
      badgeClass: 'badge-cancelled',
      color: '#ef4444',
      irn: einv.irn,
      canCancelOnPortal: false,
    };
  }

  if (hasIrn) {
    const ackDateStr = einv.ackDate || bill.invoiceDate;
    const ackTime = ackDateStr ? new Date(ackDateStr).getTime() : 0;
    const isWithin24Hours = ackTime > 0 && asOf - ackTime < TWENTY_FOUR_HOURS_MS;

    if (isWithin24Hours) {
      return {
        state: EINVOICE_STATES.IRN_ACTIVE_CANCELLABLE,
        label: 'IRN Active (Cancellable)',
        shortLabel: 'IRN Active',
        badgeClass: 'badge-paid',
        color: '#10b981',
        irn: einv.irn,
        ackNo: einv.ackNo,
        canCancelOnPortal: true,
        hoursRemaining: Math.max(0, Math.round((TWENTY_FOUR_HOURS_MS - (asOf - ackTime)) / (60 * 60 * 1000))),
      };
    }

    return {
      state: EINVOICE_STATES.IRN_ACTIVE_LOCKED,
      label: 'IRN Active (Locked)',
      shortLabel: 'IRN Active',
      badgeClass: 'badge-locked',
      color: '#059669',
      irn: einv.irn,
      ackNo: einv.ackNo,
      canCancelOnPortal: false,
      notice: 'Cannot cancel on IRP (>24h). Issue a Credit Note (Table 9B) to adjust on GST Portal.',
    };
  }

  // Not yet generated: check eligibility
  const isEligibleType = ['tax-invoice', 'credit-note', 'debit-note'].includes(type);
  const clientGstin = bill.data?.client?.gstin;
  const isExport = String(bill.data?.client?.country || '').trim().toLowerCase().match(/^(?!india).*$/);

  if (!isCancelled && isEligibleType && (clientGstin || isExport)) {
    return {
      state: EINVOICE_STATES.PENDING,
      label: 'IRN Pending',
      badgeClass: 'badge-warning',
      color: '#f59e0b',
      canGenerate: true,
    };
  }

  return {
    state: EINVOICE_STATES.NOT_APPLICABLE,
    label: 'Not Applicable',
    badgeClass: 'badge-muted',
    color: '#94a3b8',
    canGenerate: false,
  };
}

// ============================================================================
// 3. PURCHASE ORDER FULFILLMENT STATE MACHINE
// ============================================================================

export const PO_STATES = {
  OPEN: 'OPEN',
  PARTLY_RECEIVED: 'PARTLY_RECEIVED',
  FULLY_RECEIVED: 'FULLY_RECEIVED',
  CANCELLED: 'CANCELLED',
};

/**
 * Computes canonical Purchase Order fulfillment state based on linked purchases
 */
export function getPurchaseOrderState(po, purchases = []) {
  if (!po) return { state: PO_STATES.OPEN, label: 'Open' };
  if (po.status === 'cancelled' || po.cancelled) {
    return {
      state: PO_STATES.CANCELLED,
      label: 'Cancelled',
      badgeClass: 'badge-cancelled',
      color: '#ef4444',
      isClosed: true,
    };
  }

  const remaining = poRemainingItems(po, purchases);
  const totalOrdered = (po.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  const totalRemaining = remaining.reduce((s, it) => s + (Number(it.quantity) || 0), 0);

  if (totalRemaining <= 0.0001 && totalOrdered > 0) {
    return {
      state: PO_STATES.FULLY_RECEIVED,
      label: 'Fully Received',
      badgeClass: 'badge-paid',
      color: '#10b981',
      isClosed: true,
      remainingItems: [],
    };
  }

  if (totalRemaining < totalOrdered - 0.0001) {
    return {
      state: PO_STATES.PARTLY_RECEIVED,
      label: 'Partly Received',
      badgeClass: 'badge-partial',
      color: '#eab308',
      isClosed: false,
      remainingItems: remaining,
    };
  }

  return {
    state: PO_STATES.OPEN,
    label: 'Open',
    badgeClass: 'badge-open',
    color: '#0ea5e9',
    isClosed: false,
    remainingItems: remaining,
  };
}

// ============================================================================
// 4. CASH DRAWER / GALLA TALLY STATE MACHINE
// ============================================================================

export const CASH_TALLY_STATES = {
  UNCOUNTED: 'UNCOUNTED',
  BALANCED: 'BALANCED',
  SHORTAGE: 'SHORTAGE',
  SURPLUS: 'SURPLUS',
};

export function getCashTallyState(tallyRecord) {
  if (!tallyRecord || typeof tallyRecord.counted !== 'number') {
    return { state: CASH_TALLY_STATES.UNCOUNTED, label: 'Uncounted', color: '#94a3b8' };
  }
  const diff = Math.round(((tallyRecord.counted || 0) - (tallyRecord.expected || 0)) * 100) / 100;
  if (Math.abs(diff) < 0.005) {
    return { state: CASH_TALLY_STATES.BALANCED, label: 'Exact Match', diff: 0, color: '#10b981' };
  }
  if (diff < 0) {
    return { state: CASH_TALLY_STATES.SHORTAGE, label: `Shortage (₹${Math.abs(diff)})`, diff, color: '#ef4444' };
  }
  return { state: CASH_TALLY_STATES.SURPLUS, label: `Surplus (+₹${diff})`, diff, color: '#3b82f6' };
}

// ============================================================================
// 5. AGENT / DEVELOPER INTROSPECTION HELPER
// ============================================================================

/**
 * Returns a complete, human-and-agent readable inspection of any document
 */
export function explainDocumentState(bill) {
  const doc = getDocumentState(bill);
  const einv = getEInvoiceState(bill);
  return {
    documentNumber: bill?.invoiceNumber || bill?.id || 'New Draft',
    type: bill?.invoiceType || 'tax-invoice',
    lifecycleState: doc.state,
    lifecycleLabel: doc.label,
    isReadOnly: doc.isReadOnly,
    isTerminal: doc.isTerminal,
    dueAmount: doc.dueAmount,
    paidAmount: doc.paidAmount,
    eInvoiceState: einv.state,
    eInvoiceLabel: einv.label,
    allowedActions: doc.allowedActions,
  };
}
