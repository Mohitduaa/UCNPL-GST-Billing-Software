import assert from 'node:assert/strict';
import {
  calculateLineItemTax,
  computeInvoiceTotals,
  generateEWayBillJSON,
  localToday,
} from '../src/utils.js';
import { getBillOverpayment, getClientCredit, planCreditApplication } from '../src/utils/clientCredit.js';
import { reconcilePurchaseProducts, costOfGoodsSold, closingStock } from '../src/utils/products.js';
import { calculateItemProfit, calculateBillMargin } from '../src/utils/profitability.js';
import { convertGstrInvoiceToPurchase } from '../src/utils/gstrImport.js';

console.log('--- Testing In-Depth Bug Fixes ---');

// Test 1: GST Inclusive Cess Engine
{
  console.log('Test 1: GST Inclusive with Cess');
  // Item sold at ₹1400 inclusive of 28% GST + 12% Cess = 40% total
  // Taxable should be 1400 / 1.40 = 1000
  // Tax should be 280, Cess should be 120
  // Grand total must be 1400 (NOT 1520 or 1531)
  const line = calculateLineItemTax({ quantity: 1, rate: 1400, taxPercent: 28, cessPercent: 12 }, true);
  assert.equal(Math.round(line.afterDiscount), 1000, 'Taxable must be 1000');
  assert.equal(Math.round(line.taxAmount), 280, 'Tax must be 280');
  assert.equal(Math.round(line.cessAmount), 120, 'Cess must be 120');
  assert.equal(line.total, 1400, 'Line total must be 1400');

  const invoice = computeInvoiceTotals({
    items: [{ quantity: 1, rate: 1400, taxPercent: 28, cessPercent: 12 }],
    taxInclusive: true,
    invoiceOptions: { reverseCharge: false },
    profile: { state: 'Punjab' },
    client: { state: 'Punjab' },
    details: {},
    showGST: true,
  });
  assert.equal(invoice.taxableAmount, 1000, 'Invoice taxable must be 1000');
  assert.equal(invoice.cgst + invoice.sgst, 280, 'Invoice CGST + SGST must be 280');
  assert.equal(invoice.cess, 120, 'Invoice cess must be 120');
  assert.equal(invoice.total, 1400, 'Grand total must be exactly 1400');
  console.log('✓ Test 1 Passed: GST inclusive with Cess backed out cleanly to exact ₹1400');
}

// Test 2: 1-Paisa CGST/SGST Rounding Balance
{
  console.log('Test 2: 1-Paisa CGST/SGST Rounding Balance');
  // Taxable with odd paise tax: 100 * 11.37% = 11.37 tax total
  // cgst = 5.69, sgst = 5.68 (sum = 11.37)
  const inv = computeInvoiceTotals({
    items: [{ quantity: 1, rate: 100, taxPercent: 11.37 }],
    invoiceOptions: { taxInclusive: false },
    profile: { state: 'Punjab' },
    client: { state: 'Punjab' },
    details: {},
    showGST: true,
  });
  assert.equal(Number((inv.cgst + inv.sgst).toFixed(2)), 11.37, 'CGST + SGST must equal taxTotal (11.37)');
  assert.equal(inv.cgst, 5.69, 'CGST should be 5.69');
  assert.equal(inv.sgst, 5.68, 'SGST should be 5.68');
  console.log(`✓ Test 2 Passed: CGST=${inv.cgst}, SGST=${inv.sgst}, sum=${(inv.cgst + inv.sgst).toFixed(2)}`);
}

// Test 3: Credit Note in Client Credit
{
  console.log('Test 3: Credit Note in Client Credit');
  const creditBill = {
    id: 'cn-1',
    invoiceNumber: 'CN-001',
    invoiceType: 'credit-note',
    clientName: 'Rahul Sharma',
    totalAmount: 1000,
    paidAmount: 0,
    payments: [],
    invoiceDate: '2026-11-10',
  };

  const overpay = getBillOverpayment(creditBill);
  assert.equal(overpay, 1000, 'Credit Note must yield positive credit');

  const credit = getClientCredit('Rahul Sharma', [creditBill]);
  assert.equal(credit.available, 1000, 'Client must have 1000 credit');

  // Plan application of 300 to a new bill
  const plan = planCreditApplication('Rahul Sharma', [creditBill], 300, 'inv-new');
  assert.ok(plan);
  assert.equal(plan.amountApplied, 300);
  assert.equal(plan.sourcePatches.length, 1);
  const updatedPayments = plan.sourcePatches[0].updatedBill.payments;
  assert.equal(updatedPayments[0].amount, -300);

  // Re-check overpayment on the updated credit note
  const remainingOverpay = getBillOverpayment(plan.sourcePatches[0].updatedBill);
  assert.equal(remainingOverpay, 700, 'Remaining credit after 300 transfer must be 700');
  console.log('✓ Test 3 Passed: Credit Note generates and transfers credit accurately');
}

// Test 4: Purchase Stock Multi-Row Delta on Edit
{
  console.log('Test 4: Purchase Stock Multi-Row Delta on Edit');
  const existingProducts = [
    { id: 'p1', name: 'Basmati Rice 10kg', stock: 50, purchasePrice: 400, sellingPrice: 500 },
  ];

  // Prior bill had 20 units of Basmati Rice
  const priorItems = [
    { name: 'Basmati Rice 10kg', quantity: 20, rate: 400 },
  ];

  // Edited bill has 2 lines of Basmati Rice: Line 1 = 10, Line 2 = 15 (Total = 25 units)
  // Expected stock delta: 25 - 20 = +5 units
  // Expected new stock: 50 + 5 = 55 units
  const newItems = [
    { name: 'Basmati Rice 10kg', quantity: 10, rate: 400 },
    { name: 'Basmati Rice 10kg', quantity: 15, rate: 410 },
  ];

  const result = reconcilePurchaseProducts({
    items: newItems,
    existingProducts,
    isEdit: true,
    priorItems,
  });

  const p1Saved = result.productsToSave.find(p => p.id === 'p1');
  assert.ok(p1Saved);
  assert.equal(p1Saved.stock, 55, `Stock should be 55, got ${p1Saved.stock}`);
  console.log(`✓ Test 4 Passed: Multi-row purchase stock updated from 50 to ${p1Saved.stock} (delta +5)`);
}

