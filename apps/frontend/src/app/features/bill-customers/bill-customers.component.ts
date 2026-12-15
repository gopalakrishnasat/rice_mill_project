import {
  Component,
  OnInit,
  signal,
  computed,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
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
import {
  ICustomer,
  IBillInvoice,
  CreateCustomerDto,
  UserRole,
  getStateNameFromCode,
  getStateCodeFromName,
  toSignedOpeningBalance,
} from '@rice-mill-project/shared-types';

@Component({
  selector: 'app-bill-customers',
  standalone: true,
  imports: [CommonModule, RouterModule, ReactiveFormsModule, FormsModule],
  templateUrl: './bill-customers.component.html',
  styleUrls: ['../customers/customers.component.scss'],
})
export class BillCustomersComponent implements OnInit {
  private readonly billCustomersService = inject(BillCustomersService);
  private readonly billInvoicesService = inject(BillInvoicesService);
  private readonly authService = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);

  readonly currentUser = this.authService.currentUser;
  readonly isSuperAdmin = this.authService.isSuperAdmin;
  readonly canManageCustomers = computed(() => {
    const role = this.currentUser()?.role;
    return role === UserRole.SUPER_ADMIN || role === UserRole.ADMIN;
  });

  // State Signals
  readonly customers = signal<ICustomer[]>([]);
  readonly bills = signal<IBillInvoice[]>([]);
  readonly isLoading = signal<boolean>(true);
  readonly searchQuery = signal<string>('');
  readonly activeFilter = signal<'ALL' | 'DUE' | 'CLEAR'>('ALL');

  // Create Modal
  readonly showCreateModal = signal<boolean>(false);
  readonly isSubmitting = signal<boolean>(false);
  customerForm!: FormGroup;

  // Alert Message
  readonly alertMessage = signal<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Derived Metrics
  readonly totalCustomers = computed(() => this.customers().length);
  readonly totalBilledVolume = computed(() =>
    Number(
      this.customers()
        .reduce((sum, c) => sum + (c.totalBilled || 0), 0)
        .toFixed(2),
    ),
  );
  readonly totalOutstanding = computed(() =>
    this.customers().reduce(
      (sum, c) => sum + (c.currentBalance > 0 ? c.currentBalance : 0),
      0,
    ),
  );
  readonly buyersWithDueCount = computed(
    () => this.customers().filter((c) => (c.currentBalance || 0) > 0).length,
  );
  readonly totalCollectedVolume = computed(() =>
    Number(
      this.customers()
        .reduce((sum, c) => sum + (c.totalPaid || 0), 0)
        .toFixed(2),
    ),
  );
  readonly totalDiscountVolume = computed(() =>
    Number(
      this.bills()
        .reduce((sum, b) => sum + (b.settlementDiscount || 0), 0)
        .toFixed(2),
    ),
  );

  // Filtered List
  readonly filteredCustomers = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const filter = this.activeFilter();
    return this.customers().filter((c) => {
      if (filter === 'DUE' && (c.currentBalance || 0) <= 0) return false;
      if (filter === 'CLEAR' && (c.currentBalance || 0) > 0) return false;

      if (!query) return true;
      return (
        c.companyName?.toLowerCase().includes(query) ||
        c.customerCode?.toLowerCase().includes(query) ||
        c.contactPerson?.toLowerCase().includes(query) ||
        c.mobile?.toLowerCase().includes(query) ||
        c.gstin?.toLowerCase().includes(query) ||
        c.billingAddress?.city?.toLowerCase().includes(query)
      );
    });
  });

  ngOnInit(): void {
    this.initForm();
    this.loadCustomers();
  }

  private initForm(): void {
    this.customerForm = this.fb.group({
      customerCode: ['BCUST-001', [Validators.required]],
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

    // Auto-derive state & state code from GSTIN prefix
    this.customerForm.get('gstin')?.valueChanges.subscribe((val: string) => {
      if (val && val.length >= 2) {
        const prefix = val.substring(0, 2);
        const stateName = getStateNameFromCode(prefix);
        if (stateName) {
          this.customerForm.patchValue(
            { stateCode: prefix, state: stateName },
            { emitEvent: false },
          );
        }
      }
    });

    this.customerForm.get('state')?.valueChanges.subscribe((val: string) => {
      if (val) {
        const code = getStateCodeFromName(val);
        if (code) {
          this.customerForm.patchValue({ stateCode: code }, { emitEvent: false });
        }
      }
    });
  }

  loadCustomers(): void {
    this.isLoading.set(true);
    this.billCustomersService.getCustomers().subscribe({
      next: (data) => {
        this.customers.set(data);
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Failed to load bill customers:', err);
        this.isLoading.set(false);
        this.showAlert('error', 'Failed to load bill customers directory.');
      },
    });

    this.billInvoicesService.getBills().subscribe({
      next: (data) => this.bills.set(data || []),
      error: () => this.bills.set([]),
    });
  }

  openCreateModal(): void {
    this.customerForm.reset({
      customerCode: 'BCUST-...',
      state: 'Karnataka',
      stateCode: '29',
      openingBalanceAmount: 0,
      openingBalanceType: 'DR',
    });
    this.showCreateModal.set(true);

    this.billCustomersService.getNextCustomerCode().subscribe({
      next: (code) => {
        this.customerForm.patchValue({ customerCode: code });
      },
      error: () => {
        this.customerForm.patchValue({ customerCode: 'BCUST-001' });
      },
    });
  }

  closeCreateModal(): void {
    this.showCreateModal.set(false);
  }

  onSubmit(): void {
    if (this.customerForm.invalid) {
      this.customerForm.markAllAsTouched();
      return;
    }

    const v = this.customerForm.value;
    const dto: CreateCustomerDto = {
      customerCode: v.customerCode?.trim(),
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

    this.isSubmitting.set(true);
    this.billCustomersService.createCustomer(dto).subscribe({
      next: (created) => {
        this.isSubmitting.set(false);
        this.showCreateModal.set(false);
        this.showAlert(
          'success',
          `Bill customer "${created.companyName}" (${created.customerCode}) added successfully!`,
        );
        this.loadCustomers();
      },
      error: (err) => {
        this.isSubmitting.set(false);
        this.showAlert(
          'error',
          err.error?.message || 'Failed to add bill customer. Please check fields.',
        );
      },
    });
  }

  createBillForCustomer(customer: ICustomer, event?: MouseEvent): void {
    if (event) event.stopPropagation();
    const id = customer.id || (customer as any)._id;
    this.router.navigate(['/bill-invoices/create'], {
      queryParams: { customerId: id },
    });
  }

  viewCustomerKhata(customer: ICustomer, event?: MouseEvent): void {
    if (event) event.stopPropagation();
    const id = customer.id || (customer as any)._id;
    this.router.navigate(['/bill-customers', id]);
  }

  private showAlert(type: 'success' | 'error', text: string): void {
    this.alertMessage.set({ type, text });
    setTimeout(() => this.alertMessage.set(null), 5000);
  }
}
