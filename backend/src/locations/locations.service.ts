import { Injectable } from "@nestjs/common";

export interface Place {
  label: string;
  lat: number;
  lng: number;
  source: "local" | "nominatim";
}

const searchCache = new Map<string, { expiresAt: number; places: Place[] }>();
const reverseCache = new Map<string, { expiresAt: number; label: string }>();
const HYDERABAD_BOUNDS = { south: 17.18, west: 78.18, north: 17.62, east: 78.68 };
const TELANGANA_BOUNDS = { south: 15.7, west: 77.1, north: 19.95, east: 81.35 };

const FALLBACK_PLACES: Place[] = [
  { label: "HITEC City, Hyderabad", lat: 17.4401, lng: 78.3489, source: "local" },
  { label: "Charminar, Hyderabad", lat: 17.3616, lng: 78.4747, source: "local" },
  { label: "Secunderabad Railway Station, Hyderabad", lat: 17.4344, lng: 78.5011, source: "local" },
  { label: "Rajiv Gandhi International Airport, Shamshabad, Hyderabad", lat: 17.2403, lng: 78.4294, source: "local" },
  { label: "Gachibowli, Hyderabad", lat: 17.4401, lng: 78.3489, source: "local" },
  { label: "Madhapur, Hyderabad", lat: 17.4483, lng: 78.3915, source: "local" },
  { label: "Banjara Hills, Hyderabad", lat: 17.4126, lng: 78.4483, source: "local" },
  { label: "Jubilee Hills, Hyderabad", lat: 17.4326, lng: 78.4071, source: "local" },
  { label: "Kukatpally, Hyderabad", lat: 17.4948, lng: 78.3996, source: "local" },
  { label: "Ameerpet, Hyderabad", lat: 17.4375, lng: 78.4483, source: "local" },
  { label: "Begumpet, Hyderabad", lat: 17.4440, lng: 78.4629, source: "local" },
  { label: "Kondapur, Hyderabad", lat: 17.4639, lng: 78.3642, source: "local" },
  { label: "Miyapur, Hyderabad", lat: 17.4933, lng: 78.3915, source: "local" },
  { label: "Nampally, Hyderabad", lat: 17.3840, lng: 78.4747, source: "local" },
  { label: "Mehdipatnam, Hyderabad", lat: 17.3948, lng: 78.4398, source: "local" },
  { label: "Dilsukhnagar, Hyderabad", lat: 17.3687, lng: 78.5247, source: "local" },
  { label: "LB Nagar, Hyderabad", lat: 17.3457, lng: 78.5522, source: "local" },
  { label: "Uppal, Hyderabad", lat: 17.4058, lng: 78.5591, source: "local" },
  { label: "Koti, Hyderabad", lat: 17.3858, lng: 78.4867, source: "local" },
  { label: "Financial District, Nanakramguda, Hyderabad", lat: 17.4138, lng: 78.3426, source: "local" },
  { label: "Inorbit Mall Cyberabad, Madhapur, Hyderabad", lat: 17.4346, lng: 78.3867, source: "local" },
  { label: "Inorbit Mall Road, Madhapur, Hyderabad", lat: 17.4366, lng: 78.3809, source: "local" },
  { label: "AMB Cinemas, Gachibowli, Hyderabad", lat: 17.4573, lng: 78.3635, source: "local" },
  { label: "MAB Cinemas / AMB Cinemas, Gachibowli, Hyderabad", lat: 17.4573, lng: 78.3635, source: "local" },
  { label: "IKEA Hyderabad, HITEC City", lat: 17.4384, lng: 78.3755, source: "local" },
  { label: "Shilparamam, HITEC City, Hyderabad", lat: 17.4526, lng: 78.3797, source: "local" },
  { label: "Mindspace IT Park, Madhapur, Hyderabad", lat: 17.4416, lng: 78.3812, source: "local" },
  { label: "Raidurg Metro Station, Hyderabad", lat: 17.4435, lng: 78.3772, source: "local" },
  { label: "Sarath City Capital Mall, Kondapur, Hyderabad", lat: 17.4584, lng: 78.3689, source: "local" },
  { label: "Forum Sujana Mall, Kukatpally, Hyderabad", lat: 17.4840, lng: 78.3888, source: "local" },
  { label: "GVK One Mall, Banjara Hills, Hyderabad", lat: 17.4190, lng: 78.4488, source: "local" },
  { label: "Prasads Multiplex, Necklace Road, Hyderabad", lat: 17.4138, lng: 78.4656, source: "local" },
  { label: "Tank Bund, Hyderabad", lat: 17.4156, lng: 78.4747, source: "local" },
  { label: "Hussain Sagar, Hyderabad", lat: 17.4239, lng: 78.4738, source: "local" },
  { label: "Necklace Road, Hyderabad", lat: 17.4224, lng: 78.4656, source: "local" },
  { label: "Birla Mandir, Hyderabad", lat: 17.4062, lng: 78.4691, source: "local" },
  { label: "Lakdikapul, Hyderabad", lat: 17.4049, lng: 78.4654, source: "local" },
  { label: "Punjagutta, Hyderabad", lat: 17.4265, lng: 78.4527, source: "local" },
  { label: "Somajiguda, Hyderabad", lat: 17.4236, lng: 78.4605, source: "local" },
  { label: "Paradise Circle, Secunderabad", lat: 17.4427, lng: 78.4875, source: "local" },
  { label: "Malkajgiri, Hyderabad", lat: 17.4474, lng: 78.5362, source: "local" },
  { label: "Tarnaka, Hyderabad", lat: 17.4274, lng: 78.5392, source: "local" },
  { label: "Osmania University, Hyderabad", lat: 17.4135, lng: 78.5282, source: "local" },
  { label: "Habsiguda, Hyderabad", lat: 17.4129, lng: 78.5417, source: "local" },
  { label: "Nagole, Hyderabad", lat: 17.3715, lng: 78.5583, source: "local" },
  { label: "Mettuguda, Secunderabad", lat: 17.4367, lng: 78.5242, source: "local" },
  { label: "JNTU, Kukatpally, Hyderabad", lat: 17.4930, lng: 78.3914, source: "local" },
  { label: "Moosapet, Hyderabad", lat: 17.4687, lng: 78.4267, source: "local" },
  { label: "Bharat Nagar, Hyderabad", lat: 17.4591, lng: 78.4266, source: "local" },
  { label: "Erragadda, Hyderabad", lat: 17.4533, lng: 78.4335, source: "local" },
  { label: "SR Nagar, Hyderabad", lat: 17.4422, lng: 78.4450, source: "local" },
  { label: "KPHB Colony, Hyderabad", lat: 17.4837, lng: 78.3889, source: "local" },
  { label: "Kompally, Hyderabad", lat: 17.5388, lng: 78.4817, source: "local" },
  { label: "Suchitra, Hyderabad", lat: 17.5059, lng: 78.4758, source: "local" },
  { label: "Attapur, Hyderabad", lat: 17.3688, lng: 78.4306, source: "local" },
  { label: "Tolichowki, Hyderabad", lat: 17.3980, lng: 78.4138, source: "local" },
  { label: "Golkonda Fort, Hyderabad", lat: 17.3833, lng: 78.4011, source: "local" },
  { label: "Shamshabad, Hyderabad", lat: 17.2512, lng: 78.4377, source: "local" },
  { label: "Kachiguda Railway Station, Hyderabad", lat: 17.3896, lng: 78.4986, source: "local" },
  { label: "Malakpet, Hyderabad", lat: 17.3736, lng: 78.5150, source: "local" },
  { label: "Nalgonda, Telangana", lat: 17.0575, lng: 79.2684, source: "local" },
  { label: "Warangal, Telangana", lat: 17.9689, lng: 79.5941, source: "local" },
  { label: "Hanamkonda, Telangana", lat: 18.0072, lng: 79.5581, source: "local" },
  { label: "Karimnagar, Telangana", lat: 18.4386, lng: 79.1288, source: "local" },
  { label: "Khammam, Telangana", lat: 17.2473, lng: 80.1514, source: "local" },
  { label: "Nizamabad, Telangana", lat: 18.6725, lng: 78.0941, source: "local" },
  { label: "Siddipet, Telangana", lat: 18.1019, lng: 78.8521, source: "local" },
];