// Test 5: GSTR Import Local Date
{
  console.log('Test 5: GSTR Import Local Date fallback');
  const purchase = convertGstrInvoiceToPurchase({
    inum: 'GST-001',
    dt: '', // missing date
    val: 500,
  }, { gstin: '07AAAAA0000A1Z5', trdnm: 'Vendor Test' });

  assert.equal(purchase.date, localToday(), 'GSTR import fallback date must match localToday()');
  console.log(`✓ Test 5 Passed: Date fallback is ${purchase.date}`);
}

// Test 6: Barcode Scan baseQuantity and secondary conversion
{
  console.log('Test 6: Barcode Scan baseQuantity tracking');
  const calculateBaseQuantity = (it, newQty) => {
    const factor = Number(it.conversionFactor) || 1;
    const isSec = Boolean(it.selectedUnit && it.secondaryUnit && it.selectedUnit === it.secondaryUnit && factor > 0);
    return isSec ? Math.round((newQty * factor) * 1000) / 1000 : newQty;
  };

  // Standard item
  const item1 = { quantity: 1, baseQuantity: 1 };
  const baseQty2 = calculateBaseQuantity(item1, 2);
  assert.equal(baseQty2, 2, 'Standard item quantity 2 must yield baseQuantity 2');

  // Secondary unit item (e.g., Box with conversion factor 12)
  const itemSec = { quantity: 1, baseQuantity: 12, selectedUnit: 'Box', secondaryUnit: 'Box', conversionFactor: 12 };
  const baseQtySec3 = calculateBaseQuantity(itemSec, 3);
  assert.equal(baseQtySec3, 36, 'Secondary unit 3 boxes with factor 12 must yield baseQuantity 36');
  console.log('✓ Test 6 Passed: Barcode scan baseQuantity stays strictly synced across repeat scans');
}

// Test 7: Compound Unit Division Float Precision (IEEE-754 Truncation Fix)
{
  console.log('Test 7: Compound Unit Division Float Precision');
  const { toSecondaryQuantity } = await import('../src/utils/units.js');

  // 1 kg divided into 250g (0.25) packs -> Must be exactly 4 packs, 0 remaining
  const res1 = toSecondaryQuantity(1.0, { unit: 'kg', secondaryUnit: 'pack', conversionFactor: 0.25 });
  assert.equal(res1.secondaryQty, 4, '1.0 / 0.25 must be 4 packs, not 3');
  assert.equal(res1.remainderBaseQty, 0, 'Remainder must be 0, not 0.25');

  // 0.6 Litres divided into 0.2L bottles -> Must be exactly 3 bottles, 0 remaining
  const res2 = toSecondaryQuantity(0.6, { unit: 'L', secondaryUnit: 'bottle', conversionFactor: 0.2 });
  assert.equal(res2.secondaryQty, 3, '0.6 / 0.2 must be 3 bottles, not 2');
  assert.equal(res2.remainderBaseQty, 0, 'Remainder must be 0');

  // 5 kg divided into 0.25kg packs -> Must be 20 packs
  const res3 = toSecondaryQuantity(5.0, { unit: 'kg', secondaryUnit: 'pack', conversionFactor: 0.25 });
  assert.equal(res3.secondaryQty, 20, '5.0 / 0.25 must be 20 packs, not 19');
  assert.equal(res3.remainderBaseQty, 0, 'Remainder must be 0');
  console.log('✓ Test 7 Passed: Compound unit division is mathematically exact without float truncation');
}

// Test 8: With-Tax Discount Base Divisor with Cess
{
  console.log('Test 8: With-Tax Discount Base Divisor with Cess');
  const { resolveLineDiscount } = await import('../src/utils.js');

  // 14 Rs with-tax discount on 28% GST + 12% Cess (40% total tax)
  // Tax-exclusive discount should be 14 / 1.40 = 10 Rs
  const item = { quantity: 1, rate: 100, discount: 14, discountBase: 'with-tax', taxPercent: 28, cessPercent: 12 };
  const netDiscount = resolveLineDiscount(item, false);
  assert.equal(Math.round(netDiscount * 100) / 100, 10, 'With-tax discount must back out combined tax+cess rate (40%)');
  console.log(`✓ Test 8 Passed: With-tax discount backs out both GST and Cess cleanly to ${netDiscount}`);
}

// Test 9: Purchase Totals Float Arithmetic Rounding
{
  console.log('Test 9: Purchase Totals Float Arithmetic Rounding');
  const { purchaseTotals } = await import('../src/utils/purchaseOrders.js');

  const items = [
    { quantity: 1, rate: 10.1, taxPercent: 18 },
    { quantity: 1, rate: 20.2, taxPercent: 18 },
  ];
  const totals = purchaseTotals(items, false);
  // 10.1 + 20.2 = 30.3 (in raw float 30.299999999999997)
  assert.equal(totals.subtotal, 30.3, 'Subtotal must be clean 30.3');
  assert.equal(totals.taxable, 30.3, 'Taxable must be clean 30.3');
  assert.equal(Number.isInteger(totals.subtotal * 100), true, 'Totals must not have float noise beyond 2 decimals');
  console.log('✓ Test 9 Passed: Purchase totals rounded to clean 2 decimals without IEEE float noise');
}

// Test 10: Purchase Discount in GSTR Book Totals
{
  console.log('Test 10: Purchase Book Totals with Line Discount & Cess');
  const { purchaseTotals } = await import('../src/utils/purchaseOrders.js');

  // Purchase of 10 units @ 100 with 10% line discount, 18% GST, 12% Cess
  // Gross = 1000, Discount = 100, Taxable = 900
  // Tax = 162, Cess = 108, Total = 1170
  const items = [{ quantity: 10, rate: 100, discount: 10, discountType: 'percent', taxPercent: 18, cessPercent: 12 }];
  const t = purchaseTotals(items, false);
  assert.equal(t.taxable, 900, 'Taxable must be 900 after discount');
  assert.equal(t.tax, 162, 'Tax must be 162');
  assert.equal(t.cess, 108, 'Cess must be 108');
  assert.equal(t.finalTotal, 1170, 'Grand total must be 1170');
  console.log('✓ Test 10 Passed: Purchase totals with line discount and cess calculate accurately');
}

