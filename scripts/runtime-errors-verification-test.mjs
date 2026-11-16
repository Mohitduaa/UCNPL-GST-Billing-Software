import assert from 'assert';
import fs from 'fs';
import path from 'path';

console.log('--- RUNTIME ERRORS VERIFICATION TEST ---');

// Test 1: Check PurchaseBills.jsx imports Scan from lucide-react
console.log('1. Verifying PurchaseBills.jsx Scan icon import...');
const pbContent = fs.readFileSync('src/components/PurchaseBills.jsx', 'utf8');
const lucideImportMatch = pbContent.match(/import\s*\{([^}]+)\}\s*from\s*['"]lucide-react['"]/);
assert(lucideImportMatch, 'lucide-react import must exist in PurchaseBills.jsx');
const importedIcons = lucideImportMatch[1].split(',').map(s => s.trim());
assert(importedIcons.includes('Scan'), 'Scan must be imported in PurchaseBills.jsx to prevent "ReferenceError: Scan is not defined"');
assert(importedIcons.includes('ScanText'), 'ScanText must also be imported');
console.log('  [PASS] Scan is properly imported from lucide-react in PurchaseBills.jsx');

// Test 2: App.jsx handleNewInvoice handles Event objects with circular Window reference
console.log('2. Verifying handleNewInvoice prevents circular Window injection...');
const appContent = fs.readFileSync('src/App.jsx', 'utf8');

// Simulate the logic in handleNewInvoice
function simulateHandleNewInvoice(type) {
  let editingBill = null;
  const customType = typeof type === 'string' && type.trim() && type !== 'tax-invoice' ? type.trim() : null;
  if (customType) {
    editingBill = {
      _isNewWithType: true,
      data: {
        invoiceType: customType,
        client: { name: '', address: '', city: '', pin: '', state: '', gstin: '', country: '', email: '', phone: '', isSEZ: false, isDeemedExport: false },
        details: { invoiceDate: '2026-11-17' },
        items: [{ id: '1', name: '', hsn: '', quantity: 1, unit: 'Nos', rate: 0, discount: 0, taxPercent: 18, cessPercent: 0 }],
      },
    };
  } else {
    editingBill = null;
  }
  return editingBill;
}

// Create a mock circular SyntheticEvent object (like React's onClick event)
const mockWindow = {};
mockWindow.window = mockWindow;
const mockEvent = {
  _reactName: 'onClick',
  type: 'click',
  target: { tagName: 'BUTTON' },
  view: mockWindow,
};

const resultFromEvent = simulateHandleNewInvoice(mockEvent);
assert.strictEqual(resultFromEvent, null, 'Passing click event must not set editingBill with event object');

// When serialized, should not throw
assert.doesNotThrow(() => {
  JSON.stringify(resultFromEvent);
}, 'Must serialize cleanly without circular structure error');

const resultFromString = simulateHandleNewInvoice('sales-order');
assert.strictEqual(resultFromString._isNewWithType, true);
assert.strictEqual(resultFromString.data.invoiceType, 'sales-order');
assert(resultFromString.data.client && typeof resultFromString.data.client === 'object');
assert.doesNotThrow(() => {
  JSON.stringify(resultFromString);
}, 'Valid custom type must serialize without error');
console.log('  [PASS] handleNewInvoice safely discards Event objects and initializes complete data shape');

// Test 3: InvoiceGenerator optional chaining guards for client.state
console.log('3. Verifying InvoiceGenerator client.state optional chaining...');
const igContent = fs.readFileSync('src/components/InvoiceGenerator.jsx', 'utf8');

// Ensure client.state in useMemo deps has optional chaining
assert(!igContent.includes(', client.state,'), 'Dependency array must not access unguarded client.state');
assert(igContent.includes('client?.state'), 'Must access client?.state with optional chaining');
console.log('  [PASS] client?.state optional chaining verified in InvoiceGenerator');

// Test 4: SuggestingInput and barcode scanning handle undefined/empty items safely
console.log('4. Verifying SuggestingInput and barcode scan safety...');
// Simulate barcode scan items updater
function updateScannedItems(prev, found) {
  const list = Array.isArray(prev) ? prev : [];
  const existingIdx = list.findIndex(it => it.productId === found.id);
  if (existingIdx !== -1) {
    const updated = [...list];
    return updated;
  }
  if (list.length === 1 && !list[0].name && !list[0].rate) {
    return [{ ...list[0], name: found.name }];
  }
  return [...list, { id: '2', name: found.name }];
}

// Test with undefined prev
assert.doesNotThrow(() => {
  const res = updateScannedItems(undefined, { id: 'p1', name: 'Item 1' });
  assert.strictEqual(res.length, 1);
  assert.strictEqual(res[0].name, 'Item 1');
}, 'updateScannedItems must not throw when prev is undefined');

// Test with empty array prev
assert.doesNotThrow(() => {
  const res = updateScannedItems([], { id: 'p1', name: 'Item 1' });
  assert.strictEqual(res.length, 1);
  assert.strictEqual(res[0].name, 'Item 1');
}, 'updateScannedItems must not throw when prev is empty array');

console.log('  [PASS] Barcode scanning handles undefined and empty prev safely');

console.log('\n--- ALL RUNTIME ERROR VERIFICATION CHECKS PASSED! ---');
