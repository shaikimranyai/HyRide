import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../common/database.module";
import { FareEstimate, FareEstimateDto } from "./dto";
import { MapsDistanceProvider } from "./maps-distance.provider";

interface PricingConfigRow {
  base_fare: string;
  per_km_rate: string;
  per_min_rate: string;
  platform_fee: string;
  enabled: boolean;
}

interface WeatherContext {
  source: "open-meteo" | "fallback";
  precipitation_mm: number;
  wind_kmh: number;
  weather_code: number;
  multiplier: number;
  label: string;
}

@Injectable()
export class PricingService {
  constructor(
    @Inject(PG_POOL) private readonly db: Pool,
    private readonly maps: MapsDistanceProvider
  ) {}

  async estimate(input: FareEstimateDto): Promise<FareEstimate> {
    const regionCode = input.region_code ?? process.env.DEFAULT_REGION_CODE ?? "hyd";
    const requestedAt = input.requested_time ? new Date(input.requested_time) : new Date();
    const config = await this.getActiveConfig(regionCode, input.vehicle_type);
    if (!config.enabled) {
      throw new BadRequestException(`${input.vehicle_type} rides are disabled in ${regionCode}`);
    }

    const [route, weather, demand] = await Promise.all([
      this.maps.getDistance(input.pickup, input.destination),
      this.getWeatherContext(input.pickup.lat, input.pickup.lng),
      this.getDemandContext(regionCode, input.vehicle_type)
    ]);

    const baseFare = Number(config.base_fare);
    const distanceFare = route.distanceKm * Number(config.per_km_rate);
    const durationFare = route.durationMin * Number(config.per_min_rate);
    const platformFee = Number(config.platform_fee);
    const subtotal = baseFare + distanceFare + durationFare;
    const trafficFactor = getTrafficFactor(route.distanceKm, route.durationMin, input.vehicle_type);
    const timeFactor = getTimeOfDayFactor(requestedAt);

    /*
     * Legal/product note: bike estimates are framed internally as cost-share estimates,
     * not commercial fare calculation. Do not add dynamic surge multipliers for bike in v1.
     * We still expose weather/demand/traffic context for transparency, but only distance and
     * duration affect bike cost-share in this version.
     */
    const appliedMultipliers =
      input.vehicle_type === "bike"
        ? { traffic: 1, weather: 1, demand: 1, time_of_day: 1 }
        : {
            traffic: trafficFactor,
            weather: weather.multiplier,
            demand: demand.multiplier,
            time_of_day: timeFactor
          };

    const combinedMultiplier = clamp(
      appliedMultipliers.traffic * appliedMultipliers.weather * appliedMultipliers.demand * appliedMultipliers.time_of_day,
      1,
      input.vehicle_type === "auto" ? 1.75 : 1
    );
    const rawFare = subtotal * combinedMultiplier + platformFee;

    return {
      suggested_min_fare: roundToNearestFive(rawFare),
      distance_km: route.distanceKm,
      duration_min: route.durationMin,
      estimated_pickup_time: estimatePickupTime(demand.open_ride_count),
      platform_fee: platformFee,
      region_code: regionCode,
      pricing_breakdown: {
        route_source: route.source,
        base_fare: round(baseFare, 2),
        distance_fare: round(distanceFare, 2),
        duration_fare: round(durationFare, 2),
        platform_fee: round(platformFee, 2),
        subtotal: round(subtotal, 2),
        traffic_factor: round(trafficFactor, 2),
        weather_factor: round(weather.multiplier, 2),
        demand_factor: round(demand.multiplier, 2),
        time_of_day_factor: round(timeFactor, 2),
        applied_multiplier: round(combinedMultiplier, 2),
        raw_fare: round(rawFare, 2),
        weather,
        demand,
        notes:
          input.vehicle_type === "bike"
            ? ["Bike v1 uses distance/time cost-share only; dynamic demand/weather/time multipliers are not applied."]
            : ["Auto estimate applies bounded traffic, weather, demand, and time-of-day factors."]
      }
    };
  }