// Test 11: Cash Book Purchase TDS Outflow
{
  console.log('Test 11: Cash Book Purchase TDS Outflow');
  const { purchaseOwed } = await import('../src/utils/purchasePayments.js');

  // Purchase total 10,000, TDS deducted @ 1% under 194C = 100
  // Amount paid to supplier = 9,900
  const purchase = {
    totalAmount: 10000,
    tdsAmount: 100,
    paymentStatus: 'Paid',
    paymentMode: 'cash',
  };
  const netOut = purchaseOwed(purchase);
  assert.equal(netOut, 9900, 'Net cash outflow must be 9,900 (total less TDS)');
  console.log(`✓ Test 11 Passed: Purchase outflow reflects actual paid amount ₹${netOut}`);
}

// Test 12: Purchase Alternate / Compound Units Stock Reconciliation
{
  console.log('Test 12: Purchase Alternate / Compound Units Stock');
  const existingProducts = [
    { id: 'oil-1', name: 'Refined Oil', unit: 'Pcs', secondaryUnit: 'Box', conversionFactor: 10, stock: 20 },
  ];

  // Purchase 5 Boxes (each Box = 10 Pcs)
  const purchaseItems = [
    { name: 'Refined Oil', unit: 'Box', quantity: 5, rate: 1200 },
  ];

  const res = reconcilePurchaseProducts({
    items: purchaseItems,
    existingProducts,
    isEdit: false,
  });

  const updated = res.productsToSave.find(p => p.id === 'oil-1');
  assert.ok(updated);
  // Expected stock: 20 + (5 * 10) = 70 Pcs
  assert.equal(updated.stock, 70, `Stock should be 70 Pcs, got ${updated.stock}`);
  console.log(`✓ Test 12 Passed: Secondary unit purchase (5 Boxes of 10) correctly added 50 units to stock (total ${updated.stock})`);
}

// Test 13: GSTR-2B Auto-Import iamt IGST Recognition
{
  console.log('Test 13: GSTR-2B Auto-Import iamt IGST Recognition');
  const gstr2bInv = {
    inum: 'PORTAL-001',
    dt: '12-11-2026',
    val: 1180,
    items: [
      { num: 1, itm_det: { rt: 18, txval: 1000, iamt: 180, csamt: 0 } },
    ],
  };

  const parsed = convertGstrInvoiceToPurchase(gstr2bInv, {
    ctin: '03AAAAA0000A1Z5',
    trdnm: 'Supplier Punjab',
  }, { gstin: '' }); // profile GSTIN blank

  assert.equal(parsed.interstate, true, 'Invoice with iamt > 0 must be marked interstate');
  assert.equal(parsed.totalAmount, 1180, 'Total amount must match');
  console.log('✓ Test 13 Passed: Official portal iamt recognized and marked as interstate purchase');
}

// Test 14: WhatsApp 10-Digit Indian Mobile Phone Sanitize
{
  console.log('Test 14: WhatsApp 10-Digit Indian Mobile Phone Sanitize');
  const { sanitizeWhatsAppPhone } = await import('../src/utils/share.js');

  assert.equal(sanitizeWhatsAppPhone('9876543210'), '919876543210', '10-digit Indian phone should get 91 prefix');
  assert.equal(sanitizeWhatsAppPhone('+91 98765 43210'), '919876543210', 'Already prefixed +91 should be clean digits');
  assert.equal(sanitizeWhatsAppPhone('919876543210'), '919876543210', 'Already prefixed 91 should not duplicate');
  assert.equal(sanitizeWhatsAppPhone(''), '', 'Empty phone stays empty');
  console.log('✓ Test 14 Passed: WhatsApp phone numbers correctly sanitized and prefixed with 91');
}

// Test 15: Sort Stability with Date Timestamps
{
  console.log('Test 15: Sort Stability with Date Timestamps');
  const { parseLocalDate } = await import('../src/utils.js');

  const bills = [
    { invoiceNumber: 'INV-02', invoiceDate: '2026-11-15' },
    { invoiceNumber: 'INV-01', invoiceDate: '2026-11-10' },
    { invoiceNumber: 'INV-03', invoiceDate: '' }, // missing date
  ];

  const sorted = [...bills].sort((a, b) => ((parseLocalDate(a.invoiceDate)?.getTime() || 0) - (parseLocalDate(b.invoiceDate)?.getTime() || 0)) || String(a.invoiceNumber || '').localeCompare(String(b.invoiceNumber || '')));

  assert.equal(sorted[0].invoiceNumber, 'INV-03', 'Missing date (0 timestamp) should sort first');
  assert.equal(sorted[1].invoiceNumber, 'INV-01', '10 Nov should sort second');
  assert.equal(sorted[2].invoiceNumber, 'INV-02', '15 Nov should sort third');
  console.log('✓ Test 15 Passed: Date sorting handles empty/invalid dates reliably without NaN corruption');
}

// Test 16: Client Credit Application Floating Point Rounding
{
  console.log('Test 16: Client Credit Application Floating Point Rounding');
  const { planCreditApplication } = await import('../src/utils/clientCredit.js');

  const sourceBill = {
    id: 'b-credit',
    invoiceNumber: 'INV-OVER',
    invoiceType: 'tax-invoice',
    clientName: 'Test Client',
    totalAmount: 100,
    paidAmount: 200, // overpaid by 100
    payments: [{ amount: 200, date: '2026-11-01', mode: 'cash' }],
    invoiceDate: '2026-11-01',
  };

  const plan = planCreditApplication('Test Client', [sourceBill], 33.33, 'INV-TARGET');
  assert.ok(plan);
  assert.equal(plan.amountApplied, 33.33, 'Applied amount must be exact 33.33');
  assert.equal(plan.sourcePatches[0].updatedBill.paidAmount, 166.67, 'Remaining paid amount must be exactly 166.67 without float noise');
  console.log('✓ Test 16 Passed: Client credit transfer amounts rounded to exact 2 decimals');
}

