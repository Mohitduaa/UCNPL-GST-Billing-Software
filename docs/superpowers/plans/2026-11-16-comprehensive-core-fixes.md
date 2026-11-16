# Comprehensive Core Fixes & System Stability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the complete set of audited core fixes across GST E-Way / E-Invoice schemas, Client Statement double-crediting, Multi-unit purchase costing, Cash Book Contra & Galla Tally, Thermal label margins, Server sorting, and Busy/Marg keyboard shortcuts.

**Architecture:** Pure function fixes in tax & utility layers (`src/utils.js`, `src/utils/einvoice.js`, `src/utils/products.js`, `src/utils/cashBook.js`), UI fixes in React views (`src/components/ClientsView.jsx`, `src/components/PurchaseBills.jsx`, `src/components/BarcodeLabelsModal.jsx`, `src/components/CashBook.jsx`, `src/App.jsx`), and API tie-breaker sorting in `server.js`.

**Tech Stack:** React 18, Node.js Express, jsPDF, Lucide icons, Vitest / Node test runner.

---

### Task 1: GST E-Way Bill `otherValue` / `docType` & E-Invoice Debit Note (`DBN`)

**Files:**
- Modify: `src/utils.js:1222-1268`
- Modify: `src/utils/einvoice.js:19-20, 105-115`
- Test: `scripts/in-depth-fixes-test.mjs`

**Interfaces:**
- `generateEWayBillJSON(profile, client, details, items, totals, invoiceType, opts)`:
  - Adds `otherValue`: calculated as `r2((totals.tcsAmount || 0) + (totals.roundOff || 0))`.
  - Determines `docType`: `'CNT'` for `credit-note`, `'BIL'` for `bill-of-supply` / `composition`, `'CHL'` for `delivery-challan`, else `'INV'`.
  - Determines `subSupplyType`: `4` (Sales Return) if `credit-note`, `3` (Job Work) if delivery-challan, else `1`.
- `EINVOICE_DOC_TYPES`:
  - Adds `'debit-note': 'DBN'`.

- [ ] **Step 1: Write test cases in `scripts/in-depth-fixes-test.mjs`**
  - Verify `generateEWayBillJSON` with TCS and roundOff generates `otherValue` and passes `totInvValue = totalValue + cgst + sgst + igst + cess + otherValue`.
  - Verify Credit Note E-Way Bill output has `docType: 'CNT'` and `subSupplyType: 4`.
  - Verify `buildEInvoice` on `debit-note` maps to `DBN`.
- [ ] **Step 2: Update `src/utils.js`**
  - Compute `otherValue` and correctly set `docType` and `subSupplyType`.
- [ ] **Step 3: Update `src/utils/einvoice.js`**
  - Add `debit-note` mapping.
- [ ] **Step 4: Run test suite**
  - `node scripts/in-depth-fixes-test.mjs`
- [ ] **Step 5: Commit changes**
  - `git commit -m "fix(gst): add eway bill otherValue, docType for credit notes, and einvoice DBN"`

---

### Task 2: Client Statement PDF Double-Credit Fix & Opening Balance

**Files:**
- Modify: `src/components/ClientsView.jsx:280-300, 390-435`
- Test: `scripts/in-depth-fixes-test.mjs`

**Interfaces:**
- In `generateClientStatement(clientName)`:
  - Recognize transferred-out credit payments (`p.mode === 'credit-transferred-out'` or `pAmt < 0`) as a Debit row (or subtract from credit), ensuring Bill A's transfer-out is reflected and not skipped.
  - Connect `client.openingBalance` to initial `runningBalance` and opening balance display row instead of hardcoded `fmt(0)`.

- [ ] **Step 1: Write test case in `scripts/in-depth-fixes-test.mjs`**
  - Simulate client bill payment list with `credit-transferred-out` negative payment and verify running balance calculation.
- [ ] **Step 2: Update `src/components/ClientsView.jsx`**
  - In `generateClientStatement`, handle negative payment entries: if `pAmt < 0` (e.g., `credit-transferred-out`), add row as Debit (or reduce Credit), preventing double-credit.
  - Read `client.openingBalance` from client profile and use it as initial running balance.
- [ ] **Step 3: Run test suite**
  - `node scripts/in-depth-fixes-test.mjs`
- [ ] **Step 4: Commit changes**
  - `git commit -m "fix(clients): fix client statement double credit and support opening balance"`

---

### Task 3: Multi-Unit Purchase Cost Inflation & Unit Blanking

**Files:**
- Modify: `src/utils/products.js:285-298`
- Modify: `src/components/PurchaseBills.jsx:1481-1483, 1502-1504`
- Test: `scripts/in-depth-fixes-test.mjs`

**Interfaces:**
- In `reconcilePurchaseProducts`:
  - When purchasing alternate/secondary units (`baseQty !== qty`), compute base purchase price:
    `const effectiveUnitCost = baseQty > 0 ? (lineGross - lineDisc) / baseQty : (qty > 0 ? (lineGross - lineDisc) / qty : (Number(it.rate) || 0));`
- In `PurchaseBills.jsx`:
  - Remove `prev.kind === 'po'` restriction so selecting an existing product populates `cur.unit` for all purchase bills.

- [ ] **Step 1: Write test case in `scripts/in-depth-fixes-test.mjs`**
  - Test purchasing 5 Boxes (1 Box = 10 Pcs) @ ₹500/Box. Verify `existingProduct.purchasePrice` becomes ₹50/Pc, not ₹500/Pc.
- [ ] **Step 2: Update `src/utils/products.js`**
  - Implement base cost calculation.
