import { test, expect } from '@playwright/test';
import { TEST_USERS, loginAs } from './test-helpers';

test.describe('09: Bill Customers (Isolated Non-GST Buyer Base & Khata)', () => {
  const uniqueSuffix = Date.now().toString().slice(-4);
  const newBuyerName = `QA Bill Buyer ${uniqueSuffix}`;
  let newBuyerId = '';
  let newBuyerCode = '';

  test('TC-BCUST-01: Sidebar link sits below Bill Invoices and navigates to /bill-customers', async ({ page }) => {
    await loginAs(page, TEST_USERS.superAdmin);
    await page.goto('/bill-invoices');
    await page.waitForLoadState('domcontentloaded');

    const billInvoicesLink = page.locator('#sidebar-nav-bill-invoices');
    const billCustomersLink = page.locator('#sidebar-nav-bill-customers');
    await expect(billInvoicesLink).toBeVisible();
    await expect(billCustomersLink).toBeVisible();
    await expect(billCustomersLink).toContainText('Bill Customers');

    // Verify Bill Customers appears immediately after Bill Invoices in DOM order
    const invBox = await billInvoicesLink.boundingBox();
    const custBox = await billCustomersLink.boundingBox();
    expect(invBox).not.toBeNull();
    expect(custBox).not.toBeNull();
    expect(custBox!.y).toBeGreaterThan(invBox!.y);

    await billCustomersLink.click();
    await expect(page).toHaveURL(/\/bill-customers$/);
    await expect(page.locator('h1')).toContainText('Bill Customers');
    await expect(page.locator('.metric-card')).toHaveCount(6);
    await expect(page.locator('.metrics-grid')).toContainText('Total Bill Revenue');
    await expect(page.locator('.metrics-grid')).toContainText('Total Discount');

    // Migrated Bill Customers should be visible
    await expect(page.locator('table.data-table')).toContainText('BCUST-001');
    await expect(page.locator('table.data-table')).toContainText('Lunkad Foods Private Limited');
  });

  test('TC-BCUST-02: Create new Bill Buyer (BCUST-xxx) isolated from official /customers', async ({ page }) => {
    await loginAs(page, TEST_USERS.superAdmin);

    // Record official customer count first
    await page.goto('/customers');
    await page.waitForSelector('table.data-table tbody tr');
    const officialCountBefore = await page.locator('table.data-table tbody tr').count();

    await page.goto('/bill-customers');
    await page.waitForLoadState('domcontentloaded');
    await page.locator('#create-bill-buyer-btn').click();

    await expect(page.locator('.modal-header h3')).toContainText('Register New Bill Buyer');
    const codeInput = page.locator('input[formControlName="customerCode"]');
    await expect(codeInput).toHaveValue(/^BCUST-\d{3,}$/);
    newBuyerCode = await codeInput.inputValue();

    await page.locator('#input-bill-cust-company').fill(newBuyerName);
    await page.locator('#input-bill-cust-contact').fill('Ramesh Patil');
    await page.locator('#input-bill-cust-mobile').fill('9876501234');
    await page.locator('#input-bill-cust-line1').fill('Plot 44, APMC Yard');
    await page.locator('#input-bill-cust-city').fill('Raichur');
    await page.locator('#input-bill-cust-state').fill('Karnataka');
    await page.locator('#input-bill-cust-pincode').fill('584101');

    await page.locator('#btn-submit-bill-cust').click();
    await expect(page.locator('.alert-success')).toContainText(newBuyerName);
    await expect(page.locator('table.data-table')).toContainText(newBuyerName);
    await expect(page.locator('table.data-table')).toContainText(newBuyerCode);

    // Official Customers directory must remain untouched
    await page.goto('/customers');
    await page.waitForSelector('table.data-table tbody tr');
    const officialCountAfter = await page.locator('table.data-table tbody tr').count();
    expect(officialCountAfter).toBe(officialCountBefore);
    await expect(page.locator('table.data-table')).not.toContainText(newBuyerName);
  });

  test('TC-BCUST-03: Buyer detail, Edit Profile, + New Bill, Single + Lump-Sum BREC Payment, Khata & Statement', async ({ page }) => {
    await loginAs(page, TEST_USERS.superAdmin);
    await page.goto('/bill-customers');
    await page.locator('#bill-customers-search-input').fill(newBuyerName);

    const row = page.locator('table.data-table tbody tr', { hasText: newBuyerName }).first();
    await expect(row).toBeVisible();
    await row.click();

    await expect(page).toHaveURL(/\/bill-customers\/[a-f0-9]+$/);
    newBuyerId = page.url().split('/').pop() || '';
    await expect(page.locator('.firm-name-heading')).toContainText(newBuyerName);

    // Edit Buyer Profile
    await page.locator('#btn-edit-bill-buyer').click();
    await page.locator('.modal-card input[formControlName="contactPerson"]').fill('Suresh Patil');
    await page.locator('.modal-card button[type="submit"]').click();
    await expect(page.locator('.profile-quick-contacts')).toContainText('Suresh Patil');

    // Toggle Active -> Inactive -> Active
    const statusBtn = page.locator('button.btn-status-toggle');
    await expect(statusBtn).toContainText('Active');
    await statusBtn.click();
    await page.locator('app-confirm-dialog button:has-text("Deactivate")').click();
    await expect(statusBtn).toContainText('Inactive');
    await statusBtn.click();
    await page.locator('app-confirm-dialog button:has-text("Activate")').click();
    await expect(statusBtn).toContainText('Active');

    // Create two bills via "+ Create New Bill" (with customer pre-selected)
    for (const qty of ['10', '20']) {
      await page.goto(`/bill-customers/${newBuyerId}`);
      await page.locator('#btn-create-bill-for-buyer').click();
      await expect(page).toHaveURL(new RegExp(`/bill-invoices/create\\?customerId=${newBuyerId}`));
      await expect(page.locator('#customer-search-trigger .cust-name-text')).toContainText(newBuyerName);

      const descInput = page.locator('.desc-input').first();
      await descInput.fill('Sona Masoori Rice 25kg');
      const qtyInput = page.locator('table.items-edit-table tbody tr input[type="number"]').nth(0);
      const rateInput = page.locator('table.items-edit-table tbody tr input[type="number"]').nth(1);
      await qtyInput.fill(qty);
      await rateInput.fill('1000');
      await page.locator('#btn-save-bill').click();
      await page.waitForURL('**/bill-invoices/**/print', { timeout: 15000 });
    }

    // Back to Buyer Profile: expect 2 bills, Total Billed = ₹30,000.00
    await page.goto(`/bill-customers/${newBuyerId}`);
    await expect(page.locator('.card-invoices .metric-val')).toContainText('2');
    await expect(page.locator('.card-sales .metric-val')).toContainText('30,000.00');
    await expect(page.locator('.card-due .metric-val')).toContainText('30,000.00');

    // Collect Lump-Sum Payment (₹12,000 -> settles Bill 1 (10,000 PAID) and 2,000 of Bill 2)
    await page.locator('#btn-collect-bill-payment-top').click();
    await page.locator('input[formControlName="amount"]').fill('12000');
    await expect(page.locator('.preview-table tbody tr')).toHaveCount(2);
    await page.locator('button.btn-confirm-allocation').click();
    await page.locator('button.btn-confirm-proceed').click();

    await expect(page.locator('.card-paid .metric-val')).toContainText('12,000.00');
    await expect(page.locator('.card-due .metric-val')).toContainText('18,000.00');

    // Switch to Bill Invoices tab and record single payment for remaining ₹18,000
    await page.locator('#tab-bill-invoices-list').click();
    await expect(page.locator('.invoices-table tbody tr')).toHaveCount(2);
    await page.locator('.btn-action-pay').first().click();

    const payModal = page.locator('app-record-payment-modal .modal-card');
    await expect(payModal).toBeVisible();
    await page.locator('#input-payment-amount').fill('18000');
    await payModal.locator('button[type="submit"]').click();
    await page.locator('app-confirm-dialog button:has-text("Record Payment")').click();

    await expect(page.locator('.card-due .metric-val')).toContainText('0.00');

    // Check Payment Receipts tab shows BREC-xxxx receipts
    await page.locator('#tab-bill-payment-receipts').click();
    await expect(page.locator('.payments-table tbody tr')).toHaveCount(2);
    await expect(page.locator('.payments-table')).toContainText(/BREC-\d{4}/);

    // Check Bill Khata Ledger tab
    await page.locator('#tab-bill-khata-ledger').click();
    await expect(page.locator('.ledger-table tbody tr')).toHaveCount(4);

    // Open Statement & verify PDF download endpoint returns 200 OK PDF
    await page.locator('#btn-print-bill-statement').click();
    await expect(page).toHaveURL(new RegExp(`/bill-customers/${newBuyerId}/statement`));
    await expect(page.locator('.statement-banner')).toContainText('BILL ACCOUNT STATEMENT');

    const pdfLink = page.locator('#btn-download-bill-stmt-pdf');
    await expect(pdfLink).toHaveAttribute('href', /\/api\/bill-invoices\/customer\//);
    const pdfHref = (await pdfLink.getAttribute('href')) || '';
    const pdfRes = await page.request.get(pdfHref);
    expect(pdfRes.status()).toBe(200);
    expect(pdfRes.headers()['content-type']).toContain('application/pdf');
  });

  test('TC-BCUST-04: Opening Balance supports Receivable (Dr) and Advance (Cr), edit by Admin, and 403 for Viewer', async ({ page, request }) => {
    const suffix = Date.now().toString().slice(-4);
    const firmName = `QA Opening Bill Buyer ${suffix}`;

    await loginAs(page, TEST_USERS.superAdmin);
    await page.goto('/bill-customers');
    await page.locator('#create-bill-buyer-btn').click();

    await page.locator('#input-bill-cust-company').fill(firmName);
    await page.locator('#input-bill-cust-mobile').fill(`96${suffix.padStart(8, '0')}`);
    await page.locator('#input-bill-cust-line1').fill('Plot 19, Grain Market');
    await page.locator('#input-bill-cust-city').fill('Raichur');
    await page.locator('#input-bill-cust-state').fill('Karnataka');
    await page.locator('#input-bill-cust-pincode').fill('584101');
    await page.locator('#input-bill-cust-opening-balance').fill('15000');
    await page.locator('#select-bill-cust-opening-type').selectOption('DR');

    await page.locator('#btn-submit-bill-cust').click();
    await expect(page.locator('.alert-success')).toContainText(firmName);

    await page.locator('#bill-customers-search-input').fill(firmName);
    const row = page.locator('table.data-table tbody tr', { hasText: firmName }).first();
    await expect(row).toContainText('15,000.00');
    await row.click();

    await expect(page).toHaveURL(/\/bill-customers\/[a-f0-9]+$/);
    const custId = page.url().split('/').pop()!;
    await expect(page.locator('.card-due .metric-val')).toContainText('15,000.00');
    await expect(page.locator('.ledger-table')).toContainText('OPEN-BAL');
    await expect(page.locator('.ledger-table')).toContainText('15,000.00');

    // Edit Opening Balance to Advance Credit (₹5,000 Cr)
    await page.locator('#btn-edit-bill-buyer').click();
    await page.locator('#input-edit-bill-cust-opening-balance').fill('5000');
    await page.locator('#select-edit-bill-cust-opening-type').selectOption('CR');
    await page.locator('.modal-card button[type="submit"]').click();
    await expect(page.locator('#input-edit-bill-cust-opening-balance')).not.toBeVisible({ timeout: 10000 });

    await expect(page.locator('.card-due .metric-val')).toContainText('5,000.00 Cr');
    await expect(page.locator('.card-due .metric-chip')).toContainText('Advance Credit');
    await expect(page.locator('.ledger-table')).toContainText('-5,000.00');

    // Non-Super Admin (Admin & Viewer) cannot access Bill Customers via UI, route, or API (403)
    for (const restrictedUser of [TEST_USERS.admin, TEST_USERS.viewer]) {
      await page.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
      });
      await loginAs(page, restrictedUser);
      await expect(page.locator('#sidebar-nav-bill-customers')).toHaveCount(0);
      await expect(page.locator('.sidebar .nav-divider')).toHaveCount(0);

      await page.goto(`/bill-customers/${custId}`);
      await page.waitForURL('**/dashboard', { timeout: 5000 });
      expect(page.url()).toContain('/dashboard');

      const restrictedToken = await page.evaluate(
        () => localStorage.getItem('rice_mill_token') || sessionStorage.getItem('rice_mill_token') || '',
      );
      const getForbiddenRes = await request.get(`http://localhost:3000/api/bill-customers/${custId}`, {
        headers: { Authorization: `Bearer ${restrictedToken}` },
      });
      expect(getForbiddenRes.status()).toBe(403);

      const putForbiddenRes = await request.put(`http://localhost:3000/api/bill-customers/${custId}`, {
        headers: { Authorization: `Bearer ${restrictedToken}` },
        data: { openingBalance: 88888 },
      });
      expect(putForbiddenRes.status()).toBe(403);
    }
  });

  test('TC-BCUST-05: Edit Buyer Profile enables Save Changes for existing buyers with +91 mobile numbers (BCUST-001)', async ({ page }) => {
    await loginAs(page, TEST_USERS.superAdmin);
    await page.goto('/bill-customers/6b13e394f365287b940b87eb');
    await page.waitForSelector('.firm-name-heading');
    await expect(page.locator('.metric-card')).toHaveCount(5);
    await expect(page.locator('.metrics-grid')).toContainText('Total Discount');

    await page.locator('#btn-edit-bill-buyer').click();
    await expect(page.locator('#input-edit-bill-cust-opening-balance')).toBeVisible();
    await page.locator('#input-edit-bill-cust-opening-balance').fill('500');
    await expect(page.locator('.modal-card button[type="submit"]')).toBeEnabled();
    await page.locator('.modal-card button[type="submit"]').click();
    await expect(page.locator('#input-edit-bill-cust-opening-balance')).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator('.ledger-table')).toContainText('OPEN-BAL');

    // Restore BCUST-001 openingBalance back to 0 cleanly
    await page.locator('#btn-edit-bill-buyer').click();
    await page.locator('#input-edit-bill-cust-opening-balance').fill('0');
    await page.locator('.modal-card button[type="submit"]').click();
    await expect(page.locator('#input-edit-bill-cust-opening-balance')).not.toBeVisible({ timeout: 10000 });
  });
});