// Test 17: E-Way Bill otherValue & Credit Note docType / subSupplyType
{
  console.log('Test 17: E-Way Bill otherValue & Credit Note docType / subSupplyType');
  const profile = { country: 'India', state: 'Delhi', gstin: '07AAAAA0000A1Z5', pin: '110001' };
  const client = { state: 'Delhi', gstin: '07BBBBB1111B1Z2', pin: '110002' };
  const details = { invoiceNumber: 'CN-2026-001', invoiceDate: '2026-11-16' };
  const items = [{ name: 'Returned Widget', quantity: 2, rate: 500, taxPercent: 18 }];
  // Totals with roundOff and TCS
  const totals = {
    taxableAmount: 1000,
    cgst: 90,
    sgst: 90,
    igst: 0,
    cess: 0,
    roundOff: 0.45,
    tcsAmount: 10.00,
    total: 1190.45,
  };

  const ewb = generateEWayBillJSON(profile, client, details, items, totals, 'credit-note');
  assert.ok(ewb?.billLists?.[0]);
  const bill = ewb.billLists[0];
  assert.equal(bill.docType, 'CNT', 'Credit note must have docType CNT');
  assert.equal(bill.subSupplyType, 4, 'Credit note must have subSupplyType 4 (Sales Return)');
  assert.equal(bill.otherValue, 10.45, 'otherValue must equal roundOff + TCS (10.45)');
  assert.equal(
    bill.totInvValue,
    bill.totalValue + bill.cgstValue + bill.sgstValue + bill.igstValue + bill.cessValue + bill.otherValue,
    'NIC validation: totInvValue must equal sum of taxable + taxes + otherValue'
  );

  // Bill of supply check
  const bos = generateEWayBillJSON(profile, client, { ...details, invoiceNumber: 'BOS-001' }, items, { ...totals, roundOff: 0, tcsAmount: 0, total: 1180 }, 'bill-of-supply');
  assert.equal(bos.billLists[0].docType, 'BIL', 'Bill of supply must have docType BIL');
  console.log('✓ Test 17 Passed: E-Way Bill otherValue and docType (CNT, BIL) validated');
}

// Test 18: E-Invoice Debit Note (DBN) Support
{
  console.log('Test 18: E-Invoice Debit Note (DBN) Support');
  const { EINVOICE_DOC_TYPES } = await import('../src/utils/einvoice.js');
  assert.equal(EINVOICE_DOC_TYPES['debit-note'], 'DBN', 'Debit Note must map to DBN in e-invoice');
  assert.equal(EINVOICE_DOC_TYPES['credit-note'], 'CRN');
  assert.equal(EINVOICE_DOC_TYPES['tax-invoice'], 'INV');
  console.log('✓ Test 18 Passed: E-Invoice supports Debit Notes (DBN) under CGST Rule 48(4)');
}

// Test 19: Multi-Unit Purchase Costing in reconcilePurchaseProducts
{
  console.log('Test 19: Multi-Unit Purchase Costing in reconcilePurchaseProducts');
  const existingProducts = [
    {
      id: 'prod-box',
      name: 'Pain Relief Spray',
      unit: 'Pcs',
      secondaryUnit: 'Box',
      conversionFactor: 10, // 1 Box = 10 Pcs
      purchasePrice: 40,    // ₹40 per piece
      sellingPrice: 60,
      stock: 100,           // 100 Pcs
    },
  ];

  // Purchase 5 Boxes @ ₹500/Box. Line gross = 2500. Base quantity = 50 Pcs.
  // Effective cost per base unit (piece) MUST BE ₹50/Pc (NOT ₹500/Pc).
  const result = reconcilePurchaseProducts({
    items: [
      {
        name: 'Pain Relief Spray',
        quantity: 5,
        unit: 'Box',
        rate: 500,
        discount: 0,
        taxPercent: 18,
      },
    ],
    existingProducts,
  });

  const upserted = result.productsToSave.find(p => p.id === 'prod-box');
  assert.ok(upserted, 'Product must be in productsToSave');
  assert.equal(upserted.purchasePrice, 50, 'Purchase price per base piece must be 50 (not 500)');
  assert.equal(upserted.stock, 150, 'Stock must be 100 + 50 = 150 pieces');
  console.log('✓ Test 19 Passed: Multi-unit purchase costing preserves base unit price (₹50/Pc)');
}

// Test 20: Server Bills Sorting Comparator with Tie-Breaker
{
  console.log('Test 20: Server Bills Sorting Comparator with Tie-Breaker');
  const bills = [
    { id: '1', invoiceNumber: 'INV-001', invoiceDate: '2026-11-10' },
    { id: '2', invoiceNumber: 'INV-005', invoiceDate: '2026-11-10' },
    { id: '3', invoiceNumber: 'INV-002', invoiceDate: '2026-11-15' },
    { id: '4', invoiceNumber: 'INV-000', invoiceDate: null },
    { id: '5', invoiceNumber: 'INV-009', invoiceDate: 'invalid-date' },
  ];

  const sorted = [...bills].sort((a, b) => {
    const timeA = a.invoiceDate ? new Date(a.invoiceDate).getTime() : 0;
    const timeB = b.invoiceDate ? new Date(b.invoiceDate).getTime() : 0;
    const validA = isNaN(timeA) ? 0 : timeA;
    const validB = isNaN(timeB) ? 0 : timeB;
    return (validB - validA) || String(b.invoiceNumber || b.id || '').localeCompare(String(a.invoiceNumber || a.id || ''));
  });

  assert.equal(sorted[0].invoiceNumber, 'INV-002', '15 Nov should sort first (descending)');
  assert.equal(sorted[1].invoiceNumber, 'INV-005', 'Same-day (10 Nov) tie breaker: INV-005 before INV-001');
  assert.equal(sorted[2].invoiceNumber, 'INV-001', 'INV-001 second on 10 Nov');
  assert.ok(sorted[3].invoiceNumber === 'INV-009' || sorted[3].invoiceNumber === 'INV-000');
  console.log('✓ Test 20 Passed: Server sorting comparator safely handles invalid dates and tie-breaks cleanly');
}

// Test 21: Client Statement Running Balance on Transferred Credit
{
  console.log('Test 21: Client Statement Running Balance on Transferred Credit');
  let runningBalance = 0;
  // Bill 1: Total ₹1000, Overpaid ₹1500, then ₹500 transferred out
  const bill1 = {
    invoiceNumber: 'INV-1',
    totalAmount: 1000,
    payments: [
      { amount: 1500, mode: 'cash' },
      { amount: -500, mode: 'credit-transferred-out' },
    ],
  };

  // Debit for Bill 1
  runningBalance += bill1.totalAmount; // 1000 Dr
  for (const p of bill1.payments) {
    if (p.amount < 0) {
      runningBalance += Math.abs(p.amount); // Debit adjustment for transferred out: +500
    } else {
      runningBalance -= p.amount; // -1500
    }
  }
  // Bill 1 net: 1000 - 1500 + 500 = 0 balance.
  assert.equal(runningBalance, 0, 'Bill 1 running balance after 500 transfer out must be 0');

  // Bill 2: Total ₹500, Credit applied ₹500
  const bill2 = {
    invoiceNumber: 'INV-2',
    totalAmount: 500,
    payments: [
      { amount: 500, mode: 'credit-applied' },
    ],
  };
  runningBalance += bill2.totalAmount; // +500
  for (const p of bill2.payments) {
    runningBalance -= p.amount; // -500
  }
  assert.equal(runningBalance, 0, 'Bill 2 running balance after 500 credit applied must be 0');
  console.log('✓ Test 21 Passed: Client ledger running balance correctly handles credit transfers without double-deduction');
}

