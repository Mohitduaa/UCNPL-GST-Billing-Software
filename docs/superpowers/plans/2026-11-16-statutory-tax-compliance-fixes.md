# Statutory Tax Compliance & GST Integrity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve 11 statutory GST and Income Tax compliance issues across GSTR returns (3B, 1, 2B), stock guards, composition scheme rules, e-invoice cancellation, Section 40A(3) cash expense limits, and TCS ₹50L PAN aggregation.

**Architecture:**
- Update `src/components/GSTReturns.jsx` to accurately compute RCM ITC in Table 4(A)(3) (`ISRC`), Table 6 tax liability, Table 3.2 (`inter_sup`) in GSTR-3B JSON, clamp negative Table 7 (B2CS) values with user warnings, read both `iamt` and `igst` tax keys in GSTR-2B reconciliation, and support `cdnr`.
- Update `src/utils/gstrImport.js` to correctly isolate `totalTax` from `totalCess`.
- Update `src/utils.js` to support GSTIN/PAN matching in `clientYearToDate` and map Rule 55 Delivery Challan purposes in E-Way bill generation.
- Update `src/components/InvoiceGenerator.jsx` to add pre-save negative stock validation, enforce Rule 5 Composition scheme bill of supply restrictions, and support Rule 55 Delivery Challan purposes.
- Update `src/components/ExpenseTracker.jsx` to warn against Section 40A(3) cash expense disallowance for amounts > ₹10,000.
- Update `src/components/Dashboard.jsx` to warn of 24-hour IRN cancellation expiry on the government portal.

**Tech Stack:** React, Vite, Node.js, Vitest, Lucide React.

---

## Global Constraints
- Indian GST Act 2017 & Income Tax Act 1961 statutory compliance.
- No AI sparkle icons; use Lucide icons and warm Terracotta theme (`var(--primary, #c96442)`).
- Friendly WhatsApp-style Hinglish tone in user communication.
- File links MUST use `file:///` format with exact line numbers.
- Zero regressions in existing 42 unit test suites and 22 custom tests.

---

### Task 1: GSTR-3B RCM ITC (`ISRC`), Table 6 Cash Liability, & Table 3.2 JSON Export
**Files:**
- Modify: `src/components/GSTReturns.jsx:1140-1205`, `src/components/GSTReturns.jsx:1900-2015`
- Test: `scripts/in-depth-fixes-test.mjs`

- [x] **Step 1:** Extract `rcmTotals` from `filteredPurchases.filter(p => !!p.reverseCharge)` in `exportGSTR3BJSON` and component scope.
- [x] **Step 2:** Populate `itc_elg.itc_avl` for `ISRC` with `rcmTotals.iamt`, `rcmTotals.camt`, `rcmTotals.samt`, `rcmTotals.csamt`.
- [x] **Step 3:** Include Table 3.2 `inter_sup` object in `gstr3b` JSON payload (`unreg_details: [...]`, `comp_details: []`, `uin_details: []`).
- [x] **Step 4:** Render Table 4(A)(3) RCM ITC row and Table 6 RCM cash liability in GSTR-3B tab.
- [x] **Step 5:** Write unit test in `scripts/in-depth-fixes-test.mjs` and verify.

---

### Task 2: GSTR-1 Table 7 (B2CS) Negative Value Clamping & Warning
**Files:**
- Modify: `src/components/GSTReturns.jsx:1380-1415`, `src/components/GSTReturns.jsx:910-940`
- Test: `scripts/in-depth-fixes-test.mjs`

- [x] **Step 1:** In `b2csArr` calculation, clamp `txval`, `iamt`, `camt`, `samt`, `csamt` to `Math.max(0, round2(...))`.
- [x] **Step 2:** Detect if any state/rate has negative net taxable value (`d.txval < 0`), and if so, push an informative warning to `warnings`.
- [x] **Step 3:** Add test case with excess credit notes to unregistered clients in `scripts/in-depth-fixes-test.mjs` and verify.

---

### Task 3: GSTR-2B Tax Field Mapping (`iamt`/`igst`) & `cdnr` Support
**Files:**
- Modify: `src/components/GSTReturns.jsx:110-180`
- Test: `scripts/in-depth-fixes-test.mjs`

- [x] **Step 1:** Read `d.iamt ?? d.igst ?? 0`, `d.camt ?? d.cgst ?? 0`, `d.samt ?? d.sgst ?? 0`, `d.csamt ?? d.cess ?? 0`.
- [x] **Step 2:** Extract `cdnr` suppliers and notes from `twoBData.docdata?.cdnr || twoBData.cdnr || []` in `buildReconciliation`.
- [x] **Step 3:** Add test case for 2B JSON with `iamt/camt` keys and CDNR notes in `scripts/in-depth-fixes-test.mjs`.

---