  private async getActiveConfig(regionCode: string, vehicleType: string): Promise<PricingConfigRow> {
    const result = await this.db.query<PricingConfigRow>(
      `
        SELECT pc.base_fare, pc.per_km_rate, pc.per_min_rate, pc.platform_fee, rvf.enabled
        FROM pricing_config pc
        JOIN region_vehicle_flags rvf
          ON rvf.region_code = pc.region_code AND rvf.vehicle_type = pc.vehicle_type
        WHERE pc.region_code = $1
          AND pc.vehicle_type = $2
          AND pc.active_from <= now()
          AND (pc.active_to IS NULL OR pc.active_to > now())
        ORDER BY pc.active_from DESC
        LIMIT 1
      `,
      [regionCode, vehicleType]
    );

    if (!result.rows[0]) {
      throw new NotFoundException(`No pricing config for ${vehicleType} in ${regionCode}`);
    }

    return result.rows[0];
  }

  private async getDemandContext(regionCode: string, vehicleType: string) {
    const result = await this.db.query(
      `
        SELECT count(*)::int AS open_ride_count
        FROM ride_requests
        WHERE region_code = $1
          AND vehicle_type = $2
          AND status = 'open'
          AND expires_at > now()
          AND created_at > now() - interval '10 minutes'
      `,
      [regionCode, vehicleType]
    );
    const openRideCount = Number(result.rows[0]?.open_ride_count ?? 0);
    return {
      open_ride_count: openRideCount,
      multiplier: round(clamp(1 + openRideCount * 0.035, 1, 1.28), 2)
    };
  }

  private async getWeatherContext(lat: number, lng: number): Promise<WeatherContext> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      const url = new URL("https://api.open-meteo.com/v1/forecast");
      url.searchParams.set("latitude", String(lat));
      url.searchParams.set("longitude", String(lng));
      url.searchParams.set("current", "precipitation,wind_speed_10m,weather_code");
      url.searchParams.set("timezone", "auto");
      const response = await fetch(url.toString(), { signal: controller.signal });
      if (!response.ok) {
        return fallbackWeather();
      }
      const body = await response.json() as { current?: { precipitation?: number; wind_speed_10m?: number; weather_code?: number } };
      const precipitation = Number(body.current?.precipitation ?? 0);
      const wind = Number(body.current?.wind_speed_10m ?? 0);
      const code = Number(body.current?.weather_code ?? 0);
      return makeWeatherContext("open-meteo", precipitation, wind, code);
    } catch {
      return fallbackWeather();
    } finally {
      clearTimeout(timeout);
    }
  }
}

function getTrafficFactor(distanceKm: number, durationMin: number, vehicleType: string): number {
  const freeFlowKmh = vehicleType === "bike" ? 28 : 30;
  const expectedMin = Math.max(3, (distanceKm / freeFlowKmh) * 60);
  const ratio = durationMin / expectedMin;
  if (ratio < 1.1) return 1;
  if (ratio < 1.35) return 1.06;
  if (ratio < 1.7) return 1.12;
  return 1.2;
}

function getTimeOfDayFactor(date: Date): number {
  const hour = date.getHours();
  if ((hour >= 8 && hour <= 10) || (hour >= 17 && hour <= 20)) return 1.12;
  if (hour >= 22 || hour <= 5) return 1.08;
  return 1;
}

function makeWeatherContext(source: WeatherContext["source"], precipitation: number, wind: number, code: number): WeatherContext {
  let multiplier = 1;
  const labels: string[] = [];
  if (precipitation >= 8) {
    multiplier += 0.14;
    labels.push("heavy rain");
  } else if (precipitation >= 2) {
    multiplier += 0.08;
    labels.push("rain");
  } else if (precipitation > 0) {
    multiplier += 0.03;
    labels.push("light rain");
  }
  if (wind >= 35) {
    multiplier += 0.06;
    labels.push("high wind");
  }
  if ([95, 96, 99].includes(code)) {
    multiplier += 0.08;
    labels.push("thunderstorm");
  }
  return {
    source,
    precipitation_mm: round(precipitation, 2),
    wind_kmh: round(wind, 1),
    weather_code: code,
    multiplier: round(clamp(multiplier, 1, 1.22), 2),
    label: labels.length ? labels.join(", ") : "clear or normal"
  };
}

function fallbackWeather(): WeatherContext {
  return makeWeatherContext("fallback", 0, 0, 0);
}

function estimatePickupTime(openRideCount: number): number {
  return Math.min(14, 5 + Math.ceil(openRideCount / 2));
}

function roundToNearestFive(value: number): number {
  return Math.round(value / 5) * 5;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
