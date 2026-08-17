import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../common/database.module";
import { PricingService } from "../pricing/pricing.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import {
  AcceptRideDto,
  BoardQueryDto,
  ConfirmPickupDto,
  CancelRideDto,
  CreateRideRequestDto,
  NavigationQueryDto,
  RideLocationDto,
  RideMessageDto
} from "./dto";

@Injectable()
export class RidesService {
  constructor(
    @Inject(PG_POOL) private readonly db: Pool,
    private readonly pricing: PricingService,
    private readonly realtime: RealtimeGateway
  ) {}

  async createRide(input: CreateRideRequestDto) {
    assertInHyderabadServiceArea(input.pickup, "pickup");
    assertInHyderabadServiceArea(input.destination, "destination");

    const estimate = await this.pricing.estimate({
      pickup: input.pickup,
      destination: input.destination,
      vehicle_type: input.vehicle_type,
      region_code: input.region_code
    });

    if (input.offered_fare < estimate.suggested_min_fare) {
      throw new BadRequestException("offered_fare must be greater than or equal to suggested_min_fare");
    }

    const result = await this.db.query(
      `
        INSERT INTO ride_requests (
          rider_id, pickup_lat, pickup_lng, pickup_address,
          destination_lat, destination_lng, destination_address,
          vehicle_type, region_code, suggested_min_fare, offered_fare,
          distance_km, duration_min, expires_at
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now() + interval '5 minutes')
        RETURNING *
      `,
      [
        input.rider_id,
        input.pickup.lat,
        input.pickup.lng,
        input.pickup_address,
        input.destination.lat,
        input.destination.lng,
        input.destination_address,
        input.vehicle_type,
        estimate.region_code,
        estimate.suggested_min_fare,
        input.offered_fare,
        estimate.distance_km,
        estimate.duration_min
      ]
    );

    const ride = result.rows[0];
    this.realtime.broadcastRidePosted(ride);
    return ride;
  }

  async getBoard(query: BoardQueryDto) {
    const regionCode = query.region_code ?? process.env.DEFAULT_REGION_CODE ?? "hyd";
    const radius = await this.getBoardRadiusKm(regionCode, query.vehicle_type);
    const order = query.sort === "fare" ? "offered_fare DESC" : query.sort === "recency" ? "created_at DESC" : "distance_from_driver_km ASC";

    const result = await this.db.query(
      `
        SELECT *,
          ST_Distance(pickup_geog, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography) / 1000 AS distance_from_driver_km
        FROM ride_requests
        WHERE status = 'open'
          AND expires_at > now()
          AND vehicle_type = $3
          AND region_code = $4
          AND ST_DWithin(pickup_geog, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography, $5 * 1000)
        ORDER BY ${order}
        LIMIT 100
      `,
      [query.lat, query.lng, query.vehicle_type, regionCode, radius]
    );

    return result.rows;
  }

  async acceptRide(rideId: string, input: AcceptRideDto) {
    const driver = await this.db.query("SELECT kyc_status FROM driver_profiles WHERE user_id = $1", [input.driver_id]);
    if (driver.rows[0]?.kyc_status !== "approved") {
      throw new BadRequestException("Driver KYC is not approved");
    }
    const pickupCode = makePickupCode();
    const result = await this.db.query(
      `
        UPDATE ride_requests
        SET status = 'accepted', driver_id = $2, accepted_at = now(), pickup_code = $3
        WHERE id = $1 AND status = 'open' AND expires_at > now()
        RETURNING *
      `,
      [rideId, input.driver_id, pickupCode]
    );

    if (result.rowCount === 0) {
      throw new ConflictException("Ride is no longer available");
    }

    const ride = result.rows[0];
    this.realtime.broadcastRideTaken(ride);
    this.realtime.notifyRiderAccepted(ride);
    this.realtime.broadcastRideMessage(ride.id, systemEvent("Driver accepted. Go to pickup. Rider pickup code is required to start trip."));
    return hidePickupCode(ride);
  }

  async getRiderView(rideId: string, riderId: string) {
    const result = await this.db.query("SELECT * FROM ride_requests WHERE id = $1 AND rider_id = $2", [rideId, riderId]);
    if (!result.rows[0]) {
      throw new NotFoundException("Ride not found for rider");
    }
    return result.rows[0];
  }

