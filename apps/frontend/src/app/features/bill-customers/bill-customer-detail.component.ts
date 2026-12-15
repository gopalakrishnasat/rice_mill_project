import {
  Component,
  OnInit,
  signal,
  computed,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import {
  ReactiveFormsModule,
  FormBuilder,
  FormGroup,
  Validators,
  FormsModule,
} from '@angular/forms';
import { BillCustomersService } from '../../core/services/bill-customers.service';
import { BillInvoicesService } from '../../core/services/bill-invoices.service';
import { AuthService } from '../../core/services/auth.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import {
  ICustomer,
  ICustomerLedgerEntry,
  IBillInvoice,
  IBillPaymentReceipt,
  UpdateCustomerDto,
  RecordPaymentDto,
  PaymentMode,
  PaymentStatus,
  UserRole,
  getStateCodeFromName,
  getStateNameFromCode,
  toSignedOpeningBalance,
} from '@rice-mill-project/shared-types';
import { RecordPaymentModalComponent } from '../../shared/components/record-payment-modal/record-payment-modal.component';

@Component({
  selector: 'app-bill-customer-detail',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    ReactiveFormsModule,
    FormsModule,
    RecordPaymentModalComponent,
  ],
  templateUrl: './bill-customer-detail.component.html',
  styleUrls: ['../customers/customer-detail.component.scss'],
})
export class BillCustomerDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  private readonly billCustomersService = inject(BillCustomersService);
  private readonly billInvoicesService = inject(BillInvoicesService);
  private readonly authService = inject(AuthService);
  private readonly confirmDialogService = inject(ConfirmDialogService);
  private readonly snackbarService = inject(SnackbarService);

  readonly currentUser = this.authService.currentUser;
  readonly isSuperAdmin = this.authService.isSuperAdmin;
  readonly canManageCustomers = computed(() => {
    const role = this.currentUser()?.role;
    return role === UserRole.SUPER_ADMIN || role === UserRole.ADMIN;
  });

  // State Signals
  readonly customerId = signal<string>('');
  readonly customer = signal<ICustomer | null>(null);
  readonly ledger = signal<ICustomerLedgerEntry[]>([]);
  readonly bills = signal<IBillInvoice[]>([]);
  readonly billReceipts = signal<IBillPaymentReceipt[]>([]);
  readonly isLoading = signal<boolean>(true);
  readonly isLedgerLoading = signal<boolean>(false);
  readonly isBillsLoading = signal<boolean>(false);
  readonly activeTab = signal<'LEDGER' | 'INVOICES' | 'PAYMENTS'>('LEDGER');

  // Edit Modal State & Form
  readonly showEditModal = signal<boolean>(false);
  readonly isSubmittingEdit = signal<boolean>(false);
  editCustomerForm!: FormGroup;

  // Single Bill Payment Modal State
  readonly showPaymentModal = signal<boolean>(false);
  readonly selectedBillForPayment = signal<IBillInvoice | null>(null);

  // Lump-Sum Account Payment Modal State (FIFO Auto-Knock-off with Per-Bill Discounts)
  readonly showLumpSumPaymentModal = signal<boolean>(false);
  readonly showLumpSumConfirmModal = signal<boolean>(false);
  readonly isSubmittingLumpSum = signal<boolean>(false);
  readonly lumpSumEnteredAmount = signal<number>(0);
  readonly lumpSumDiscounts = signal<Record<string, string>>({});
  lumpSumPaymentForm!: FormGroup;

  // Pagination State Signals per Tab
  readonly ledgerPage = signal<number>(1);
  readonly ledgerPageSize = signal<number>(10);
  readonly billsPage = signal<number>(1);
  readonly billsPageSize = signal<number>(10);
  readonly paymentsPage = signal<number>(1);
  readonly paymentsPageSize = signal<number>(10);

  readonly companyInitials = computed(() => {
    const name = this.customer()?.companyName || 'BB';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  });

  readonly totalBilled = computed(() => this.customer()?.totalBilled || 0);
  readonly totalPaid = computed(() => this.customer()?.totalPaid || 0);
  readonly totalDiscount = computed(() =>
    Number(
      this.bills()
        .reduce((sum, bill) => sum + (bill.settlementDiscount || 0), 0)
        .toFixed(2),
    ),
  );
  readonly currentBalance = computed(() => this.customer()?.currentBalance || 0);

  readonly ledgerTotalDebit = computed(() =>
    this.ledger().reduce((sum, item) => sum + (item.debit || 0), 0),
  );
  readonly ledgerTotalCredit = computed(() =>
    this.ledger().reduce((sum, item) => sum + (item.credit || 0), 0),
  );

  readonly paymentRecords = computed(() =>
    this.billReceipts().map((rec) => ({
      id: rec.id,
      receiptNumber: rec.receiptNumber,
      paymentDate: rec.paymentDate,
      description: `Payment Received (${rec.paymentMode}${rec.transactionReference ? ' - ' + rec.transactionReference : ''})${rec.notes ? ' — ' + rec.notes : ''}`,
      amount: rec.amount || 0,
      discountGiven: rec.discountGiven || 0,
    })),
  );

  // Pagination Computeds
  readonly ledgerTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.ledger().length / this.ledgerPageSize())),
  );
  readonly pagedLedger = computed(() =>
    this.paginateSlice(this.ledger(), this.ledgerPage(), this.ledgerPageSize()),
  );
  readonly ledgerPaginationInfo = computed(() =>
    this.buildPaginationInfo(this.ledger().length, this.ledgerPage(), this.ledgerPageSize()),
  );
  readonly ledgerPagesArray = computed(() =>
    Array.from({ length: this.ledgerTotalPages() }, (_, i) => i + 1),
  );

  readonly billsTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.bills().length / this.billsPageSize())),
  );
  readonly pagedBills = computed(() =>
    this.paginateSlice(this.bills(), this.billsPage(), this.billsPageSize()),
  );
  readonly billsPaginationInfo = computed(() =>
    this.buildPaginationInfo(this.bills().length, this.billsPage(), this.billsPageSize()),
  );
  readonly billsPagesArray = computed(() =>
    Array.from({ length: this.billsTotalPages() }, (_, i) => i + 1),
  );

  readonly paymentsTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.paymentRecords().length / this.paymentsPageSize())),
  );
  readonly pagedPayments = computed(() =>
    this.paginateSlice(
      this.paymentRecords(),
      this.paymentsPage(),
      this.paymentsPageSize(),
    ),
  );
  readonly paymentsPaginationInfo = computed(() =>
    this.buildPaginationInfo(
      this.paymentRecords().length,
      this.paymentsPage(),
      this.paymentsPageSize(),
    ),
  );
  readonly paymentsPagesArray = computed(() =>
    Array.from({ length: this.paymentsTotalPages() }, (_, i) => i + 1),
  );

  // FIFO Pending Bills (date ascending, tie-break by createdAt ascending)
  readonly lumpSumPendingInvoices = computed(() =>
    this.bills()
      .filter(
        (b) =>
          b.paymentStatus !== PaymentStatus.PAID &&
          (b.balanceAmount || 0) > 0,
      )
      .sort((a, b) => {
        const diff = new Date(a.date).getTime() - new Date(b.date).getTime();
        if (diff !== 0) return diff;
        return (
          new Date(a.createdAt || 0).getTime() -
          new Date(b.createdAt || 0).getTime()
        );
      }),
  );

  readonly lumpSumInvalidDiscountInfo = computed(() => {
    const discountsMap = this.lumpSumDiscounts();
    const pendingList = this.lumpSumPendingInvoices();
    const errorIds = new Set<string>();
    let firstMessage = '';

    for (const bill of pendingList) {
      const rawDisc = discountsMap[bill.id];
      if (rawDisc !== undefined && rawDisc !== '') {
        const enteredDisc = Number(Number(rawDisc).toFixed(2)) || 0;
        const currentDue = Number((bill.balanceAmount || 0).toFixed(2));
        if (enteredDisc > currentDue) {
          errorIds.add(bill.id);
          if (!firstMessage) {
            firstMessage = `Discount for bill ${bill.billNumber} (₹${enteredDisc.toFixed(2)}) exceeds pending due of ₹${currentDue.toFixed(2)}.`;
          }
        }
      }
    }

    return {
      hasError: errorIds.size > 0,
      message: firstMessage,
      errorIds,
    };
  });

  readonly hasInvalidLumpSumDiscount = computed(
    () => this.lumpSumInvalidDiscountInfo().hasError,
  );
  readonly invalidDiscountErrorMessage = computed(
    () => this.lumpSumInvalidDiscountInfo().message,
  );

  readonly lumpSumPreview = computed(() => {
    const totalPayment = this.lumpSumEnteredAmount() || 0;
    let remaining = totalPayment;
    const billsList = this.lumpSumPendingInvoices();
    const discountsMap = this.lumpSumDiscounts();
    let totalDiscountsGiven = 0;

    const items = billsList.map((bill) => {
      const balance = Number((bill.balanceAmount || 0).toFixed(2));
      const rawDisc = discountsMap[bill.id];
      const requestedDiscount =
        rawDisc !== undefined && rawDisc !== ''
          ? Math.max(0, Number(Number(rawDisc).toFixed(2)) || 0)
          : 0;
      const discount = Math.min(balance, requestedDiscount);
      totalDiscountsGiven = Number((totalDiscountsGiven + discount).toFixed(2));

      const balanceAfterDiscount = Number(
        Math.max(0, balance - discount).toFixed(2),
      );
      const allocated =
        remaining > 0
          ? Number(Math.min(balanceAfterDiscount, remaining).toFixed(2))
          : 0;
      const remainingBalance = Number(
        Math.max(0, balanceAfterDiscount - allocated).toFixed(2),
      );

      let newStatus: PaymentStatus = bill.paymentStatus;
      if (allocated > 0 || discount > 0) {
        newStatus =
          remainingBalance === 0 ? PaymentStatus.PAID : PaymentStatus.PARTIAL;
      }

      if (remaining > 0) {
        remaining = Number(Math.max(0, remaining - allocated).toFixed(2));
      }

      return {
        id: bill.id,
        billNumber: bill.billNumber,
        date: bill.date,
        totalAmount: bill.totalAmount,
        previousBalance: balance,
        discountAmount: discount,
        allocatedAmount: allocated,
        newBalance: remainingBalance,
        newStatus,
      };
    });

    const totalAllocated = Number((totalPayment - remaining).toFixed(2));
    const totalPendingBillsDue = billsList.reduce(
      (sum, b) => sum + (b.balanceAmount || 0),
      0,
    );
    const openingReceivableDue = Math.max(
      0,
      Number(((this.currentBalance() || 0) - totalPendingBillsDue).toFixed(2)),
    );
    const openingBalanceSettled = Number(
      Math.min(openingReceivableDue, remaining).toFixed(2),
    );
    const advanceCredit = Number(
      Math.max(0, remaining - openingBalanceSettled).toFixed(2),
    );
    const totalSettled = Number(
      (totalAllocated + totalDiscountsGiven).toFixed(2),
    );
    const coveredItems = items.filter(
      (x) => x.allocatedAmount > 0 || x.discountAmount > 0,
    );

    return {
      items: coveredItems,
      totalPayment,
      totalDiscountsGiven,
      totalAllocated,
      totalSettled,
      openingBalanceSettled,
      advanceCredit,
      fullyPaidCount: items.filter((x) => x.newStatus === PaymentStatus.PAID)
        .length,
      affectedCount: coveredItems.length,
    };
  });

  ngOnInit(): void {
    this.initForms();
    this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (id) {
        this.customerId.set(id);
        this.loadCustomerData(id);
      }
    });
  }

  private initForms(): void {
    this.editCustomerForm = this.fb.group({
      companyName: ['', [Validators.required, Validators.minLength(2)]],
      contactPerson: [''],
      mobile: ['', [Validators.required, Validators.minLength(10), Validators.pattern(/^[0-9+\-\s()]{10,16}$/)]],
      email: ['', [Validators.email]],
      gstin: [''],
      pan: [''],
      line1: ['', [Validators.required]],
      line2: [''],
      city: ['', [Validators.required]],
      state: ['Karnataka', [Validators.required]],
      stateCode: ['29'],
      pincode: ['', [Validators.required, Validators.pattern('^[0-9]{6}$')]],
      openingBalanceAmount: [0, [Validators.min(0)]],
      openingBalanceType: ['DR'],
      notes: [''],
    });

    this.editCustomerForm.get('gstin')?.valueChanges.subscribe((val: string) => {
      if (val && val.length >= 2) {
        const prefix = val.substring(0, 2);
        const stateName = getStateNameFromCode(prefix);
        if (stateName) {
          this.editCustomerForm.patchValue(
            { stateCode: prefix, state: stateName },
            { emitEvent: false },
          );
        }
      }
    });

    this.lumpSumPaymentForm = this.fb.group({
      amount: [null, [Validators.required, Validators.min(1)]],
      paymentDate: [
        new Date().toISOString().split('T')[0],
        [Validators.required],
      ],
      paymentMode: [PaymentMode.NEFT_RTGS, [Validators.required]],
      transactionReference: [''],
      notes: [''],
    });

    this.lumpSumPaymentForm.get('amount')?.valueChanges.subscribe((val) => {
      const num = Number(val);
      this.lumpSumEnteredAmount.set(isNaN(num) || num < 0 ? 0 : num);
    });
  }

  loadCustomerData(id: string): void {
    this.isLoading.set(true);
    this.billCustomersService.getCustomerById(id).subscribe({
      next: (cust) => {
        this.customer.set(cust);
        this.isLoading.set(false);
        this.loadLedger(id);
        this.loadBills(id);
        this.loadReceipts(id);
      },
      error: (err) => {
        console.error('Failed to load bill customer profile:', err);
        this.isLoading.set(false);
        this.snackbarService.error('Failed to load bill customer profile.');
        this.router.navigate(['/bill-customers'], { replaceUrl: true });
      },
    });
  }

  loadLedger(id: string): void {
    this.isLedgerLoading.set(true);
    this.billCustomersService.getCustomerLedger(id).subscribe({
      next: (entries) => {
        this.ledger.set(entries || []);
        this.ledgerPage.set(1);
        this.isLedgerLoading.set(false);
      },
      error: () => {
        this.isLedgerLoading.set(false);
      },
    });
  }

  loadBills(id: string): void {
    this.isBillsLoading.set(true);
    this.billInvoicesService.getBills({ customerId: id }).subscribe({
      next: (data) => {
        this.bills.set(data || []);
        this.billsPage.set(1);
        this.isBillsLoading.set(false);
      },
      error: () => {
        this.isBillsLoading.set(false);
      },
    });
  }

  loadReceipts(id: string): void {
    this.billInvoicesService.getAllBillPayments(id).subscribe({
      next: (data) => {
        this.billReceipts.set(data || []);
        this.paymentsPage.set(1);
      },
    });
  }

  async toggleStatus(): Promise<void> {
    const cust = this.customer();
    if (!cust || !this.canManageCustomers()) return;

    const nextStatus = !cust.isActive;
    const confirmed = await this.confirmDialogService.confirm({
      title: nextStatus ? 'Activate Buyer Account' : 'Deactivate Buyer Account',
      message: `Are you sure you want to mark "${cust.companyName}" as ${nextStatus ? 'ACTIVE' : 'INACTIVE'}?`,
      confirmText: nextStatus ? 'Activate' : 'Deactivate',
      type: nextStatus ? 'info' : 'warning',
    });

    if (!confirmed) return;

    this.billCustomersService
      .toggleCustomerStatus(cust.id, nextStatus)
      .subscribe({
        next: (updated) => {
          this.customer.set(updated);
          this.snackbarService.success(
            `Buyer account marked as ${updated.isActive ? 'Active' : 'Inactive'}.`,
          );
        },
        error: () => {
          this.snackbarService.error('Failed to update buyer status.');
        },
      });
  }

  openEditModal(): void {
    const cust = this.customer();
    if (!cust) return;
    this.editCustomerForm.patchValue({
      companyName: cust.companyName,
      contactPerson: cust.contactPerson || '',
      mobile: cust.mobile,
      email: cust.email || '',
      gstin: cust.gstin || '',
      pan: cust.pan || '',
      line1: cust.billingAddress?.line1 || '',
      line2: cust.billingAddress?.line2 || '',
      city: cust.billingAddress?.city || '',
      state: cust.billingAddress?.state || '',
      stateCode: cust.billingAddress?.stateCode || '',
      pincode: cust.billingAddress?.pincode || '',
      openingBalanceAmount: Math.abs(cust.openingBalance || 0),
      openingBalanceType: (cust.openingBalance || 0) < 0 ? 'CR' : 'DR',
      notes: cust.notes || '',
    });
    this.showEditModal.set(true);
  }

  closeEditModal(): void {
    this.showEditModal.set(false);
  }

  onEditSubmit(): void {
    const cust = this.customer();
    if (!cust || this.editCustomerForm.invalid) {
      this.editCustomerForm.markAllAsTouched();
      return;
    }

    const v = this.editCustomerForm.value;
    const dto: UpdateCustomerDto = {
      companyName: v.companyName?.trim(),
      contactPerson: v.contactPerson?.trim() || undefined,
      mobile: v.mobile?.trim(),
      email: v.email?.trim() || undefined,
      gstin: v.gstin?.trim().toUpperCase() || undefined,
      pan: v.pan?.trim().toUpperCase() || undefined,
      billingAddress: {
        line1: v.line1?.trim(),
        line2: v.line2?.trim() || undefined,
        city: v.city?.trim(),
        state: v.state?.trim(),
        stateCode: v.stateCode?.trim() || getStateCodeFromName(v.state) || '29',
        pincode: v.pincode?.trim(),
      },
      openingBalance: toSignedOpeningBalance(v.openingBalanceAmount, v.openingBalanceType),
      notes: v.notes?.trim() || undefined,
    };

    this.isSubmittingEdit.set(true);
    this.billCustomersService.updateCustomer(cust.id, dto).subscribe({
      next: (updated) => {
        this.customer.set(updated);
        this.isSubmittingEdit.set(false);
        this.showEditModal.set(false);
        this.loadLedger(cust.id);
        this.snackbarService.success('Buyer profile updated successfully.');
      },
      error: (err) => {
        this.isSubmittingEdit.set(false);
        this.snackbarService.error(
          err.error?.message || 'Failed to update buyer profile.',
        );
      },
    });
  }

  createNewBill(): void {
    const id = this.customerId();
    this.router.navigate(['/bill-invoices/create'], {
      queryParams: { customerId: id },
    });
  }

  printLedger(): void {
    this.router.navigate(['/bill-customers', this.customerId(), 'statement']);
  }

  downloadBillPdf(bill: IBillInvoice): void {
    this.billInvoicesService.downloadBillDirectly(bill.id, bill.billNumber);
    this.snackbarService.success(`Downloading PDF for ${bill.billNumber}...`);
  }

  printBill(bill: IBillInvoice): void {
    this.router.navigate(['/bill-invoices', bill.id, 'print']);
  }

  editBill(bill: IBillInvoice): void {
    this.router.navigate(['/bill-invoices', bill.id, 'edit']);
  }

  openPaymentModal(bill: IBillInvoice): void {
    this.selectedBillForPayment.set(bill);
    this.showPaymentModal.set(true);
  }

  closePaymentModal(): void {
    this.showPaymentModal.set(false);
    this.selectedBillForPayment.set(null);
  }

  onSingleBillPaymentRecorded(): void {
    this.closePaymentModal();
    const id = this.customerId();
    if (id) {
      this.loadCustomerData(id);
    }
  }

  // Lump-Sum Allocation Methods
  openLumpSumPaymentModal(): void {
    this.lumpSumDiscounts.set({});
    this.lumpSumPaymentForm.reset({
      amount: null,
      paymentDate: new Date().toISOString().split('T')[0],
      paymentMode: PaymentMode.NEFT_RTGS,
      transactionReference: '',
      notes: '',
    });
    this.lumpSumEnteredAmount.set(0);
    this.showLumpSumPaymentModal.set(true);
  }

  closeLumpSumPaymentModal(): void {
    this.showLumpSumPaymentModal.set(false);
    this.showLumpSumConfirmModal.set(false);
  }

  setQuickLumpSumAmount(amount: number): void {
    const val = Number(amount.toFixed(2));
    this.lumpSumPaymentForm.patchValue({ amount: val });
    this.lumpSumEnteredAmount.set(val);
  }

  setLumpSumBillDiscount(billId: string, val: string): void {
    this.lumpSumDiscounts.update((prev) => ({
      ...prev,
      [billId]: val,
    }));
  }

  isBillDiscountExceeded(billId: string): boolean {
    return this.lumpSumInvalidDiscountInfo().errorIds.has(billId);
  }

  trackByBillId(_: number, item: { id: string }): string {
    return item.id;
  }

  onLumpSumSubmit(): void {
    if (
      this.lumpSumPaymentForm.invalid ||
      this.lumpSumEnteredAmount() <= 0 ||
      this.hasInvalidLumpSumDiscount()
    ) {
      this.lumpSumPaymentForm.markAllAsTouched();
      return;
    }
    this.showLumpSumConfirmModal.set(true);
  }

  cancelLumpSumConfirmation(): void {
    this.showLumpSumConfirmModal.set(false);
  }

  proceedLumpSumSubmit(): void {
    const custId = this.customerId();
    if (!custId || this.isSubmittingLumpSum()) return;

    const v = this.lumpSumPaymentForm.value;
    const discountsMap = this.lumpSumDiscounts();
    const discounts = this.lumpSumPendingInvoices()
      .map((bill) => {
        const discVal = Number(discountsMap[bill.id]);
        return !isNaN(discVal) && discVal > 0
          ? { invoiceId: bill.id, discount: Number(discVal.toFixed(2)) }
          : null;
      })
      .filter((x): x is { invoiceId: string; discount: number } => x !== null);

    const dto: RecordPaymentDto = {
      amount: Number(Number(v.amount).toFixed(2)),
      paymentDate: v.paymentDate,
      paymentMode: v.paymentMode,
      transactionReference: v.transactionReference?.trim() || undefined,
      notes: v.notes?.trim() || undefined,
      discounts: discounts.length > 0 ? discounts : undefined,
    };

    this.isSubmittingLumpSum.set(true);
    this.billInvoicesService.allocateCustomerPayment(custId, dto).subscribe({
      next: (res) => {
        this.isSubmittingLumpSum.set(false);
        this.closeLumpSumPaymentModal();
        this.snackbarService.success(
          `Allocated ₹${dto.amount.toFixed(2)} across ${res.allocations.length} bill(s). Receipt ${res.receipt.receiptNumber} generated!`,
        );
        this.loadCustomerData(custId);
      },
      error: (err) => {
        this.isSubmittingLumpSum.set(false);
        this.snackbarService.error(
          err.error?.message || 'Failed to allocate lump-sum bill payment.',
        );
      },
    });
  }

  getPaymentModeLabel(mode: PaymentMode | null | undefined): string {
    switch (mode) {
      case PaymentMode.NEFT_RTGS:
        return 'Bank Transfer (NEFT / RTGS / IMPS)';
      case PaymentMode.UPI:
        return 'UPI / QR Code';
      case PaymentMode.CHEQUE:
        return 'Cheque';
      case PaymentMode.CASH:
        return 'Cash';
      default:
        return mode || '';
    }
  }

  copyToClipboard(text: string, label: string): void {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(() => {
      this.snackbarService.success(`${label} copied to clipboard!`);
    });
  }

  // Pagination Methods
  setLedgerPage(p: number): void {
    this.ledgerPage.set(p);
  }
  prevLedgerPage(): void {
    if (this.ledgerPage() > 1) this.ledgerPage.update((p) => p - 1);
  }
  nextLedgerPage(): void {
    if (this.ledgerPage() < this.ledgerTotalPages())
      this.ledgerPage.update((p) => p + 1);
  }
  setLedgerPageSize(size: number): void {
    this.ledgerPageSize.set(Number(size) || 10);
    this.ledgerPage.set(1);
  }

  setBillsPage(p: number): void {
    this.billsPage.set(p);
  }
  prevBillsPage(): void {
    if (this.billsPage() > 1) this.billsPage.update((p) => p - 1);
  }
  nextBillsPage(): void {
    if (this.billsPage() < this.billsTotalPages())
      this.billsPage.update((p) => p + 1);
  }
  setBillsPageSize(size: number): void {
    this.billsPageSize.set(Number(size) || 10);
    this.billsPage.set(1);
  }

  setPaymentsPage(p: number): void {
    this.paymentsPage.set(p);
  }
  prevPaymentsPage(): void {
    if (this.paymentsPage() > 1) this.paymentsPage.update((p) => p - 1);
  }
  nextPaymentsPage(): void {
    if (this.paymentsPage() < this.paymentsTotalPages())
      this.paymentsPage.update((p) => p + 1);
  }
  setPaymentsPageSize(size: number): void {
    this.paymentsPageSize.set(Number(size) || 10);
    this.paymentsPage.set(1);
  }

  private paginateSlice<T>(items: T[], page: number, pageSize: number): T[] {
    const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }

  private buildPaginationInfo(
    total: number,
    page: number,
    pageSize: number,
  ): { start: number; end: number; total: number } {
    if (total === 0) return { start: 0, end: 0, total: 0 };
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    return {
      start: (safePage - 1) * pageSize + 1,
      end: Math.min(safePage * pageSize, total),
      total,
    };
  }
}
