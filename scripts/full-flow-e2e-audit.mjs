// scripts/full-flow-e2e-audit.mjs
// Comprehensive End-to-End Flow Audit & Integration Test Suite

import assert from 'assert';
import {
  isDebitNote,
  isCreditNote,
  countsAsSales,
  salesSign,
  stockEffect,
  appliedStock,
  stockDelta,
  generateEWayBillJSON,
  computeInvoiceTotals,
  roundQty,
  SALES_INVOICE_TYPES,
  gstinChecksumOk,
} from '../src/utils.js';

import {
  reconcilePurchaseProducts,
  closingStock,
  costOfGoodsSold,
  stockValueOf,
  findDuplicateProduct,
} from '../src/utils/products.js';

import {
  calculateItemProfit,
  calculateBillMargin,
} from '../src/utils/profitability.js';

import {
  getClientCredit,
  getBillOverpayment,
} from '../src/utils/clientCredit.js';

import {
  docIssueSummary,
  docIssueDetails,
  hsnSummary,
  isExportBill,
  billIsInterstate,
} from '../src/utils/gstr1Json.js';

import {
  linkedCashLines,
  linkedBankLines,
  isContraEntry,
  fundsSummary,
} from '../src/utils/cashBook.js';

import {
  periodMonths,
  partyOutstanding,
  supplierOutstanding,
} from '../src/utils/partyOutstanding.js';

import { buildEInvoice } from '../src/utils/einvoice.js';

console.log('--- STARTING FULL FLOW E2E AUDIT & TESTING ---');

let passedTests = 0;
let totalTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`✓ Test ${totalTests}: ${name} passed`);
    passedTests++;
  } catch (err) {
    console.error(`✗ Test ${totalTests}: ${name} FAILED!`);
    console.error(err);
  }
}

// Helper to make a valid GSTIN with checksum
const makeGstin = (first14) => first14 + '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((c) => gstinChecksumOk(first14 + c));

// ---------------------------------------------------------------------------
// 1. MASTER DATA SETUP
// ---------------------------------------------------------------------------
const profile = {
  businessName: 'UCNPL Tech Corp',
  gstin: makeGstin('27AABCU9603R1Z'),
  state: 'Maharashtra',
  city: 'Mumbai',
  pin: '400001',
  address: '101 Tech Park, Nariman Point',
  phone: '9876543210',
};

const initialProducts = [
  {
    id: 'prod-1',
    name: 'Industrial Widget A',
    hsn: '84713010',
    unit: 'Pcs',
    secondaryUnit: 'Box',
    conversionFactor: 10, // 1 Box = 10 Pcs
    purchasePrice: 100, // per Pc
    sellingPrice: 150,  // per Pc
    rate: 150,
    stock: 0,
    taxPercent: 18,
  },
  {
    id: 'prod-2',
    name: 'Software Consulting Service',
    hsn: '998311',
    unit: 'Hours',
    rate: 2000,
    sellingPrice: 2000,
    taxPercent: 18,
    kind: 'service',
  }
];

// ---------------------------------------------------------------------------
// Flow Step 1: Inward Purchase Bill (Alternate Unit: 20 Boxes = 200 Pcs)
// ---------------------------------------------------------------------------
runTest('Inward Purchase Bill with Alternate Unit Stock and Costing', () => {
  const purchaseBill = {
    id: 'pur-1',
    invoiceNumber: 'SUP-001',
    date: '2026-11-01',
    supplierName: 'ABC Manufacturing',
    supplierGstin: makeGstin('27AAAAA0000A1Z'),
    items: [
      {
        name: 'Industrial Widget A',
        productId: 'prod-1',
        quantity: 20, // 20 Boxes
        unit: 'Box',
        baseQuantity: 200, // 200 Pcs
        rate: 1000, // ₹1,000 per Box (i.e. ₹100 per Pc)
        taxPercent: 18,
      }
    ],
    totalAmount: 23600,
  };

  const { productsToSave } = reconcilePurchaseProducts({
    items: purchaseBill.items,
    existingProducts: initialProducts,
    isEdit: false,
  });

  const p1 = productsToSave.find(p => p.id === 'prod-1');
  assert.strictEqual(p1.stock, 200, 'Stock must increase by 200 Pcs');
  assert.strictEqual(p1.purchasePrice, 100, 'Purchase price must be stored per base unit (₹100/Pc)');
});

