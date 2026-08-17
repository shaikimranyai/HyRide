import { IsIn, IsNumber, IsOptional, IsString, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { VehicleType } from "../common/types";

export class PointDto {
  @IsNumber()
  lat!: number;

  @IsNumber()
  lng!: number;
}

export class FareEstimateDto {
  @ValidateNested()
  @Type(() => PointDto)
  pickup!: PointDto;

  @ValidateNested()
  @Type(() => PointDto)
  destination!: PointDto;

  @IsIn(["auto", "bike"])
  vehicle_type!: VehicleType;

  @IsOptional()
  @IsString()
  region_code?: string;

  @IsOptional()
  @IsString()
  requested_time?: string;
}

export interface FareEstimate {
  suggested_min_fare: number;
  distance_km: number;
  duration_min: number;
  estimated_pickup_time: number;
  platform_fee: number;
  region_code: string;
  pricing_breakdown?: {
    route_source: string;
    base_fare: number;
    distance_fare: number;
    duration_fare: number;
    platform_fee: number;
    subtotal: number;
    traffic_factor: number;
    weather_factor: number;
    demand_factor: number;
    time_of_day_factor: number;
    applied_multiplier: number;
    raw_fare: number;
    weather: {
      source: string;
      precipitation_mm: number;
      wind_kmh: number;
      weather_code: number;
      multiplier: number;
      label: string;
    };
    demand: {
      open_ride_count: number;
      multiplier: number;
    };
    notes: string[];
  };
}
