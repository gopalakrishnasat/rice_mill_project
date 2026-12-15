import { test, expect } from '@playwright/test';
import { TEST_USERS, loginAs, clearSession } from './test-helpers';

test.describe('03: Products Catalog Management', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, TEST_USERS.superAdmin);
    await page.goto('/products');
    await page.waitForLoadState('domcontentloaded');
  });

  test('TC-PROD-01: Products page renders catalog title, metric cards, and table', async ({ page }) => {
    await expect(page.locator('h1.page-title')).toContainText('Products & Variety Catalog');

    // Metrics grid
    const metricCards = page.locator('.metric-card');
    expect(await metricCards.count()).toBe(4);

    // Table
    const table = page.locator('.products-table, table');
    await expect(table.first()).toBeVisible();

    // Table headers
    const headersText = await table.first().locator('thead').innerText();
    expect(headersText).toMatch(/PRODUCT \/ VARIETY NAME/i);
    expect(headersText).toMatch(/CATEGORY/i);
    expect(headersText).toMatch(/HSN/i);
    expect(headersText).toMatch(/PACKAGE/i);
    expect(headersText).toMatch(/RATE/i);
    expect(headersText).toMatch(/STATUS/i);
  });

  test('TC-PROD-02: Search filter filters products by name, code, or HSN', async ({ page }) => {
    const searchInput = page.locator('#product-search-input');
    await expect(searchInput).toBeVisible();

    // Search for a common term like '1006' or 'Rice'
    await searchInput.fill('1006');
    await page.waitForTimeout(300);

    const rows = page.locator('tbody tr');
    const rowCount = await rows.count();
    expect(rowCount).toBeGreaterThan(0);

    // Clear search
    await searchInput.fill('');
    await page.waitForTimeout(300);
  });

  test('TC-PROD-03: Category filter pills filter catalog items', async ({ page }) => {
    const filterPills = page.locator('.filter-pill');
    await expect(filterPills.first()).toBeVisible();

    // Click By-Products
    const byProductPill = filterPills.filter({ hasText: /By-Products/i });
    if (await byProductPill.isVisible()) {
      await byProductPill.click();
      await expect(byProductPill).toHaveClass(/active/);
    }

    // Switch back to All Categories
    const allPill = filterPills.filter({ hasText: /All Categories/i });
    await allPill.click();
    await expect(allPill).toHaveClass(/active/);
  });

  test('TC-PROD-04: Add product modal validates required fields', async ({ page }) => {
    await page.waitForSelector('tbody tr');
    const addBtn = page.locator('#btn-add-product');
    await expect(addBtn).toBeVisible();
    await addBtn.click();

    // Modal opens
    const modal = page.locator('.modal-container');
    await expect(modal).toBeVisible();
    await expect(modal.locator('h3')).toContainText(/Add New Product/i);

    // Clear name and submit
    const nameInput = modal.locator('input[formcontrolname="name"]');
    await nameInput.fill('');
    const submitBtn = modal.locator('button[type="submit"]');
    await submitBtn.click();

    // Verify modal error banner
    const modalError = modal.locator('.modal-alert-error');
    await expect(modalError).toBeVisible();
    await expect(modalError).toContainText(/required fields/i);

    // Close modal
    await modal.locator('.btn-modal-close').click();
    await expect(modal).not.toBeVisible();
  });

  test('TC-PROD-05: Create new product, edit it, and toggle status', async ({ page }) => {
    await page.waitForSelector('tbody tr');
    const addBtn = page.locator('#btn-add-product');
    await addBtn.click();

    const modal = page.locator('.modal-container');
    await expect(modal).toBeVisible();

    const testUnique = Date.now().toString().slice(-4);
    const testProductName = `QA Sona Masoori Test ${testUnique}`;

    // Verify Product Code is non-editable and auto-generated
    const codeInput = modal.locator('input[formcontrolname="productCode"]');
    await expect(codeInput).toHaveAttribute('readonly');
    const autoCode = await codeInput.inputValue();
    expect(autoCode).toMatch(/^PROD-\d+/i);

    // Fill remaining form fields
    await modal.locator('input[formcontrolname="name"]').fill(testProductName);
    await modal.locator('input[formcontrolname="bagWeightKg"]').fill('25');
    await modal.locator('input[formcontrolname="defaultRate"]').fill('1250');
    await modal.locator('select[formcontrolname="taxRatePercent"]').selectOption('5');

    // Submit
    await modal.locator('button[type="submit"]').click();
    await expect(modal).not.toBeVisible({ timeout: 10000 });

    // Verify product appears in table
    const searchInput = page.locator('#product-search-input');
    await searchInput.fill(testProductName);
    await page.waitForTimeout(500);

    const productRow = page.locator(`tr:has-text("${testProductName}")`);
    await expect(productRow).toBeVisible();
    await expect(productRow).toContainText('₹1,250.00');

    // Edit Product
    const editBtn = productRow.locator('.btn-action-edit');
    await editBtn.click();
    await expect(modal).toBeVisible();

    // Update rate
    await modal.locator('input[formcontrolname="defaultRate"]').fill('1300');
    await modal.locator('button[type="submit"]').click();
    await expect(modal).not.toBeVisible({ timeout: 10000 });

    // Verify updated rate
    await expect(productRow).toContainText('₹1,300.00');

    // Toggle Status
    const statusPill = productRow.locator('.status-pill');
    await expect(statusPill).toContainText('Active');
    await statusPill.click();

    // Confirm dialog if shown
    const confirmModal = page.locator('.confirm-dialog-modal, .confirm-modal, app-confirm-dialog');
    if (await confirmModal.locator('.btn-confirm, #confirm-dialog-btn').first().isVisible()) {
      await confirmModal.locator('.btn-confirm, #confirm-dialog-btn').first().click();
    }
    await page.waitForTimeout(500);
  });

  test('TC-PROD-06: Viewer role has read-only access and cannot see Add Product button', async ({ page }) => {
    await clearSession(page);
    await loginAs(page, TEST_USERS.viewer);
    await page.goto('/products');
    await page.waitForLoadState('domcontentloaded');

    await expect(page.locator('h1.page-title')).toBeVisible();
    const addBtn = page.locator('#btn-add-product');
    await expect(addBtn).not.toBeVisible();

    // Create New Bill button in products header should also not be visible for View-Only Admin
    await expect(page.locator('#btn-create-bill-from-products')).not.toBeVisible();

    const editBtns = page.locator('.btn-action-edit');
    expect(await editBtns.count()).toBe(0);

    // Clicking product row must NOT open edit modal for View-Only Admin
    const firstRow = page.locator('table.data-table tbody tr').first();
    await expect(firstRow).toBeVisible();
    await firstRow.click();
    await expect(page.locator('.modal-backdrop')).not.toBeVisible();
  });

  test('TC-PROD-07: Add product with grams unit and verify reflection in GST Invoices & Bill Invoices', async ({ page }) => {
    await page.waitForSelector('tbody tr');
    await page.locator('#btn-add-product').click();

    const modal = page.locator('.modal-container');
    await expect(modal).toBeVisible();

    const suffix = Date.now().toString().slice(-4);
    const gramsProductName = `QA Murmura Pouch ${suffix}`;

    // Verify loose Grams option updates pricing basis and disables bag weight
    await modal.locator('select[formcontrolname="unit"]').selectOption('G');
    await expect(modal.locator('.pricing-basis-tag')).toContainText('Basis: ₹ per g');
    await expect(modal.locator('select[formcontrolname="bagWeightUnit"]')).toHaveValue('g');
    await expect(modal.locator('select[formcontrolname="bagWeightUnit"]')).toBeDisabled();

    // Switch back to Bag and configure 500 g package weight
    await modal.locator('select[formcontrolname="unit"]').selectOption('BAG');
    await expect(modal.locator('.pricing-basis-tag')).toContainText('Basis: ₹ per Bag');
    await modal.locator('input[formcontrolname="name"]').fill(gramsProductName);
    await modal.locator('input[formcontrolname="bagWeightKg"]').fill('500');
    await modal.locator('select[formcontrolname="bagWeightUnit"]').selectOption('g');
    await modal.locator('input[formcontrolname="defaultRate"]').fill('65');
    await modal.locator('select[formcontrolname="taxRatePercent"]').selectOption('5');

    await modal.locator('button[type="submit"]').click();
    await expect(modal).not.toBeVisible({ timeout: 10000 });

    // Verify product appears in catalog table with "500 g / bag"
    const searchInput = page.locator('#product-search-input');
    await searchInput.fill(gramsProductName);
    await page.waitForTimeout(400);

    const productRow = page.locator(`tr:has-text("${gramsProductName}")`);
    await expect(productRow).toBeVisible();
    await expect(productRow).toContainText('500 g / bag');
    await expect(productRow).toContainText('₹65.00');
    await expect(productRow).toContainText('/ bag');

    // Re-open Edit modal to verify persistence of 500 + g
    await productRow.locator('.btn-action-edit').click();
    await expect(modal).toBeVisible();
    await expect(modal.locator('input[formcontrolname="bagWeightKg"]')).toHaveValue('500');
    await expect(modal.locator('select[formcontrolname="bagWeightUnit"]')).toHaveValue('g');
    await modal.locator('.btn-modal-close').click();
    await expect(modal).not.toBeVisible();

    // Verify reflection in GST Invoice creation (/invoices/new)
    await page.goto('/invoices/new');
    await page.waitForLoadState('domcontentloaded');

    const presetSelect = page.locator('.item-form-row').first().locator('select.form-select-sm');
    const optionLocator = presetSelect.locator('option', { hasText: gramsProductName });
    await expect(optionLocator).toHaveCount(1, { timeout: 10000 });
    await expect(optionLocator).toHaveAttribute('value', /.+/);
    const optionVal = (await optionLocator.getAttribute('value')) || '';
    await presetSelect.selectOption(optionVal);

    const firstItemRow = page.locator('.item-form-row').first();
    await expect(firstItemRow.locator('select[formcontrolname="unit"]')).toHaveValue('Bag');
    await expect(firstItemRow.locator('input[formcontrolname="uom"]')).toHaveValue('500');
    await expect(firstItemRow.locator('select[formcontrolname="uomUnit"]')).toHaveValue('g');
    await expect(page.locator('.bill-items-table tbody tr').first().locator('.col-uom')).toContainText('500g');

    // Verify reflection in Bill Invoice creation (/bill-invoices/create)
    await page.goto('/bill-invoices/create');
    await page.waitForLoadState('domcontentloaded');

    await page.locator('.btn-open-prod-picker').first().click();
    const pickerSearch = page.locator('.picker-search-input');
    await expect(pickerSearch).toBeVisible();
    await pickerSearch.fill(gramsProductName);

    const pickerItem = page.locator('.picker-product-item', { hasText: gramsProductName }).first();
    await expect(pickerItem).toBeVisible();
    await expect(pickerItem).toContainText('500g');
    await pickerItem.click();

    const billFirstRow = page.locator('.items-edit-table tbody tr').first();
    await expect(billFirstRow.locator('input.desc-input')).toHaveValue(`${gramsProductName} (500g)`);
    await expect(billFirstRow.locator('select')).toHaveValue('Bag');
    await expect(page.locator('.sample-bill-preview-sheet .sample-table tbody tr').first()).toContainText(`${gramsProductName} (500g)`);
  });
});

