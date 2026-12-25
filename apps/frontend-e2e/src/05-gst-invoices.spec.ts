import { test, expect } from '@playwright/test';
import { TEST_USERS, loginAs } from './test-helpers';

test.describe('05: GST Sales Invoices & Billing', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, TEST_USERS.superAdmin);
    await page.goto('/invoices');
    await page.waitForLoadState('domcontentloaded');
  });

  test('TC-INV-01: Invoices list renders header, metric cards, search inputs, and invoice table', async ({ page }) => {
    await expect(page.locator('h1.page-title')).toContainText('Sales Invoices & Billing');

    // Metrics grid (Total Invoices, Revenue, Collected, Discount, Receivables)
    const metricCards = page.locator('.metric-card');
    expect(await metricCards.count()).toBe(5);
    await expect(page.locator('.metrics-grid')).toContainText('Total Discount');

    // Search inputs
    await expect(page.locator('#invoice-buyer-filter-input')).toBeVisible();
    await expect(page.locator('#invoice-search-input')).toBeVisible();

    // Table
    const table = page.locator('table.data-table');
    await expect(table.first()).toBeVisible();

    // Table headers
    const headers = await table.first().locator('thead').innerText();
    expect(headers).toMatch(/INVOICE NUMBER/i);
    expect(headers).toMatch(/BUYER NAME/i);
    expect(headers).toMatch(/BILL TOTAL/i);
    expect(headers).toMatch(/PAYMENT STATUS/i);
  });

  test('TC-INV-02: Search input filters invoice list', async ({ page }) => {
    await page.waitForSelector('table.data-table tbody tr');
    const searchInput = page.locator('#invoice-search-input');
    await expect(searchInput).toBeVisible();

    // Get the first invoice row's number
    const firstRowText = await page.locator('table.data-table tbody tr').first().innerText();
    const match = firstRowText.match(/INV-\d{4}-\d{4,}/i);
    const searchTerm = match ? match[0] : 'INV-';

    // Type search term
    await searchInput.fill(searchTerm);
    await page.waitForTimeout(400);

    const rows = page.locator('table.data-table tbody tr');
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);

    // Clear search
    await searchInput.fill('');
    await page.waitForTimeout(400);
  });

  test('TC-INV-03: Create new GST Tax Invoice with customer selection and live sheet preview', async ({ page }) => {
    await page.goto('/invoices/new');
    await page.waitForLoadState('domcontentloaded');

    await expect(page.locator('h1.page-title')).toContainText(/New Sales Bill/i);
    await expect(page.locator('h1.page-title .text-gold')).toHaveText(/^INV-2627-\d{4,}$/);

    // Verify FY boundary: March 31 stays 2627, April 1 resets to INV-2728-0001
    const dateInput = page.locator('input[formcontrolname="invoiceDate"]');
    const originalDate = await dateInput.inputValue();
    await dateInput.fill('2027-03-31');
    await expect(page.locator('h1.page-title .text-gold')).toHaveText(/^INV-2627-\d{4,}$/);
    await dateInput.fill('2027-04-01');
    await expect(page.locator('h1.page-title .text-gold')).toHaveText('INV-2728-0001');
    await dateInput.fill(originalDate);
    await expect(page.locator('h1.page-title .text-gold')).toHaveText(/^INV-2627-\d{4,}$/);

    // Verify Bill To block initially does not prefill Pune - 411033
    const billToBox = page.locator('.bill-to-box');
    await expect(billToBox).toBeVisible();
    await expect(billToBox).toContainText(/Select a Buyer/i);
    await expect(billToBox).not.toContainText('Pune - 411033');

    // Select customer from instant search trigger
    const customerTrigger = page.locator('#select-customer-trigger');
    await expect(customerTrigger).toBeVisible();
    await customerTrigger.click();

    // Dropdown opens
    const dropdown = page.locator('.buyer-filter-dropdown');
    await expect(dropdown).toBeVisible();

    // Click first buyer option
    const firstOption = dropdown.locator('.buyer-row-item').first();
    await expect(firstOption).toBeVisible();
    const selectedCustomerName = await firstOption.locator('.buyer-company-name').innerText();
    await firstOption.click();

    // Verify selected in trigger
    await expect(customerTrigger.locator('.trigger-name')).toContainText(selectedCustomerName);

    // Enter Vehicle Number
    const vehicleInput = page.locator('input[formcontrolname="vehicleNumber"]');
    if (await vehicleInput.isVisible()) {
      await vehicleInput.fill('TS-08-UB-4521');
    }

    // Select Product from Preset dropdown
    const productPreset = page.locator('.form-select-sm').first();
    await productPreset.selectOption({ index: 1 });

    // Enter Quantity and verify step is 1 and up/down increments by 1
    const qtyInput = page.locator('input[formcontrolname="qty"]').first();
    await expect(qtyInput).toHaveAttribute('step', '1');
    await expect(qtyInput).toHaveAttribute('min', '1');
    await qtyInput.fill('50');
    await qtyInput.press('ArrowUp');
    await expect(qtyInput).toHaveValue('51');
    await qtyInput.press('ArrowDown');
    await expect(qtyInput).toHaveValue('50');

    // Verify GST tax rate input and preset buttons
    const gstRateInput = page.locator('#invoice-gst-rate-input');
    await expect(gstRateInput).toBeVisible();
    await expect(gstRateInput).toHaveAttribute('step', '1');
    await expect(gstRateInput).toHaveValue('5');

    // Test stepper increment by 1
    await gstRateInput.press('ArrowUp');
    await expect(gstRateInput).toHaveValue('6');
    await gstRateInput.press('ArrowDown');
    await expect(gstRateInput).toHaveValue('5');

    // Test clicking 12% preset pill
    const preset12Btn = page.locator('#btn-gst-preset-12');
    await preset12Btn.click();
    await expect(gstRateInput).toHaveValue('12');

    // Live preview table should reflect 6% CGST and 6% SGST
    const liveSheet = page.locator('.mill-bill-sheet');
    await expect(liveSheet).toBeVisible();
    await expect(liveSheet).toContainText('SGST (6%)');
    await expect(liveSheet).toContainText('CGST (6%)');

    // Switch back to 5% standard preset
    await page.locator('#btn-gst-preset-5').click();
    await expect(gstRateInput).toHaveValue('5');
    await expect(liveSheet).toContainText('SGST (2.5%)');
    await expect(liveSheet).toContainText('CGST (2.5%)');

    // Verify live sheet preview on the right shows customer name and item, and no copy indicator checkboxes
    await expect(liveSheet).toContainText(selectedCustomerName);
    await expect(liveSheet).not.toContainText('Original for Recipient');
    await expect(liveSheet).not.toContainText('Duplicate for transporter');
    await expect(liveSheet).not.toContainText('Triplicate for suppliers');

    // Save invoice to DB
    const saveBtn = page.locator('.workspace-actions .btn-secondary');
    await expect(saveBtn).toBeVisible();
    await saveBtn.click();

    // Wait for redirect to /invoices
    await page.waitForURL('**/invoices', { timeout: 15000 });
    expect(page.url()).toContain('/invoices');
  });

  test('TC-INV-04: View/Print invoice page renders A4 sheet with proper borders and Rupee symbol', async ({ page }) => {
    await page.waitForSelector('table.data-table tbody tr');
    // Click Print Bill icon button
    const printBtn = page.locator('button.btn-print[title="View / Print Bill"]').first();
    await expect(printBtn).toBeVisible();
    await printBtn.click();

    await page.waitForURL('**/print');
    expect(page.url()).toContain('/print');

    // Control bar
    await expect(page.locator('.print-control-bar, .no-print')).toBeVisible();

    // A4 sheet
    const sheet = page.locator('.printable-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).not.toContainText('Original for Recipient');
    await expect(sheet).not.toContainText('Duplicate for transporter');
    await expect(sheet).not.toContainText('Triplicate for suppliers');
    await expect(sheet.first()).toBeVisible();

    // Check mill name heading
    await expect(page.locator('h1.mill-name, .mill-name').first()).toBeVisible();

    // Check Indian Rupee symbol is present in totals
    const sheetText = await sheet.first().innerText();
    expect(sheetText).toContain('₹');
  });

  test('TC-INV-05: Backend Invoice PDF endpoint returns valid PDF stream', async ({ page, request }) => {
    await page.waitForSelector('table.data-table tbody tr');
    // Click Print Bill icon button to get invoice ID
    const printBtn = page.locator('button.btn-print[title="View / Print Bill"]').first();
    await printBtn.click();
    await page.waitForURL('**/print');

    // Extract invoice id e.g. /invoices/6acbc9f1dbd8d47d4ccb8bdb/print
    const match = page.url().match(/\/invoices\/([a-zA-Z0-9]+)\/print/);
    expect(match).toBeTruthy();
    const invoiceId = match![1];

    // Get token (stored in sessionStorage when Remember Me is unchecked)
    const token = await page.evaluate(
      () => localStorage.getItem('rice_mill_token') || sessionStorage.getItem('rice_mill_token') || '',
    );
    expect(token).toBeTruthy();

    // Request PDF from backend API
    const response = await request.get(`http://localhost:3000/api/invoices/${invoiceId}/pdf`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('application/pdf');
    const body = await response.body();
    // PDF Magic bytes %PDF
    expect(body.subarray(0, 4).toString()).toBe('%PDF');
  });

  test('TC-INV-06: Record Payment Receipt triggers confirmation popup before submission', async ({ page }) => {
    await page.goto('/invoices');
    await page.waitForSelector('table.data-table tbody tr');

    // Find a row with a '+₹ Pay' button
    const payBtn = page.locator('button.btn-action-pay').first();
    await expect(payBtn).toBeVisible();
    await payBtn.click();

    // Verify modal appears
    const modalCard = page.locator('app-record-payment-modal .modal-card');
    await expect(modalCard).toBeVisible();
    await expect(modalCard.locator('h3')).toContainText(/Record Payment Receipt/i);

    // Verify payment amount is NOT prefilled and submit button is initially disabled
    const amountInput = modalCard.locator('#input-payment-amount');
    await expect(amountInput).toHaveValue('');
    const submitBtn = modalCard.locator('#btn-modal-record-payment');
    await expect(submitBtn).toBeDisabled();

    // Fill in payment amount
    await amountInput.fill('5000');
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    // Verify confirm dialog appears on top
    const confirmDialog = page.locator('app-confirm-dialog .confirm-card');
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog.locator('.confirm-title')).toContainText(/Confirm Payment Receipt/i);
    await expect(confirmDialog.locator('.confirm-message')).toContainText(/Are you sure you want to record a payment of/i);

    // Click Cancel in confirm dialog
    const cancelBtn = confirmDialog.locator('.btn-dialog-cancel');
    await expect(cancelBtn).toBeVisible();
    await cancelBtn.click();

    // Verify confirm dialog closes, but payment modal remains open
    await expect(confirmDialog).not.toBeVisible();
    await expect(modalCard).toBeVisible();

    // Close payment modal
    await modalCard.locator('.modal-close-btn').click();
    await expect(modalCard).not.toBeVisible();
  });

  test('TC-INV-07: View-Only Admin is restricted from editing invoices, recording payments, and creating bills', async ({ page }) => {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await loginAs(page, TEST_USERS.viewer);
    await page.goto('/invoices');
    await page.waitForLoadState('domcontentloaded');

    // Create button should not be visible for view-only users
    await expect(page.locator('#btn-new-tax-invoice')).not.toBeVisible();

    // In the invoice list table, Edit, Delete, and Pay buttons must not be visible
    await page.waitForSelector('table.data-table tbody tr');
    await expect(page.locator('button.btn-edit')).not.toBeVisible();
    await expect(page.locator('button.btn-delete')).not.toBeVisible();
    await expect(page.locator('button.btn-action-pay')).not.toBeVisible();

    // Print & Download buttons should still remain accessible for auditing
    await expect(page.locator('button.btn-print').first()).toBeVisible();
    await expect(page.locator('button.btn-pdf').first()).toBeVisible();
  });

  test('TC-INV-08: View-Only Admin cannot see Register New Buyer triggers on invoice form', async ({ page }) => {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await loginAs(page, TEST_USERS.viewer);
    await page.goto('/invoices/new');
    await page.waitForLoadState('domcontentloaded');

    // "+ Register New Buyer" button next to customer dropdown label must NOT be visible
    await expect(page.locator('.btn-register-buyer')).not.toBeVisible();

    // Open customer dropdown
    const customerTrigger = page.locator('#select-customer-trigger');
    if (await customerTrigger.isVisible()) {
      await customerTrigger.click();
      // Dropdown footer "+ Register New Buyer" button must NOT be visible
      await expect(page.locator('.btn-footer-add-buyer')).not.toBeVisible();
    }
  });

  test('TC-INV-09: Delete UNPAID invoice via UI reverses customer balance and blocks delete when paid', async ({ page, request }) => {
    const token = await page.evaluate(
      () => localStorage.getItem('rice_mill_token') || sessionStorage.getItem('rice_mill_token') || '',
    );
    const headers = { Authorization: `Bearer ${token}` };

    const custs = (await (await request.get('http://localhost:3000/api/customers', { headers })).json()).data || [];
    expect(custs.length).toBeGreaterThan(0);
    const cust = custs[0];
    const custId = cust.id || cust._id;
    const initialBal = cust.currentBalance || 0;
    const initialBilled = cust.totalBilled || 0;

    // 1. Create an UNPAID GST invoice
    const createRes = await request.post('http://localhost:3000/api/invoices', {
      headers,
      data: {
        invoiceType: 'TAX_INVOICE',
        invoiceDate: new Date().toISOString().split('T')[0],
        customerId: custId,
        items: [{ description: 'Delete Test Rice', hsnCode: '1006', uom: '25kg', qty: 10, unit: 'Bag', rate: 500 }],
        gstRate: 5,
      },
    });
    expect(createRes.status()).toBe(201);
    const createdInv = (await createRes.json()).data;

    // 2. Verify balance increased, then delete via UI confirmation dialog
    const custAfterCreate = (await (await request.get(`http://localhost:3000/api/customers/${custId}`, { headers })).json()).data;
    expect(custAfterCreate.currentBalance).toBeCloseTo(initialBal + createdInv.totalAmount, 2);

    await page.goto('/invoices');
    await page.locator('#invoice-search-input').fill(createdInv.invoiceNumber);
    const targetRow = page.locator('table.data-table tbody tr', { hasText: createdInv.invoiceNumber }).first();
    await expect(targetRow).toBeVisible();
    await targetRow.locator('#btn-delete-invoice').click();

    await expect(page.locator('app-confirm-dialog .confirm-card')).toBeVisible();
    await page.locator('app-confirm-dialog button:has-text("Delete")').click();

    await expect(page.locator('table.data-table tbody tr', { hasText: createdInv.invoiceNumber })).toHaveCount(0);

    // 3. Verify customer balance and totalBilled reversed cleanly
    const custAfterDelete = (await (await request.get(`http://localhost:3000/api/customers/${custId}`, { headers })).json()).data;
    expect(custAfterDelete.currentBalance).toBeCloseTo(initialBal, 2);
    expect(custAfterDelete.totalBilled).toBeCloseTo(initialBilled, 2);

    // 4. Verify backend blocks deleting an invoice with recorded payments (400) and blocks VIEWER (403)
    const createPaidRes = await request.post('http://localhost:3000/api/invoices', {
      headers,
      data: {
        invoiceType: 'TAX_INVOICE',
        invoiceDate: new Date().toISOString().split('T')[0],
        customerId: custId,
        items: [{ description: 'Paid Lock Delete Test', hsnCode: '1006', uom: '25kg', qty: 2, unit: 'Bag', rate: 500 }],
        gstRate: 5,
      },
    });
    expect(createPaidRes.status()).toBe(201);
    const paidTarget = (await createPaidRes.json()).data;
    const paidTargetId = paidTarget.id || paidTarget._id;

    await request.post(`http://localhost:3000/api/invoices/${paidTargetId}/payments`, {
      headers,
      data: { amount: 200, paymentDate: new Date().toISOString().split('T')[0], paymentMode: 'CASH' },
    });

    await page.goto('/invoices');
    await page.locator('#invoice-search-input').fill(paidTarget.invoiceNumber);
    const paidRow = page.locator('table.data-table tbody tr', { hasText: paidTarget.invoiceNumber }).first();
    await expect(paidRow).toBeVisible();
    await expect(paidRow.locator('#btn-delete-invoice')).toHaveCount(0);

    const delPaidApiRes = await request.delete(`http://localhost:3000/api/invoices/${paidTargetId}`, { headers });
    expect(delPaidApiRes.status()).toBe(400);

    // 5. Verify VIEWER cannot delete via API (403)
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await loginAs(page, TEST_USERS.viewer);
    const viewerToken = await page.evaluate(
      () => localStorage.getItem('rice_mill_token') || sessionStorage.getItem('rice_mill_token') || '',
    );
    const viewerDelRes = await request.delete(`http://localhost:3000/api/invoices/${paidTargetId}`, {
      headers: { Authorization: `Bearer ${viewerToken}` },
    });
    expect(viewerDelRes.status()).toBe(403);
  });

  test('TC-INV-10: Buyer change is allowed on UNPAID GST invoices and locked once PARTIAL payment exists', async ({ page, request }) => {
    const token = await page.evaluate(
      () => localStorage.getItem('rice_mill_token') || sessionStorage.getItem('rice_mill_token') || '',
    );
    const headers = { Authorization: `Bearer ${token}` };

    const custs = (await (await request.get('http://localhost:3000/api/customers', { headers })).json()).data || [];
    expect(custs.length).toBeGreaterThanOrEqual(2);
    const cust1 = custs[0];
    const cust2 = custs[1];
    const c1Id = cust1.id || cust1._id;
    const c2Id = cust2.id || cust2._id;
    const c1InitialBal = cust1.currentBalance || 0;
    const c2InitialBal = cust2.currentBalance || 0;

    // 1. Create UNPAID GST invoice for cust1
    const createRes = await request.post('http://localhost:3000/api/invoices', {
      headers,
      data: {
        invoiceType: 'TAX_INVOICE',
        invoiceDate: new Date().toISOString().split('T')[0],
        customerId: c1Id,
        items: [{ description: 'GST Buyer Swap Rice', hsnCode: '1006', uom: '25kg', qty: 4, unit: 'Bag', rate: 500 }],
        gstRate: 5,
      },
    });
    expect(createRes.status()).toBe(201);
    const createdInv = (await createRes.json()).data;
    const invId = createdInv.id || createdInv._id;

    // 2. Edit via UI to switch buyer from cust1 -> cust2
    await page.goto(`/invoices/${invId}/edit`);
    await page.waitForSelector('#select-customer-trigger');
    await page.locator('#select-customer-trigger').click();
    await page.locator('.buyer-filter-dropdown input[type="text"]').fill(cust2.companyName);
    await page.locator('.buyer-filter-dropdown .buyer-row-item', { hasText: cust2.companyName }).first().click();
    await page.locator('.workspace-actions .btn-secondary').click();
    await page.waitForURL('**/invoices', { timeout: 15000 });

    const c1AfterSwap = (await (await request.get(`http://localhost:3000/api/customers/${c1Id}`, { headers })).json()).data;
    const c2AfterSwap = (await (await request.get(`http://localhost:3000/api/customers/${c2Id}`, { headers })).json()).data;
    expect(c1AfterSwap.currentBalance).toBeCloseTo(c1InitialBal, 2);
    expect(c2AfterSwap.currentBalance).toBeCloseTo(c2InitialBal + createdInv.totalAmount, 2);

    // 3. Record partial payment ₹500 -> buyer selector must lock in UI and API must reject buyer swap with 400
    const payRes = await request.post(`http://localhost:3000/api/invoices/${invId}/payments`, {
      headers,
      data: { amount: 500, paymentDate: new Date().toISOString().split('T')[0], paymentMode: 'CASH' },
    });
    expect(payRes.status()).toBe(201);

    await page.goto(`/invoices/${invId}/edit`);
    await expect(page.locator('#select-customer-trigger')).toHaveClass(/is-locked/);
    await expect(page.locator('#buyer-locked-hint')).toBeVisible();
    await expect(page.locator('.btn-trigger-clear')).toHaveCount(0);
    await expect(page.locator('.btn-register-buyer')).toHaveCount(0);

    const swapPartialRes = await request.put(`http://localhost:3000/api/invoices/${invId}`, {
      headers,
      data: { customerId: c1Id },
    });
    expect(swapPartialRes.status()).toBe(400);
  });
});


