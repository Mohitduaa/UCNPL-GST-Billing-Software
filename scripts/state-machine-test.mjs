// scripts/state-machine-test.mjs
// Test suite for Canonical State Machine Engine

import assert from 'node:assert/strict';
import {
  DOCUMENT_STATES,
  DOCUMENT_ACTIONS,
  EINVOICE_STATES,
  PO_STATES,
  CASH_TALLY_STATES,
  getDocumentState,
  canPerformDocumentAction,
  getEInvoiceState,
  getPurchaseOrderState,
  getCashTallyState,
  explainDocumentState,
} from '../src/utils/stateMachines.js';

console.log('--- RUNNING STATE MACHINE ENGINE TEST SUITE ---');

// Test 1: Quotation Lifecycle (Open -> Converted -> Locked)
{
  const quotation = {
    id: 'q-101',
    invoiceNumber: 'QTN-101',
    invoiceType: 'quotation',
    totalAmount: 15000,
    status: 'unpaid',
  };

  const state1 = getDocumentState(quotation);
  assert.equal(state1.state, DOCUMENT_STATES.OPEN);
  assert.equal(state1.label, 'Open');
  assert.equal(state1.isReadOnly, false);
  assert.ok(state1.allowedActions.includes(DOCUMENT_ACTIONS.CONVERT_TO_INVOICE));
  assert.ok(state1.can(DOCUMENT_ACTIONS.CONVERT_TO_INVOICE).allowed);
  assert.equal(state1.can(DOCUMENT_ACTIONS.RECORD_PAYMENT).allowed, false);

  // Now simulate conversion to INV-2026-005
  const convertedQuotation = {
    ...quotation,
    convertedTo: 'INV-2026-005',
  };

  const state2 = getDocumentState(convertedQuotation);
  assert.equal(state2.state, DOCUMENT_STATES.CONVERTED);
  assert.equal(state2.label, 'Converted to INV-2026-005');
  assert.equal(state2.isReadOnly, true);
  assert.equal(state2.can(DOCUMENT_ACTIONS.EDIT).allowed, false);
  assert.match(state2.can(DOCUMENT_ACTIONS.EDIT).reason, /converted to INV-2026-005/);
  assert.equal(state2.can(DOCUMENT_ACTIONS.CONVERT_TO_INVOICE).allowed, false);
  assert.equal(state2.can(DOCUMENT_ACTIONS.CANCEL_DOCUMENT).allowed, false);
  assert.ok(state2.can(DOCUMENT_ACTIONS.PRINT).allowed);

  console.log('✓ Test 1 Passed: Quotation Lifecycle & Conversion Locking verified');
}

// Test 2: Sales Invoice Payment & Overdue Lifecycle
{
  const invoice = {
    id: 'inv-1',
    invoiceNumber: 'INV-001',
    invoiceType: 'tax-invoice',
    invoiceDate: '2026-05-01',
    dueDate: '2026-05-15',
    totalAmount: 10000,
    payments: [],
    status: 'unpaid',
  };

  // 1. Unpaid before due date
  const stateUnpaid = getDocumentState(invoice, { today: '2026-05-10' });
  assert.equal(stateUnpaid.state, DOCUMENT_STATES.ISSUED_UNPAID);
  assert.equal(stateUnpaid.label, 'Unpaid');
  assert.equal(stateUnpaid.dueAmount, 10000);
  assert.ok(stateUnpaid.allowedActions.includes(DOCUMENT_ACTIONS.RECORD_PAYMENT));

  // 2. Overdue past due date
  const stateOverdue = getDocumentState(invoice, { today: '2026-05-20' });
  assert.equal(stateOverdue.state, DOCUMENT_STATES.OVERDUE);
  assert.equal(stateOverdue.label, 'Overdue');

  // 3. Partial payment
  const partialInvoice = {
    ...invoice,
    payments: [{ amount: 4000, mode: 'upi', date: '2026-05-12' }],
    status: 'partial',
  };
  const statePartial = getDocumentState(partialInvoice, { today: '2026-05-20' });
  assert.equal(statePartial.state, DOCUMENT_STATES.ISSUED_PARTIAL);
  assert.equal(statePartial.label, 'Partly Paid');
  assert.equal(statePartial.dueAmount, 6000);
  assert.equal(statePartial.paidAmount, 4000);

  // 4. Fully paid
  const paidInvoice = {
    ...invoice,
    payments: [
      { amount: 4000, mode: 'upi', date: '2026-05-12' },
      { amount: 6000, mode: 'bank-transfer', date: '2026-05-14' },
    ],
    status: 'paid',
  };
  const statePaid = getDocumentState(paidInvoice, { today: '2026-05-20' });
  assert.equal(statePaid.state, DOCUMENT_STATES.ISSUED_PAID);
  assert.equal(statePaid.label, 'Paid');
  assert.equal(statePaid.dueAmount, 0);
  assert.ok(statePaid.allowedActions.includes(DOCUMENT_ACTIONS.MARK_UNPAID));

  console.log('✓ Test 2 Passed: Sales Invoice Payment & Overdue Lifecycle verified');
}