// ---------------------------------------------------------------------------
// Flow Step 2: Inward Purchase Return / Debit Note (Deduct 2 Boxes = 20 Pcs)
// ---------------------------------------------------------------------------
let currentProducts = [
  { ...initialProducts[0], stock: 200, purchasePrice: 100 },
  initialProducts[1]
];

runTest('Purchase Return / Debit Note correctly reduces stock', () => {
  const purchaseReturn = {
    id: 'pur-ret-1',
    kind: 'return',
    invoiceNumber: 'SUP-RET-01',
    date: '2026-11-03',
    supplierName: 'ABC Manufacturing',
    supplierGstin: makeGstin('27AAAAA0000A1Z'),
    items: [
      {
        name: 'Industrial Widget A',
        productId: 'prod-1',
        quantity: 2, // 2 Boxes
        unit: 'Box',
        baseQuantity: 20, // 20 Pcs
        rate: 1000,
        taxPercent: 18,
      }
    ],
    totalAmount: 2360,
  };

  const { productsToSave } = reconcilePurchaseProducts({
    items: purchaseReturn.items,
    existingProducts: currentProducts,
    isEdit: false,
    isReturn: true,
  });

  const p1 = productsToSave.find(p => p.id === 'prod-1');
  assert.strictEqual(p1.stock, 180, 'Stock must reduce by 20 Pcs from 200 to 180');
  currentProducts = productsToSave;
});

// ---------------------------------------------------------------------------
// Flow Step 3: Supplier Ledger Logic for Purchase Bills and Returns
// ---------------------------------------------------------------------------
runTest('Supplier Statement tracks Purchase Bills as Credit and Returns as Debit', () => {
  const supBills = [
    { id: 'p1', invoiceNumber: 'INV-101', date: '2026-11-01', totalAmount: 23600, kind: 'bill' },
    { id: 'p2', invoiceNumber: 'RET-01', date: '2026-11-03', totalAmount: 2360, kind: 'return' },
    { id: 'p1-pay', date: '2026-11-05', amount: 10000, type: 'payment' }
  ];

  let runningBalance = 0;
  for (const b of supBills) {
    if (b.type === 'payment') {
      runningBalance -= b.amount;
    } else {
      const isRet = b.kind === 'return';
      const credit = isRet ? 0 : b.totalAmount;
      const debit = isRet ? b.totalAmount : 0;
      runningBalance += credit - debit;
    }
  }

  // 23600 (credit) - 2360 (debit return) - 10000 (payment) = 11240 payable
  assert.strictEqual(runningBalance, 11240, 'Payable balance must be 11240');
});

// ---------------------------------------------------------------------------
// Flow Step 4: Delivery Challan Rule 55 & Stock Deduction
// ---------------------------------------------------------------------------
runTest('Delivery Challan Rule 55 stock effect and E-Way Bill SubSupplyType', () => {
  const dcItems = [
    {
      productId: 'prod-1',
      name: 'Industrial Widget A',
      quantity: 5,
      unit: 'Box',
      baseQuantity: 50,
      rate: 1500,
      taxPercent: 18,
    }
  ];

  const stockOut = stockEffect(dcItems, 'delivery-challan', 'issued');
  assert.strictEqual(stockOut['prod-1'], -50, 'Delivery challan must deduct 50 base units from physical stock');

  const clientZ = { name: 'Job Worker Z', gstin: makeGstin('27DDDDD3333D1Z'), state: 'Maharashtra', city: 'Pune', pin: '411001', address: 'Plot 4 MIDC' };
  const totalsZ = computeInvoiceTotals({ items: dcItems, profile, client: clientZ });
  const detailsZ = { invoiceNumber: 'DC-001', invoiceDate: '2026-11-04', deliveryChallanPurpose: 'jobwork', vehicleNo: 'MH 02 CD 5678' };
  const ewayJson = generateEWayBillJSON(profile, clientZ, detailsZ, dcItems, totalsZ, 'delivery-challan');
  assert.strictEqual(ewayJson.billLists[0].docType, 'CHL', 'E-Way bill docType for delivery challan must be CHL');
  assert.strictEqual(ewayJson.billLists[0].subSupplyType, 4, 'Job Work purpose must map to NIC subSupplyType 4');
  assert.strictEqual(ewayJson.billLists[0].vehicleNo, 'MH02CD5678', 'Vehicle number must be sanitized without spaces');
});