  async cancelRide(rideId: string, input: CancelRideDto) {
    const reason = input.reason.trim();
    if (!reason) {
      throw new BadRequestException("Cancellation reason is required");
    }

    const result = await this.db.query(
      `
        UPDATE ride_requests
        SET status = 'cancelled', cancel_reason = $3, cancelled_at = now()
        WHERE id = $1
          AND rider_id = $2
          AND status IN ('open', 'accepted')
        RETURNING *
      `,
      [rideId, input.rider_id, reason]
    );

    if (result.rowCount === 0) {
      throw new ConflictException("Ride cannot be cancelled in its current state");
    }

    const ride = result.rows[0];
    this.realtime.broadcastRideTaken(ride);
    this.realtime.broadcastRideMessage(ride.id, systemEvent(`Ride cancelled by rider: ${reason}`));
    return ride;
  }

  async getRiderTracking(rideId: string, riderId: string) {
    const rideResult = await this.db.query("SELECT * FROM ride_requests WHERE id = $1 AND rider_id = $2", [rideId, riderId]);
    const ride = rideResult.rows[0];
    if (!ride) {
      throw new NotFoundException("Ride not found for rider");
    }
    if (!ride.driver_id) {
      return {
        ride_id: ride.id,
        status: ride.status,
        phase: "waiting_for_driver",
        message: "Waiting for a driver to accept your ride."
      };
    }

    const locationResult = await this.db.query(
      `
        SELECT lat, lng, created_at
        FROM ride_location_events
        WHERE ride_id = $1 AND user_id = $2
        ORDER BY created_at DESC
        LIMIT 1
      `,
      [ride.id, ride.driver_id]
    );
    const latest = locationResult.rows[0];
    const driver = latest
      ? { lat: Number(latest.lat), lng: Number(latest.lng), last_seen_at: latest.created_at }
      : { lat: Number(ride.pickup_lat) + 0.002, lng: Number(ride.pickup_lng) + 0.002, last_seen_at: null };
    const phase = ride.status === "in_progress" || ride.status === "completed" ? "to_drop" : "to_pickup";
    const target =
      phase === "to_pickup"
        ? { lat: Number(ride.pickup_lat), lng: Number(ride.pickup_lng), address: ride.pickup_address }
        : { lat: Number(ride.destination_lat), lng: Number(ride.destination_lng), address: ride.destination_address };
    const route = await getOsrmRoute(driver, target);
    const weather = await getWeatherEtaContext(target.lat, target.lng);
    const trafficFactor = getEtaTrafficFactor(route.distance_km, route.duration_min);
    const weatherFactor = weather.multiplier;
    const etaMin = round(route.duration_min * trafficFactor * weatherFactor, 1);

    return {
      ride_id: ride.id,
      status: ride.status,
      phase,
      driver,
      target,
      distance_km: route.distance_km,
      base_duration_min: route.duration_min,
      eta_min: etaMin,
      route_source: route.source,
      traffic_factor: trafficFactor,
      weather_factor: weatherFactor,
      weather,
      message:
        phase === "to_pickup"
          ? "Driver is heading to your pickup. Share your pickup code only when the driver arrives."
          : "Trip started. Track progress to your destination."
    };
  }

  async getNavigation(rideId: string, query: NavigationQueryDto, driverId: string) {
    const ride = await this.getRideOrThrow(rideId);
    if (!ride.driver_id) {
      throw new BadRequestException("Ride has not been accepted yet");
    }
    if (ride.driver_id !== driverId) {
      throw new ForbiddenException("Driver is not assigned to this ride");
    }

    const phase = ride.status === "in_progress" || ride.status === "completed" ? "to_drop" : "to_pickup";
    const destination =
      phase === "to_pickup"
        ? { lat: Number(ride.pickup_lat), lng: Number(ride.pickup_lng), address: ride.pickup_address }
        : { lat: Number(ride.destination_lat), lng: Number(ride.destination_lng), address: ride.destination_address };
    const origin = { lat: query.driver_lat, lng: query.driver_lng };
    const route = await getOsrmRoute(origin, destination);

    return {
      ride_id: ride.id,
      status: ride.status,
      phase,
      instruction: phase === "to_pickup" ? "Navigate to rider pickup. Confirm pickup code before starting trip." : "Pickup confirmed. Navigate to drop location.",
      pickup_code_required: phase === "to_pickup",
      origin,
      destination,
      distance_km: route.distance_km,
      duration_min: route.duration_min,
      route_source: route.source,
      maps_url: makeMapsUrl(origin, destination)
    };
  }

