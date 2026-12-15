import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';
import { PaymentMode } from '@rice-mill-project/shared-types';

export type BillPaymentReceiptDocument = HydratedDocument<BillPaymentReceipt>;

@Schema({
  timestamps: true,
  collection: 'bill_payment_receipts',
  toJSON: {
    virtuals: true,
    transform: (_doc, ret: any) => {
      ret.id = ret._id ? ret._id.toString() : ret.id;
      delete ret._id;
      delete ret.__v;
      return ret;
    },
  },
  toObject: {
    virtuals: true,
    transform: (_doc, ret: any) => {
      ret.id = ret._id ? ret._id.toString() : ret.id;
      delete ret._id;
      delete ret.__v;
      return ret;
    },
  },
})
export class BillPaymentReceipt {
  @Prop({ type: String, required: true, unique: true, index: true, uppercase: true })
  receiptNumber!: string; // e.g. "BREC-0001"

  @Prop({ type: SchemaTypes.ObjectId, ref: 'BillInvoice', required: false, index: true })
  billInvoiceId?: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'BillCustomer', required: false, index: true })
  customerId?: string;

  @Prop({ type: String, required: false, trim: true })
  customerName?: string;

  @Prop({ type: Number, required: true })
  amount!: number;

  @Prop({ type: Number, required: true, default: 0 })
  discountGiven!: number;

  @Prop({ type: Date, required: true, default: Date.now })
  paymentDate!: Date;

  @Prop({
    type: String,
    enum: Object.values(PaymentMode),
    required: true,
    default: PaymentMode.CASH,
  })
  paymentMode!: PaymentMode;

  @Prop({ type: String, required: false, trim: true })
  transactionReference?: string;

  @Prop({ type: String, required: false })
  notes?: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: false })
  recordedBy?: string;
}

export const BillPaymentReceiptSchema = SchemaFactory.createForClass(BillPaymentReceipt);
BillPaymentReceiptSchema.index({ paymentDate: -1 });