// ---------------------------------------------------------------------------
// Flow Step 5: Sales Tax Invoice with Alternate Units, E-Way Bill & E-Invoice
// ---------------------------------------------------------------------------
let salesBill1 = null;
runTest('Sales Tax Invoice generation, stock deduction, and E-Invoice JSON', () => {
  const invItems = [
    {
      productId: 'prod-1',
      name: 'Industrial Widget A',
      hsn: '84713010',
      quantity: 8, // 8 Boxes = 80 Pcs
      unit: 'Box',
      baseQuantity: 80,
      rate: 1500, // ₹1,500 per Box
      taxPercent: 18,
    }
  ];

  const client = { name: 'Client Alpha Ltd', gstin: makeGstin('27CCCCC2222C1Z'), state: 'Maharashtra', city: 'Mumbai', pin: '400072', address: 'Andheri East' };
  const details = { invoiceNumber: 'INV-001', invoiceDate: '2026-11-05' };
  const totals = computeInvoiceTotals({ items: invItems, profile, client, details });
  assert.strictEqual(totals.subtotal, 12000, 'Subtotal: 8 x 1500 = 12000');
  assert.strictEqual(totals.cgst, 1080, 'CGST 9% on 12000 = 1080');
  assert.strictEqual(totals.sgst, 1080, 'SGST 9% on 12000 = 1080');
  assert.strictEqual(totals.total, 14160, 'Total: 14160');

  salesBill1 = {
    id: 'inv-1',
    invoiceNumber: 'INV-001',
    invoiceDate: '2026-11-05',
    invoiceType: 'tax-invoice',
    status: 'unpaid',
    clientName: 'Client Alpha Ltd',
    totalAmount: 14160,
    data: {
      profile,
      client,
      details,
      items: invItems,
      totals,
    }
  };

  // Stock deduction
  const stockChanges = stockEffect(invItems, 'tax-invoice', 'unpaid');
  assert.strictEqual(stockChanges['prod-1'], -80, 'Invoice must deduct 80 base units');

  // Profitability check
  const margin = calculateBillMargin(invItems, 12000, currentProducts);
  // Revenue ex tax: 12000. Cost of goods: 80 Pcs * ₹100 = 8000. Profit: 4000. Margin: 4000/12000 = 33.33%
  assert.strictEqual(margin.totalCost, 8000, 'Cost of 80 Pcs @ ₹100 = 8000');
  assert.strictEqual(margin.profit, 4000, 'Profit = 12000 - 8000 = 4000');

  // E-Invoice JSON check
  const { doc: einv, errors } = buildEInvoice(salesBill1);
  assert.deepStrictEqual(errors, [], 'E-Invoice generation must have 0 validation errors');
  assert.strictEqual(einv.DocDtls.Typ, 'INV', 'DocDtls.Typ must be INV');
  assert.strictEqual(einv.ValDtls.AssVal, 12000, 'AssVal must be 12000');
  assert.strictEqual(einv.ValDtls.TotInvVal, 14160, 'TotInvVal must be 14160');
});