  async confirmPickup(rideId: string, input: ConfirmPickupDto) {
    const result = await this.db.query(
      `
        UPDATE ride_requests
        SET status = 'in_progress', pickup_confirmed_at = now(), ride_started_at = now()
        WHERE id = $1
          AND driver_id = $2
          AND status = 'accepted'
          AND pickup_code = $3
        RETURNING *
      `,
      [rideId, input.driver_id, input.pickup_code.trim()]
    );

    if (result.rowCount === 0) {
      throw new ConflictException("Invalid pickup code or ride is not ready to start");
    }

    const ride = result.rows[0];
    this.realtime.broadcastRideMessage(ride.id, systemEvent("Pickup code verified. Trip started. Driver can now navigate to drop."));
    this.realtime.broadcastRideLocation(ride.id, { ride_id: ride.id, status: ride.status, event: "pickup_confirmed" });
    return ride;
  }

  async addLocation(rideId: string, input: RideLocationDto) {
    const ride = await this.getRideOrThrow(rideId);
    assertRideParticipant(ride, input.user_id!);
    if (!["accepted", "driver_arrived", "in_progress"].includes(ride.status)) {
      throw new ConflictException("Location updates are only accepted for active rides");
    }
    const result = await this.db.query(
      `
        INSERT INTO ride_location_events (ride_id, user_id, lat, lng)
        VALUES ($1, $2, $3, $4)
        RETURNING *
      `,
      [rideId, input.user_id!, input.lat, input.lng]
    );

    this.realtime.broadcastRideLocation(rideId, result.rows[0]);
    return result.rows[0];
  }

  async addMessage(rideId: string, input: RideMessageDto) {
    const ride = await this.getRideOrThrow(rideId);
    assertRideParticipant(ride, input.sender_id!);
    const result = await this.db.query(
      `
        INSERT INTO ride_messages (ride_id, sender_id, body)
        VALUES ($1, $2, $3)
        RETURNING *
      `,
      [rideId, input.sender_id!, input.body]
    );

    this.realtime.broadcastRideMessage(rideId, result.rows[0]);
    return result.rows[0];
  }

  private async getRideOrThrow(rideId: string) {
    const result = await this.db.query("SELECT * FROM ride_requests WHERE id = $1", [rideId]);
    if (!result.rows[0]) {
      throw new NotFoundException("Ride not found");
    }
    return result.rows[0];
  }

  private async getBoardRadiusKm(regionCode: string, vehicleType: string): Promise<number> {
    const result = await this.db.query(
      `
        SELECT board_radius_km, enabled
        FROM region_vehicle_flags
        WHERE region_code = $1 AND vehicle_type = $2
      `,
      [regionCode, vehicleType]
    );
    const row = result.rows[0];
    if (!row) {
      throw new NotFoundException("Region vehicle config not found");
    }
    if (!row.enabled) {
      throw new BadRequestException(`${vehicleType} rides are disabled in ${regionCode}`);
    }
    return Number(row.board_radius_km);
  }
}

function makePickupCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function systemEvent(body: string) {
  return { sender_id: "system", body, created_at: new Date().toISOString() };
}