@Injectable()
export class LocationsService {
  popularHyderabad() {
    return FALLBACK_PLACES;
  }

  async searchTelangana(query: string, near?: { lat?: number; lng?: number }) {
    const term = query.trim();
    if (term.length < 2) {
      return [];
    }

    const origin = near && validPoint(near) ? { lat: Number(near.lat), lng: Number(near.lng) } : undefined;
    const cacheKey = `${term.toLowerCase()}:${origin ? `${origin.lat.toFixed(3)},${origin.lng.toFixed(3)}` : "none"}`;
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.places;
    }

    const local = FALLBACK_PLACES.filter((place) => place.label.toLowerCase().includes(term.toLowerCase()));
    if (local.length >= 4) {
      const places = sortByPickupDistance(local, origin).slice(0, 10);
      searchCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, places });
      return places;
    }
    const remote = await this.searchNominatim(term, origin);
    const places = sortByPickupDistance(dedupePlaces([...local, ...remote]).filter(isInTelangana), origin).slice(0, 10);
    searchCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, places });
    return places;
  }

  async reverse(point: { lat: number; lng: number }) {
    const lat = Number(point.lat);
    const lng = Number(point.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return { label: "Selected pickup location", lat, lng, source: "local" };
    }
    const cacheKey = `${lat.toFixed(5)}:${lng.toFixed(5)}`;
    const cached = reverseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { label: cached.label, lat, lng, source: "nominatim" };
    }

    const label = await this.reverseNominatim(lat, lng);
    reverseCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, label });
    return { label, lat, lng, source: label.includes(",") ? "nominatim" : "local" };
  }

  private async searchNominatim(term: string, near?: { lat: number; lng: number }): Promise<Place[]> {
    const hyderabad = await this.searchNominatimInBounds(term, `${term}, Hyderabad, Telangana`, HYDERABAD_BOUNDS, 8, 1800);
    if (hyderabad.length >= 5 || (near && isInHyderabadBounds(near))) {
      const broader = hyderabad.length >= 5 ? [] : await this.searchNominatimInBounds(term, `${term}, Telangana, India`, TELANGANA_BOUNDS, 6, 1400);
      return dedupePlaces([...hyderabad, ...broader]);
    }
    const telangana = await this.searchNominatimInBounds(term, `${term}, Telangana, India`, TELANGANA_BOUNDS, 12, 1800);
    return dedupePlaces([...hyderabad, ...telangana]);
  }

  private async searchNominatimInBounds(term: string, query: string, bounds: typeof TELANGANA_BOUNDS, limit: number, timeoutMs: number): Promise<Place[]> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = new URL("https://nominatim.openstreetmap.org/search");
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("limit", String(limit));
      url.searchParams.set("addressdetails", "1");
      url.searchParams.set("accept-language", "en");
      url.searchParams.set("countrycodes", "in");
      url.searchParams.set("bounded", "1");
      url.searchParams.set("viewbox", `${bounds.west},${bounds.north},${bounds.east},${bounds.south}`);
      url.searchParams.set("q", query);
      const response = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { "User-Agent": "ride-marketplace/1.0 local-demo" }
      });
      if (!response.ok) return [];
      const data = await response.json() as Array<{ display_name: string; lat: string; lon: string }>;
      return data
        .map((item) => ({ label: item.display_name, lat: Number(item.lat), lng: Number(item.lon), source: "nominatim" as const }))
        .filter((place) => isInBounds(place, bounds));
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  private async reverseNominatim(lat: number, lng: number) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1800);
    try {
      const url = new URL("https://nominatim.openstreetmap.org/reverse");
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("lat", String(lat));
      url.searchParams.set("lon", String(lng));
      url.searchParams.set("zoom", "18");
      url.searchParams.set("addressdetails", "1");
      url.searchParams.set("accept-language", "en");
      const response = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { "User-Agent": "ride-marketplace/1.0 local-demo" }
      });
      if (!response.ok) return `Selected pickup near ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      const body = await response.json() as { display_name?: string; name?: string; address?: Record<string, string> };
      return compactLocationName(body) || `Selected pickup near ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    } catch {
      return `Selected pickup near ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    } finally {
      clearTimeout(timeout);
    }
  }
}

function compactLocationName(body: { display_name?: string; name?: string; address?: Record<string, string> }) {
  const address = body.address ?? {};
  const parts = [
    body.name,
    address.road,
    address.neighbourhood || address.suburb || address.city_district || address.town || address.city || address.village,
    address.state
  ].filter(Boolean);
  if (parts.length > 0) return Array.from(new Set(parts)).slice(0, 4).join(", ");
  return body.display_name?.split(",").slice(0, 4).join(",");
}

function dedupePlaces(places: Place[]) {
  const seen = new Set<string>();
  return places.filter((place) => {
    const key = `${place.lat.toFixed(5)}:${place.lng.toFixed(5)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}


function isInTelangana(place: { lat: number; lng: number }) {
  return isInBounds(place, TELANGANA_BOUNDS);
}

function isInHyderabadBounds(place: { lat: number; lng: number }) {
  return isInBounds(place, HYDERABAD_BOUNDS);
}

function isInBounds(place: { lat: number; lng: number }, bounds: typeof TELANGANA_BOUNDS) {
  return place.lat >= bounds.south && place.lat <= bounds.north && place.lng >= bounds.west && place.lng <= bounds.east;
}

function validPoint(point?: { lat?: number; lng?: number }) {
  return Number.isFinite(point?.lat) && Number.isFinite(point?.lng);
}

function sortByPickupDistance(places: Place[], origin?: { lat: number; lng: number }) {
  if (!origin) return places;
  return [...places].sort((a, b) => distanceKm(origin, a) - distanceKm(origin, b));
}

function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const earthKm = 6371;
  const dLat = degToRad(b.lat - a.lat);
  const dLng = degToRad(b.lng - a.lng);
  const lat1 = degToRad(a.lat);
  const lat2 = degToRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earthKm * Math.asin(Math.sqrt(h));
}

function degToRad(value: number) {
  return (value * Math.PI) / 180;
}