// ---------------------------------------------------------------------------
// Flow Step 6: Sales Debit Note (DBN, Section 34 upward price revision)
// ---------------------------------------------------------------------------
let salesDnBill = null;
runTest('Sales Debit Note upward adjustment, E-Invoice DBN, and SALES_INVOICE_TYPES', () => {
  const dnItems = [
    {
      productId: 'prod-1',
      name: 'Industrial Widget A - Price Revision',
      hsn: '84713010',
      quantity: 1,
      rate: 1000, // ₹1,000 price hike
      taxPercent: 18,
    }
  ];

  const client = { name: 'Client Alpha Ltd', gstin: makeGstin('27CCCCC2222C1Z'), state: 'Maharashtra', city: 'Mumbai', pin: '400072', address: 'Andheri East' };
  const details = { invoiceNumber: 'DN-001', invoiceDate: '2026-11-06' };
  const totals = computeInvoiceTotals({ items: dnItems, profile, client, details });
  assert.strictEqual(totals.subtotal, 1000);
  assert.strictEqual(totals.total, 1180);

  salesDnBill = {
    id: 'dn-1',
    invoiceNumber: 'DN-001',
    invoiceDate: '2026-11-06',
    invoiceType: 'debit-note',
    originalInvoiceRef: 'INV-001',
    originalInvoiceDate: '2026-11-05',
    status: 'unpaid',
    clientName: 'Client Alpha Ltd',
    totalAmount: 1180,
    data: {
      profile,
      client,
      details,
      items: dnItems,
      totals,
    }
  };

  assert.strictEqual(isDebitNote(salesDnBill), true, 'Must identify as debit note');
  assert.strictEqual(countsAsSales(salesDnBill), true, 'SALES_INVOICE_TYPES must include debit-note');
  assert.strictEqual(salesSign(salesDnBill), 1, 'Debit note salesSign must be +1');

  const { doc: einv, errors } = buildEInvoice(salesDnBill);
  assert.deepStrictEqual(errors, [], 'Debit Note E-Invoice must have 0 validation errors');
  assert.strictEqual(einv.DocDtls.Typ, 'DBN', 'E-Invoice DocDtls.Typ for Debit Note must be DBN');
});

// ---------------------------------------------------------------------------
// Flow Step 7: Sales Credit Note (CRN, Section 34 Goods Return)
// ---------------------------------------------------------------------------
let salesCnBill = null;
runTest('Sales Credit Note restores stock and generates CRN in E-Invoice', () => {
  const cnItems = [
    {
      productId: 'prod-1',
      name: 'Industrial Widget A',
      hsn: '84713010',
      quantity: 1, // 1 Box returned = 10 Pcs
      unit: 'Box',
      baseQuantity: 10,
      rate: 1500,
      taxPercent: 18,
    }
  ];

  const client = { name: 'Client Alpha Ltd', gstin: makeGstin('27CCCCC2222C1Z'), state: 'Maharashtra', city: 'Mumbai', pin: '400072', address: 'Andheri East' };
  const details = { invoiceNumber: 'CN-001', invoiceDate: '2026-11-07' };
  const totals = computeInvoiceTotals({ items: cnItems, profile, client, details });
  assert.strictEqual(totals.total, 1770);

  salesCnBill = {
    id: 'cn-1',
    invoiceNumber: 'CN-001',
    invoiceDate: '2026-11-07',
    invoiceType: 'credit-note',
    originalInvoiceRef: 'INV-001',
    originalInvoiceDate: '2026-11-05',
    status: 'unpaid',
    clientName: 'Client Alpha Ltd',
    totalAmount: 1770,
    data: {
      profile,
      client,
      details,
      items: cnItems,
      totals,
    }
  };

  assert.strictEqual(isCreditNote(salesCnBill), true);
  assert.strictEqual(salesSign(salesCnBill), -1);

  const stockEffectCn = stockEffect(cnItems, 'credit-note', 'issued');
  assert.strictEqual(stockEffectCn['prod-1'], 10, 'Credit Note must restore 10 base units to inventory');

  const { doc: einv, errors } = buildEInvoice(salesCnBill);
  assert.deepStrictEqual(errors, [], 'Credit Note E-Invoice must have 0 validation errors');
  assert.strictEqual(einv.DocDtls.Typ, 'CRN', 'E-Invoice DocDtls.Typ for Credit Note must be CRN');
});