// Test 3: Cancelled Document State & Safeguards
{
  const cancelledBill = {
    id: 'inv-99',
    invoiceNumber: 'INV-099',
    invoiceType: 'tax-invoice',
    status: 'cancelled',
    cancelledAt: '2026-05-11T10:00:00Z',
  };

  const state = getDocumentState(cancelledBill);
  assert.equal(state.state, DOCUMENT_STATES.CANCELLED);
  assert.equal(state.isReadOnly, true);
  assert.equal(state.can(DOCUMENT_ACTIONS.RECORD_PAYMENT).allowed, false);
  assert.equal(state.can(DOCUMENT_ACTIONS.EDIT).allowed, false);
  assert.equal(state.can(DOCUMENT_ACTIONS.GENERATE_EINVOICE).allowed, false);
  assert.ok(state.can(DOCUMENT_ACTIONS.UNDO_CANCEL).allowed);

  console.log('✓ Test 3 Passed: Cancelled Document Guards & Undo Capability verified');
}

// Test 4: E-Invoice IRP 24-Hour Law Compliance State Machine
{
  const now = new Date('2026-05-10T12:00:00Z').getTime();

  // 1. Fresh IRN generated 2 hours ago (Cancellable)
  const freshEinv = {
    invoiceNumber: 'INV-100',
    invoiceType: 'tax-invoice',
    einvoice: {
      irn: 'abc1234567890abcdef',
      ackNo: '123456789',
      ackDate: '2026-05-10T10:00:00Z',
    },
  };
  const stateCancellable = getEInvoiceState(freshEinv, { asOf: now });
  assert.equal(stateCancellable.state, EINVOICE_STATES.IRN_ACTIVE_CANCELLABLE);
  assert.equal(stateCancellable.canCancelOnPortal, true);
  assert.equal(stateCancellable.hoursRemaining, 22);

  // 2. Older IRN generated 30 hours ago (Locked > 24h)
  const lockedEinv = {
    invoiceNumber: 'INV-100',
    invoiceType: 'tax-invoice',
    einvoice: {
      irn: 'abc1234567890abcdef',
      ackNo: '123456789',
      ackDate: '2026-05-09T06:00:00Z',
    },
  };
  const stateLocked = getEInvoiceState(lockedEinv, { asOf: now });
  assert.equal(stateLocked.state, EINVOICE_STATES.IRN_ACTIVE_LOCKED);
  assert.equal(stateLocked.canCancelOnPortal, false);
  assert.match(stateLocked.notice, /Cannot cancel on IRP \(>24h\)/);

  console.log('✓ Test 4 Passed: E-Invoice IRP 24h Cancellation Window verified');
}

// Test 5: Purchase Order Fulfillment State Machine
{
  const po = {
    id: 'po-1',
    poNumber: 'PO-2026-001',
    items: [
      { name: 'Cement 50kg', quantity: 100 },
      { name: 'Steel Rods', quantity: 50 },
    ],
  };

  // 1. Initial Open PO
  const stateOpen = getPurchaseOrderState(po, []);
  assert.equal(stateOpen.state, PO_STATES.OPEN);
  assert.equal(stateOpen.isClosed, false);

  // 2. Partial receipt (received 60 Cement, 0 Steel)
  const purchasesPart = [
    { fromPo: 'po-1', items: [{ name: 'Cement 50kg', quantity: 60 }] },
  ];
  const statePartial = getPurchaseOrderState(po, purchasesPart);
  assert.equal(statePartial.state, PO_STATES.PARTLY_RECEIVED);
  assert.equal(statePartial.isClosed, false);
  assert.equal(statePartial.remainingItems.find(i => i.name === 'Cement 50kg').quantity, 40);

  // 3. Fully received (received remaining 40 Cement + 50 Steel)
  const purchasesFull = [
    { fromPo: 'po-1', items: [{ name: 'Cement 50kg', quantity: 60 }] },
    { fromPo: 'po-1', items: [{ name: 'Cement 50kg', quantity: 40 }, { name: 'Steel Rods', quantity: 50 }] },
  ];
  const stateFull = getPurchaseOrderState(po, purchasesFull);
  assert.equal(stateFull.state, PO_STATES.FULLY_RECEIVED);
  assert.equal(stateFull.isClosed, true);

  console.log('✓ Test 5 Passed: Purchase Order Fulfillment State Machine verified');
}

// Test 6: Cash Tally State Machine
{
  assert.equal(getCashTallyState(null).state, CASH_TALLY_STATES.UNCOUNTED);
  assert.equal(getCashTallyState({ counted: 5000, expected: 5000 }).state, CASH_TALLY_STATES.BALANCED);
  assert.equal(getCashTallyState({ counted: 4950, expected: 5000 }).state, CASH_TALLY_STATES.SHORTAGE);
  assert.equal(getCashTallyState({ counted: 5100, expected: 5000 }).state, CASH_TALLY_STATES.SURPLUS);
  console.log('✓ Test 6 Passed: Cash Drawer Closing Tally State Machine verified');
}

// Test 7: Agent & Developer Introspection
{
  const sampleBill = {
    id: 'inv-404',
    invoiceNumber: 'INV-404',
    invoiceType: 'tax-invoice',
    totalAmount: 25000,
    status: 'unpaid',
    data: { client: { gstin: '27AAPFU0939F1ZV' } },
  };
  const inspection = explainDocumentState(sampleBill);
  assert.equal(inspection.documentNumber, 'INV-404');
  assert.equal(inspection.lifecycleState, DOCUMENT_STATES.ISSUED_UNPAID);
  assert.equal(inspection.eInvoiceState, EINVOICE_STATES.PENDING);
  assert.ok(Array.isArray(inspection.allowedActions));
  console.log('✓ Test 7 Passed: Agent Introspection Output validated');
}

console.log('\nAll State Machine Engine tests PASSED successfully!');
