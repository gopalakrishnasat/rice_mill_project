import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { BillInvoice, BillInvoiceDocument } from './schemas/bill-invoice.schema';
import {
  BillPaymentReceipt,
  BillPaymentReceiptDocument,
} from './schemas/bill-payment-receipt.schema';
import {
  CreateBillInvoiceDto,
  UpdateBillInvoiceDto,
  PaymentStatus,
  IUser,
  IBillLumpSumAllocationItem,
  ICustomerLedgerEntry,
} from '@rice-mill-project/shared-types';
import { BillCustomersService } from '../bill-customers/bill-customers.service';
import { AuditService } from '../common/audit/audit.service';
import { RecordPaymentDto } from '../invoices/dto/record-payment.dto';

@Injectable()
export class BillInvoicesService {
  constructor(
    @InjectModel(BillInvoice.name)
    private readonly billInvoiceModel: Model<BillInvoiceDocument>,
    @InjectModel(BillPaymentReceipt.name)
    private readonly billPaymentReceiptModel: Model<BillPaymentReceiptDocument>,
    @Optional()
    private readonly billCustomersService?: BillCustomersService,
    @Optional()
    private readonly auditService?: AuditService,
  ) {}

  private normalizeBillPaymentFields(bill: BillInvoiceDocument): BillInvoiceDocument {
    const total = Number((bill.totalAmount || 0).toFixed(2));
    const paid = Number((bill.paidAmount || 0).toFixed(2));
    const discount = Number((bill.settlementDiscount || 0).toFixed(2));
    const computedBalance = Math.max(
      0,
      Number((total - (paid + discount)).toFixed(2)),
    );

    bill.paidAmount = paid;
    bill.settlementDiscount = discount;
    bill.balanceAmount = computedBalance;

    if (paid + discount > 0 && computedBalance === 0) {
      bill.paymentStatus = PaymentStatus.PAID;
    } else if (paid + discount > 0) {
      bill.paymentStatus = PaymentStatus.PARTIAL;
    } else {
      bill.paymentStatus = PaymentStatus.UNPAID;
    }
    return bill;
  }

  async getNextReceiptNumber(): Promise<string> {
    const receipts = await this.billPaymentReceiptModel
      .find({}, { receiptNumber: 1 })
      .exec();

    let maxNum = 0;
    const regex = /^BREC-(\d+)$/i;
    for (const r of receipts) {
      const match = (r.receiptNumber || '').match(regex);
      if (match && match[1]) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }

    return `BREC-${String(maxNum + 1).padStart(4, '0')}`;
  }