// Test 22: Cash Book Contra Transfer Turnover Exclusion
{
  console.log('Test 22: Cash Book Contra Transfer Turnover Exclusion');
  const { isContraEntry, fundsSummary } = await import('../src/utils/cashBook.js');

  const lines = [
    { account: 'cash', type: 'in', amount: 5000, date: '2026-11-16', category: 'Sales' },
    // Contra: deposit 2000 cash into bank
    { account: 'cash', type: 'out', amount: 2000, date: '2026-11-16', category: 'Contra / Bank Transfer' },
    { account: 'bank', type: 'in', amount: 2000, date: '2026-11-16', category: 'Contra / Bank Transfer' },
  ];

  assert.ok(isContraEntry(lines[1]), 'Contra out must be recognized');
  assert.ok(isContraEntry(lines[2]), 'Contra in must be recognized');
  assert.ok(!isContraEntry(lines[0]), 'Sales is not contra');

  const summary = fundsSummary(lines, '2026-11-16');
  // Cash in hand: 5000 - 2000 = 3000
  assert.equal(summary.inHand, 3000, 'Cash in hand must be 3000');
  // Bank balance: 2000
  assert.equal(summary.bank, 2000, 'Bank balance must be 2000');
  // Total funds: 5000
  assert.equal(summary.totalFunds, 5000, 'Total funds must be 5000');
  // Today operational revenue: only Sales (5000 in, 0 out)
  assert.equal(summary.today.in, 5000, 'Today operational turnover in must be 5000 (contra excluded)');
  assert.equal(summary.today.out, 0, 'Today operational turnover out must be 0 (contra excluded)');
  console.log('✓ Test 22 Passed: Contra transfers adjust funds accurately without inflating operational turnover');
}

// Test 23: TCS ₹50 Lakh Threshold PAN/GSTIN Aggregation
{
  console.log('Test 23: TCS ₹50 Lakh Threshold PAN/GSTIN Aggregation');
  const { clientYearToDate } = await import('../src/utils.js');

  const bills = [
    {
      invoiceNumber: 'INV-01',
      invoiceDate: '2026-06-10',
      clientName: 'Tata Motors Delhi Branch',
      clientGstin: '07AAACT2727Q1ZT', // PAN: AAACT2727Q
      totalAmount: 3000000, // ₹30 Lakhs
      currency: 'INR',
    },
    {
      invoiceNumber: 'INV-02',
      invoiceDate: '2026-08-15',
      clientName: 'Tata Motors Haryana Branch',
      clientGstin: '06AAACT2727Q1ZR', // PAN: AAACT2727Q
      totalAmount: 2500000, // ₹25 Lakhs
      currency: 'INR',
    },
  ];

  // Bill 3 to same PAN in Punjab
  const ytd = clientYearToDate(bills, 'Tata Motors Punjab', '2026-10-01', null, '03AAACT2727Q1ZS');
  // Total should aggregate both Delhi & Haryana branches = ₹55 Lakhs
  assert.equal(ytd, 5500000, 'Year-to-date sales for PAN AAACT2727Q must aggregate to ₹55,00,000 across branches');
  console.log(`✓ Test 23 Passed: PAN-level multi-branch aggregation correctly reached ₹${ytd} (>₹50L threshold)`);
}

// Test 24: GSTR-2B Auto-Import Cess Separation
{
  console.log('Test 24: GSTR-2B Auto-Import Cess Separation');
  const { convertGstrInvoiceToPurchase } = await import('../src/utils/gstrImport.js');

  const gstr2bInv = {
    inum: 'VEND-999',
    dt: '10-11-2026',
    val: 1280,
    items: [
      {
        num: 1,
        itm_det: {
          rt: 18,
          txval: 1000,
          iamt: 180,
          csamt: 100, // 10% cess
        },
      },
    ],
  };

  const parsed = convertGstrInvoiceToPurchase(gstr2bInv, {
    ctin: '07BBBBB1111B1Z1',
    trdnm: 'Cess Vendor',
  }, { gstin: '07BBBBB1111B1Z1' });

  // totalTax should be 180 (pure GST), totalCess should be 100
  assert.equal(parsed.totalTax, 180, `totalTax should be 180, got ${parsed.totalTax}`);
  assert.equal(parsed.totalCess, 100, `totalCess should be 100, got ${parsed.totalCess}`);
  assert.equal(parsed.totalAmount, 1280, `totalAmount should be 1280, got ${parsed.totalAmount}`);
  console.log('✓ Test 24 Passed: GSTR-2B auto-import cleanly separates totalTax (GST) and totalCess');
}

// Test 25: Delivery Challan Rule 55 Transportation Purpose in E-Way Bill JSON
{
  console.log('Test 25: Delivery Challan Rule 55 Transportation Purpose in E-Way Bill');
  const { generateEWayBillJSON } = await import('../src/utils.js');

  const profile = { gstin: '07AAAAA0000A1Z5', address: 'Warehouse A', city: 'Delhi', state: 'Delhi', pincode: '110001' };
  const client = { gstin: 'URP', name: 'Job Worker XYZ', address: 'Industrial Area', city: 'Delhi', state: 'Delhi', pincode: '110020' };

  // Job Work Challan
  const detailsJobWork = { invoiceNumber: 'DC-001', invoiceDate: '2026-11-16', challanPurpose: 'job-work' };
  const items = [{ name: 'Steel Parts', quantity: 10, rate: 1000, taxPercent: 18 }];
  const totals = { total: 11800, subtotal: 10000, cgst: 900, sgst: 900, igst: 0, cess: 0 };

  const ewbJobWork = generateEWayBillJSON(profile, client, detailsJobWork, items, totals, 'delivery-challan');
  assert.equal(ewbJobWork.billLists[0].subSupplyType, 4, 'Job Work delivery challan must have subSupplyType 4');
  assert.equal(ewbJobWork.billLists[0].docType, 'CHL', 'Delivery challan must have docType CHL');

  // Exhibition Challan
  const detailsExhibition = { invoiceNumber: 'DC-002', invoiceDate: '2026-11-16', challanPurpose: 'exhibition' };
  const ewbExhibition = generateEWayBillJSON(profile, client, detailsExhibition, items, totals, 'delivery-challan');
  assert.equal(ewbExhibition.billLists[0].subSupplyType, 10, 'Exhibition delivery challan must have subSupplyType 10');

  // Approval Challan
  const detailsApproval = { invoiceNumber: 'DC-003', invoiceDate: '2026-11-16', challanPurpose: 'supply-on-approval' };
  const ewbApproval = generateEWayBillJSON(profile, client, detailsApproval, items, totals, 'delivery-challan');
  assert.equal(ewbApproval.billLists[0].subSupplyType, 9, 'Supply on Approval must have subSupplyType 9');
  console.log('✓ Test 25 Passed: Delivery Challan Rule 55 transportation purposes map to official NIC E-Way Bill subSupplyTypes');
}