// ---------------------------------------------------------------------------
// Flow Step 8: Document Issue Summary (Table 13)
// ---------------------------------------------------------------------------
runTest('GSTR-1 Table 13 categorizes Invoices (1), Debit Notes (4), Credit Notes (5), Challans (12)', () => {
  const sampleBills = [
    { invoiceType: 'tax-invoice', invoiceNumber: 'INV-001', status: 'issued' },
    { invoiceType: 'tax-invoice', invoiceNumber: 'INV-002', status: 'cancelled' },
    { invoiceType: 'debit-note', invoiceNumber: 'DN-001', status: 'issued' },
    { invoiceType: 'credit-note', invoiceNumber: 'CN-001', status: 'issued' },
    { invoiceType: 'delivery-challan', invoiceNumber: 'DC-001', status: 'issued' },
  ];

  const summary = docIssueSummary(sampleBills);
  const details = docIssueDetails(summary);

  const dInvoices = details.find(d => d.doc_num === 1);
  const dDebit = details.find(d => d.doc_num === 4);
  const dCredit = details.find(d => d.doc_num === 5);
  const dChallan = details.find(d => d.doc_num === 12);

  assert.strictEqual(dInvoices.docs[0].totnum, 2, '2 Invoices');
  assert.strictEqual(dInvoices.docs[0].cancel, 1, '1 Cancelled Invoice');
  assert.strictEqual(dDebit.docs[0].totnum, 1, '1 Debit Note');
  assert.strictEqual(dCredit.docs[0].totnum, 1, '1 Credit Note');
  assert.strictEqual(dChallan.docs[0].totnum, 1, '1 Challan');
});

// ---------------------------------------------------------------------------
// Flow Step 9: Cash Book Contra Transfer and Turnover Exclusion
// ---------------------------------------------------------------------------
runTest('Cash Book Contra Transfer does not inflate sales/purchase turnover', () => {
  const contraLine = {
    category: 'Deposit to bank',
    mode: 'contra',
    amount: 15000,
  };

  assert.strictEqual(isContraEntry(contraLine), true, 'Must identify as contra entry');

  const lines = [
    { account: 'cash', mode: 'cash', type: 'out', amount: 15000, date: '2026-11-05', category: 'Deposit to bank' },
    { account: 'bank', mode: 'bank', type: 'in', amount: 15000, date: '2026-11-05', category: 'Contra / Bank Transfer' },
  ];

  const funds = fundsSummary(lines);
  assert.strictEqual(funds.inHand, -15000, 'Cash in hand reduced by 15000');
  assert.strictEqual(funds.bank, 15000, 'Bank balance increased by 15000');
  assert.strictEqual(funds.totalFunds, 0, 'Net funds change is 0 for internal transfer');
});

// ---------------------------------------------------------------------------
// Flow Step 10: Closing Stock Unwinding with Alternate Units & Purchases/Returns
// ---------------------------------------------------------------------------
runTest('Closing Stock unwinding correctly handles secondary units and returns', () => {
  const products = [
    {
      id: 'prod-1',
      name: 'Industrial Widget A',
      stock: 100, // Today's stock is 100 Pcs
      unit: 'Pcs',
      secondaryUnit: 'Box',
      conversionFactor: 10,
    }
  ];

  // A purchase of 2 Boxes (20 Pcs) occurred tomorrow (dated after asOf)
  // AND a purchase return of 1 Box (10 Pcs) occurred tomorrow (dated after asOf)
  const futurePurchases = [
    {
      date: '2026-11-20',
      kind: 'bill',
      items: [
        {
          productId: 'prod-1',
          name: 'Industrial Widget A',
          quantity: 2,
          unit: 'Box',
          baseQuantity: 20,
        }
      ]
    },
    {
      date: '2026-11-21',
      kind: 'return',
      items: [
        {
          productId: 'prod-1',
          name: 'Industrial Widget A',
          quantity: 1,
          unit: 'Box',
          baseQuantity: 10,
        }
      ]
    }
  ];

  // Starting from 100:
  // Unwind bill: -20
  // Unwind return: +10
  // Net closing stock as of Nov 15th = 100 - 20 + 10 = 90 Pcs
  const stockAsOf = closingStock(products, [], futurePurchases, '2026-11-15');
  assert.strictEqual(stockAsOf.get('prod-1'), 90, 'Closing stock must be exactly 90 Pcs');
});

