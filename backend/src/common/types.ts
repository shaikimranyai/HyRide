export type VehicleType = "auto" | "bike";
export type RideStatus = "open" | "accepted" | "driver_arrived" | "in_progress" | "completed" | "cancelled" | "expired";

export interface LatLng {
  lat: number;
  lng: number;
}
