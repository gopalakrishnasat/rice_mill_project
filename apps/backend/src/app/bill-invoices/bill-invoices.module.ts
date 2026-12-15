import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BillInvoice, BillInvoiceSchema } from './schemas/bill-invoice.schema';
import {
  BillPaymentReceipt,
  BillPaymentReceiptSchema,
} from './schemas/bill-payment-receipt.schema';
import { BillInvoicesService } from './bill-invoices.service';
import { BillPdfGeneratorService } from './bill-pdf-generator.service';
import { BillInvoicesController } from './bill-invoices.controller';
import { BillCustomersModule } from '../bill-customers/bill-customers.module';
import { AuditModule } from '../common/audit/audit.module';
import { CompanyModule } from '../company/company.module';
import { PdfGeneratorService } from '../invoices/services/pdf-generator.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: BillInvoice.name, schema: BillInvoiceSchema },
      { name: BillPaymentReceipt.name, schema: BillPaymentReceiptSchema },
    ]),
    BillCustomersModule,
    CompanyModule,
    AuditModule,
  ],
  controllers: [BillInvoicesController],
  providers: [BillInvoicesService, BillPdfGeneratorService, PdfGeneratorService],
  exports: [BillInvoicesService],
})
export class BillInvoicesModule {}
