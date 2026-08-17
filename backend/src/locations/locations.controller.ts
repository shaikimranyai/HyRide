import { Controller, Get, Query } from "@nestjs/common";
import { LocationsService } from "./locations.service";
import { Public } from "../auth/decorators/public.decorator";

@Controller("v1/locations")
@Public()
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get("search")
  search(@Query("q") query: string, @Query("lat") lat?: string, @Query("lng") lng?: string) {
    return this.locations.searchTelangana(query ?? "", {
      lat: lat === undefined ? undefined : Number(lat),
      lng: lng === undefined ? undefined : Number(lng)
    });
  }

  @Get("popular")
  popular() {
    return this.locations.popularHyderabad();
  }

  @Get("reverse")
  reverse(@Query("lat") lat: string, @Query("lng") lng: string) {
    return this.locations.reverse({ lat: Number(lat), lng: Number(lng) });
  }
}
