export type VehicleType = "auto" | "bike";
export type SortMode = "distance" | "fare" | "recency";
export type RideStatus = "open" | "accepted" | "driver_arrived" | "in_progress" | "completed" | "cancelled" | "expired";

export interface Point {
  lat: number;
  lng: number;
}

export interface Place extends Point {
  label: string;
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
    traffic_factor: number;
    weather_factor: number;
    demand_factor: number;
    time_of_day_factor: number;
    applied_multiplier: number;
    weather: { source: string; precipitation_mm: number; wind_kmh: number; label: string };
    demand: { open_ride_count: number; multiplier: number };
    notes: string[];
  };
}

export interface RideRequest {
  id: string;
  rider_id: string;
  driver_id?: string | null;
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
  status: RideStatus;
  created_at: string;
  expires_at: string;
  pickup_code?: string | null;
  pickup_confirmed_at?: string | null;
  ride_started_at?: string | null;
  cancel_reason?: string | null;
  cancelled_at?: string | null;
}

export interface RideNavigation {
  ride_id: string;
  status: RideStatus;
  phase: "to_pickup" | "to_drop";
  instruction: string;
  pickup_code_required: boolean;
  origin: Point;
  destination: Point & { address: string };
  distance_km: number;
  duration_min: number;
  route_source: string;
  maps_url: string;
}

