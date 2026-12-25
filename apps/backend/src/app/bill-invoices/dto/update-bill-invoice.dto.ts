import {
  IsString,
  IsOptional,
  IsArray,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { BillInvoiceItemDto, BillInvoiceCustomerSnapshotDto } from './create-bill-invoice.dto';

export class UpdateBillInvoiceDto {
  @IsString()
  @IsOptional()
  billNumber?: string;

  @IsOptional()
  date?: string | Date;

  @IsString()
  @IsOptional()
  vehicleNumber?: string;

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @IsOptional()
  customerId?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => BillInvoiceCustomerSnapshotDto)
  customerSnapshot?: BillInvoiceCustomerSnapshotDto;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BillInvoiceItemDto)
  @IsOptional()
  items?: BillInvoiceItemDto[];

  @IsString()
  @IsOptional()
  notes?: string;
}