  private async saveReceiptWithRetry(
    payload: Omit<Partial<BillPaymentReceipt>, 'receiptNumber'>,
  ): Promise<BillPaymentReceiptDocument> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const receiptNumber = await this.getNextReceiptNumber();
      const receipt = new this.billPaymentReceiptModel({
        ...payload,
        receiptNumber,
      });
      try {
        return await receipt.save();
      } catch (err: any) {
        if (err?.code === 11000 && attempt < 2) {
          continue;
        }
        throw err;
      }
    }
    throw new BadRequestException('Failed to generate unique bill payment receipt number.');
  }

  getFinancialYearPrefix(date: Date = new Date()): string {
    const month = date.getMonth(); // 0 = Jan, 3 = April
    const year = date.getFullYear();
    const startYear = month >= 3 ? year : year - 1;
    const endYear = (startYear + 1) % 100;
    const startYearShort = startYear % 100;
    return `BILL-${startYearShort}${endYear}-`;
  }

  async getNextBillNumber(): Promise<string> {
    const prefix = this.getFinancialYearPrefix();
    const regex = new RegExp(`^${prefix}(\\d+)$`, 'i');

    const bills = await this.billInvoiceModel
      .find({ billNumber: { $regex: regex } }, { billNumber: 1 })
      .exec();

    let maxNum = 0;
    for (const b of bills) {
      const match = b.billNumber.match(regex);
      if (match && match[1]) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }

    const nextNum = maxNum + 1;
    return `${prefix}${String(nextNum).padStart(4, '0')}`;
  }

  async create(
    dto: CreateBillInvoiceDto,
    userId?: string,
  ): Promise<BillInvoiceDocument> {
    const billNumber = dto.billNumber?.trim() || (await this.getNextBillNumber());

    // Resolve customer snapshot if customerId is provided but snapshot details are sparse
    let customerSnapshot = dto.customerSnapshot;
    if (dto.customerId && (!customerSnapshot || !customerSnapshot.companyName)) {
      if (this.billCustomersService) {
        const customer = await this.billCustomersService.findById(dto.customerId);
        if (customer) {
          const addressLines = [
            customer.billingAddress?.line1,
            customer.billingAddress?.line2,
            customer.billingAddress?.city && customer.billingAddress?.pincode
              ? `${customer.billingAddress.city} - ${customer.billingAddress.pincode}`
              : customer.billingAddress?.city || '',
          ].filter(Boolean);

          customerSnapshot = {
            companyName: customer.companyName,
            billingAddress: addressLines.join('\n'),
            mobile: customer.mobile,
          };
        }
      }
    }

    if (!customerSnapshot || !customerSnapshot.companyName) {
      customerSnapshot = {
        companyName: 'Cash Customer',
        billingAddress: '',
      };
    }

    // Calculate item amounts and totals
    let subTotal = 0;
    const computedItems = (dto.items || []).map((item) => {
      const qty = Number(item.quantity) || 0;
      const rate = Number(item.rate) || 0;
      const amount = Number((qty * rate).toFixed(2));
      subTotal += amount;
      return {
        description: item.description,
        quantity: qty,
        unit: item.unit || 'Bag',
        rate,
        amount,
      };
    });

    subTotal = Number(subTotal.toFixed(2));
    const totalAmount = subTotal;

    const newBill = new this.billInvoiceModel({
      billNumber,
      date: dto.date ? new Date(dto.date) : new Date(),
      vehicleNumber: dto.vehicleNumber ? dto.vehicleNumber.trim().toUpperCase() : undefined,
      customerId: dto.customerId || undefined,
      customerSnapshot,
      items: computedItems,
      subTotal,
      totalAmount,
      paidAmount: 0,
      settlementDiscount: 0,
      balanceAmount: totalAmount,
      paymentStatus: PaymentStatus.UNPAID,
      notes: dto.notes,
      createdBy: userId,
    });

    const savedBill = await newBill.save();

    if (savedBill.customerId && this.billCustomersService) {
      await this.billCustomersService.updateBalance(
        savedBill.customerId,
        savedBill.totalAmount,
        0,
      );
    }

    return savedBill;
  }

  async findAll(query?: {
    search?: string;
    customerId?: string;
    startDate?: string;
    endDate?: string;
    paymentStatus?: PaymentStatus;
  }): Promise<BillInvoiceDocument[]> {
    const filter: any = {};

    if (
      query?.customerId &&
      query.customerId.trim() &&
      query.customerId !== 'undefined' &&
      query.customerId !== 'null'
    ) {
      const cId = query.customerId.trim();
      if (Types.ObjectId.isValid(cId)) {
        filter.customerId = {
          $in: [cId, new Types.ObjectId(cId)],
        };
      }
    }

    if (query?.paymentStatus) {
      if (query.paymentStatus === PaymentStatus.UNPAID) {
        filter.$and = filter.$and || [];
        filter.$and.push({
          $or: [
            { paymentStatus: PaymentStatus.UNPAID },
            { paymentStatus: { $exists: false } },
          ],
        });
      } else {
        filter.paymentStatus = query.paymentStatus;
      }
    }

    if (
      query?.search &&
      query.search.trim() &&
      query.search !== 'undefined' &&
      query.search !== 'null'
    ) {
      const searchRegex = new RegExp(query.search.trim(), 'i');
      filter.$or = [
        { billNumber: searchRegex },
        { 'customerSnapshot.companyName': searchRegex },
        { vehicleNumber: searchRegex },
      ];
    }

    if (query?.startDate || query?.endDate) {
      const dateFilter: any = {};
      if (
        query.startDate &&
        query.startDate !== 'undefined' &&
        query.startDate !== 'null' &&
        !isNaN(Date.parse(query.startDate))
      ) {
        dateFilter.$gte = new Date(query.startDate);
      }
      if (
        query.endDate &&
        query.endDate !== 'undefined' &&
        query.endDate !== 'null' &&
        !isNaN(Date.parse(query.endDate))
      ) {
        const end = new Date(query.endDate);
        end.setHours(23, 59, 59, 999);
        dateFilter.$lte = end;
      }
      if (Object.keys(dateFilter).length > 0) {
        filter.date = dateFilter;
      }
    }

    const bills = await this.billInvoiceModel.find(filter).sort({ createdAt: -1 }).exec();
    return bills.map((b) => this.normalizeBillPaymentFields(b));
  }

  async findById(id: string): Promise<BillInvoiceDocument> {
    const bill = await this.billInvoiceModel.findById(id).exec();
    if (!bill) {
      throw new NotFoundException(`Bill invoice with ID ${id} not found.`);
    }
    return this.normalizeBillPaymentFields(bill);
  }

  async update(
    id: string,
    dto: UpdateBillInvoiceDto,
    userId?: string,
  ): Promise<BillInvoiceDocument> {
    const bill = await this.findById(id);
    const oldCustomerId = bill.customerId ? bill.customerId.toString() : undefined;
    const oldTotal = bill.totalAmount || 0;

    if (bill.paymentStatus === PaymentStatus.PAID) {
      throw new BadRequestException(
        'This bill invoice is fully paid and cannot be edited because payments are already settled.',
      );
    }

    const hasSettledPayments =
      (bill.paidAmount || 0) > 0 ||
      (bill.settlementDiscount || 0) > 0 ||
      bill.paymentStatus !== PaymentStatus.UNPAID;

    if (dto.customerId !== undefined) {
      const requestedCustomerId = dto.customerId
        ? dto.customerId.toString().trim() || undefined
        : undefined;
      if (requestedCustomerId !== oldCustomerId && hasSettledPayments) {
        throw new BadRequestException(
          'Cannot change or unlink the buyer on a bill invoice that already has recorded payments or settlement discounts. Buyer changes are only allowed on UNPAID bills.',
        );
      }
      if (requestedCustomerId) {
        bill.customerId = requestedCustomerId;
      } else {
        bill.set('customerId', undefined);
      }
    }

    if (dto.billNumber) {
      bill.billNumber = dto.billNumber.trim().toUpperCase();
    }
    if (dto.date) {
      bill.date = new Date(dto.date);
    }
    if (dto.vehicleNumber !== undefined) {
      bill.vehicleNumber = dto.vehicleNumber ? dto.vehicleNumber.trim().toUpperCase() : undefined;
    }
    if (dto.customerSnapshot) {
      bill.customerSnapshot = dto.customerSnapshot;
    }
    if (dto.notes !== undefined) {
      bill.notes = dto.notes;
    }

    if (dto.items && dto.items.length > 0) {
      let subTotal = 0;
      const computedItems = dto.items.map((item) => {
        const qty = Number(item.quantity) || 0;
        const rate = Number(item.rate) || 0;
        const amount = Number((qty * rate).toFixed(2));
        subTotal += amount;
        return {
          description: item.description,
          quantity: qty,
          unit: item.unit || 'Bag',
          rate,
          amount,
        };
      });

      const newTotal = Number(subTotal.toFixed(2));
      const alreadySettled = Number(
        ((bill.paidAmount || 0) + (bill.settlementDiscount || 0)).toFixed(2),
      );
      if (newTotal < alreadySettled) {
        throw new BadRequestException(
          `Cannot reduce bill total to ₹${newTotal} because ₹${alreadySettled} has already been settled against this bill.`,
        );
      }

      bill.items = computedItems;
      bill.subTotal = newTotal;
      bill.totalAmount = newTotal;
      bill.balanceAmount = Math.max(0, Number((newTotal - alreadySettled).toFixed(2)));
      if (bill.balanceAmount === 0 && alreadySettled > 0) {
        bill.paymentStatus = PaymentStatus.PAID;
      } else if (alreadySettled > 0) {
        bill.paymentStatus = PaymentStatus.PARTIAL;
      } else {
        bill.paymentStatus = PaymentStatus.UNPAID;
      }
    }

    const updatedBill = await bill.save();
    const newCustomerId = updatedBill.customerId ? updatedBill.customerId.toString() : undefined;
    const newTotal = updatedBill.totalAmount || 0;

    if (this.billCustomersService) {
      if (oldCustomerId === newCustomerId) {
        const deltaTotal = Number((newTotal - oldTotal).toFixed(2));
        if (deltaTotal !== 0 && newCustomerId) {
          await this.billCustomersService.updateBalance(newCustomerId, deltaTotal, 0);
        }
      } else {
        if (oldCustomerId) {
          await this.billCustomersService.updateBalance(
            oldCustomerId,
            -oldTotal,
            -(updatedBill.paidAmount || 0),
            -(updatedBill.settlementDiscount || 0),
          );
        }
        if (newCustomerId) {
          await this.billCustomersService.updateBalance(
            newCustomerId,
            newTotal,
            updatedBill.paidAmount || 0,
            updatedBill.settlementDiscount || 0,
          );
        }
      }
    }

    return updatedBill;
  }

  async delete(id: string): Promise<{ success: boolean; message: string }> {
    const bill = await this.findById(id);
    if ((bill.paidAmount || 0) > 0 || (bill.settlementDiscount || 0) > 0) {
      throw new BadRequestException(
        'Cannot delete a bill invoice that already has recorded payments or settlement discounts.',
      );
    }

    const deleted = await this.billInvoiceModel.findByIdAndDelete(id).exec();
    if (!deleted) {
      throw new NotFoundException(`Bill invoice with ID ${id} not found.`);
    }
    if (deleted.customerId && this.billCustomersService) {
      await this.billCustomersService.updateBalance(
        deleted.customerId.toString(),
        -(deleted.totalAmount || 0),
        0,
      );
    }
    return { success: true, message: 'Bill invoice deleted successfully.' };
  }

  async recordPayment(
    billId: string,
    dto: RecordPaymentDto,
    actorUser?: IUser,
  ): Promise<{ bill: BillInvoiceDocument; receipt: BillPaymentReceiptDocument }> {
    const bill = await this.findById(billId);

    const paymentAmount = Number((dto.amount || 0).toFixed(2));
    const discountGiven = Number((dto.discount || 0).toFixed(2));

    if (paymentAmount < 0 || discountGiven < 0) {
      throw new BadRequestException(
        'Payment amount and settlement discount cannot be negative.',
      );
    }

    if (paymentAmount + discountGiven <= 0) {
      throw new BadRequestException(
        'Payment amount or settlement discount must be greater than zero.',
      );
    }

    const currentBalance = Math.max(
      0,
      Number(
        (
          bill.totalAmount -
          ((bill.paidAmount || 0) + (bill.settlementDiscount || 0))
        ).toFixed(2),
      ),
    );

    if (paymentAmount + discountGiven > currentBalance + 0.05) {
      throw new BadRequestException(
        `Total settlement amount (₹${(paymentAmount + discountGiven).toFixed(2)}) exceeds current pending balance of ₹${currentBalance.toFixed(2)}.`,
      );
    }

    const savedReceipt = await this.saveReceiptWithRetry({
      billInvoiceId: bill._id.toString(),
      customerId: bill.customerId || undefined,
      customerName: bill.customerSnapshot?.companyName || 'Cash Customer',
      amount: paymentAmount,
      discountGiven,
      paymentDate: new Date(dto.paymentDate),
      paymentMode: dto.paymentMode,
      transactionReference: dto.transactionReference?.trim(),
      notes: dto.notes?.trim(),
      recordedBy: actorUser?.id,
    });

    bill.paidAmount = Number(((bill.paidAmount || 0) + paymentAmount).toFixed(2));
    bill.settlementDiscount = Number(
      ((bill.settlementDiscount || 0) + discountGiven).toFixed(2),
    );
    bill.balanceAmount = Math.max(
      0,
      Number(
        (
          bill.totalAmount -
          (bill.paidAmount + bill.settlementDiscount)
        ).toFixed(2),
      ),
    );

    if (bill.balanceAmount === 0) {
      bill.paymentStatus = PaymentStatus.PAID;
    } else if (bill.paidAmount + bill.settlementDiscount > 0) {
      bill.paymentStatus = PaymentStatus.PARTIAL;
    } else {
      bill.paymentStatus = PaymentStatus.UNPAID;
    }

    const updatedBill = await bill.save();

    if (bill.customerId && this.billCustomersService) {
      await this.billCustomersService.updateBalance(
        bill.customerId.toString(),
        0,
        paymentAmount,
        discountGiven,
      );
    }

    if (actorUser && this.auditService) {
      await this.auditService.log({
        userId: actorUser.id,
        action: 'BILL_INVOICE_PAYMENT_RECORD',
        module: 'BILL_INVOICING',
        performedBy: `${actorUser.name} (${actorUser.role})`,
        metadata: {
          billInvoiceId: bill._id.toString(),
          billNumber: bill.billNumber,
          receiptNumber: savedReceipt.receiptNumber,
          paidAmount: paymentAmount,
          discountGiven,
          remainingBalance: bill.balanceAmount,
        },
      });
    }

    return { bill: updatedBill, receipt: savedReceipt };
  }

  async allocateCustomerBillPayment(
    customerId: string,
    dto: RecordPaymentDto,
    actorUser?: IUser,
  ): Promise<{
    receipt: BillPaymentReceiptDocument;
    allocations: IBillLumpSumAllocationItem[];
    totalDiscountsApplied: number;
    unallocatedAdvance: number;
  }> {
    let customerName = 'Customer';
    let customerBalanceBefore = 0;
    if (this.billCustomersService) {
      const customer = await this.billCustomersService.findById(customerId);
      if (!customer) {
        throw new NotFoundException('Bill customer not found.');
      }
      customerName = customer.companyName;
      customerBalanceBefore = customer.currentBalance || 0;
    }

    const custIdFilter = Types.ObjectId.isValid(customerId)
      ? { $in: [customerId, new Types.ObjectId(customerId)] }
      : customerId;

    const pendingBillsRaw = await this.billInvoiceModel
      .find({
        customerId: custIdFilter as any,
        paymentStatus: { $ne: PaymentStatus.PAID },
      })
      .sort({ date: 1, createdAt: 1 })
      .exec();

    const pendingBills = pendingBillsRaw
      .map((b) => this.normalizeBillPaymentFields(b))
      .filter((b) => (b.balanceAmount || 0) > 0);

    const discountsMap = new Map<string, number>();
    if (Array.isArray(dto.discounts)) {
      for (const d of dto.discounts) {
        if (d && d.invoiceId && d.discount > 0) {
          const bill = pendingBills.find((b) => b._id.toString() === d.invoiceId);
          if (
            bill &&
            Number(d.discount.toFixed(2)) > Number(bill.balanceAmount.toFixed(2)) + 0.05
          ) {
            throw new BadRequestException(
              `Discount for bill ${bill.billNumber} (₹${d.discount.toFixed(2)}) exceeds current pending balance of ₹${bill.balanceAmount.toFixed(2)}.`,
            );
          }
          discountsMap.set(d.invoiceId, Number(d.discount.toFixed(2)));
        }
      }
    }

    let remainingPayment = Number((dto.amount || 0).toFixed(2));
    if (remainingPayment < 0) {
      throw new BadRequestException('Payment amount cannot be negative.');
    }
    if (remainingPayment <= 0 && discountsMap.size === 0) {
      throw new BadRequestException(
        'Payment amount or settlement discount must be greater than zero.',
      );
    }

    let totalDiscountsApplied = 0;
    const allocations: IBillLumpSumAllocationItem[] = [];

    for (const bill of pendingBills) {
      const billId = bill._id.toString();
      const prevBal = Number((bill.balanceAmount || 0).toFixed(2));
      if (prevBal <= 0) continue;

      const discountForBill = Number(
        Math.min(prevBal, discountsMap.get(billId) || 0).toFixed(2),
      );
      if (discountForBill > 0) {
        bill.settlementDiscount = Number(
          ((bill.settlementDiscount || 0) + discountForBill).toFixed(2),
        );
        totalDiscountsApplied = Number(
          (totalDiscountsApplied + discountForBill).toFixed(2),
        );
      }

      const balanceAfterDiscount = Number(
        Math.max(0, prevBal - discountForBill).toFixed(2),
      );
      const allocated =
        remainingPayment > 0
          ? Number(Math.min(balanceAfterDiscount, remainingPayment).toFixed(2))
          : 0;

      if (allocated > 0) {
        bill.paidAmount = Number(((bill.paidAmount || 0) + allocated).toFixed(2));
        remainingPayment = Number((remainingPayment - allocated).toFixed(2));
      }

      bill.balanceAmount = Number(
        Math.max(
          0,
          bill.totalAmount - ((bill.paidAmount || 0) + (bill.settlementDiscount || 0)),
        ).toFixed(2),
      );

      if (bill.balanceAmount === 0) {
        bill.paymentStatus = PaymentStatus.PAID;
      } else if ((bill.paidAmount || 0) + (bill.settlementDiscount || 0) > 0) {
        bill.paymentStatus = PaymentStatus.PARTIAL;
      } else {
        bill.paymentStatus = PaymentStatus.UNPAID;
      }

      await bill.save();

      if (allocated > 0 || discountForBill > 0) {
        allocations.push({
          billInvoiceId: billId,
          billNumber: bill.billNumber,
          allocatedAmount: allocated,
          discountAmount: discountForBill > 0 ? discountForBill : undefined,
          previousBalance: prevBal,
          newBalance: bill.balanceAmount,
          status: bill.paymentStatus,
        });
      }
    }

    const allocationSummary =
      allocations.length > 0
        ? `Allocated across ${allocations.length} bill(s): ` +
          allocations
            .map((a) => {
              let text = `${a.billNumber} (₹${a.allocatedAmount.toFixed(2)})`;
              if (a.discountAmount && a.discountAmount > 0) {
                text += ` [Disc: ₹${a.discountAmount.toFixed(2)}]`;
              }
              return text;
            })
            .join(', ')
        : customerBalanceBefore > 0
        ? 'Payment toward Opening Balance / Account Receivable'
        : 'Unallocated advance bill payment';

    const notes = dto.notes
      ? `${dto.notes.trim()} | ${allocationSummary}`
      : allocationSummary;

    const savedReceipt = await this.saveReceiptWithRetry({
      customerId,
      customerName,
      amount: Number((dto.amount || 0).toFixed(2)),
      discountGiven: totalDiscountsApplied,
      paymentDate: new Date(dto.paymentDate),
      paymentMode: dto.paymentMode,
      transactionReference: dto.transactionReference?.trim(),
      notes,
      recordedBy: actorUser?.id,
    });

    if (this.billCustomersService) {
      await this.billCustomersService.updateBalance(
        customerId,
        0,
        Number((dto.amount || 0).toFixed(2)),
        totalDiscountsApplied,
      );
    }

    if (actorUser && this.auditService) {
      await this.auditService.log({
        userId: actorUser.id,
        action: 'BILL_CUSTOMER_PAYMENT_ALLOCATED',
        module: 'BILL_INVOICING',
        performedBy: `${actorUser.name} (${actorUser.role})`,
        metadata: {
          customerId,
          receiptNumber: savedReceipt.receiptNumber,
          totalAmount: dto.amount,
          totalDiscountsApplied,
          billsAllocatedCount: allocations.length,
          allocations,
          unallocatedAdvance: Math.max(0, remainingPayment),
        },
      });
    }

    return {
      receipt: savedReceipt,
      allocations,
      totalDiscountsApplied,
      unallocatedAdvance: Math.max(0, remainingPayment),
    };
  }

  async getPayments(filters?: {
    billInvoiceId?: string;
    customerId?: string;
  }): Promise<BillPaymentReceiptDocument[]> {
    const query: any = {};

    if (filters?.billInvoiceId) {
      const bId = filters.billInvoiceId.trim();
      query.billInvoiceId = Types.ObjectId.isValid(bId)
        ? { $in: [bId, new Types.ObjectId(bId)] }
        : bId;
    }

    if (filters?.customerId) {
      const cId = filters.customerId.trim();
      query.customerId = Types.ObjectId.isValid(cId)
        ? { $in: [cId, new Types.ObjectId(cId)] }
        : cId;
    }

    return this.billPaymentReceiptModel
      .find(query)
      .sort({ paymentDate: -1, createdAt: -1 })
      .exec();
  }

  async getCustomerLedger(customerId: string): Promise<ICustomerLedgerEntry[]> {
    const customer = this.billCustomersService
      ? await this.billCustomersService.findById(customerId)
      : null;
    if (!customer) {
      throw new NotFoundException('Bill customer not found.');
    }

    const custIdFilter = Types.ObjectId.isValid(customerId)
      ? { $in: [customerId, new Types.ObjectId(customerId)] }
      : customerId;

    const [bills, receipts] = await Promise.all([
      this.billInvoiceModel
        .find({ customerId: custIdFilter as any })
        .sort({ date: 1, createdAt: 1 })
        .exec(),
      this.billPaymentReceiptModel
        .find({ customerId: custIdFilter as any })
        .sort({ paymentDate: 1, createdAt: 1 })
        .exec(),
    ]);

    const entries: ICustomerLedgerEntry[] = [];

    const openBal = Number((customer.openingBalance || 0).toFixed(2));
    if (openBal !== 0) {
      entries.push({
        id: 'OPENING',
        date: (customer as any).createdAt || new Date(),
        type: 'OPENING_BALANCE',
        referenceNo: 'OPEN-BAL',
        description:
          openBal > 0
            ? 'Account Opening Balance (Receivable / Dr)'
            : 'Account Opening Balance (Advance Credit / Cr)',
        debit: openBal > 0 ? openBal : 0,
        credit: openBal < 0 ? Math.abs(openBal) : 0,
        runningBalance: openBal,
      });
    }

    for (const bill of bills) {
      entries.push({
        id: bill._id.toString(),
        date: bill.date,
        type: 'INVOICE',
        referenceNo: bill.billNumber,
        description: `Bill Invoice (${(bill.items || []).length} items - ${bill.vehicleNumber || 'Dispatch'})`,
        debit: bill.totalAmount,
        credit: 0,
        runningBalance: 0,
      });
    }

    for (const rec of receipts) {
      if (rec.amount > 0) {
        entries.push({
          id: rec._id.toString(),
          date: rec.paymentDate,
          type: 'PAYMENT',
          referenceNo: rec.receiptNumber,
          description: `Payment Received (${rec.paymentMode}${rec.transactionReference ? ' - ' + rec.transactionReference : ''})`,
          debit: 0,
          credit: rec.amount,
          runningBalance: 0,
        });
      }

      if (rec.discountGiven && rec.discountGiven > 0) {
        entries.push({
          id: `${rec._id.toString()}_disc`,
          date: rec.paymentDate,
          type: 'PAYMENT',
          referenceNo: `${rec.receiptNumber}-DISC`,
          description: `Settlement Discount / Waiver (${rec.receiptNumber})`,
          debit: 0,
          credit: rec.discountGiven,
          runningBalance: 0,
        });
      }
    }

    entries.sort((a, b) => {
      if (a.type === 'OPENING_BALANCE' && b.type !== 'OPENING_BALANCE') return -1;
      if (b.type === 'OPENING_BALANCE' && a.type !== 'OPENING_BALANCE') return 1;
      return new Date(a.date).getTime() - new Date(b.date).getTime();
    });

    let current = 0;
    for (const item of entries) {
      current = current + item.debit - item.credit;
      item.runningBalance = Number(current.toFixed(2));
    }

    return entries;
  }
}
