// scripts/verified-bug-audit-test.mjs
// Comprehensive test suite for all audited bugs with Frequency * Severity >= 5

import assert from 'node:assert/strict';
import { exportNote } from '../src/utils/gstr1Json.js';
import { convertGstrInvoiceToPurchase, parseGstrJsonToPurchases } from '../src/utils/gstrImport.js';
import { calculateBillWiseProfitList } from '../src/utils/profitability.js';
import { buildEInvoice } from '../src/utils/einvoice.js';

console.log('--- Running Verified Bug Audit Test Suite ---');

// Test 1: GSTR-1 Table 9B Export Note Type (Credit 'C' vs Debit 'D')
{
  const cn = exportNote({
    nt_num: 'CN-EXP-01', nt_dt: '12-05-2026', val: 5000, wopay: false,
    lines: [{ rt: 18, txval: 5000, iamt: 900, csamt: 0 }],
    ntty: 'C',
  });
  assert.equal(cn.ntty, 'C', 'Credit note should have ntty C');
  assert.equal(cn.typ, 'EXPWP');

  const dn = exportNote({
    nt_num: 'DN-EXP-01', nt_dt: '12-05-2026', val: 5000, wopay: true,
    lines: [{ rt: 0, txval: 5000, iamt: 0, csamt: 0 }],
    ntty: 'D',
  });
  assert.equal(dn.ntty, 'D', 'Debit note should have ntty D');
  assert.equal(dn.typ, 'EXPWOP');
  console.log('✓ Test 1 Passed: GSTR-1 Table 9B Export Note respects ntty C and D');
}

// Test 2: GSTR-2B Import Inward Credit/Debit Notes (CDNR)
{
  const gstr2bSample = {
    data: {
      docdata: {
        gstin: '27AABCU9603R1ZM',
        rtnprd: '052026',
        b2b: [
          {
            ctin: '27AAPFU0939F1ZV',
            trdnm: 'ALPHA SUPPLIER',
            inv: [
              { inum: 'INV-101', idt: '01-05-2026', val: 1180, itms: [{ itm_det: { rt: 18, txval: 1000, iamt: 0, camt: 90, samt: 90 } }] },
            ]
          }
        ],
        cdnr: [
          {
            ctin: '27AAPFU0939F1ZV',
            trdnm: 'ALPHA SUPPLIER',
            nt: [
              { nt_num: 'CRN-55', nt_dt: '10-05-2026', ntty: 'C', val: 236, itms: [{ itm_det: { rt: 18, txval: 200, iamt: 0, camt: 18, samt: 18 } }] }
            ]
          }
        ]
      }
    }
  };

  const parsed = parseGstrJsonToPurchases(gstr2bSample, { profile: { gstin: '27AABCU9603R1ZM' } });
  assert.equal(parsed.toImport.length, 2, 'Should import both B2B invoice and inward CDNR credit note');
  
  const b2b = parsed.toImport.find(p => p.invoiceNumber === 'INV-101');
  assert.ok(b2b, 'INV-101 present');
  assert.equal(b2b.kind, undefined, 'Regular bill has no kind return');

  const crn = parsed.toImport.find(p => p.invoiceNumber === 'CRN-55');
  assert.ok(crn, 'CRN-55 present');
  assert.equal(crn.kind, 'return', 'Inward CDNR Credit note should have kind return');
  assert.equal(crn.date, '2026-05-10', 'Date formatted as ISO');
  console.log('✓ Test 2 Passed: GSTR-2B Import parses both B2B and inward CDNR credit notes');
}

// Test 3: Bill-Wise Profitability Secondary Packaging Unit Conversion
{
  const products = [
    {
      id: 'p-box',
      name: 'Widget Box',
      purchasePrice: 100, // Rs 100 per piece (base unit)
      unit: 'Pcs',
      secondaryUnit: 'Carton',
      conversionFactor: 20, // 1 Carton = 20 Pcs
    }
  ];

  const bills = [
    {
      id: 'b-1',
      invoiceNumber: 'INV-001',
      invoiceDate: '2026-05-10',
      clientName: 'Client X',
      totalAmount: 6000, // Sold 2 Cartons for Rs 6000 (taxable)
      invoiceType: 'tax-invoice',
      data: {
        items: [
          {
            productId: 'p-box',
            name: 'Widget Box',
            quantity: 2,
            unit: 'Carton',
            secondaryUnit: 'Carton',
            conversionFactor: 20,
            rate: 3000,
          }
        ]
      }
    }
  ];

  const report = calculateBillWiseProfitList(bills, products);
  assert.equal(report.length, 1);
  // Cost should be 2 Cartons * 20 Pcs * Rs 100 = Rs 4000
  assert.equal(report[0].cost, 4000, 'Cost must convert Carton to base unit 40 Pcs * 100 = 4000');
  assert.equal(report[0].profit, 2000, 'Profit = 6000 - 4000 = 2000');
  console.log('✓ Test 3 Passed: Bill-Wise Profitability calculates secondary unit baseQuantity correctly');
}

// Test 4: E-Invoice Preceding Document Reference for Debit Notes
{
  const taxInv = {
    id: 'inv-100',
    invoiceNumber: 'INV/2026/100',
    invoiceDate: '2026-05-01',
    invoiceType: 'tax-invoice',
    ownerGstin: '27AABCU9603R1ZN',
  };

  const debitNote = {
    id: 'dn-01',
    invoiceNumber: 'DN-01',
    invoiceDate: '2026-05-10',
    invoiceType: 'debit-note',
    data: {
      profile: {
        gstin: '27AABCU9603R1ZN',
        businessName: 'Acme Traders',
        address: '123 Market Road',
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'India',
        phone: '9876543210',
        pincode: '400001',
      },
      client: {
        gstin: '27AAPFU0939F1ZV',
        name: 'Bharat Steel Corp',
        address: '456 Industrial Area',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411001',
      },
      details: {
        originalInvoiceRef: 'INV/2026/100',
        placeOfSupply: 'Maharashtra',
      },
      items: [
        {
          name: 'Steel Rod Rate Differential',
          hsn: '7214',
          quantity: 10,
          rate: 500,
          taxPercent: 18,
          cessPercent: 0,
        }
      ],
      totals: {
        subtotal: 5000,
        totalDiscount: 0,
        taxableAmount: 5000,
        cgst: 450,
        sgst: 450,
        igst: 0,
        cess: 0,
        total: 5900,
      }
    }
  };

  const { doc, errors } = buildEInvoice(debitNote, {
    bills: [taxInv],
    profile: debitNote.data.profile,
  });

  assert.equal(errors.length, 0, 'Should have no errors: ' + errors.join('; '));
  assert.ok(doc, 'E-invoice doc created');
  assert.equal(doc.DocDtls.Typ, 'DBN', 'Typ is DBN');
  assert.ok(doc.RefDtls?.PrecDocDtls, 'Debit note must include RefDtls.PrecDocDtls');
  assert.equal(doc.RefDtls.PrecDocDtls[0].InvNo, 'INV/2026/100');
  console.log('✓ Test 4 Passed: E-Invoice Preceding Document Reference included for Debit Notes');
}

console.log('\nAll verified bug audit tests PASSED successfully!');
