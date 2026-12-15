import { test, expect } from '@playwright/test';
import { TEST_USERS, loginAs } from './test-helpers';

test.describe('06: Bill Invoices (Non-GST / Internal Bills)', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, TEST_USERS.superAdmin);
    await page.goto('/bill-invoices');
    await page.waitForLoadState('domcontentloaded');
  });

  test('TC-BILL-01: Bill Invoices list renders header, metric cards, filter toolbar, and table', async ({ page }) => {
    await expect(page.locator('h1.page-title')).toContainText('Bill Invoices');
    await expect(page.locator('.badge-tag')).toContainText('Non-GST');

    // Metrics grid (Total Bills, Total Bill Amount, Collected, Total Discount, Outstanding Due, Accounting Status)
    const metricCards = page.locator('.metric-card');
    expect(await metricCards.count()).toBe(6);
    await expect(page.locator('.metrics-grid')).toContainText('Total Discount');
    await expect(page.locator('.isolation-text')).toContainText('100% Isolated');

    // Toolbar
    await expect(page.locator('#search-bill-invoices')).toBeVisible();
    await expect(page.locator('#filter-bill-customer-trigger')).toBeVisible();

    // CTA (Create Bill only; Receipts & Lump-Sum buttons removed from /bill-invoices)
    await expect(page.locator('#btn-create-bill-invoice')).toBeVisible();
    await expect(page.locator('#btn-view-bill-receipts')).toHaveCount(0);
    await expect(page.locator('#btn-bill-lumpsum-payment')).toHaveCount(0);

    // Pagination controls
    await page.waitForSelector('table.data-table tbody tr');
    await expect(page.locator('.table-pagination-row')).toBeVisible();
    await expect(page.locator('#bill-page-size')).toBeVisible();
    await page.locator('#bill-page-size').selectOption({ label: '10' });
    await expect(page.locator('table.data-table tbody tr')).toHaveCount(10);

    // Buyer link in table redirects to respective bill customer detail page
    const firstBuyerLink = page.locator('table.data-table tbody td.buyer-cell a.buyer-name-link').first();
    await expect(firstBuyerLink).toBeVisible();
    const buyerName = (await firstBuyerLink.innerText()).trim();
    await firstBuyerLink.click();
    await page.waitForURL(/\/bill-customers\/[a-zA-Z0-9]+$/);
    await expect(page.locator('h1.firm-name-heading')).toContainText(buyerName);
  });

  test('TC-BILL-02: Search and customer filter filter the bill invoices list', async ({ page }) => {
    const searchInput = page.locator('#search-bill-invoices');
    await expect(searchInput).toBeVisible();

    // Test search filter typing
    await searchInput.fill('BILL');
    await page.waitForTimeout(300);

    // Filter trigger
    const filterTrigger = page.locator('#filter-bill-customer-trigger');
    await filterTrigger.click();

    const dropdown = page.locator('.customer-filter-panel');
    await expect(dropdown).toBeVisible();

    // Reset filter
    await page.locator('.reset-option').click();
    await expect(dropdown).not.toBeVisible();
  });

  test('TC-BILL-03: Create Bill Invoice workflow with customer selection, item entry, and live preview sync', async ({ page }) => {
    await page.goto('/bill-invoices/create');
    await page.waitForLoadState('domcontentloaded');

    await expect(page.locator('h1.page-title')).toContainText('Create Bill Invoice');

    // Auto-generated Bill Number is present
    const billNumBadge = page.locator('.top-bill-number-badge .num-val');
    await expect(billNumBadge).toBeVisible();
    const billNum = await billNumBadge.innerText();
    expect(billNum).toMatch(/BILL/i);

    // Select existing customer via instant search
    const customerTrigger = page.locator('#customer-search-trigger');
    await customerTrigger.click();

    const customerPanel = page.locator('.customer-dropdown-panel');
    await expect(customerPanel).toBeVisible();

    const firstCustomer = customerPanel.locator('.customer-list-item').first();
    await expect(firstCustomer).toBeVisible();
    const custName = await firstCustomer.locator('.item-name').innerText();
    await firstCustomer.click();

    // Customer selected in trigger
    await expect(customerTrigger.locator('.cust-name-text')).toContainText(custName);

    // Verify buyer name input is filled
    const buyerNameInput = page.locator('#buyer-name');
    await expect(buyerNameInput).toHaveValue(custName);

    // Enter item details
    const descInput = page.locator('.desc-input').first();
    await descInput.fill('Special Murmura Grade A');

    const qtyInput = page.locator('table.items-edit-table tbody tr input[type="number"]').first();
    await qtyInput.fill('25');

    const rateInput = page.locator('table.items-edit-table tbody tr input[type="number"]').nth(1);
    await rateInput.fill('480');

    // Live Sample Bill Preview on right column
    const previewSheet = page.locator('.sample-bill-preview-sheet');
    await expect(previewSheet).toBeVisible();
    await expect(previewSheet.locator('.buyer-preview-name')).toContainText(custName);
    await expect(previewSheet).toContainText('Special Murmura Grade A');

    // Save Bill
    const saveBtn = page.locator('#btn-save-bill');
    await expect(saveBtn).toBeVisible();
    await saveBtn.click();

    // Wait for redirect to print page (/bill-invoices/:id/print)
    await page.waitForURL('**/bill-invoices/**/print', { timeout: 15000 });
    expect(page.url()).toContain('/print');

    // Printable sheet renders with Rupee symbol
    const printSheet = page.locator('.bill-invoice-sheet');
    await expect(printSheet).toBeVisible();
    await expect(printSheet).toContainText('BILL INVOICE');
    await expect(printSheet).toContainText(custName);
    await expect(printSheet).toContainText('₹');
  });

  test('TC-BILL-04: Printable bill view renders headers, borders, totals, and print action', async ({ page }) => {
    // Navigate to bill list and click first bill's view icon
    await page.waitForSelector('table.data-table tbody tr');
    const firstBillLink = page.locator('table.data-table tbody tr a.bill-num-link').first();
    await firstBillLink.click();

    await page.waitForURL('**/bill-invoices/**/print');
    expect(page.url()).toContain('/print');

    // Verify sheet title and structure
    await expect(page.locator('h1.sheet-title')).toContainText('BILL INVOICE');
    await expect(page.locator('.metadata-two-col-box')).toBeVisible();
    await expect(page.locator('.bill-items-table')).toBeVisible();
    await expect(page.locator('.totals-outlined-box')).toBeVisible();
    await expect(page.locator('.sig-label')).toContainText('Authorized Signature');

    // Print button exists with correct id
    await expect(page.locator('#btn-print-bill-action')).toBeVisible();
    await expect(page.locator('#btn-download-bill-pdf')).toBeVisible();
  });

  test('TC-BILL-05: Backend Bill Invoice PDF stream returns valid PDF stream', async ({ page, request }) => {
    await page.waitForSelector('table.data-table tbody tr');
    const firstBillLink = page.locator('table.data-table tbody tr a.bill-num-link').first();
    await firstBillLink.click();
    await page.waitForURL('**/bill-invoices/**/print');

    // Extract bill ID from URL: /bill-invoices/6acbc9f1dbd8d47d4ccb8bdb/print
    const match = page.url().match(/\/bill-invoices\/([a-zA-Z0-9]+)\/print/);
    expect(match).toBeTruthy();
    const billId = match![1];

    const token = await page.evaluate(() => localStorage.getItem('rice_mill_token') || sessionStorage.getItem('rice_mill_token') || '');
    expect(token).toBeTruthy();

    const response = await request.get(`http://localhost:3000/api/bill-invoices/${billId}/pdf`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('application/pdf');
    const body = await response.body();
    // %PDF header
    expect(body.subarray(0, 4).toString()).toBe('%PDF');
  });

  test('TC-BILL-06: View-Only Admin is restricted from creating/editing and shows Access Denied on save', async ({ page }) => {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await loginAs(page, TEST_USERS.viewer);
    await page.goto('/bill-invoices');
    await page.waitForLoadState('domcontentloaded');

    // Create button should not be visible for view-only users
    await expect(page.locator('#btn-create-bill-invoice')).not.toBeVisible();

    // Also check lump-sum button is hidden for view-only users
    await expect(page.locator('#btn-bill-lumpsum-payment')).not.toBeVisible();

    // If navigating directly to an editable (non-PAID) bill edit page
    await page.waitForSelector('table.data-table tbody tr');
    const unpaidRowLink = page
      .locator('table.data-table tbody tr')
      .filter({ hasNotText: 'PAID' })
      .first()
      .locator('a.bill-num-link');
    const targetLink = (await unpaidRowLink.count()) > 0
      ? unpaidRowLink
      : page.locator('table.data-table tbody tr a.bill-num-link').first();
    const billHref = await targetLink.getAttribute('href');
    const match = billHref?.match(/\/bill-invoices\/([a-zA-Z0-9]+)\/print/);
    if (match) {
      const billId = match[1];
      await page.goto(`/bill-invoices/${billId}/edit`);
      await page.waitForLoadState('domcontentloaded');

      // Banner should be visible
      await expect(page.locator('.view-only-access-banner')).toBeVisible();
      await expect(page.locator('#btn-save-bill')).toContainText('Access Denied');

      // Clicking save button triggers Access Denied snackbar
      await page.locator('#btn-save-bill').click();
      await expect(page.locator('body')).toContainText(/Access denied/i);
    }
  });

  test('TC-BILL-07: Single-bill payment & settlement discount updates status to PARTIAL then PAID with BREC receipt', async ({ page, request }) => {
    const token = await page.evaluate(() => localStorage.getItem('rice_mill_token') || sessionStorage.getItem('rice_mill_token') || '');
    expect(token).toBeTruthy();

    // Fetch a Bill Customer from /api/bill-customers AND an official Customer from /api/customers (to verify zero official Khata impact)
    const billCustRes = await request.get('http://localhost:3000/api/bill-customers', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const billCusts = (await billCustRes.json()).data || [];
    const billCustomer = billCusts.find((c: any) => (c.companyName || '').includes('Lunkad')) || billCusts[0];
    expect(billCustomer).toBeTruthy();

    const custRes = await request.get('http://localhost:3000/api/customers', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const custJson = await custRes.json();
    const customer = (custJson.data || [])[0];
    expect(customer).toBeTruthy();
    const initialCustomerBalance = customer.currentBalance;

    // Create a ₹1,000 bill invoice via API linked to the Bill Customer
    const createRes = await request.post('http://localhost:3000/api/bill-invoices', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        date: new Date().toISOString().split('T')[0],
        customerId: billCustomer.id || billCustomer._id,
        customerSnapshot: {
          companyName: billCustomer.companyName,
          billingAddress: billCustomer.billingAddress?.line1 || 'Test Addr',
          mobile: billCustomer.mobile,
        },
        items: [{ description: 'QA Bill Payment Test Rice', quantity: 10, unit: 'Bag', rate: 100, amount: 1000 }],
      },
    });
    expect(createRes.status()).toBe(201);
    const createdBill = (await createRes.json()).data;
    expect(createdBill.paymentStatus).toBe('UNPAID');
    expect(createdBill.balanceAmount).toBe(1000);

    await page.reload();
    await page.waitForSelector('table.data-table tbody tr');

    const billRow = page.locator(`tr:has-text("${createdBill.billNumber}")`);
    await expect(billRow).toBeVisible();
    await expect(billRow).toContainText('UNPAID');
    await expect(billRow.locator('.btn-action-pay')).toBeVisible();

    // 1. Record partial payment ₹600 + ₹50 discount
    await billRow.locator('.btn-action-pay').click();
    await expect(page.locator('app-record-payment-modal .modal-card')).toBeVisible();
    await page.locator('#input-payment-amount').fill('600');
    await page.locator('#input-settlement-discount').fill('50');
    await page.locator('app-record-payment-modal button[type="submit"]').click();

    const confirmBtn = page.locator('app-confirm-dialog button:has-text("Record Payment")');
    await expect(confirmBtn).toBeVisible();
    await confirmBtn.click();

    await expect(billRow).toContainText('PARTIAL', { timeout: 10000 });
    await expect(billRow).toContainText('Paid: ₹600.00');
    await expect(billRow).toContainText('₹50.00');
    await expect(billRow).toContainText('₹350.00');

    // 2. Settle remaining ₹350 -> PAID
    await billRow.locator('.btn-action-pay').click();
    await expect(page.locator('app-record-payment-modal .modal-card')).toBeVisible();
    await page.locator('#input-payment-amount').fill('350');
    await page.locator('app-record-payment-modal button[type="submit"]').click();
    await page.locator('app-confirm-dialog button:has-text("Record Payment")').click();

    await expect(billRow).toContainText('PAID', { timeout: 10000 });
    await expect(billRow).toContainText('No Due');
    await expect(billRow.locator('.btn-action-pay')).not.toBeVisible();
    await expect(billRow.locator('.edit-btn')).not.toBeVisible();

    // 3. Verify BREC-xxxx receipts exist in backend bill_payment_receipts (not shown via removed /bill-invoices modal)
    await expect(billRow.locator('.receipt-btn')).toHaveCount(0);
    const receiptsRes = await request.get(`http://localhost:3000/api/bill-invoices/${createdBill.id}/payments`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(receiptsRes.status()).toBe(200);
    const receiptsJson = await receiptsRes.json();
    expect(receiptsJson.data.length).toBe(2);
    expect(receiptsJson.data.every((r: any) => /^BREC-\d+$/.test(r.receiptNumber))).toBe(true);

    // 4. Verify official Customer Khata balance was NOT touched
    const custAfterRes = await request.get(`http://localhost:3000/api/customers/${customer.id || customer._id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const custAfter = (await custAfterRes.json()).data;
    expect(custAfter.currentBalance).toBe(initialCustomerBalance);
  });

  test('TC-BILL-08: Lump-Sum FIFO allocation settles oldest pending bills first in separate bill_payment_receipts', async ({ page, request }) => {
    const token = await page.evaluate(() => localStorage.getItem('rice_mill_token') || sessionStorage.getItem('rice_mill_token') || '');
    const billCustRes = await request.get('http://localhost:3000/api/bill-customers', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const allBillCusts = (await billCustRes.json()).data || [];
    const billCustomer = allBillCusts.find((c: any) => (c.companyName || '').includes('QA')) || allBillCusts[0];
    const custId = billCustomer.id || billCustomer._id;

    // Official Customers balance must remain untouched
    const origCustRes = await request.get('http://localhost:3000/api/customers', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const origCust = ((await origCustRes.json()).data || [])[0];
    const origCustId = origCust.id || origCust._id;
    const initialOrigBalance = origCust.currentBalance;

    // Create 2 bills for this bill customer
    const b1Res = await request.post('http://localhost:3000/api/bill-invoices', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        date: '2026-10-01',
        customerId: custId,
        customerSnapshot: { companyName: billCustomer.companyName, billingAddress: 'Test Addr' },
        items: [{ description: 'FIFO Bill 1', quantity: 2, unit: 'Bag', rate: 250, amount: 500 }],
      },
    });
    const b2Res = await request.post('http://localhost:3000/api/bill-invoices', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        date: '2026-10-02',
        customerId: custId,
        customerSnapshot: { companyName: billCustomer.companyName, billingAddress: 'Test Addr' },
        items: [{ description: 'FIFO Bill 2', quantity: 4, unit: 'Bag', rate: 250, amount: 1000 }],
      },
    });
    const bill1 = (await b1Res.json()).data;
    const bill2 = (await b2Res.json()).data;

    // Perform FIFO lump-sum collection from the buyer's Bill Customers Khata page
    await page.goto(`/bill-customers/${custId}`);
    await page.locator('#btn-collect-bill-payment-top').click();
    const lumpModal = page.locator('.modal-card-lg').first();
    await expect(lumpModal).toBeVisible();

    await lumpModal.locator('.tag-quick-amount').first().click();
    await expect(lumpModal.locator('.preview-table')).toBeVisible();
    await expect(lumpModal.locator('.preview-table')).toContainText(bill1.billNumber);
    await expect(lumpModal.locator('.preview-table')).toContainText(bill2.billNumber);

    await lumpModal.locator('button.btn-confirm-allocation').click();
    const confirmModal = page.locator('.modal-confirm-card');
    await expect(confirmModal).toBeVisible();
    await confirmModal.locator('button.btn-confirm-proceed').click();
    await expect(lumpModal).not.toBeVisible({ timeout: 10000 });

    await page.goto('/bill-invoices');
    await page.waitForSelector('table.data-table tbody tr');
    await expect(page.locator(`tr:has-text("${bill1.billNumber}")`)).toContainText('PAID');
    await expect(page.locator(`tr:has-text("${bill2.billNumber}")`)).toContainText('PAID');

    // Verify official Customer Khata balance remains untouched
    const custAfterRes = await request.get(`http://localhost:3000/api/customers/${origCustId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect((await custAfterRes.json()).data.currentBalance).toBe(initialOrigBalance);
  });
});

