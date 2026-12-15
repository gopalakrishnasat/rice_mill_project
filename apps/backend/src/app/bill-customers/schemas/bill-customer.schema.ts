import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';
import { ICustomerAddress } from '@rice-mill-project/shared-types';

export type BillCustomerDocument = HydratedDocument<BillCustomer>;

function normalizeBillCustomerDoc(_doc: unknown, ret: any) {
  ret.id = ret._id ? ret._id.toString() : ret.id;
  ret.currentBalance = Number((ret.currentBalance ?? 0).toFixed(2));
  ret.totalBilled = Number((ret.totalBilled ?? 0).toFixed(2));
  ret.totalPaid = Number((ret.totalPaid ?? 0).toFixed(2));
  ret.openingBalance = Number((ret.openingBalance ?? 0).toFixed(2));
  delete ret._id;
  delete ret.__v;
  return ret;
}

@Schema({
  timestamps: true,
  collection: 'bill_customers',
  toJSON: {
    virtuals: true,
    transform: normalizeBillCustomerDoc,
  },
  toObject: {
    virtuals: true,
    transform: normalizeBillCustomerDoc,
  },
})
export class BillCustomer {
  @Prop({ type: String, required: true, unique: true, index: true, uppercase: true })
  customerCode!: string; // e.g. "BCUST-001"

  @Prop({ type: String, required: true, trim: true, index: true })
  companyName!: string;

  @Prop({ type: String, required: false, trim: true })
  contactPerson?: string;

  @Prop({ type: String, required: true, trim: true, index: true })
  mobile!: string;

  @Prop({ type: String, required: false, trim: true, lowercase: true })
  email?: string;

  @Prop({ type: String, required: false, uppercase: true, trim: true, index: true })
  gstin?: string;

  @Prop({ type: String, required: false, uppercase: true, trim: true })
  pan?: string;

  @Prop({ type: SchemaTypes.Mixed, required: true })
  billingAddress!: ICustomerAddress;

  @Prop({ type: SchemaTypes.Mixed, required: false })
  shippingAddress?: ICustomerAddress;

  @Prop({ type: Number, required: false, default: 0 })
  creditLimit?: number;

  @Prop({ type: Number, required: true, default: 0 })
  openingBalance!: number;

  @Prop({ type: Number, required: true, default: 0 })
  currentBalance!: number;

  @Prop({ type: Number, required: true, default: 0 })
  totalBilled!: number;

  @Prop({ type: Number, required: true, default: 0 })
  totalPaid!: number;

  @Prop({ type: Boolean, required: true, default: true })
  isActive!: boolean;

  @Prop({ type: String, required: false })
  notes?: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: false })
  createdBy?: string;
}

export const BillCustomerSchema = SchemaFactory.createForClass(BillCustomer);
BillCustomerSchema.index({ companyName: 'text', customerCode: 'text', mobile: 'text', gstin: 'text' });
BillCustomerSchema.index({ customerCode: 1, companyName: 1 });
