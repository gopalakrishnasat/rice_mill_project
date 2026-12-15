import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  Req,
  Res,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';
import { BillInvoicesService } from './bill-invoices.service';
import { BillPdfGeneratorService } from './bill-pdf-generator.service';
import { BillCustomersService } from '../bill-customers/bill-customers.service';
import { PdfGeneratorService } from '../invoices/services/pdf-generator.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  UserRole,
  IUser,
  PaymentStatus,
} from '@rice-mill-project/shared-types';
import { CreateBillInvoiceDto } from './dto/create-bill-invoice.dto';
import { UpdateBillInvoiceDto } from './dto/update-bill-invoice.dto';
import { RecordPaymentDto } from '../invoices/dto/record-payment.dto';

@Controller('bill-invoices')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BillInvoicesController {
  constructor(
    private readonly billInvoicesService: BillInvoicesService,
    private readonly billPdfGeneratorService: BillPdfGeneratorService,
    private readonly billCustomersService: BillCustomersService,
    private readonly pdfGeneratorService: PdfGeneratorService,
  ) {}

  @Get('next-number')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  async getNextBillNumber() {
    const nextBillNumber = await this.billInvoicesService.getNextBillNumber();
    return {
      success: true,
      message: 'Next bill number generated',
      data: { nextBillNumber },
    };
  }

  @Get('payments')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.VIEW_ONLY_ADMIN)
  async getPayments(@Query('customerId') customerId?: string) {
    const receipts = await this.billInvoicesService.getPayments({ customerId });
    return {
      success: true,
      message: 'Bill payment receipts retrieved',
      data: receipts,
    };
  }

  @Get('customer/:customerId/ledger')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.VIEW_ONLY_ADMIN)
  async getCustomerLedger(@Param('customerId') customerId: string) {
    const ledger = await this.billInvoicesService.getCustomerLedger(customerId);
    return {
      success: true,
      message: 'Bill customer Khata ledger retrieved successfully.',
      data: ledger,
    };
  }

  @Get('customer/:customerId/statement/pdf')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.VIEW_ONLY_ADMIN)
  async downloadCustomerStatementPdf(
    @Param('customerId') customerId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Res() res: Response,
  ) {
    const customer = await this.billCustomersService.findById(customerId);
    const ledger = await this.billInvoicesService.getCustomerLedger(customerId);
    const pdfBuffer = await this.pdfGeneratorService.generateCustomerStatementPdf(
      customer,
      ledger,
      { startDate, endDate },
    );

    const fromStr = (startDate || '').replace(/-/g, '');
    const toStr = (endDate || '').replace(/-/g, '');
    const filename = `Bill_Statement_${customer?.customerCode || 'Buyer'}_${fromStr}_to_${toStr}.pdf`;

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Content-Length': pdfBuffer.length.toString(),
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });

    res.end(pdfBuffer);
  }

  @Post('customer/:customerId/allocate-payment')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  async allocateCustomerPayment(
    @Param('customerId') customerId: string,
    @Body() dto: RecordPaymentDto,
    @Req() req: { user?: IUser },
  ) {
    const result = await this.billInvoicesService.allocateCustomerBillPayment(
      customerId,
      dto,
      req?.user,
    );
    return {
      success: true,
      message: `Payment of ₹${dto.amount.toFixed(2)} allocated across ${result.allocations.length} bill(s). Receipt ${result.receipt.receiptNumber} generated.`,
      data: result,
    };
  }

  @Get(':id/payments')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.VIEW_ONLY_ADMIN)
  async getBillPayments(@Param('id') id: string) {
    const receipts = await this.billInvoicesService.getPayments({ billInvoiceId: id });
    return {
      success: true,
      message: 'Bill payment receipts retrieved',
      data: receipts,
    };
  }

  @Post(':id/payments')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  async recordPayment(
    @Param('id') id: string,
    @Body() dto: RecordPaymentDto,
    @Req() req: { user?: IUser },
  ) {
    const result = await this.billInvoicesService.recordPayment(id, dto, req?.user);
    return {
      success: true,
      message: `Payment of ₹${dto.amount.toFixed(2)} recorded against bill ${result.bill.billNumber}. Receipt ${result.receipt.receiptNumber} generated.`,
      data: result,
    };
  }

  @Get(':id/pdf')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.VIEW_ONLY_ADMIN)
  async downloadBillPdf(
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const bill = await this.billInvoicesService.findById(id);
    if (!bill) {
      return res.status(HttpStatus.NOT_FOUND).json({
        success: false,
        message: 'Bill invoice not found.',
      });
    }

    const pdfBuffer = await this.billPdfGeneratorService.generateBillPdf(bill);
    const cleanNumber = (bill.billNumber || 'BILL').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `Bill_Invoice_${cleanNumber}.pdf`;

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Content-Length': pdfBuffer.length.toString(),
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });

    res.end(pdfBuffer);
  }

  @Get(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.VIEW_ONLY_ADMIN)
  async findById(@Param('id') id: string) {
    const bill = await this.billInvoicesService.findById(id);
    return {
      success: true,
      message: 'Bill invoice retrieved',
      data: bill,
    };
  }

  @Get()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.VIEW_ONLY_ADMIN)
  async findAll(
    @Query('search') search?: string,
    @Query('customerId') customerId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('paymentStatus') paymentStatus?: PaymentStatus,
  ) {
    const bills = await this.billInvoicesService.findAll({
      search,
      customerId,
      startDate,
      endDate,
      paymentStatus,
    });
    return {
      success: true,
      message: 'Bill invoices retrieved',
      data: bills,
    };
  }

  @Post()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  async create(
    @Body() dto: CreateBillInvoiceDto,
    @Req() req: { user?: IUser },
  ) {
    const bill = await this.billInvoicesService.create(dto, req.user?.id);
    return {
      success: true,
      message: 'Bill invoice created successfully',
      data: bill,
    };
  }

  @Put(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateBillInvoiceDto,
    @Req() req: { user?: IUser },
  ) {
    const bill = await this.billInvoicesService.update(id, dto, req.user?.id);
    return {
      success: true,
      message: 'Bill invoice updated successfully',
      data: bill,
    };
  }

  @Delete(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  async delete(@Param('id') id: string) {
    const result = await this.billInvoicesService.delete(id);
    return result;
  }
}