function makeMapsUrl(origin: { lat: number; lng: number }, destination: { lat: number; lng: number }) {
  const params = new URLSearchParams({
    api: "1",
    origin: `${origin.lat},${origin.lng}`,
    destination: `${destination.lat},${destination.lng}`,
    travelmode: "driving"
  });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

async function getOsrmRoute(origin: { lat: number; lng: number }, destination: { lat: number; lng: number }) {
  const fallbackDistance = haversineKm(origin, destination) * 1.28;
  try {
    const coordinates = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;
    const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordinates}?overview=false&steps=false`);
    if (!response.ok) throw new Error("OSRM failed");
    const body = await response.json() as { code?: string; routes?: Array<{ distance: number; duration: number }> };
    const route = body.routes?.[0];
    if (body.code !== "Ok" || !route) throw new Error("No OSRM route");
    return {
      source: "osrm",
      distance_km: round(route.distance / 1000, 2),
      duration_min: round(route.duration / 60, 1)
    };
  } catch {
    return {
      source: "fallback",
      distance_km: round(fallbackDistance, 2),
      duration_min: round((fallbackDistance / 25) * 60, 1)
    };
  }
}

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const earthKm = 6371;
  const dLat = degToRad(b.lat - a.lat);
  const dLng = degToRad(b.lng - a.lng);
  const lat1 = degToRad(a.lat);
  const lat2 = degToRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earthKm * Math.asin(Math.sqrt(h));
}

function degToRad(value: number): number {
  return (value * Math.PI) / 180;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function hidePickupCode(ride: any) {
  const { pickup_code, ...safeRide } = ride;
  return safeRide;
}


async function getWeatherEtaContext(lat: number, lng: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(lat));
    url.searchParams.set("longitude", String(lng));
    url.searchParams.set("current", "precipitation,wind_speed_10m,weather_code");
    url.searchParams.set("timezone", "auto");
    const response = await fetch(url.toString(), { signal: controller.signal });
    if (!response.ok) throw new Error("weather failed");
    const body = await response.json() as { current?: { precipitation?: number; wind_speed_10m?: number; weather_code?: number } };
    const precipitation = Number(body.current?.precipitation ?? 0);
    const wind = Number(body.current?.wind_speed_10m ?? 0);
    const code = Number(body.current?.weather_code ?? 0);
    let multiplier = 1;
    const labels: string[] = [];
    if (precipitation >= 8) {
      multiplier += 0.16;
      labels.push("heavy rain");
    } else if (precipitation >= 2) {
      multiplier += 0.1;
      labels.push("rain");
    } else if (precipitation > 0) {
      multiplier += 0.04;
      labels.push("light rain");
    }
    if (wind >= 35) {
      multiplier += 0.06;
      labels.push("high wind");
    }
    if ([95, 96, 99].includes(code)) {
      multiplier += 0.1;
      labels.push("thunderstorm");
    }
    return {
      source: "open-meteo",
      precipitation_mm: round(precipitation, 2),
      wind_kmh: round(wind, 1),
      weather_code: code,
      multiplier: round(Math.min(1.28, multiplier), 2),
      label: labels.length ? labels.join(", ") : "clear or normal"
    };
  } catch {
    return { source: "fallback", precipitation_mm: 0, wind_kmh: 0, weather_code: 0, multiplier: 1, label: "weather unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}

function getEtaTrafficFactor(distanceKm: number, durationMin: number): number {
  const expectedMin = Math.max(2, (distanceKm / 30) * 60);
  const ratio = durationMin / expectedMin;
  if (ratio < 1.1) return 1;
  if (ratio < 1.35) return 1.06;
  if (ratio < 1.7) return 1.12;
  return 1.2;
}


const HYDERABAD_SERVICE_BOUNDS = { south: 17.1, west: 78.1, north: 17.7, east: 78.8 };

function assertInHyderabadServiceArea(point: { lat: number; lng: number }, label: string) {
  const lat = Number(point.lat);
  const lng = Number(point.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new BadRequestException(`${label} coordinates are invalid`);
  }
  const inside = lat >= HYDERABAD_SERVICE_BOUNDS.south && lat <= HYDERABAD_SERVICE_BOUNDS.north && lng >= HYDERABAD_SERVICE_BOUNDS.west && lng <= HYDERABAD_SERVICE_BOUNDS.east;
  if (!inside) {
    throw new BadRequestException(`${label} must be inside the Hyderabad prototype service area`);
  }
}

function assertRideParticipant(ride: any, userId: string) {
  if (ride.rider_id !== userId && ride.driver_id !== userId) {
    throw new ForbiddenException("User is not part of this ride");
  }
}