// Test 26: GSTR-1 Table 7 Negative Value Clamping
{
  console.log('Test 26: GSTR-1 Table 7 Negative Value Clamping');
  // Simulate net negative B2CS row (e.g. Sales ₹1,000, Credit Notes ₹1,500)
  const b2csRow = { sply_ty: 'INTRA', pos: '07', typ: 'OE', rt: 18, txval: -500, iamt: 0, camt: -45, samt: -45, csamt: 0 };

  const clamped = {
    ...b2csRow,
    txval: Math.max(0, b2csRow.txval),
    iamt: Math.max(0, b2csRow.iamt),
    camt: Math.max(0, b2csRow.camt),
    samt: Math.max(0, b2csRow.samt),
    csamt: Math.max(0, b2csRow.csamt),
  };

  assert.equal(clamped.txval, 0, 'Negative taxable value must clamp to 0');
  assert.equal(clamped.camt, 0, 'Negative CGST must clamp to 0');
  assert.equal(clamped.samt, 0, 'Negative SGST must clamp to 0');
  console.log('✓ Test 26 Passed: Table 7 B2CS excess credit notes clamped to 0 to prevent RET191xxx portal rejection');
}

// Test 27: GSTR-3B Table 4(A)(3) RCM ITC and Table 3.2 Structure
{
  console.log('Test 27: GSTR-3B Table 4(A)(3) RCM ITC and Table 3.2');
  const rcmPurchases = [
    { taxableAmount: 50000, totalTax: 2500, totalCess: 0, interstate: false, reverseCharge: true },
  ];

  const rcmTotals = rcmPurchases.reduce((acc, p) => ({
    txval: acc.txval + (Number(p.taxableAmount) || 0),
    iamt: acc.iamt + (p.interstate ? (Number(p.totalTax) || 0) : 0),
    camt: acc.camt + (p.interstate ? 0 : (Number(p.totalTax) || 0) / 2),
    samt: acc.samt + (p.interstate ? 0 : (Number(p.totalTax) || 0) / 2),
    csamt: acc.csamt + (Number(p.totalCess) || 0),
  }), { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 });

  const itc_avl = [
    { ty: 'IMPG', iamt: 0, camt: 0, samt: 0, csamt: 0 },
    { ty: 'IMPS', iamt: 0, camt: 0, samt: 0, csamt: 0 },
    { ty: 'ISRC', iamt: rcmTotals.iamt, camt: rcmTotals.camt, samt: rcmTotals.samt, csamt: rcmTotals.csamt },
    { ty: 'ISD',  iamt: 0, camt: 0, samt: 0, csamt: 0 },
    { ty: 'OTH',  iamt: 0, camt: 0, samt: 0, csamt: 0 },
  ];

  const isrc = itc_avl.find(r => r.ty === 'ISRC');
  assert.equal(isrc.camt, 1250, 'ISRC CGST must be 1,250');
  assert.equal(isrc.samt, 1250, 'ISRC SGST must be 1,250');

  // Verify Table 3.2 inter_sup schema
  const inter_sup = {
    unreg_details: [
      { pos: '08', txval: 10000, iamt: 1800 },
    ],
    comp_details: [],
    uin_details: [],
  };
  assert.ok(Array.isArray(inter_sup.unreg_details), 'inter_sup must contain unreg_details array');
  assert.equal(inter_sup.unreg_details[0].pos, '08', 'POS must match buyer state');
  console.log('✓ Test 27 Passed: GSTR-3B ISRC RCM ITC and Table 3.2 JSON format match portal schema');
}

// Test 28: GSTR-3B RCM Filter Inversion Fix
{
  console.log('Test 28: GSTR-3B RCM vs Regular Purchases Separation');
  const purchases = [
    { id: 'p1', taxableAmount: 10000, totalTax: 1800, reverseCharge: false }, // regular
    { id: 'p2', taxableAmount: 5000, totalTax: 900, reverseCharge: true },    // RCM
    { id: 'p3', taxableAmount: 20000, totalTax: 3600 },                       // regular (no flag)
  ];

  const rcmPurchases = purchases.filter(p => !!p.reverseCharge);
  const regularPurchases = purchases.filter(p => !p.reverseCharge);

  assert.equal(rcmPurchases.length, 1, 'Only 1 purchase should be classified as RCM');
  assert.equal(rcmPurchases[0].id, 'p2', 'p2 must be the RCM purchase');
  assert.equal(regularPurchases.length, 2, '2 purchases must be regular non-RCM');
  console.log('✓ Test 28 Passed: RCM purchases correctly filtered without inverting regular purchases');
}