- [ ] **Step 3: Update `src/components/PurchaseBills.jsx`**
  - Ensure `cur.unit` is assigned whenever an existing product or history item matches.
- [ ] **Step 4: Run test suite**
  - `node scripts/in-depth-fixes-test.mjs`
- [ ] **Step 5: Commit changes**
  - `git commit -m "fix(purchases): prevent multi-unit purchase cost inflation and fix unit blanking"`

---

### Task 4: Server Bills Sort NaN Comparator & Secondary Tie-Breaker

**Files:**
- Modify: `server.js:524-528`
- Test: `scripts/in-depth-fixes-test.mjs`

**Interfaces:**
- In `server.js` `app.get('/api/bills')`:
  - Safe timestamp comparator with fallback to 0.
  - Secondary tie-breaker by invoice number / id.

- [ ] **Step 1: Write test case in `scripts/in-depth-fixes-test.mjs`**
  - Test sorting bills with empty/invalid dates and verify deterministic order with secondary invoice number tie-breaker.
- [ ] **Step 2: Update `server.js`**
  - Replace `bills.sort((a, b) => new Date(b.invoiceDate) - new Date(a.invoiceDate))` with safe timestamp parsing + tie breaker.
- [ ] **Step 3: Run test suite**
  - `node scripts/in-depth-fixes-test.mjs`
- [ ] **Step 4: Commit changes**
  - `git commit -m "fix(server): safe date comparator with secondary tie breaker for bills"`

---

### Task 5: Cash Book Contra Entry Support

**Files:**
- Modify: `src/utils/cashBook.js:20-30, 260-320`
- Modify: `src/components/CashBook.jsx:70-130, 400-500`
- Test: `scripts/in-depth-fixes-test.mjs`

**Interfaces:**
- Add `isContra` / `category: 'Contra'` or `contraTransfer` helper:
  - When user selects "Contra / Bank-Cash Transfer": transfers funds between Cash and Bank without counting in revenue/expense turnover in `cashSummary` and `fundsSummary`.
- Add quick action button in `CashBook.jsx` for "Deposit to Bank" and "Withdraw from Bank".

- [ ] **Step 1: Write test case in `scripts/in-depth-fixes-test.mjs`**
  - Test `fundsSummary` with contra entries: verify total cash + bank remains constant and today's operational turnover is not inflated.
- [ ] **Step 2: Update `src/utils/cashBook.js`**
  - Exclude contra transfers from operational `today.in` and `today.out` turnover in `fundsSummary`.
- [ ] **Step 3: Update `src/components/CashBook.jsx`**
  - Add quick Contra transfer modal or form type.
- [ ] **Step 4: Run test suite**
  - `node scripts/in-depth-fixes-test.mjs`
- [ ] **Step 5: Commit changes**
  - `git commit -m "feat(cashbook): support contra transfers without inflating turnover"`

---

### Task 6: Galla / Daily Cash Drawer Denomination Calculator

**Files:**
- Create: `src/components/CashTallyModal.jsx`
- Modify: `src/components/CashBook.jsx`
- Test: `scripts/in-depth-fixes-test.mjs`

**Interfaces:**
- `CashTallyModal({ isOpen, onClose, systemCashInHand, onSaveNote })`:
  - Denominations: ₹500, ₹200, ₹100, ₹50, ₹20, ₹10, Coins.
  - Real-time calculation: Total Counted, System Balance, Difference (Shortage / Excess in red/green).

- [ ] **Step 1: Create `src/components/CashTallyModal.jsx`**
  - Build crisp modal with currency note counters and difference indicator.
- [ ] **Step 2: Connect to `src/components/CashBook.jsx`**
  - Add "Galla Tally" button in CashBook header.
- [ ] **Step 3: Run unit tests and lint**
  - `npm run lint`
- [ ] **Step 4: Commit changes**
  - `git commit -m "feat(cashbook): add galla physical denomination calculator modal"`

---

### Task 7: Thermal Barcode 50x25mm Label Spillage Fix

**Files:**
- Modify: `src/components/BarcodeLabelsModal.jsx:346-370`

**Interfaces:**
- When `selectedLayout === 'thermal-50x25'`:
  - Set `@page { margin: 0; }`
  - Set `#barcode-print-container { padding: 1mm !important; }`
  - Ensure card fits exactly within 50x25mm without overflowing.

- [ ] **Step 1: Update `src/components/BarcodeLabelsModal.jsx`**
  - Adjust print styles dynamically for thermal roll vs A4 sheets.
- [ ] **Step 2: Verify build**
  - `npm run build`
- [ ] **Step 3: Commit changes**
  - `git commit -m "fix(print): fix 50x25mm thermal barcode label spillage margins"`

---

### Task 8: Marg/Busy Global Shortcuts & Navigation

**Files:**
- Modify: `src/App.jsx:776-805`
- Modify: `src/components/InvoiceGenerator.jsx:2085-2125`

**Interfaces:**
- Global hotkeys:
  - `Alt + P` -> Open Purchases
  - `Alt + S` -> Open Invoices
  - `Alt + Y` -> Open Cash Book
  - `Alt + I` -> Open Inventory
  - `Alt + C` -> Quick Add Master

- [ ] **Step 1: Update `src/App.jsx`**
  - Add Alt key bindings with preventDefault.
- [ ] **Step 2: Verify shortcuts & build**
  - `npm run build`
- [ ] **Step 3: Commit changes**
  - `git commit -m "feat(shortcuts): add marg and busy style global hotkeys"`
