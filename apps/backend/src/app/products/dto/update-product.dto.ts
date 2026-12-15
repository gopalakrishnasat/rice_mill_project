import {
  IsString,
  IsOptional,
  IsEnum,
  IsNumber,
  IsBoolean,
  IsIn,
} from 'class-validator';
import { ProductCategory, ProductUnit, WeightUnit } from '@rice-mill-project/shared-types';

export class UpdateProductDto {
  @IsString()
  @IsOptional()
  productCode?: string;

  @IsString()
  @IsOptional()
  name?: string;

  @IsEnum(ProductCategory)
  @IsOptional()
  category?: ProductCategory;

  @IsString()
  @IsOptional()
  hsnCode?: string;

  @IsNumber()
  @IsOptional()
  bagWeightKg?: number;

  @IsNumber()
  @IsOptional()
  bagWeightValue?: number;

  @IsIn(['kg', 'g'])
  @IsOptional()
  bagWeightUnit?: WeightUnit;

  @IsIn(['BAG', 'KG', 'G'])
  @IsOptional()
  unit?: ProductUnit;

  @IsNumber()
  @IsOptional()
  defaultRate?: number;

  @IsNumber()
  @IsOptional()
  taxRatePercent?: number;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