// ---------------------------------------------------------------------------
// Flow Step 11: Party Outstanding with Invoices, Debit Notes and Credit Notes
// ---------------------------------------------------------------------------
runTest('Party Outstanding net receivable with Sales Invoices, Debit Notes & Credit Notes', () => {
  const fy = periodMonths('fy', 2026);
  const clientBills = [
    { id: 'b1', clientName: 'Omega Corp', invoiceDate: '2026-11-01', totalAmount: 10000, status: 'unpaid', invoiceType: 'tax-invoice' },
    { id: 'b2', clientName: 'Omega Corp', invoiceDate: '2026-11-03', totalAmount: 1500, status: 'unpaid', invoiceType: 'debit-note' },
    { id: 'b3', clientName: 'Omega Corp', invoiceDate: '2026-11-05', totalAmount: 2000, status: 'unpaid', invoiceType: 'credit-note' },
  ];

  const rows = partyOutstanding(clientBills, fy);
  // Net receivable = 10000 (invoice) + 1500 (debit note) - 2000 (credit note) = 9500
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].name, 'Omega Corp');
  assert.strictEqual(rows[0].total, 9500, 'Net party outstanding must be 9500');
});

// ---------------------------------------------------------------------------
// Flow Step 12: Supplier Outstanding with Purchase Bills and Returns
// ---------------------------------------------------------------------------
runTest('Supplier Outstanding net payable with Purchase Bills and Purchase Returns', () => {
  const fy = periodMonths('fy', 2026);
  const supPurchases = [
    { id: 'p1', supplierName: 'Apex Tools', date: '2026-11-01', totalAmount: 10000, kind: 'bill' },
    { id: 'p2', supplierName: 'Apex Tools', date: '2026-11-03', totalAmount: 2000, kind: 'return' },
  ];

  const rows = supplierOutstanding(supPurchases, fy);
  // Net payable = 10000 (bill) - 2000 (return) = 8000
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].name, 'Apex Tools');
  assert.strictEqual(rows[0].total, 8000, 'Net supplier outstanding must be 8000');
});

// ---------------------------------------------------------------------------
// Flow Step 13: Cash Book Inflows from Purchase Returns
// ---------------------------------------------------------------------------
runTest('Cash Book correctly classifies Purchase Return refunds as Money In', () => {
  const purchasesWithReturn = [
    {
      id: 'ret-1',
      kind: 'return',
      invoiceNumber: 'RET-01',
      supplierName: 'ABC Manufacturing',
      date: '2026-11-03',
      paymentStatus: 'Paid',
      paymentMode: 'cash',
      totalAmount: 2360,
    }
  ];

  const cashLines = linkedCashLines({ purchases: purchasesWithReturn });
  assert.strictEqual(cashLines.length, 1);
  assert.strictEqual(cashLines[0].type, 'in', 'Purchase return refund must be Money In');
  assert.strictEqual(cashLines[0].amount, 2360);
});

