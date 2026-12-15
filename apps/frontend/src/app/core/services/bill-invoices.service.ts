import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { map } from 'rxjs/operators';
import {
  IBillInvoice,
  IBillPaymentReceipt,
  IBillLumpSumAllocationResult,
  CreateBillInvoiceDto,
  UpdateBillInvoiceDto,
  RecordPaymentDto,
  PaymentStatus,
  ApiResponse,
} from '@rice-mill-project/shared-types';
import { AuthService } from './auth.service';

@Injectable({
  providedIn: 'root',
})
export class BillInvoicesService {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly apiUrl = '/api/bill-invoices';

  getNextBillNumber(): Observable<string> {
    return this.http
      .get<ApiResponse<{ nextBillNumber: string }>>(`${this.apiUrl}/next-number`)
      .pipe(map((res) => res.data?.nextBillNumber || 'BILL-2627-0001'));
  }

  getBills(params?: {
    search?: string;
    customerId?: string;
    startDate?: string;
    endDate?: string;
    paymentStatus?: PaymentStatus;
  }): Observable<IBillInvoice[]> {
    let httpParams = new HttpParams();
    if (params?.search && params.search.trim()) {
      httpParams = httpParams.set('search', params.search.trim());
    }
    if (params?.customerId && params.customerId.trim()) {
      httpParams = httpParams.set('customerId', params.customerId.trim());
    }
    if (params?.startDate && params.startDate.trim()) {
      httpParams = httpParams.set('startDate', params.startDate.trim());
    }
    if (params?.endDate && params.endDate.trim()) {
      httpParams = httpParams.set('endDate', params.endDate.trim());
    }
    if (params?.paymentStatus) {
      httpParams = httpParams.set('paymentStatus', params.paymentStatus);
    }

    return this.http
      .get<ApiResponse<IBillInvoice[]>>(this.apiUrl, { params: httpParams })
      .pipe(map((res) => (res.data || []).map((b) => this.normalizeBill(b))));
  }

  getBillById(id: string): Observable<IBillInvoice> {
    return this.http
      .get<ApiResponse<IBillInvoice>>(`${this.apiUrl}/${id}`)
      .pipe(map((res) => this.normalizeBill(res.data!)));
  }

  createBill(dto: CreateBillInvoiceDto): Observable<IBillInvoice> {
    return this.http
      .post<ApiResponse<IBillInvoice>>(this.apiUrl, dto)
      .pipe(map((res) => this.normalizeBill(res.data!)));
  }

  updateBill(id: string, dto: UpdateBillInvoiceDto): Observable<IBillInvoice> {
    return this.http
      .put<ApiResponse<IBillInvoice>>(`${this.apiUrl}/${id}`, dto)
      .pipe(map((res) => this.normalizeBill(res.data!)));
  }

  deleteBill(id: string): Observable<{ success: boolean; message: string }> {
    return this.http.delete<{ success: boolean; message: string }>(`${this.apiUrl}/${id}`);
  }

  recordPayment(
    billId: string,
    dto: RecordPaymentDto,
  ): Observable<{ bill: IBillInvoice; receipt: IBillPaymentReceipt }> {
    return this.http
      .post<ApiResponse<{ bill: IBillInvoice; receipt: IBillPaymentReceipt }>>(
        `${this.apiUrl}/${billId}/payments`,
        dto,
      )
      .pipe(
        map((res) => ({
          bill: this.normalizeBill(res.data!.bill),
          receipt: this.normalizeReceipt(res.data!.receipt),
        })),
      );
  }

  allocateCustomerPayment(
    customerId: string,
    dto: RecordPaymentDto,
  ): Observable<IBillLumpSumAllocationResult> {
    return this.http
      .post<ApiResponse<IBillLumpSumAllocationResult>>(
        `${this.apiUrl}/customer/${customerId}/allocate-payment`,
        dto,
      )
      .pipe(
        map((res) => ({
          ...res.data!,
          receipt: this.normalizeReceipt(res.data!.receipt),
        })),
      );
  }

  getBillPayments(billId: string): Observable<IBillPaymentReceipt[]> {
    return this.http
      .get<ApiResponse<IBillPaymentReceipt[]>>(`${this.apiUrl}/${billId}/payments`)
      .pipe(map((res) => (res.data || []).map((r) => this.normalizeReceipt(r))));
  }

  getAllBillPayments(customerId?: string): Observable<IBillPaymentReceipt[]> {
    let httpParams = new HttpParams();
    if (customerId && customerId.trim()) {
      httpParams = httpParams.set('customerId', customerId.trim());
    }
    return this.http
      .get<ApiResponse<IBillPaymentReceipt[]>>(`${this.apiUrl}/payments`, {
        params: httpParams,
      })
      .pipe(map((res) => (res.data || []).map((r) => this.normalizeReceipt(r))));
  }

  private normalizeBill(bill: any): IBillInvoice {
    const totalAmount = Number((bill.totalAmount || 0).toFixed(2));
    const paidAmount = Number((bill.paidAmount || 0).toFixed(2));
    const settlementDiscount = Number((bill.settlementDiscount || 0).toFixed(2));
    const balanceAmount =
      bill.balanceAmount !== undefined && bill.balanceAmount !== null
        ? Number(bill.balanceAmount)
        : Math.max(0, Number((totalAmount - (paidAmount + settlementDiscount)).toFixed(2)));
    const paymentStatus =
      bill.paymentStatus ||
      (paidAmount + settlementDiscount > 0 && balanceAmount === 0
        ? PaymentStatus.PAID
        : paidAmount + settlementDiscount > 0
        ? PaymentStatus.PARTIAL
        : PaymentStatus.UNPAID);

    return {
      ...bill,
      id: bill.id || bill._id,
      totalAmount,
      paidAmount,
      settlementDiscount,
      balanceAmount,
      paymentStatus,
    };
  }

  private normalizeReceipt(receipt: any): IBillPaymentReceipt {
    return {
      ...receipt,
      id: receipt.id || receipt._id,
    };
  }

  getBillDownloadUrl(id: string): string {
    const token =
      this.authService.getToken() ||
      localStorage.getItem('rice_mill_token') ||
      sessionStorage.getItem('rice_mill_token') ||
      '';
    return `${this.apiUrl}/${id}/pdf${token ? `?token=${encodeURIComponent(token)}` : ''}`;
  }

  getBillDownloadFilename(billNumber?: string): string {
    const cleanNum = (billNumber || 'BILL').replace(/[^a-zA-Z0-9_-]/g, '_');
    return `Bill_Invoice_${cleanNum}.pdf`;
  }

  downloadBillDirectly(id: string, billNumber?: string): Observable<boolean> {
    const filename = this.getBillDownloadFilename(billNumber);
    const directDownloadUrl = this.getBillDownloadUrl(id);

    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = directDownloadUrl;
    a.setAttribute('download', filename);
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
      if (document.body.contains(a)) {
        document.body.removeChild(a);
      }
    }, 1500);

    return of(true);
  }
}