export interface RiderTracking {
  ride_id: string;
  status: RideStatus;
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

export interface KycVerificationResult {
  user_id: string;
  kyc_status: string;
  checks: Array<{ name: string; status: "passed" | "failed" | "skipped"; message: string; source: "local" | "apisetu" }>;
}

export interface AdminSummary {
  pending_kyc: number;
  approved_drivers: number;
  open_rides: number;
  active_rides: number;
  rides_24h: number;
}

export interface PricingConfig {
  region_code: string;
  vehicle_type: VehicleType;
  base_fare: string;
  per_km_rate: string;
  per_min_rate: string;
  platform_fee: string;
  active_from: string;
}

export interface VehicleFlag {
  region_code: string;
  vehicle_type: VehicleType;
  enabled: boolean;
  board_radius_km: string;
}

export interface KycDriver {
  user_id: string;
  display_name: string;
  phone: string;
  vehicle_type: VehicleType;
  vehicle_number: string;
  linked_upi_id: string;
  kyc_status: string;
  documents: Array<{ id: string; document_type: string; storage_url: string; status: string }>;
}

export interface AuthSession {
  user: { id: string; phone: string; display_name: string; mode: "rider" | "driver" | "admin" };
  access_token: string;
}

export interface PaymentIntent {
  id: string;
  upi_uri?: string;
  status: string;
  sandbox?: boolean;
  ride_completed?: boolean;
}

export interface ApiClient {
  baseUrl: string;
  realtimeUrl: string;
  health(): Promise<{ ok: boolean }>;
  startOtp(phone: string): Promise<{ phone: string; otp_session_id: string; provider: string; dev_code?: string }>;
  verifyOtp(payload: { phone: string; code: string; mode: "rider" | "driver" | "admin"; display_name: string }): Promise<AuthSession>;
  geocode(query: string, near?: Point): Promise<Place[]>;
  reverseGeocode(point: Point): Promise<string>;
  upsertProfile(payload: unknown): Promise<unknown>;
  uploadKycDocument(payload: unknown): Promise<unknown>;
  getDriverVerification(driverId: string): Promise<any>;
  verifyDriverDocuments(driverId: string): Promise<KycVerificationResult>;
  estimateFare(payload: unknown): Promise<FareEstimate>;
  postRide(payload: unknown): Promise<RideRequest>;
  fetchBoard(params: Record<string, string | number>): Promise<RideRequest[]>;
  acceptRide(rideId: string, driverId: string): Promise<RideRequest | { conflict: true }>;
  fetchRiderRide(rideId: string, riderId: string): Promise<RideRequest>;
  fetchRiderTracking(rideId: string, riderId: string): Promise<RiderTracking>;
  fetchNavigation(rideId: string, driverLat: number, driverLng: number): Promise<RideNavigation>;
  sendLocation(rideId: string, userId: string, point: Point): Promise<unknown>;
  confirmPickup(rideId: string, driverId: string, pickupCode: string): Promise<RideRequest>;
  cancelRide(rideId: string, riderId: string, reason: string): Promise<RideRequest>;
  createUpiIntent(payload: unknown): Promise<PaymentIntent>;
  confirmPayment(paymentId: string): Promise<PaymentIntent>;
  createRating(payload: unknown): Promise<unknown>;
  fetchKycQueue(): Promise<KycDriver[]>;
  reviewKyc(userId: string, status: "approved" | "rejected"): Promise<unknown>;
  updateVehicleFlag(payload: unknown): Promise<unknown>;
  fetchAdminSummary(): Promise<AdminSummary>;
  fetchPricingConfig(): Promise<PricingConfig[]>;
  fetchVehicleFlags(): Promise<VehicleFlag[]>;
  updatePricing(payload: unknown): Promise<unknown>;
}

export function createApiClient(baseUrl: string, accessToken?: string): ApiClient {
  const trimmedBase = baseUrl.replace(/\/$/, "");
  const realtimeUrl = `${trimmedBase}/realtime`;

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    let lastError = "";
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(`${trimmedBase}${path}`, {
          ...init,
          headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }
        });
        const text = await response.text();
        if (response.ok) return (text ? JSON.parse(text) : {}) as T;
        lastError = text || `${response.status} ${response.statusText}`;
        if (![502, 503, 504].includes(response.status)) break;
      } catch (error) {
        lastError = error instanceof Error ? error.message : "Network request failed";
      }
      await delay(700 * (attempt + 1));
    }
    throw new Error(lastError || "Network request failed");
  }

  return {
    baseUrl: trimmedBase,
    realtimeUrl,
    health: () => request("/v1/admin/health"),
    startOtp: (phone) => request("/v1/auth/otp/start", { method: "POST", body: JSON.stringify({ phone }) }),
    verifyOtp: (payload) => request("/v1/auth/otp/verify", { method: "POST", body: JSON.stringify(payload) }),
    async geocode(query: string, near?: Point) {
      const params = new URLSearchParams({ q: query });
      if (near) {
        params.set("lat", String(near.lat));
        params.set("lng", String(near.lng));
      }
      try {
        return await request<Place[]>(`/v1/locations/search?${params}`);
      } catch {
        return [];
      }
    },
    async reverseGeocode(point: Point) {
      const params = new URLSearchParams({ lat: String(point.lat), lng: String(point.lng) });
      try {
        const place = await request<Place>(`/v1/locations/reverse?${params}`);
        return place.label;
      } catch {
        return `Selected pickup near ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
      }
    },
    upsertProfile: (payload) => request("/v1/users/profile", { method: "POST", body: JSON.stringify(payload) }),
    uploadKycDocument: (payload) => request("/v1/users/kyc/documents", { method: "POST", body: JSON.stringify(payload) }),
    getDriverVerification: (driverId) => request(`/v1/users/drivers/${driverId}/verification`),
    verifyDriverDocuments: (driverId) => request(`/v1/users/drivers/${driverId}/verify-documents`, { method: "POST" }),
    estimateFare: (payload) => request("/v1/fare/estimate", { method: "POST", body: JSON.stringify(payload) }),
    postRide: (payload) => request("/v1/rides", { method: "POST", body: JSON.stringify(payload) }),
    fetchBoard(params) {
      const query = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]));
      return request(`/v1/rides/board?${query}`);
    },
    async acceptRide(rideId: string, driverId: string) {
      const response = await fetch(`${trimmedBase}/v1/rides/${rideId}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ driver_id: driverId })
      });
      if (response.status === 409) return { conflict: true };
      const text = await response.text();
      if (!response.ok) throw new Error(text || `${response.status} ${response.statusText}`);
      return JSON.parse(text) as RideRequest;
    },
    fetchRiderRide(rideId, riderId) {
      const query = new URLSearchParams({ rider_id: riderId });
      return request(`/v1/rides/${rideId}/rider-view?${query}`);
    },
    fetchRiderTracking(rideId, riderId) {
      const query = new URLSearchParams({ rider_id: riderId });
      return request(`/v1/rides/${rideId}/rider-tracking?${query}`);
    },
    fetchNavigation(rideId, driverLat, driverLng) {
      const query = new URLSearchParams({ driver_lat: String(driverLat), driver_lng: String(driverLng) });
      return request(`/v1/rides/${rideId}/navigation?${query}`);
    },
    sendLocation: (rideId, userId, point) => request(`/v1/rides/${rideId}/location`, { method: "POST", body: JSON.stringify({ user_id: userId, lat: point.lat, lng: point.lng }) }),
    confirmPickup: (rideId, driverId, pickupCode) => request(`/v1/rides/${rideId}/confirm-pickup`, { method: "POST", body: JSON.stringify({ driver_id: driverId, pickup_code: pickupCode }) }),
    cancelRide: (rideId, riderId, reason) => request(`/v1/rides/${rideId}/cancel`, { method: "POST", body: JSON.stringify({ rider_id: riderId, reason }) }),
    createUpiIntent: (payload) => request("/v1/payments/upi-intents", { method: "POST", body: JSON.stringify(payload) }),
    confirmPayment: (paymentId) => request(`/v1/payments/${paymentId}/confirm`, { method: "POST" }),
    createRating: (payload) => request("/v1/ratings", { method: "POST", body: JSON.stringify(payload) }),
    fetchKycQueue: () => request("/v1/admin/kyc"),
    reviewKyc: (userId, status) => request("/v1/admin/kyc/review", { method: "PATCH", body: JSON.stringify({ user_id: userId, status }) }),
    updateVehicleFlag: (payload) => request("/v1/admin/region-vehicle-flags", { method: "PATCH", body: JSON.stringify(payload) }),
    fetchAdminSummary: () => request("/v1/admin/summary"),
    fetchPricingConfig: () => request("/v1/admin/pricing-config"),
    fetchVehicleFlags: () => request("/v1/admin/region-vehicle-flags"),
    updatePricing: (payload) => request("/v1/admin/pricing-config", { method: "POST", body: JSON.stringify(payload) })
  };
}


function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