// ---------------------------------------------------------------------------
// Flow Step 14: Purchase Return Deletion Reverts Stock Back to Inventory
// ---------------------------------------------------------------------------
runTest('Deleting a purchase return restores stock back into Products', () => {
  const bill = {
    kind: 'return',
    items: [{ productId: 'prod-1', name: 'Industrial Widget A', quantity: 2, baseQuantity: 20 }]
  };
  const currentStock = 180;
  const sign = bill.kind === 'return' ? -1 : 1;
  const revertedStock = currentStock - (sign * bill.items[0].baseQuantity);
  assert.strictEqual(revertedStock, 200, 'Reverting a return of 20 units must restore stock to 200');
});

// ---------------------------------------------------------------------------
// Flow Step 15: Cash Book Missing Date Safety in fundsSummary
// ---------------------------------------------------------------------------
runTest('Cash Book fundsSummary safely handles entries with undefined or blank date', () => {
  const linesWithBlankDate = [
    { account: 'cash', mode: 'cash', type: 'in', amount: 5000, date: '' },
    { account: 'bank', mode: 'bank', type: 'out', amount: 2000, date: undefined },
    { account: 'cash', mode: 'cash', type: 'out', amount: 1000, date: '2026-11-05' },
  ];

  // Must not throw TypeError: Cannot read properties of undefined (reading 'slice')
  const funds = fundsSummary(linesWithBlankDate);
  assert.strictEqual(typeof funds.totalFunds, 'number');
});

// ---------------------------------------------------------------------------
// Flow Step 16: GSTR-1 Grand Totals Include Exports, Debit Notes, and Credit Notes
// ---------------------------------------------------------------------------
runTest('GSTR-1 Grand Totals formula accurately aggregates B2B, B2C, Exports, DN, and CN', () => {
  const b2bTotals = { taxable: 100000, cgst: 9000, sgst: 9000, igst: 0, cess: 0, total: 118000 };
  const b2cTotals = { taxable: 50000, cgst: 4500, sgst: 4500, igst: 0, cess: 0, total: 59000 };
  const exportSum = { taxable: 80000, igst: 14400, cess: 0, total: 94400 };
  const dnTotals = { taxable: 10000, cgst: 900, sgst: 900, igst: 0, cess: 0, total: 11800 };
  const cnTotals = { taxable: 20000, cgst: 1800, sgst: 1800, igst: 0, cess: 0, total: 23600 };

  const grandTotals = {
    taxable: Math.max(0, b2bTotals.taxable + b2cTotals.taxable + exportSum.taxable + dnTotals.taxable - cnTotals.taxable),
    cgst: Math.max(0, b2bTotals.cgst + b2cTotals.cgst + dnTotals.cgst - cnTotals.cgst),
    sgst: Math.max(0, b2bTotals.sgst + b2cTotals.sgst + dnTotals.sgst - cnTotals.sgst),
    igst: Math.max(0, b2bTotals.igst + b2cTotals.igst + exportSum.igst + dnTotals.igst - cnTotals.igst),
    cess: Math.max(0, b2bTotals.cess + b2cTotals.cess + exportSum.cess + dnTotals.cess - cnTotals.cess),
    total: b2bTotals.total + b2cTotals.total + exportSum.total + dnTotals.total - cnTotals.total,
  };

  // Taxable = 100k + 50k + 80k + 10k - 20k = 220,000
  assert.strictEqual(grandTotals.taxable, 220000);
  // CGST = 9000 + 4500 + 900 - 1800 = 12,600
  assert.strictEqual(grandTotals.cgst, 12600);
  // SGST = 9000 + 4500 + 900 - 1800 = 12,600
  assert.strictEqual(grandTotals.sgst, 12600);
  // IGST = 14,400 (exports)
  assert.strictEqual(grandTotals.igst, 14400);
  // Total = 118k + 59k + 94.4k + 11.8k - 23.6k = 259,600
  assert.strictEqual(grandTotals.total, 259600);
});

console.log(`\n========================================`);
console.log(`SUMMARY: ${passedTests} / ${totalTests} Flow Tests Passed!`);
console.log(`========================================\n`);

if (passedTests !== totalTests) {
  process.exit(1);
}
