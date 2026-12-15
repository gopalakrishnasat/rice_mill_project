import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BillCustomer, BillCustomerSchema } from './schemas/bill-customer.schema';
import { BillCustomersService } from './bill-customers.service';
import { BillCustomersController } from './bill-customers.controller';
import { AuditModule } from '../common/audit/audit.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: BillCustomer.name, schema: BillCustomerSchema },
    ]),
    AuditModule,
  ],
  controllers: [BillCustomersController],
  providers: [BillCustomersService],
  exports: [BillCustomersService],
})
export class BillCustomersModule {}
