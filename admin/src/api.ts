export const API_BASE_URL = "http://localhost:3000";
export const REALTIME_URL = "http://localhost:3000/realtime";

export const DEMO_RIDER_ID = "11111111-1111-4111-8111-111111111111";
export const DEMO_DRIVER_ID = "22222222-2222-4222-8222-222222222222";

let authToken = "";
export function setAuthToken(token: string) { authToken = token; }

export interface AuthSession {
  user: { id: string; phone: string; display_name: string; mode: "rider" | "driver" | "admin" };
  access_token: string;
}

export async function loginDemo(mode: "rider" | "driver" | "admin"): Promise<AuthSession> {
  const phone = mode === "admin" ? "+919999999999" : mode === "driver" ? "+910000000002" : "+910000000001";
  const display_name = mode === "admin" ? "Ops Admin" : mode === "driver" ? "Demo Driver" : "Demo Rider";
  await request("/v1/auth/otp/start", { method: "POST", body: JSON.stringify({ phone }) }, false);
  return request<AuthSession>("/v1/auth/otp/verify", { method: "POST", body: JSON.stringify({ phone, code: "123456", mode, display_name }) }, false);
}

export type VehicleType = "auto" | "bike";
export type SortMode = "distance" | "fare" | "recency";

export interface Point {
  lat: number;
  lng: number;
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
    weather: { source: string; precipitation_mm: number; wind_kmh: number; weather_code: number; multiplier: number; label: string };
    demand: { open_ride_count: number; multiplier: number };
    notes: string[];
  };
}

export interface RideRequest {
  id: string;
  rider_id: string;
  driver_id?: string;
  pickup_lat: string;
  pickup_lng: string;
  pickup_address: string;
  destination_lat: string;
  destination_lng: string;
  destination_address: string;
  vehicle_type: VehicleType;
  region_code: string;
  suggested_min_fare: string;
  offered_fare: string;
  distance_km: string;
  duration_min: string;
  distance_from_driver_km?: string;
  status: string;
  created_at: string;
  expires_at: string;
  pickup_code?: string | null;
  pickup_confirmed_at?: string | null;
  ride_started_at?: string | null;
  cancel_reason?: string | null;
  cancelled_at?: string | null;
}

async function request<T>(path: string, init?: RequestInit, authenticated = true): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(authenticated && authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(init?.headers ?? {})
    }
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `${response.status} ${response.statusText}`);
  }

  return response.json() as Promise<T>;
}

export function estimateFare(payload: {
  pickup: Point;
  destination: Point;
  vehicle_type: VehicleType;
  region_code: string;
}) {
  return request<FareEstimate>("/v1/fare/estimate", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function postRide(payload: {
  rider_id: string;
  pickup: Point;
  destination: Point;
  pickup_address: string;
  destination_address: string;
  vehicle_type: VehicleType;
  offered_fare: number;
  region_code: string;
}) {
  return request<RideRequest>("/v1/rides", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function fetchBoard(params: {
  lat: number;
  lng: number;
  vehicle_type: VehicleType;
  region_code: string;
  sort: SortMode;
}) {
  const query = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]));
  return request<RideRequest[]>(`/v1/rides/board?${query}`);
}

export async function acceptRide(rideId: string, driverId: string) {
  const response = await fetch(`${API_BASE_URL}/v1/rides/${rideId}/accept`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) },
    body: JSON.stringify({ driver_id: driverId })
  });

  if (response.status === 409) {
    return { conflict: true as const };
  }
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return response.json() as Promise<RideRequest>;
}

export function sendLocation(rideId: string, userId: string, point: Point) {
  return request(`/v1/rides/${rideId}/location`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId, lat: point.lat, lng: point.lng })
  });
}

export function sendMessage(rideId: string, senderId: string, body: string) {
  return request(`/v1/rides/${rideId}/messages`, {
    method: "POST",
    body: JSON.stringify({ sender_id: senderId, body })
  });
}

export function updateVehicleFlag(payload: { region_code: string; vehicle_type: VehicleType; enabled: boolean; board_radius_km?: number }) {
  return request("/v1/admin/region-vehicle-flags", {
    method: "PATCH",
    body: JSON.stringify(payload)
  });
}

export function updatePricing(payload: {
  region_code: string;
  vehicle_type: VehicleType;
  base_fare: number;
  per_km_rate: number;
  per_min_rate: number;
  platform_fee: number;
}) {
  return request("/v1/admin/pricing-config", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export interface RideNavigation {
  ride_id: string;
  status: string;
  phase: "to_pickup" | "to_drop";
  instruction: string;
  pickup_code_required: boolean;
  pickup_code?: string;
  origin: Point;
  destination: Point & { address: string };
  distance_km: number;
  duration_min: number;
  route_source: string;
  maps_url: string;
}

export function fetchNavigation(rideId: string, driverLat: number, driverLng: number) {
  const query = new URLSearchParams({ driver_lat: String(driverLat), driver_lng: String(driverLng) });
  return request<RideNavigation>(`/v1/rides/${rideId}/navigation?${query}`);
}

export function confirmPickup(rideId: string, driverId: string, pickupCode: string) {
  return request<RideRequest>(`/v1/rides/${rideId}/confirm-pickup`, {
    method: "POST",
    body: JSON.stringify({ driver_id: driverId, pickup_code: pickupCode })
  });
}

export function fetchRiderRide(rideId: string, riderId: string) {
  const query = new URLSearchParams({ rider_id: riderId });
  return request<RideRequest>(`/v1/rides/${rideId}/rider-view?${query}`);
}

export function cancelRide(rideId: string, riderId: string, reason: string) {
  return request<RideRequest>(`/v1/rides/${rideId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ rider_id: riderId, reason })
  });
}


export interface RiderTracking {
  ride_id: string;
  status: string;
  phase: "waiting_for_driver" | "to_pickup" | "to_drop";
  driver?: Point & { last_seen_at: string | null };
  target?: Point & { address: string };
  distance_km?: number;
  base_duration_min?: number;
  eta_min?: number;
  route_source?: string;
  traffic_factor?: number;
  weather_factor?: number;
  weather?: { source: string; precipitation_mm: number; wind_kmh: number; weather_code: number; multiplier: number; label: string };
  message: string;
}

export function fetchRiderTracking(rideId: string, riderId: string) {
  const query = new URLSearchParams({ rider_id: riderId });
  return request<RiderTracking>(`/v1/rides/${rideId}/rider-tracking?${query}`);
}


export interface KycVerificationResult {
  user_id: string;
  kyc_status: string;
  checks: Array<{ name: string; status: "passed" | "failed" | "skipped"; message: string; source: "local" | "apisetu" }>;
}

export function verifyDriverDocuments(driverId: string) {
  return request<KycVerificationResult>(`/v1/users/drivers/${driverId}/verify-documents`, {
    method: "POST"
  });
}
