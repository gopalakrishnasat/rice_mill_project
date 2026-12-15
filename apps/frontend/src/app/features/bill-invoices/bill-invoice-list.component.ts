import {
  Component,
  OnInit,
  signal,
  computed,
  inject,
  HostListener,
  ViewChild,
  ElementRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { BillInvoicesService } from '../../core/services/bill-invoices.service';
import { BillCustomersService } from '../../core/services/bill-customers.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { AuthService } from '../../core/services/auth.service';
import {
  IBillInvoice,
  ICustomer,
  PaymentStatus,
  UserRole,
} from '@rice-mill-project/shared-types';
import { RecordPaymentModalComponent } from '../../shared/components/record-payment-modal/record-payment-modal.component';

@Component({
  selector: 'app-bill-invoice-list',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    FormsModule,
    RecordPaymentModalComponent,
  ],
  templateUrl: './bill-invoice-list.component.html',
  styleUrls: ['./bill-invoice-list.component.scss'],
})
export class BillInvoiceListComponent implements OnInit {
  private readonly billInvoicesService = inject(BillInvoicesService);
  private readonly billCustomersService = inject(BillCustomersService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly authService = inject(AuthService);
  private readonly snackbar = inject(SnackbarService);

  @ViewChild('customerFilterInput') customerFilterInputRef?: ElementRef<HTMLInputElement>;

  readonly currentUser = this.authService.currentUser;
  readonly canManageBills = computed(() => {
    const role = this.currentUser()?.role;
    return role === UserRole.SUPER_ADMIN || role === UserRole.ADMIN;
  });

  readonly bills = signal<IBillInvoice[]>([]);
  readonly customers = signal<ICustomer[]>([]);
  readonly isLoading = signal<boolean>(true);
  readonly searchQuery = signal<string>('');
  readonly selectedCustomerId = signal<string>('');
  readonly selectedPaymentFilter = signal<'ALL' | PaymentStatus>('ALL');
  readonly startDate = signal<string>('');
  readonly endDate = signal<string>('');

  // Payment Modals State
  readonly selectedBillForPayment = signal<IBillInvoice | null>(null);

  // Table Pagination Signals
  readonly currentPage = signal<number>(1);
  readonly pageSize = signal<number>(25);

  // Searchable Customer Filter State
  readonly isCustomerFilterOpen = signal<boolean>(false);
  readonly customerFilterSearch = signal<string>('');

  readonly selectedCustomerObj = computed(() => {
    return this.customers().find((c) => c.id === this.selectedCustomerId());
  });

  readonly filteredCustomersForFilter = computed(() => {
    const query = this.customerFilterSearch().toLowerCase().trim();
    const list = this.customers();
    if (!query) return list;
    return list.filter((c) => {
      const name = (c.companyName || '').toLowerCase();
      const code = (c.customerCode || '').toLowerCase();
      const mobile = (c.mobile || '').toLowerCase();
      const city = (c.billingAddress?.city || '').toLowerCase();
      return name.includes(query) || code.includes(query) || mobile.includes(query) || city.includes(query);
    });
  });

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (!target.closest('.customer-filter-dropdown-wrapper')) {
      this.isCustomerFilterOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.isCustomerFilterOpen.set(false);
  }

  readonly totalBillsCount = computed(() => this.bills().length);
  readonly totalBilledAmount = computed(() =>
    this.bills().reduce((sum, b) => sum + (b.totalAmount || 0), 0),
  );
  readonly totalPaidAmount = computed(() =>
    this.bills().reduce((sum, b) => sum + (b.paidAmount || 0), 0),
  );
  readonly totalDiscountAmount = computed(() =>
    this.bills().reduce((sum, b) => sum + (b.settlementDiscount || 0), 0),
  );
  readonly totalPendingDue = computed(() =>
    this.bills().reduce((sum, b) => sum + (b.balanceAmount || 0), 0),
  );

  // Pagination Computations
  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.bills().length / this.pageSize())),
  );

  readonly pagesArray = computed(() =>
    Array.from({ length: this.totalPages() }, (_, i) => i + 1),
  );

  readonly pagedBills = computed(() => {
    const page = Math.min(this.currentPage(), this.totalPages());
    const size = this.pageSize();
    const start = (page - 1) * size;
    return this.bills().slice(start, start + size);
  });

  readonly paginationInfo = computed(() => {
    const total = this.bills().length;
    if (total === 0) {
      return { start: 0, end: 0, total: 0 };
    }
    const page = Math.min(this.currentPage(), this.totalPages());
    const size = this.pageSize();
    const start = (page - 1) * size + 1;
    const end = Math.min(page * size, total);
    return { start, end, total };
  });

  ngOnInit(): void {
    this.loadCustomers();
    this.loadBills();
  }

  loadCustomers(): void {
    this.billCustomersService.getCustomers().subscribe({
      next: (data) => this.customers.set(data),
      error: (err) => console.error('Failed to load bill customers for filter:', err),
    });
  }

  loadBills(): void {
    this.isLoading.set(true);
    const payStatus = this.selectedPaymentFilter();
    this.billInvoicesService
      .getBills({
        search: this.searchQuery().trim() || undefined,
        customerId: this.selectedCustomerId() || undefined,
        startDate: this.startDate() || undefined,
        endDate: this.endDate() || undefined,
        paymentStatus: payStatus === 'ALL' ? undefined : payStatus,
      })
      .subscribe({
        next: (data) => {
          this.bills.set(data);
          if (this.currentPage() > this.totalPages()) {
            this.currentPage.set(this.totalPages());
          }
          this.isLoading.set(false);
        },
        error: (err) => {
          console.error('Failed to load bill invoices:', err);
          this.snackbar.error('Failed to load bill invoices.');
          this.isLoading.set(false);
        },
      });
  }

  onPaymentFilterChange(status: 'ALL' | 'UNPAID' | 'PARTIAL' | 'PAID'): void {
    this.selectedPaymentFilter.set(status as 'ALL' | PaymentStatus);
    this.currentPage.set(1);
    this.loadBills();
  }

  onSearch(): void {
    this.currentPage.set(1);
    this.loadBills();
  }

  toggleCustomerFilter(event?: MouseEvent): void {
    if (event) event.stopPropagation();
    const nextState = !this.isCustomerFilterOpen();
    this.isCustomerFilterOpen.set(nextState);
    if (nextState) {
      this.customerFilterSearch.set('');
      setTimeout(() => this.customerFilterInputRef?.nativeElement.focus(), 60);
    }
  }

  selectCustomerFilter(customerId: string): void {
    this.selectedCustomerId.set(customerId);
    this.isCustomerFilterOpen.set(false);
    this.currentPage.set(1);
    this.loadBills();
  }

  clearCustomerFilter(event?: MouseEvent): void {
    if (event) event.stopPropagation();
    this.selectedCustomerId.set('');
    this.isCustomerFilterOpen.set(false);
    this.currentPage.set(1);
    this.loadBills();
  }

  clearFilters(): void {
    this.searchQuery.set('');
    this.selectedCustomerId.set('');
    this.customerFilterSearch.set('');
    this.isCustomerFilterOpen.set(false);
    this.selectedPaymentFilter.set('ALL');
    this.startDate.set('');
    this.endDate.set('');
    this.currentPage.set(1);
    this.loadBills();
  }

  goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages()) {
      this.currentPage.set(page);
    }
  }

  nextPage(): void {
    if (this.currentPage() < this.totalPages()) {
      this.currentPage.update((p) => p + 1);
    }
  }

  prevPage(): void {
    if (this.currentPage() > 1) {
      this.currentPage.update((p) => p - 1);
    }
  }

  setPageSize(size: number): void {
    this.pageSize.set(Number(size) || 25);
    this.currentPage.set(1);
  }

  openPaymentModal(bill: IBillInvoice): void {
    if (!this.canManageBills()) {
      this.snackbar.error('Access denied: You do not have permission to record payments.');
      return;
    }
    this.selectedBillForPayment.set(bill);
  }

  closePaymentModal(): void {
    this.selectedBillForPayment.set(null);
  }

  onPaymentRecorded(): void {
    this.selectedBillForPayment.set(null);
    this.loadBills();
  }

  getDownloadUrl(id: string): string {
    return this.billInvoicesService.getBillDownloadUrl(id);
  }

  getBuyerCustomerId(bill: IBillInvoice): string | null {
    const rawId = bill.customerId as unknown;
    let resolvedId = '';
    if (typeof rawId === 'string' && rawId.trim()) {
      resolvedId = rawId.trim();
    } else if (rawId && typeof rawId === 'object') {
      const objId = (rawId as { id?: string; _id?: string }).id || (rawId as { _id?: string })._id;
      if (objId) resolvedId = String(objId).trim();
    }

    const billCustomers = this.customers();
    if (resolvedId) {
      if (billCustomers.length === 0 || billCustomers.some((c) => c.id === resolvedId)) {
        return resolvedId;
      }
    }

    const name = bill.customerSnapshot?.companyName?.trim().toLowerCase();
    if (!name) return null;
    const match = billCustomers.find(
      (c) => c.companyName?.trim().toLowerCase() === name,
    );
    return match?.id || null;
  }

  getDownloadFilename(billNumber?: string): string {
    return this.billInvoicesService.getBillDownloadFilename(billNumber);
  }

  onDownloadClick(bill: IBillInvoice): void {
    this.snackbar.success(`Bill Invoice download started: ${this.getDownloadFilename(bill.billNumber)}`);
  }

  async deleteBill(bill: IBillInvoice): Promise<void> {
    if (!this.canManageBills()) {
      this.snackbar.error('Access denied: You do not have permission to delete bill invoices.');
      return;
    }
    if ((bill.paidAmount || 0) > 0 || (bill.settlementDiscount || 0) > 0) {
      this.snackbar.error('Cannot delete a bill invoice that has recorded payments or discounts.');
      return;
    }

    const confirmed = await this.confirmDialog.confirm({
      title: 'Delete Bill Invoice',
      message: `Are you sure you want to delete bill "${bill.billNumber}" for ${bill.customerSnapshot?.companyName || 'Buyer'}? This action cannot be undone.`,
      confirmText: 'Delete',
      type: 'danger',
    });

    if (!confirmed) return;

    this.billInvoicesService.deleteBill(bill.id).subscribe({
      next: () => {
        this.snackbar.success(`Bill invoice ${bill.billNumber} deleted successfully.`);
        this.bills.update((list) => list.filter((item) => item.id !== bill.id));
        if (this.currentPage() > this.totalPages()) {
          this.currentPage.set(this.totalPages());
        }
      },
      error: (err) => {
        console.error('Failed to delete bill invoice:', err);
        const errorMsg =
          err.status === 403
            ? (err.error?.message || 'Access denied: You do not have permission to delete bill invoices.')
            : (err.error?.message || 'Failed to delete bill invoice.');
        this.snackbar.error(errorMsg);
      },
    });
  }
}
