import { Injectable } from "@nestjs/common";
import { LatLng } from "../common/types";

export interface DistanceResult {
  distanceKm: number;
  durationMin: number;
  source: "osrm" | "haversine_fallback";
}

@Injectable()
export class MapsDistanceProvider {
  async getDistance(pickup: LatLng, destination: LatLng): Promise<DistanceResult> {
    if ((process.env.MAPS_PROVIDER ?? "osrm") !== "stub") {
      const osrm = await this.getOsrmRoute(pickup, destination);
      if (osrm) {
        return osrm;
      }
    }

    const distanceKm = haversineKm(pickup, destination) * 1.28;
    return {
      distanceKm: round(distanceKm, 2),
      durationMin: Math.max(5, round((distanceKm / 22) * 60, 1)),
      source: "haversine_fallback"
    };
  }

  private async getOsrmRoute(pickup: LatLng, destination: LatLng): Promise<DistanceResult | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const profile = process.env.OSRM_PROFILE ?? "driving";
      const baseUrl = process.env.OSRM_BASE_URL ?? "https://router.project-osrm.org";
      const coordinates = `${pickup.lng},${pickup.lat};${destination.lng},${destination.lat}`;
      const response = await fetch(`${baseUrl}/route/v1/${profile}/${coordinates}?overview=false&alternatives=false&steps=false`, {
        signal: controller.signal
      });
      if (!response.ok) {
        return null;
      }
      const body = await response.json() as { code?: string; routes?: Array<{ distance: number; duration: number }> };
      const route = body.routes?.[0];
      if (body.code !== "Ok" || !route) {
        return null;
      }
      return {
        distanceKm: round(route.distance / 1000, 2),
        durationMin: Math.max(3, round(route.duration / 60, 1)),
        source: "osrm"
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }
}

function haversineKm(a: LatLng, b: LatLng): number {
  const earthKm = 6371;
  const dLat = degToRad(b.lat - a.lat);
  const dLng = degToRad(b.lng - a.lng);
  const lat1 = degToRad(a.lat);
  const lat2 = degToRad(b.lat);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * earthKm * Math.asin(Math.sqrt(h));
}

function degToRad(value: number): number {
  return (value * Math.PI) / 180;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
