import {
  Component,
  OnInit,
  signal,
  computed,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { BillCustomersService } from '../../core/services/bill-customers.service';
import { CompanyService } from '../../core/services/company.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import {
  ICustomer,
  ICustomerLedgerEntry,
} from '@rice-mill-project/shared-types';
import { convertNumberToIndianWords } from '../../core/utils/number-to-words.util';

@Component({
  selector: 'app-bill-customer-statement-print',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule],
  templateUrl: './bill-customer-statement-print.component.html',
  styleUrls: ['../customers/customer-statement-print.component.scss'],
})
export class BillCustomerStatementPrintComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly billCustomersService = inject(BillCustomersService);
  private readonly companyService = inject(CompanyService);
  private readonly snackbar = inject(SnackbarService);

  readonly customer = signal<ICustomer | null>(null);
  readonly allLedger = signal<ICustomerLedgerEntry[]>([]);
  readonly isLoading = signal<boolean>(true);

  readonly company = this.companyService.company;

  readonly startDate = signal<string>('');
  readonly endDate = signal<string>('');
  readonly activePreset = signal<string>('THIS_FY');
  readonly printGeneratedAt = signal<Date>(new Date());

  readonly openingBalance = computed<number>(() => {
    const startStr = this.startDate();
    if (!startStr) return 0;
    const startTs = new Date(`${startStr}T00:00:00`).getTime();

    let priorBalance = 0;
    for (const entry of this.allLedger()) {
      const entryTs = new Date(entry.date).getTime();
      if (entryTs < startTs) {
        priorBalance += (entry.debit || 0) - (entry.credit || 0);
      }
    }
    return Number(priorBalance.toFixed(2));
  });

  readonly statementData = computed(() => {
    const startStr = this.startDate();
    const endStr = this.endDate();
    const startTs = startStr ? new Date(`${startStr}T00:00:00`).getTime() : 0;
    const endTs = endStr ? new Date(`${endStr}T23:59:59.999`).getTime() : Infinity;

    const filtered = this.allLedger().filter((entry) => {
      const ts = new Date(entry.date).getTime();
      return ts >= startTs && ts <= endTs;
    });

    let current = this.openingBalance();
    let totalDebit = 0;
    let totalCredit = 0;
    let debitCount = 0;
    let creditCount = 0;

    const entries = filtered.map((entry) => {
      const debit = entry.debit || 0;
      const credit = entry.credit || 0;
      totalDebit += debit;
      totalCredit += credit;
      if (debit > 0) debitCount++;
      if (credit > 0) creditCount++;
      current = Number((current + debit - credit).toFixed(2));
      return {
        ...entry,
        statementRunningBalance: current,
      };
    });

    return {
      entries,
      totalDebit: Number(totalDebit.toFixed(2)),
      totalCredit: Number(totalCredit.toFixed(2)),
      closingBalance: current,
      debitCount,
      creditCount,
    };
  });

  readonly closingBalanceWords = computed<string>(() => {
    const bal = this.statementData().closingBalance;
    return convertNumberToIndianWords(Math.abs(bal));
  });

  readonly downloadUrl = computed(() => {
    const cust = this.customer();
    if (!cust) return '';
    const token =
      localStorage.getItem('rice_mill_token') ||
      sessionStorage.getItem('rice_mill_token') ||
      '';
    const params = new URLSearchParams();
    if (this.startDate()) params.set('startDate', this.startDate());
    if (this.endDate()) params.set('endDate', this.endDate());
    if (token) params.set('token', token);
    return `/api/bill-invoices/customer/${cust.id}/statement/pdf?${params.toString()}`;
  });

  readonly downloadFilename = computed(() => {
    const cust = this.customer();
    if (!cust) return 'Bill_Statement.pdf';
    const fromStr = (this.startDate() || '').replace(/-/g, '');
    const toStr = (this.endDate() || '').replace(/-/g, '');
    return `Bill_Statement_${cust.customerCode || 'Buyer'}_${fromStr}_to_${toStr}.pdf`;
  });

  ngOnInit(): void {
    this.companyService.getCompanyDetails().subscribe();
    this.initDefaultDates();

    this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (id) {
        this.loadCustomerAndLedger(id);
      }
    });

    this.route.queryParamMap.subscribe((queryParams) => {
      const fromParam = queryParams.get('from');
      const toParam = queryParams.get('to');
      const presetParam = queryParams.get('preset');

      if (fromParam) this.startDate.set(fromParam);
      if (toParam) this.endDate.set(toParam);
      if (presetParam) this.activePreset.set(presetParam);
    });
  }

  private initDefaultDates(): void {
    const now = new Date();
    const currentYear = now.getFullYear();
    const isAfterMarch = now.getMonth() >= 3;
    const fyStartYear = isAfterMarch ? currentYear : currentYear - 1;
    this.startDate.set(`${fyStartYear}-04-01`);
    this.endDate.set(this.formatDate(now));
    this.activePreset.set('THIS_FY');
  }

  loadCustomerAndLedger(customerId: string): void {
    this.isLoading.set(true);

    this.billCustomersService.getCustomerById(customerId).subscribe({
      next: (cust) => {
        this.customer.set(cust);
        this.billCustomersService.getCustomerLedger(customerId).subscribe({
          next: (ledger) => {
            this.allLedger.set(ledger || []);
            this.isLoading.set(false);
          },
          error: () => {
            this.isLoading.set(false);
          },
        });
      },
      error: () => {
        this.isLoading.set(false);
      },
    });
  }

  applyPreset(preset: string): void {
    this.activePreset.set(preset);
    const now = new Date();
    const currentYear = now.getFullYear();

    switch (preset) {
      case 'THIS_FY': {
        const isAfterMarch = now.getMonth() >= 3;
        const fyStart = isAfterMarch ? currentYear : currentYear - 1;
        this.startDate.set(`${fyStart}-04-01`);
        this.endDate.set(this.formatDate(now));
        break;
      }
      case 'PREV_FY': {
        const isAfterMarch = now.getMonth() >= 3;
        const prevFyStart = (isAfterMarch ? currentYear : currentYear - 1) - 1;
        this.startDate.set(`${prevFyStart}-04-01`);
        this.endDate.set(`${prevFyStart + 1}-03-31`);
        break;
      }
      case 'THIS_MONTH': {
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        this.startDate.set(`${y}-${m}-01`);
        this.endDate.set(this.formatDate(now));
        break;
      }
      case 'LAST_MONTH': {
        const lastMonthFirst = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const lastMonthLast = new Date(now.getFullYear(), now.getMonth(), 0);
        this.startDate.set(this.formatDate(lastMonthFirst));
        this.endDate.set(this.formatDate(lastMonthLast));
        break;
      }
      case 'LAST_3_MONTHS': {
        const d = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate());
        this.startDate.set(this.formatDate(d));
        this.endDate.set(this.formatDate(now));
        break;
      }
      case 'LAST_6_MONTHS': {
        const d = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate());
        this.startDate.set(this.formatDate(d));
        this.endDate.set(this.formatDate(now));
        break;
      }
      case 'ALL_TIME': {
        const ledger = this.allLedger();
        if (ledger.length > 0) {
          const earliestMs = Math.min(...ledger.map((e) => new Date(e.date).getTime()));
          this.startDate.set(this.formatDate(new Date(earliestMs)));
        } else {
          this.startDate.set('2024-01-01');
        }
        this.endDate.set(this.formatDate(now));
        break;
      }
      default:
        break;
    }
  }

  onCustomDateChange(): void {
    this.activePreset.set('CUSTOM');
  }

  triggerPrint(): void {
    window.print();
  }

  onDownloadClick(event: MouseEvent): void {
    const cust = this.customer();
    if (!cust) {
      event.preventDefault();
      return;
    }
    this.snackbar.success('Bill Account Statement PDF downloaded successfully.');
  }

  goBack(): void {
    const cust = this.customer();
    if (cust?.id) {
      this.router.navigate(['/bill-customers', cust.id]);
    } else {
      this.router.navigate(['/bill-customers']);
    }
  }

  private formatDate(d: Date): string {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}
