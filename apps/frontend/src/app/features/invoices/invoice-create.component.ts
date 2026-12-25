import {
  Component,
  OnInit,
  OnDestroy,
  signal,
  computed,
  inject,
  ElementRef,
  ViewChild,
  HostListener,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, ActivatedRoute } from '@angular/router';
import {
  ReactiveFormsModule,
  FormBuilder,
  FormGroup,
  FormArray,
  Validators,
  FormsModule,
} from '@angular/forms';
import { Subject, of } from 'rxjs';
import {
  debounceTime,
  distinctUntilChanged,
  switchMap,
  takeUntil,
  catchError,
} from 'rxjs/operators';
import { InvoicesService } from '../../core/services/invoices.service';
import { CustomersService } from '../../core/services/customers.service';
import { ProductsService } from '../../core/services/products.service';
import { CompanyService } from '../../core/services/company.service';
import { AuthService } from '../../core/services/auth.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import {
  ICustomer,
  IProduct,
  InvoiceType,
  InvoiceStatus,
  CreateInvoiceDto,
  UpdateInvoiceDto,
  CreateCustomerDto,
  UserRole,
  getStateCodeFromName,
  getStateNameFromCode,
  getProductDisplayWeight,
  formatProductBagUom,
  WeightUnit,
  toSignedOpeningBalance,
} from '@rice-mill-project/shared-types';
import { convertNumberToIndianWords } from '../../core/utils/number-to-words.util';