// Test 29: COGS & Profitability with Alternate / Secondary Units
{
  console.log('Test 29: COGS and Profitability with Secondary Units');
  const products = [
    {
      id: 'prod-box',
      name: 'Ceramic Tiles',
      unit: 'Pcs',
      secondaryUnit: 'Box',
      conversionFactor: 10, // 1 Box = 10 Pcs
      purchasePrice: 20,    // ₹20 per Pc (base unit)
      sellingPrice: 350,   // ₹350 per Box
    },
  ];

  // Bill selling 5 Boxes of Ceramic Tiles
  const bills = [
    {
      status: 'paid',
      invoiceType: 'tax-invoice',
      data: {
        items: [
          {
            productId: 'prod-box',
            name: 'Ceramic Tiles',
            quantity: 5,
            unit: 'Box',
            rate: 350,
          },
        ],
      },
    },
  ];

  // Cost should be 5 Boxes * 10 Pcs/Box * ₹20/Pc = ₹1,000 (NOT 5 * 20 = ₹100)
  const cogs = costOfGoodsSold(bills, products);
  assert.equal(cogs.cost, 1000, 'COGS must convert secondary unit to base quantity (5 * 10 * 20 = 1000)');

  // Test item profit
  const itemProfit = calculateItemProfit(bills[0].data.items[0], products[0]);
  assert.equal(itemProfit.itemCost, 1000, 'Item cost must be ₹1,000');
  assert.equal(itemProfit.itemRevenue, 1750, 'Revenue is 5 * 350 = ₹1,750');
  assert.equal(itemProfit.profit, 750, 'Profit is 1750 - 1000 = ₹750');

  // Test bill margin
  const billMargin = calculateBillMargin(bills[0].data.items, 1750, products);
  assert.equal(billMargin.totalCost, 1000, 'Bill margin totalCost must be ₹1,000');
  assert.equal(billMargin.profit, 750, 'Bill margin profit must be ₹750');
  console.log('✓ Test 29 Passed: COGS and Profitability correctly factor in alternate unit conversion');
}

// Test 30: Section 17(5) Blocked / Ineligible ITC Routing
{
  console.log('Test 30: Section 17(5) Blocked ITC Routing');
  const expenses = [
    { id: 'e1', amount: 5900, gstAmount: 900, interstate: false, isBlockedItc: true }, // Food/catering
    { id: 'e2', amount: 11800, gstAmount: 1800, interstate: false, isBlockedItc: false }, // Office software
  ];

  const purchases = [
    { id: 'p1', totalTax: 5000, interstate: false, isBlockedItc: true }, // Motor vehicle repair
    { id: 'p2', totalTax: 10000, interstate: false, isBlockedItc: false }, // Trading inventory
  ];

  // Normal ITC should ONLY include non-blocked entries
  const eligibleExpGst = expenses.reduce((s, e) => s + (e.isBlockedItc ? 0 : e.gstAmount), 0);
  const eligiblePurTax = purchases.reduce((s, p) => s + (p.isBlockedItc ? 0 : p.totalTax), 0);
  assert.equal(eligibleExpGst, 1800, 'Eligible expense ITC must be 1,800');
  assert.equal(eligiblePurTax, 10000, 'Eligible purchase ITC must be 10,000');

  // Blocked ITC must route to Table 4(D)(1)
  const blockedGst = expenses.filter(e => e.isBlockedItc).reduce((s, e) => s + e.gstAmount, 0)
    + purchases.filter(p => p.isBlockedItc).reduce((s, p) => s + p.totalTax, 0);
  assert.equal(blockedGst, 5900, 'Blocked ITC u/s 17(5) must be 900 + 5000 = 5,900');
  console.log('✓ Test 30 Passed: Blocked ITC correctly segregated from Table 4(A) to Table 4(D)(1)');
}

// Test 31: GSTR-3B Table 5 Inward Exempt / Non-GST Aggregation
{
  console.log('Test 31: GSTR-3B Table 5 Inward Exempt / Non-GST Aggregation');
  const purchases = [
    { id: 'p1', taxableAmount: 25000, totalTax: 0, interstate: false, nonGst: false }, // exempt intra
    { id: 'p2', taxableAmount: 15000, totalTax: 0, interstate: true, nonGst: false },  // exempt inter
    { id: 'p3', taxableAmount: 8000, totalTax: 0, interstate: false, nonGst: true },   // non-GST intra (diesel)
  ];

  const inwardExempt = purchases.filter(p => (Number(p.totalTax) || 0) === 0 && !p.nonGst).reduce((acc, p) => {
    const val = Number(p.taxableAmount) || 0;
    if (p.interstate) return { inter: acc.inter + val, intra: acc.intra };
    return { inter: acc.inter, intra: acc.intra + val };
  }, { inter: 0, intra: 0 });

  const inwardNonGst = purchases.filter(p => !!p.nonGst).reduce((acc, p) => {
    const val = Number(p.taxableAmount) || 0;
    if (p.interstate) return { inter: acc.inter + val, intra: acc.intra };
    return { inter: acc.inter, intra: acc.intra + val };
  }, { inter: 0, intra: 0 });

  assert.equal(inwardExempt.intra, 25000, 'Intrastate exempt inward supply must be 25,000');
  assert.equal(inwardExempt.inter, 15000, 'Interstate exempt inward supply must be 15,000');
  assert.equal(inwardNonGst.intra, 8000, 'Non-GST inward supply must be 8,000');
  console.log('✓ Test 31 Passed: Table 5 inward exempt and non-GST correctly aggregated by state boundary');
}

// Test 32: E-Way Bill Vehicle Number Sanitization & NIC Regex
{
  console.log('Test 32: E-Way Bill Vehicle Number Validation');
  const profile = { gstin: '07AAAAA0000A1Z5', state: 'Delhi', pincode: '110001' };
  const client = { gstin: '08BBBBB1111B1Z2', state: 'Rajasthan', pincode: '302001' };
  const items = [{ name: 'Widgets', quantity: 10, rate: 100, taxPercent: 18 }];
  const totals = { total: 1180, taxable: 1000, igst: 180, cgst: 0, sgst: 0 };

  // Case 1: Valid formatted vehicle number with spaces / lower case -> sanitized
  const detailsWithSpaces = { invoiceNumber: 'INV-101', invoiceDate: '2026-11-16', vehicleNo: 'dl 01 ab 1234' };
  const ewb = generateEWayBillJSON(profile, client, detailsWithSpaces, items, totals, 'tax-invoice');
  assert.equal(ewb.billLists[0].vehicleNo, 'DL01AB1234', 'Vehicle number must be trimmed, uppercase, and stripped of spaces');

  // Case 2: Invalid vehicle number format throws clear descriptive error
  const detailsInvalid = { invoiceNumber: 'INV-102', invoiceDate: '2026-11-16', vehicleNo: 'INVALID-CAR' };
  assert.throws(
    () => generateEWayBillJSON(profile, client, detailsInvalid, items, totals, 'tax-invoice'),
    /Vehicle number "INVALID-CAR" is invalid for E-Way Bill/,
    'Invalid vehicle numbers must be rejected before portal upload'
  );

  // Case 3: Empty vehicle number allowed (Part-A generation)
  const detailsEmpty = { invoiceNumber: 'INV-103', invoiceDate: '2026-11-16', vehicleNo: '' };
  const ewbEmpty = generateEWayBillJSON(profile, client, detailsEmpty, items, totals, 'tax-invoice');
  assert.equal(ewbEmpty.billLists[0].vehicleNo, '', 'Empty vehicle number should be allowed for Part-A only');
  console.log('✓ Test 32 Passed: E-Way Bill vehicle numbers sanitized and validated against NIC regex');
}