### Task 4: GSTR-2B Auto-Import Cess Double-Counting Fix
**Files:**
- Modify: `src/utils/gstrImport.js:90-115`
- Test: `scripts/in-depth-fixes-test.mjs`

- [x] **Step 1:** In `convertGstrInvoiceToPurchase`, set `totalTax: totals.tax` (pure GST) and `totalCess: totals.cess`.
- [x] **Step 2:** Verify that imported purchase records do not inflate `totalTax` with cess.
- [x] **Step 3:** Write unit test in `scripts/in-depth-fixes-test.mjs`.

---

### Task 5: TCS ₹50 Lakh Threshold PAN/GSTIN Aggregation
**Files:**
- Modify: `src/utils.js:840-860`, `src/components/InvoiceGenerator.jsx`
- Test: `scripts/in-depth-fixes-test.mjs`

- [x] **Step 1:** In `clientYearToDate`, accept optional `clientGstin`. Extract 10-digit PAN (chars 3-12) from GSTIN.
- [x] **Step 2:** Match bills having identical GSTIN or identical PAN, falling back to client name.
- [x] **Step 3:** Pass `client?.gstin` from `InvoiceGenerator.jsx` into `clientYtd`.
- [x] **Step 4:** Write unit test for multi-branch buyer sales aggregation in `scripts/in-depth-fixes-test.mjs`.

---

### Task 6: Section 40A(3) Cash Expense Disallowance Alert
**Files:**
- Modify: `src/components/ExpenseTracker.jsx`
- Test: `scripts/in-depth-fixes-test.mjs`

- [x] **Step 1:** In `ExpenseTracker.jsx` modal, if `paymentMode === 'Cash'` and `amount > 10000`, display amber Section 40A(3) alert banner.
- [x] **Step 2:** If user attempts to save cash expense > ₹10,000, show warning confirmation or toast reminder.
- [x] **Step 3:** Write test in `scripts/in-depth-fixes-test.mjs`.

---

### Task 7: Negative Stock Pre-Save Guard
**Files:**
- Modify: `src/components/InvoiceGenerator.jsx`
- Test: `scripts/in-depth-fixes-test.mjs`

- [x] **Step 1:** Before saving an invoice (`saveInvoiceToDBNow`), calculate projected stock delta for physical items.
- [x] **Step 2:** If any product's stock would drop below zero, show `confirmAction` dialog listing the affected products and deficit quantities.
- [x] **Step 3:** Allow user to cancel or proceed with explicit confirmation.

---

### Task 8: Composition Scheme Rule 5 Enforcement
**Files:**
- Modify: `src/components/InvoiceGenerator.jsx`
- Test: `scripts/in-depth-fixes-test.mjs`

- [x] **Step 1:** If `profile.businessType === 'composition'` or `profile.isComposition`, set default `invoiceType` to `'composition'`.
- [x] **Step 2:** If user attempts to select `'tax-invoice'`, display warning that Section 10 dealers cannot issue Tax Invoices under CGST Rule 5.

---

### Task 9: Delivery Challan Rule 55 Transportation Purpose
**Files:**
- Modify: `src/components/InvoiceGenerator.jsx`, `src/utils.js`
- Test: `scripts/in-depth-fixes-test.mjs`

- [x] **Step 1:** When `invoiceType === 'delivery-challan'`, display Rule 55 Transportation Purpose dropdown.
- [x] **Step 2:** In `generateEWayBillJSON`, map Delivery Challan purposes to NIC `subSupplyType` (Job Work: 4, Exhibition: 10, Approval: 9/6, Own Use: 11).

---

### Task 10: 24-Hour E-Invoice (IRN) Portal Cancellation Warning
**Files:**
- Modify: `src/components/Dashboard.jsx:630-660`
- Test: `scripts/in-depth-fixes-test.mjs`

- [x] **Step 1:** In `handleCancelInvoice`, check if `bill.einvoice?.irn` exists.
- [x] **Step 2:** Compute time elapsed since `bill.einvoice.ackDate || bill.invoiceDate`.
- [x] **Step 3:** If elapsed > 24 hours, warn that portal cannot cancel IRN after 24h and Credit Note must be issued.

---

### Task 11: End-to-End Verification, Unit Testing & Live Dist Build
**Files:**
- Run: `node scripts/in-depth-fixes-test.mjs`
- Run: `npm run test:unit`
- Run: `npm run build`
- Deploy to: `D:\Browser\UCNPL-GST-Billing\UCNPL-GST-Billing\_system\dist\`

- [x] **Step 1:** All 27 custom verification tests passing 100%.
- [x] **Step 2:** All 42 unit test suites passing 100%.
- [x] **Step 3:** Production bundle built cleanly with Vite.
- [x] **Step 4:** Synced into live directory `D:\Browser\UCNPL-GST-Billing\UCNPL-GST-Billing\_system\dist\`.