@Component({
  selector: 'app-invoice-create',
  standalone: true,
  imports: [CommonModule, RouterModule, ReactiveFormsModule, FormsModule],
  templateUrl: './invoice-create.component.html',
  styleUrls: ['./invoice-create.component.scss'],
})
export class InvoiceCreateComponent implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly invoicesService = inject(InvoicesService);
  private readonly customersService = inject(CustomersService);
  private readonly productsService = inject(ProductsService);
  private readonly companyService = inject(CompanyService);
  private readonly authService = inject(AuthService);
  private readonly snackbarService = inject(SnackbarService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly currentUser = this.authService.currentUser;
  readonly isSuperAdmin = this.authService.isSuperAdmin;
  readonly canManageInvoices = computed(() => {
    const role = this.currentUser()?.role;
    return role === UserRole.SUPER_ADMIN || role === UserRole.ADMIN;
  });
  readonly company = this.companyService.currentCompany;

  // Edit Mode state
  readonly isEditMode = signal<boolean>(false);
  readonly editingInvoiceId = signal<string | null>(null);
  readonly existingPaidAmount = signal<number>(0);
  readonly existingDiscount = signal<number>(0);
  readonly isCustomerLocked = computed(
    () => this.isEditMode() && (this.existingPaidAmount() > 0 || this.existingDiscount() > 0),
  );

  // Data Signals
  readonly customers = signal<ICustomer[]>([]);
  readonly products = signal<IProduct[]>([]);
  readonly autoInvoiceNumber = signal<string>('INV-2627-0001');
  readonly isSubmitting = signal<boolean>(false);
  readonly isLoading = signal<boolean>(false);
  readonly alertMessage = signal<{ type: 'success' | 'error'; text: string } | null>(null);

  // Buyer Searchable Dropdown state
  readonly isBuyerDropdownOpen = signal<boolean>(false);
  readonly buyerFilterSearch = signal<string>('');
  readonly isSearchingBuyers = signal<boolean>(false);
  private readonly buyerFilterSearch$ = new Subject<string>();
  private readonly destroy$ = new Subject<void>();

  @ViewChild('buyerFilterInput') buyerFilterInputRef?: ElementRef<HTMLInputElement>;

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (!target.closest('.buyer-dropdown-container')) {
      this.isBuyerDropdownOpen.set(false);
    }
  }

  // Full Buyer Registration Modal
  readonly showRegisterBuyerModal = signal<boolean>(false);
  readonly autoCustomerCode = signal<string>('CUST-001');
  registerBuyerForm!: FormGroup;

  // Invoice Form & Live Reactive Form Value Signal
  invoiceForm!: FormGroup;
  readonly formValue = signal<any>({});

  // Computed displayed customers: comprehensive token-based search across all relevant fields + backend augmentation
  readonly displayedCustomers = computed(() => {
    const rawTerm = this.buyerFilterSearch().trim().toLowerCase();
    const all = this.customers();

    if (!rawTerm) {
      return all;
    }

    const tokens = rawTerm.split(/\s+/).filter(Boolean);

    return all.filter((c) => {
      const code = (c.customerCode || '').toLowerCase();
      const name = (c.companyName || '').toLowerCase();
      const contact = (c.contactPerson || '').toLowerCase();
      const phone = (c.mobile || '').toLowerCase();
      const rawPhone = (c.mobile || '').replace(/\D/g, '');
      const email = (c.email || '').toLowerCase();
      const gstin = (c.gstin || '').toLowerCase();
      const city = (c.billingAddress?.city || '').toLowerCase();
      const line1 = (c.billingAddress?.line1 || '').toLowerCase();
      const line2 = (c.billingAddress?.line2 || '').toLowerCase();
      const state = (c.billingAddress?.state || '').toLowerCase();
      const pincode = (c.billingAddress?.pincode || '').toLowerCase();

      const haystack = `${code} ${name} ${contact} ${phone} ${rawPhone} ${email} ${gstin} ${city} ${line1} ${line2} ${state} ${pincode}`;

      return tokens.every((token) => haystack.includes(token));
    });
  });

  // Computed Live Values for WYSIWYG Bill Preview
  readonly liveItems = computed(() => {
    const raw = this.formValue()?.items || [];
    return raw.map((item: any) => {
      const qty = item?.qty ? Number(item.qty) : 0;
      const rate = item?.rate ? Number(item.rate) : 0;
      const unit = item?.unit || 'Bag';
      const isLoose = unit === 'Kg' || unit === 'g';
      const uomDisplay = isLoose
        ? '—'
        : this.formatUomWithUnit(item?.uom, item?.uomUnit, unit);
      return {
        description: item?.description || '',
        hsnCode: item?.hsnCode || '',
        uom: uomDisplay,
        qty: qty,
        unit: unit,
        rate: rate,
        amount: Number((qty * rate).toFixed(2)),
      };
    });
  });

  readonly liveSubTotal = computed(() =>
    this.liveItems().reduce((sum: number, it: any) => sum + it.amount, 0),
  );

  readonly liveTransport = computed(() => Number(this.formValue()?.transportCharges) || 0);
  readonly liveHamali = computed(() => Number(this.formValue()?.hamaliCharges) || 0);
  readonly liveDiscount = computed(() => Number(this.formValue()?.discount) || 0);

  readonly liveTaxableAmount = computed(() =>
    Math.max(
      0,
      this.liveSubTotal() + this.liveTransport() + this.liveHamali() - this.liveDiscount(),
    ),
  );

  readonly liveIsTaxInvoice = computed(
    () => this.formValue()?.invoiceType === InvoiceType.TAX_INVOICE,
  );

  readonly liveIsInterState = computed(
    () => !!this.formValue()?.isInterState,
  );

  readonly liveGstRate = computed(() => {
    const r = Number(this.formValue()?.gstRate);
    return isNaN(r) || r < 0 ? 5.0 : r;
  });

  readonly liveCgstPercent = computed(() =>
    Number((this.liveGstRate() / 2).toFixed(2))
  );

  readonly liveSgstPercent = computed(() =>
    Number((this.liveGstRate() / 2).toFixed(2))
  );

  readonly liveIgstPercent = computed(() => this.liveGstRate());

  readonly liveCgstAmount = computed(() => {
    if (!this.liveIsTaxInvoice() || this.liveIsInterState()) return 0;
    return Number(((this.liveTaxableAmount() * this.liveCgstPercent()) / 100).toFixed(2));
  });

  readonly liveSgstAmount = computed(() => {
    if (!this.liveIsTaxInvoice() || this.liveIsInterState()) return 0;
    return Number(((this.liveTaxableAmount() * this.liveSgstPercent()) / 100).toFixed(2));
  });

  readonly liveIgstAmount = computed(() => {
    if (!this.liveIsTaxInvoice() || !this.liveIsInterState()) return 0;
    return Number(((this.liveTaxableAmount() * this.liveIgstPercent()) / 100).toFixed(2));
  });

  readonly liveTotalAmount = computed(() => {
    const raw =
      this.liveTaxableAmount() +
      this.liveCgstAmount() +
      this.liveSgstAmount() +
      this.liveIgstAmount();
    return Math.round(raw);
  });

  readonly liveTotalAmountWords = computed(() => {
    return convertNumberToIndianWords(this.liveTotalAmount());
  });

  readonly selectedCustomerObj = computed(() => {
    const custId = this.formValue()?.customerId;
    return this.customers().find((c) => c.id === custId) || null;
  });

  readonly liveInvoiceDate = computed(() => this.formValue()?.invoiceDate || new Date());
  readonly liveReference = computed(() => this.formValue()?.reference || '—');
  readonly liveVehicleNumber = computed(() => this.formValue()?.vehicleNumber || '—');
  readonly liveTransportDetails = computed(() => this.formValue()?.transportDetails || '—');
  readonly liveNotes = computed(() => this.formValue()?.notes || '');

  ngOnInit(): void {
    this.companyService.getCompanyDetails().subscribe();
    this.initForms();
    this.loadCatalogData();
    this.setupBuyerFilterPipeline();

    // Check if edit mode or preselected customer
    this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (id) {
        this.isEditMode.set(true);
        this.editingInvoiceId.set(id);
        this.loadInvoiceForEdit(id);
      }
    });

    this.route.queryParamMap.subscribe((q) => {
      const custId = q.get('customerId');
      if (custId && !this.isEditMode()) {
        this.invoiceForm.get('customerId')?.setValue(custId);
        this.formValue.set(this.invoiceForm.value);
        if (!this.customers().some((c) => c.id === custId)) {
          this.customersService.getCustomerById(custId).subscribe({
            next: (c) => {
              this.customers.update((prev) => [c, ...prev]);
              this.formValue.set(this.invoiceForm.value);
            },
          });
        }
      }
    });
  }

  private initForms(): void {
    this.invoiceForm = this.fb.group({
      invoiceType: [InvoiceType.TAX_INVOICE, [Validators.required]],
      invoiceDate: [new Date().toISOString().split('T')[0], [Validators.required]],
      customerId: ['', [Validators.required]],
      reference: [''],
      vehicleNumber: ['', [Validators.pattern(/^[A-Z0-9 -]{4,15}$/i)]],
      transportDetails: [''],
      lrNumber: [''],
      items: this.fb.array([]),
      transportCharges: [0, [Validators.min(0)]],
      hamaliCharges: [0, [Validators.min(0)]],
      discount: [0, [Validators.min(0)]],
      gstRate: [5, [Validators.required, Validators.min(0)]],
      isInterState: [false],
      notes: [''],
    });

    // Subscribe to form value changes to drive reactive preview
    this.invoiceForm.valueChanges.subscribe((val) => {
      this.formValue.set(val);
    });

    // Refresh preview invoice number when invoiceDate changes across financial years in create mode
    this.invoiceForm.get('invoiceDate')?.valueChanges.subscribe((dateVal: string) => {
      if (!this.isEditMode() && dateVal) {
        this.invoicesService.getNextInvoiceNumber(dateVal).subscribe({
          next: (num) => this.autoInvoiceNumber.set(num),
        });
      }
    });

    // Start with 1 blank item row (no prefilled data)
    this.addItemRow();

    this.registerBuyerForm = this.fb.group({
      companyName: ['', [Validators.required, Validators.minLength(2)]],
      contactPerson: [''],
      mobile: ['', [Validators.required, Validators.minLength(10)]],
      email: ['', [Validators.email]],
      gstin: [''],
      pan: [''],
      line1: ['', [Validators.required]],
      line2: [''],
      city: ['', [Validators.required]],
      state: ['', [Validators.required]],
      stateCode: ['', [Validators.required]],
      pincode: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
      openingBalanceAmount: [0, [Validators.min(0)]],
      openingBalanceType: ['DR'],
      notes: [''],
    });

    // Auto-detect State and State Code from GSTIN
    this.registerBuyerForm.get('gstin')?.valueChanges.subscribe((gstinVal) => {
      if (gstinVal && gstinVal.trim().length >= 2) {
        const code = gstinVal.trim().substring(0, 2);
        const stateName = getStateNameFromCode(code);
        if (stateName) {
          this.registerBuyerForm.patchValue({ state: stateName, stateCode: code }, { emitEvent: false });
        } else {
          this.registerBuyerForm.patchValue({ stateCode: code }, { emitEvent: false });
        }
      }
    });

    // Auto-sync State Code when State Name is entered
    this.registerBuyerForm.get('state')?.valueChanges.subscribe((stateVal) => {
      if (stateVal) {
        const code = getStateCodeFromName(stateVal);
        if (code) {
          this.registerBuyerForm.patchValue({ stateCode: code }, { emitEvent: false });
        }
      }
    });
  }

  get itemsFormArray(): FormArray {
    return this.invoiceForm.get('items') as FormArray;
  }

  addItemRow(item?: {
    description?: string;
    hsnCode?: string;
    uom?: string;
    qty?: number | string;
    unit?: string;
    rate?: number | string;
  }): void {
    let cleanDesc = item?.description ?? '';
    let autoUom = item?.uom ?? '';

    // If legacy description has embedded weight like "- 25kg Bag" or "- 500g Bag" and no uom is provided:
    if (!autoUom && cleanDesc) {
      const match = cleanDesc.match(/(?:-\s*|\()(\d+(?:\.\d+)?\s*(?:kg|g))(?:\s*bag)?\)?/i);
      if (match) {
        autoUom = match[1].replace(/\s+/g, '').toLowerCase();
        cleanDesc = cleanDesc
          .replace(/\s*-\s*\d+(?:\.\d+)?\s*(?:kg|g)(?:\s*bag)?/i, '')
          .replace(/\s*\(\d+(?:\.\d+)?\s*(?:kg|g)(?:\s*bag)?\)/i, '')
          .trim();
      }
    }

    const rawUnit = item?.unit || 'Bag';
    const unitVal =
      rawUnit === 'Qtl' || rawUnit === 'QUINTAL' || rawUnit === 'KG'
        ? 'Kg'
        : rawUnit === 'G'
        ? 'g'
        : rawUnit === 'BAG'
        ? 'Bag'
        : rawUnit;
    const isLoose = unitVal === 'Kg' || unitVal === 'g';

    let uomUnitVal: WeightUnit = unitVal === 'g' ? 'g' : 'kg';
    if (!isLoose && autoUom) {
      if (/kg$/i.test(autoUom.trim())) {
        uomUnitVal = 'kg';
      } else if (/g$/i.test(autoUom.trim())) {
        uomUnitVal = 'g';
      }
    }
    const formUom = isLoose ? '' : (autoUom ? autoUom.replace(/(?:kg|g)$/i, '').trim() : '');

    const group = this.fb.group({
      description: [cleanDesc, [Validators.required]],
      hsnCode: [item?.hsnCode ?? '', [Validators.required]],
      uom: [formUom],
      uomUnit: [{ value: uomUnitVal, disabled: isLoose }],
      qty: [item?.qty !== undefined && item?.qty !== '' ? item.qty : '', [Validators.required, Validators.min(1)]],
      unit: [unitVal, [Validators.required]],
      rate: [item?.rate !== undefined && item?.rate !== '' ? item.rate : '', [Validators.required, Validators.min(0)]],
    });
    this.itemsFormArray.push(group);
    this.formValue.set(this.invoiceForm.getRawValue());
  }

  removeItemRow(index: number): void {
    if (this.itemsFormArray.length > 1) {
      this.itemsFormArray.removeAt(index);
      this.formValue.set(this.invoiceForm.value);
    }
  }

  setGstRate(rate: number): void {
    this.invoiceForm.get('gstRate')?.setValue(rate);
    this.invoiceForm.get('gstRate')?.markAsDirty();
  }

  onProductSelect(index: number, event: Event): void {
    const target = event.target as HTMLSelectElement;
    const prodId = target.value;
    const prod = this.products().find((p) => p.id === prodId);
    if (prod) {
      const row = this.itemsFormArray.at(index);
      const cleanName = prod.name
        .replace(/\s*-\s*\d+(?:\.\d+)?\s*(?:kg|g)(?:\s*bag)?/i, '')
        .replace(/\s*\(\d+(?:\.\d+)?\s*(?:kg|g)(?:\s*bag)?\)/i, '')
        .trim();
      const unit = prod.unit === 'KG' ? 'Kg' : prod.unit === 'G' ? 'g' : 'Bag';
      const weightUnit: WeightUnit =
        unit === 'g' ? 'g' : unit === 'Kg' ? 'kg' : prod.bagWeightUnit === 'g' ? 'g' : 'kg';
      const displayWeight =
        unit === 'Bag'
          ? getProductDisplayWeight({
              bagWeightKg: prod.bagWeightKg,
              bagWeightValue: prod.bagWeightValue,
              bagWeightUnit: weightUnit,
            })
          : 0;
      const uomUnitCtrl = row.get('uomUnit');
      if (unit === 'Bag') {
        uomUnitCtrl?.enable({ emitEvent: false });
      } else {
        uomUnitCtrl?.disable({ emitEvent: false });
      }

      row.patchValue({
        description: cleanName || prod.name,
        hsnCode: prod.hsnCode,
        uom: unit === 'Bag' && displayWeight > 0 ? String(displayWeight) : '',
        uomUnit: weightUnit,
        rate: prod.defaultRate,
        unit,
      });
      this.formValue.set(this.invoiceForm.getRawValue());
    }
  }

  getProductPresetUom(product: IProduct): string {
    if (product.unit === 'KG') return 'Loose (kg)';
    if (product.unit === 'G') return 'Loose (g)';
    return formatProductBagUom(product);
  }

  onItemUnitChange(index: number): void {
    const row = this.itemsFormArray.at(index);
    const unit = row.get('unit')?.value;
    const uomUnitCtrl = row.get('uomUnit');
    if (unit === 'Kg' || unit === 'g') {
      row.patchValue({ uom: '', uomUnit: unit === 'g' ? 'g' : 'kg' });
      uomUnitCtrl?.disable({ emitEvent: false });
    } else {
      uomUnitCtrl?.enable({ emitEvent: false });
    }
    this.formValue.set(this.invoiceForm.getRawValue());
  }

  isRowLooseUnit(index: number): boolean {
    const unit = this.itemsFormArray.at(index)?.get('unit')?.value;
    return unit === 'Kg' || unit === 'g';
  }

  private formatUomWithUnit(rawUom: unknown, uomUnit: unknown, unit: string): string {
    if (unit === 'Kg' || unit === 'g') return '';
    const trimmed = rawUom !== null && rawUom !== undefined ? String(rawUom).trim() : '';
    if (!trimmed) return '';
    if (/(?:kg|g)$/i.test(trimmed)) return trimmed;
    return `${trimmed}${uomUnit === 'g' ? 'g' : 'kg'}`;
  }

  private loadCatalogData(): void {
    this.customersService.getCustomers().subscribe({
      next: (custs) => {
        this.customers.set(custs);
        this.formValue.set(this.invoiceForm.value);
      },
    });

    this.productsService.getProducts().subscribe({
      next: (prods) => this.products.set(prods),
    });

    if (!this.isEditMode()) {
      const initialDate = this.invoiceForm?.get('invoiceDate')?.value;
      this.invoicesService.getNextInvoiceNumber(initialDate).subscribe({
        next: (num) => this.autoInvoiceNumber.set(num),
      });
    }
  }

  private loadInvoiceForEdit(id: string): void {
    this.isLoading.set(true);
    this.invoicesService.getInvoiceById(id).subscribe({
      next: (inv) => {
        this.isLoading.set(false);

        if (inv.paymentStatus === 'PAID') {
          this.showAlert(
            'error',
            `Invoice ${inv.invoiceNumber} is FULLY PAID and cannot be edited because payments are already settled.`,
          );
          setTimeout(() => {
            this.router.navigate(['/invoices']);
          }, 2500);
          return;
        }

        this.existingPaidAmount.set(inv.paidAmount || 0);
        this.existingDiscount.set(inv.settlementDiscount || 0);
        this.autoInvoiceNumber.set(inv.invoiceNumber);

        // Clear default item
        while (this.itemsFormArray.length > 0) {
          this.itemsFormArray.removeAt(0);
        }

        inv.items.forEach((it) => {
          this.addItemRow(it);
        });

        const editGstRate =
          inv.gstRate !== undefined
            ? inv.gstRate
            : inv.isInterState
            ? (inv.igstPercent ?? 5.0)
            : (inv.cgstPercent !== undefined ? Number((inv.cgstPercent * 2).toFixed(2)) : 5.0);

        this.invoiceForm.patchValue({
          invoiceType: inv.invoiceType,
          invoiceDate: new Date(inv.invoiceDate).toISOString().split('T')[0],
          customerId: inv.customerId,
          reference: inv.reference || '',
          vehicleNumber: inv.vehicleNumber || '',
          transportDetails: inv.transportDetails || '',
          lrNumber: inv.lrNumber || '',
          transportCharges: inv.transportCharges || 0,
          hamaliCharges: inv.hamaliCharges || 0,
          discount: inv.discount || 0,
          gstRate: editGstRate,
          isInterState: inv.isInterState,
          notes: inv.notes || '',
        });

        // Ensure customer details are loaded if not in list
        if (inv.customerId && !this.customers().some((c) => c.id === inv.customerId)) {
          this.customersService.getCustomerById(inv.customerId).subscribe({
            next: (c) => {
              this.customers.update((prev) => [c, ...prev]);
              this.formValue.set(this.invoiceForm.value);
            },
            error: (err) => console.warn('Could not fetch customer details for edit:', err),
          });
        }

        this.formValue.set(this.invoiceForm.value);
      },
      error: () => {
        this.isLoading.set(false);
        this.showAlert('error', 'Failed to load invoice details.');
      },
    });
  }

  openRegisterBuyerModal(prefillName?: string): void {
    if (this.isCustomerLocked()) {
      this.showAlert('error', 'Buyer cannot be changed once payments or settlement discounts are recorded on an invoice.');
      return;
    }
    this.closeBuyerDropdown();
    const comp = this.company();
    const defaultState = comp?.address?.state || '';
    const defaultCode =
      (comp?.gstin && comp.gstin.trim().length >= 2 ? comp.gstin.trim().substring(0, 2) : '') ||
      getStateCodeFromName(defaultState) ||
      '';

    this.registerBuyerForm.reset({
      companyName: prefillName?.trim() || '',
      contactPerson: '',
      mobile: '',
      email: '',
      gstin: '',
      pan: '',
      line1: '',
      line2: '',
      city: '',
      state: defaultState,
      stateCode: defaultCode,
      pincode: '',
      openingBalanceAmount: 0,
      openingBalanceType: 'DR',
      notes: '',
    });
    this.customersService.getNextCustomerCode().subscribe({
      next: (c) => this.autoCustomerCode.set(c),
      error: () => this.autoCustomerCode.set('CUST-001'),
    });
    this.showRegisterBuyerModal.set(true);
  }

  closeRegisterBuyerModal(): void {
    this.showRegisterBuyerModal.set(false);
  }

  onRegisterBuyerSubmit(): void {
    if (this.registerBuyerForm.invalid) {
      this.registerBuyerForm.markAllAsTouched();
      return;
    }

    const val = this.registerBuyerForm.value;
    const dto: CreateCustomerDto = {
      customerCode: this.autoCustomerCode(),
      companyName: val.companyName,
      contactPerson: val.contactPerson || undefined,
      mobile: val.mobile,
      email: val.email || undefined,
      gstin: val.gstin || undefined,
      pan: val.pan || undefined,
      billingAddress: {
        line1: val.line1,
        line2: val.line2 || undefined,
        city: val.city,
        state: val.state,
        stateCode: val.stateCode,
        pincode: val.pincode,
      },
      openingBalance: toSignedOpeningBalance(val.openingBalanceAmount, val.openingBalanceType),
      notes: val.notes || undefined,
    };

    this.isSubmitting.set(true);
    this.customersService.createCustomer(dto).subscribe({
      next: (newCust) => {
        this.isSubmitting.set(false);
        this.closeRegisterBuyerModal();
        this.customers.update((prev) => [...prev, newCust]);
        this.invoiceForm.get('customerId')?.setValue(newCust.id);
        this.invoiceForm.get('customerId')?.markAsDirty();
        this.invoiceForm.get('customerId')?.markAsTouched();
        this.formValue.set(this.invoiceForm.value);
        this.showAlert(
          'success',
          `Buyer "${newCust.companyName}" (${newCust.customerCode}) registered and selected!`,
        );
      },
      error: (err) => {
        this.isSubmitting.set(false);
        this.showAlert('error', err.error?.message || 'Failed to register buyer.');
      },
    });
  }

  saveInvoice(andPrint = false): void {
    if (!this.canManageInvoices()) {
      this.showAlert('error', 'Access denied: You do not have permission to modify invoices.');
      return;
    }

    if (this.invoiceForm.invalid) {
      this.invoiceForm.markAllAsTouched();
      this.showAlert('error', 'Please complete all required fields (*).');
      return;
    }

    const formRaw = this.invoiceForm.getRawValue();
    const val = this.invoiceForm.value;
    const items = (formRaw.items || []).map((it: any) => {
      const cleanUom = this.formatUomWithUnit(it.uom, it.uomUnit, it.unit);
      return {
        description: it.description,
        hsnCode: it.hsnCode,
        uom: cleanUom,
        qty: Number(it.qty),
        unit: it.unit,
        rate: Number(it.rate),
        amount: Number((Number(it.qty) * Number(it.rate)).toFixed(2)),
      };
    });

    this.isSubmitting.set(true);

    if (this.isEditMode() && this.editingInvoiceId()) {
      const updateDto: UpdateInvoiceDto = {
        invoiceType: val.invoiceType,
        invoiceDate: val.invoiceDate,
        customerId: this.isCustomerLocked() ? undefined : val.customerId,
        reference: val.reference || undefined,
        vehicleNumber: val.vehicleNumber || undefined,
        transportDetails: val.transportDetails || undefined,
        lrNumber: val.lrNumber || undefined,
        items,
        transportCharges: Number(val.transportCharges) || 0,
        hamaliCharges: Number(val.hamaliCharges) || 0,
        discount: Number(val.discount) || 0,
        gstRate: val.gstRate !== undefined && val.gstRate !== null && !isNaN(Number(val.gstRate)) ? Number(val.gstRate) : 5.0,
        isInterState: val.isInterState,
        notes: val.notes !== undefined && val.notes !== null ? val.notes.trim() : undefined,
      };

      this.invoicesService.updateInvoice(this.editingInvoiceId()!, updateDto).subscribe({
        next: (res) => {
          this.isSubmitting.set(false);
          if (andPrint) {
            this.router.navigate(['/invoices', res.id, 'print']);
          } else {
            this.showAlert('success', `Invoice ${res.invoiceNumber} updated successfully!`);
            setTimeout(() => this.router.navigate(['/invoices']), 1200);
          }
        },
        error: (err) => {
          this.isSubmitting.set(false);
          const msg =
            err.status === 403
              ? (err.error?.message || 'Access denied: You do not have permission to update invoices.')
              : (err.error?.message || 'Failed to update invoice.');
          this.showAlert('error', msg);
        },
      });
    } else {
      const createDto: CreateInvoiceDto = {
        invoiceType: val.invoiceType,
        invoiceDate: val.invoiceDate,
        customerId: val.customerId,
        reference: val.reference || undefined,
        vehicleNumber: val.vehicleNumber || undefined,
        transportDetails: val.transportDetails || undefined,
        lrNumber: val.lrNumber || undefined,
        items,
        transportCharges: Number(val.transportCharges) || 0,
        hamaliCharges: Number(val.hamaliCharges) || 0,
        discount: Number(val.discount) || 0,
        gstRate: val.gstRate !== undefined && val.gstRate !== null && !isNaN(Number(val.gstRate)) ? Number(val.gstRate) : 5.0,
        isInterState: val.isInterState,
        status: InvoiceStatus.ISSUED,
        notes: val.notes?.trim() || undefined,
      };

      this.invoicesService.createInvoice(createDto).subscribe({
        next: (res) => {
          this.isSubmitting.set(false);
          if (andPrint) {
            this.router.navigate(['/invoices', res.id, 'print']);
          } else {
            this.showAlert('success', `Invoice ${res.invoiceNumber} created and saved to DB!`);
            setTimeout(() => this.router.navigate(['/invoices']), 1200);
          }
        },
        error: (err) => {
          this.isSubmitting.set(false);
          const msg =
            err.status === 403
              ? (err.error?.message || 'Access denied: You do not have permission to create invoices.')
              : (err.error?.message || 'Failed to create invoice.');
          this.showAlert('error', msg);
        },
      });
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private setupBuyerFilterPipeline(): void {
    this.buyerFilterSearch$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        switchMap((term) => {
          const trimmed = term.trim();
          if (!trimmed) {
            this.isSearchingBuyers.set(false);
            return of([]);
          }
          this.isSearchingBuyers.set(true);
          return this.customersService
            .getCustomers({ search: trimmed, limit: 30 })
            .pipe(
              catchError(() => of([])),
              switchMap((res) => {
                this.isSearchingBuyers.set(false);
                return of(res);
              }),
            );
        }),
        takeUntil(this.destroy$),
      )
      .subscribe((results) => {
        this.isSearchingBuyers.set(false);
        if (results && results.length > 0) {
          this.customers.update((prev) => {
            const existingIds = new Set(prev.map((c) => c.id));
            const additions = results.filter((c) => !existingIds.has(c.id));
            return additions.length > 0 ? [...prev, ...additions] : prev;
          });
        }
      });
  }

  toggleBuyerDropdown(event: Event): void {
    event.stopPropagation();
    if (this.isCustomerLocked()) {
      this.showAlert('error', 'Buyer cannot be changed once payments or settlement discounts are recorded on an invoice.');
      return;
    }
    const willOpen = !this.isBuyerDropdownOpen();
    this.isBuyerDropdownOpen.set(willOpen);
    if (willOpen) {
      setTimeout(() => {
        this.buyerFilterInputRef?.nativeElement?.focus();
      }, 60);
    }
  }

  openBuyerDropdown(): void {
    if (this.isCustomerLocked()) {
      return;
    }
    this.isBuyerDropdownOpen.set(true);
    setTimeout(() => {
      this.buyerFilterInputRef?.nativeElement?.focus();
    }, 60);
  }

  closeBuyerDropdown(): void {
    this.isBuyerDropdownOpen.set(false);
  }

  selectCustomer(cust: ICustomer, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }
    this.invoiceForm.get('customerId')?.setValue(cust.id);
    this.invoiceForm.get('customerId')?.markAsDirty();
    this.invoiceForm.get('customerId')?.markAsTouched();
    this.formValue.set(this.invoiceForm.value);
    this.isBuyerDropdownOpen.set(false);
    this.buyerFilterSearch.set('');
    this.buyerFilterSearch$.next('');
    if (this.buyerFilterInputRef?.nativeElement) {
      this.buyerFilterInputRef.nativeElement.value = '';
    }
  }

  clearSelectedCustomer(event: Event): void {
    event.stopPropagation();
    if (this.isCustomerLocked()) {
      return;
    }
    this.invoiceForm.get('customerId')?.setValue('');
    this.invoiceForm.get('customerId')?.markAsDirty();
    this.invoiceForm.get('customerId')?.markAsTouched();
    this.formValue.set(this.invoiceForm.value);
    this.buyerFilterSearch.set('');
    this.buyerFilterSearch$.next('');
    if (this.buyerFilterInputRef?.nativeElement) {
      this.buyerFilterInputRef.nativeElement.value = '';
    }
  }

  onBuyerFilterSearchChange(val: string): void {
    const text = val ?? '';
    this.buyerFilterSearch.set(text);
    this.buyerFilterSearch$.next(text);
  }

  clearBuyerFilterSearch(event: Event): void {
    event.stopPropagation();
    this.buyerFilterSearch.set('');
    this.buyerFilterSearch$.next('');
    if (this.buyerFilterInputRef?.nativeElement) {
      this.buyerFilterInputRef.nativeElement.value = '';
      this.buyerFilterInputRef.nativeElement.focus();
    }
  }

  onBuyerFilterKeydownEnter(event: Event): void {
    event.preventDefault();
    const list = this.displayedCustomers();
    if (list.length > 0) {
      this.selectCustomer(list[0]);
    }
  }

  openRegisterBuyerFromSearch(name: string): void {
    this.openRegisterBuyerModal(name);
  }

  logout(): void {
    this.authService.logout();
  }

  private showAlert(type: 'success' | 'error', text: string): void {
    this.alertMessage.set({ type, text });
    this.snackbarService.show(text, type);
    setTimeout(() => this.alertMessage.set(null), 5000);
  }
}