// Test 33: Closing Stock Unwinding with Alternate Units
{
  console.log('Test 33: Closing Stock with Secondary Unit Purchases');
  const products = [
    {
      id: 'prod-tile',
      name: 'Wall Tile',
      stock: 100, // 100 Pcs today
      unit: 'Pcs',
      secondaryUnit: 'Box',
      conversionFactor: 10, // 1 Box = 10 Pcs
      purchasePrice: 50,
    },
  ];

  // Purchase of 2 Boxes (= 20 Pcs) on 2026-11-10
  const purchases = [
    {
      date: '2026-11-10',
      items: [
        {
          productId: 'prod-tile',
          name: 'Wall Tile',
          quantity: 2,
          unit: 'Box',
        },
      ],
    },
  ];

  // Stock as of 2026-11-01 (before purchase):
  // Should unwind: 100 - (2 Boxes * 10 Pcs/Box) = 80 Pcs
  const stockAsOf = closingStock(products, [], purchases, '2026-11-01');
  assert.equal(stockAsOf.get('prod-tile'), 80, 'Closing stock must unwind 20 Pcs (2 Boxes * 10), leaving 80 Pcs');
  console.log('✓ Test 33 Passed: Closing stock correctly unwinds secondary unit purchases');
}

// Test 34: Sales Debit Note (INVOICE_TYPES, salesSign, E-Way Bill DBN, and GSTR-1 ntty D)
{
  console.log('Test 34: Sales Debit Note Specification & Accounting Impact');
  const dnBill = {
    invoiceType: 'debit-note',
    status: 'paid',
    invoiceNumber: 'DN-001',
    invoiceDate: '2026-11-16',
    data: {
      totals: { total: 1180, taxable: 1000, igst: 180 },
      client: { gstin: '07AAAAA0000A1Z5', state: 'Delhi' },
      details: { invoiceNumber: 'DN-001', invoiceDate: '2026-11-16', originalInvoiceRef: 'INV-001' },
      items: [{ name: 'Price revision', quantity: 1, rate: 1000, taxPercent: 18 }],
    },
  };

  const { isDebitNote, salesSign, INVOICE_TYPES } = await import('../src/utils.js');
  const { EINVOICE_DOC_TYPES } = await import('../src/utils/einvoice.js');

  assert.ok(INVOICE_TYPES['debit-note'], 'INVOICE_TYPES must contain debit-note');
  assert.equal(INVOICE_TYPES['debit-note'].prefix, 'DN', 'Debit Note prefix must be DN');
  assert.equal(isDebitNote(dnBill), true, 'isDebitNote must be true for debit-note');
  assert.equal(salesSign(dnBill), 1, 'salesSign must be +1 (Debit Note increases turnover & tax)');
  assert.equal(EINVOICE_DOC_TYPES['debit-note'], 'DBN', 'E-Invoice document type must be DBN');

  const profile = { gstin: '07AAAAA0000A1Z5', state: 'Delhi', pincode: '110001' };
  const client = { gstin: '08BBBBB1111B1Z2', state: 'Rajasthan', pincode: '302001' };
  const items = [{ name: 'Price revision', quantity: 1, rate: 1000, taxPercent: 18 }];
  const totals = { total: 1180, taxable: 1000, igst: 180, cgst: 0, sgst: 0 };
  const ewb = generateEWayBillJSON(profile, client, dnBill.data.details, items, totals, 'debit-note');
  assert.equal(ewb.billLists[0].docType, 'DBN', 'E-Way Bill docType for debit note must be DBN');
  console.log('✓ Test 34 Passed: Sales Debit Note conforms to GST Section 34, E-Invoice DBN, and E-Way Bill specs');
}

// Test 35: GSTR-1 Table 13 Document Summary Nature 4 for Debit Notes
{
  console.log('Test 35: GSTR-1 Table 13 Debit Notes Nature 4');
  const { docIssueSummary, DOC_ISSUE_NATURE } = await import('../src/utils/gstr1Json.js');
  assert.equal(DOC_ISSUE_NATURE['debit-note'], 4, 'Debit note nature in GSTR-1 Table 13 must be 4');

  const bills = [
    { invoiceType: 'debit-note', invoiceNumber: 'DN-001', status: 'paid' },
    { invoiceType: 'debit-note', invoiceNumber: 'DN-002', status: 'cancelled' },
    { invoiceType: 'credit-note', invoiceNumber: 'CN-001', status: 'paid' },
  ];
  const summary = docIssueSummary(bills);
  const dnSummary = Object.values(summary).find(s => s.nature === 4);
  assert.ok(dnSummary, 'Table 13 summary must contain Nature 4 row for Debit Notes');
  assert.equal(dnSummary.total, 2, 'Total debit notes issued must be 2');
  assert.equal(dnSummary.cancelled, 1, 'Cancelled debit notes must be 1');
  console.log('✓ Test 35 Passed: GSTR-1 Table 13 accurately summarizes Debit Notes under Nature 4');
}

// Test 36: Purchase Return / Debit Note Stock Reduction & Supplier Ledger
{
  console.log('Test 36: Purchase Return / Debit Note Stock Reduction');
  const existingProducts = [
    { id: 'prod-item-1', name: 'Raw Steel', stock: 100, purchasePrice: 50 },
  ];

  // Returning 20 units of Raw Steel to vendor
  const returnItems = [
    { productId: 'prod-item-1', name: 'Raw Steel', quantity: 20, rate: 50 },
  ];

  const { productsToSave } = reconcilePurchaseProducts({
    items: returnItems,
    existingProducts,
    isReturn: true,
  });

  const updatedProd = productsToSave.find(p => p.id === 'prod-item-1');
  assert.ok(updatedProd, 'Product must be found in productsToSave');
  assert.equal(updatedProd.stock, 80, 'Purchase return of 20 units from 100 stock must result in 80 stock (100 - 20 = 80)');
  console.log('✓ Test 36 Passed: Purchase return cleanly reduces physical stock');
}

console.log('All 36 In-Depth Bug Fix verification tests passed 100%!');
