import { IsIn, IsNumber, IsOptional, IsString, IsUUID, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { PointDto } from "../pricing/dto";
import { VehicleType } from "../common/types";

export class CreateRideRequestDto {
  @IsOptional()
  @IsUUID()
  rider_id?: string;

  @ValidateNested()
  @Type(() => PointDto)
  pickup!: PointDto;

  @ValidateNested()
  @Type(() => PointDto)
  destination!: PointDto;

  @IsString()
  pickup_address!: string;

  @IsString()
  destination_address!: string;

  @IsIn(["auto", "bike"])
  vehicle_type!: VehicleType;

  @IsNumber()
  offered_fare!: number;

  @IsOptional()
  @IsString()
  region_code?: string;
}

export class BoardQueryDto {
  @Type(() => Number)
  @IsNumber()
  lat!: number;

  @Type(() => Number)
  @IsNumber()
  lng!: number;

  @IsIn(["auto", "bike"])
  vehicle_type!: VehicleType;

  @IsOptional()
  @IsString()
  region_code?: string;

  @IsOptional()
  @IsIn(["distance", "fare", "recency"])
  sort?: "distance" | "fare" | "recency";
}

export class AcceptRideDto {
  @IsOptional()
  @IsUUID()
  driver_id?: string;
}

export class ConfirmPickupDto {
  @IsOptional()
  @IsUUID()
  driver_id?: string;

  @IsString()
  pickup_code!: string;
}

export class NavigationQueryDto {
  @Type(() => Number)
  @IsNumber()
  driver_lat!: number;

  @Type(() => Number)
  @IsNumber()
  driver_lng!: number;
}

export class CancelRideDto {
  @IsOptional()
  @IsUUID()
  rider_id?: string;

  @IsString()
  reason!: string;
}

export class RideLocationDto {
  @IsOptional()
  @IsUUID()
  user_id?: string;

  @IsNumber()
  lat!: number;

  @IsNumber()
  lng!: number;
}

export class RideMessageDto {
  @IsOptional()
  @IsUUID()
  sender_id?: string;

  @IsString()
  body!: string;
}
