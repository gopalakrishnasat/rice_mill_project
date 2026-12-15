import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEnum,
  IsNumber,
  IsIn,
} from 'class-validator';
import { ProductCategory, ProductUnit, WeightUnit } from '@rice-mill-project/shared-types';

export class CreateProductDto {
  @IsString()
  @IsOptional()
  productCode?: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsEnum(ProductCategory)
  @IsNotEmpty()
  category!: ProductCategory;

  @IsString()
  @IsNotEmpty()
  hsnCode!: string;

  @IsNumber()
  @IsNotEmpty()
  bagWeightKg!: number;

  @IsNumber()
  @IsOptional()
  bagWeightValue?: number;

  @IsIn(['kg', 'g'])
  @IsOptional()
  bagWeightUnit?: WeightUnit;

  @IsIn(['BAG', 'KG', 'G'])
  @IsNotEmpty()
  unit!: ProductUnit;

  @IsNumber()
  @IsNotEmpty()
  defaultRate!: number;

  @IsNumber()
  @IsOptional()
  taxRatePercent?: number;
}
