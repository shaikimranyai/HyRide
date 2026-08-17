import { Body, Controller, Get, Patch, Post, UseGuards } from "@nestjs/common";
import { AdminService } from "./admin.service";
import { Public } from "../auth/decorators/public.decorator";
import { AdminGuard } from "../auth/guards/admin.guard";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { AuthUser } from "../auth/auth.service";

@Controller("v1/admin")
@UseGuards(AdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Public()
  @Get("health")
  health() {
    return { ok: true };
  }

  @Post("pricing-config")
  createPricingConfig(
    @Body()
    body: {
      region_code: string;
      vehicle_type: "auto" | "bike";
      base_fare: number;
      per_km_rate: number;
      per_min_rate: number;
      platform_fee: number;
    }
  ) {
    return this.admin.createPricingConfig(body);
  }

  @Patch("region-vehicle-flags")
  updateRegionVehicleFlag(@Body() body: { region_code: string; vehicle_type: "auto" | "bike"; enabled: boolean; board_radius_km?: number }) {
    return this.admin.updateRegionVehicleFlag(body);
  }

  @Get("summary")
  getSummary() {
    return this.admin.getSummary();
  }

  @Get("pricing-config")
  listPricingConfig() {
    return this.admin.listPricingConfig();
  }

  @Get("region-vehicle-flags")
  listVehicleFlags() {
    return this.admin.listVehicleFlags();
  }

  @Get("kyc")
  listKycQueue() {
    return this.admin.listKycQueue();
  }

  @Patch("kyc/review")
  reviewDriverKyc(@Body() body: { user_id: string; status: "approved" | "rejected"; reviewer_id?: string }, @CurrentUser() user: AuthUser) {
    return this.admin.reviewDriverKyc({ ...body, reviewer_id: user.sub });
  }

  @Get("rides")
  listLiveRides() {
    return this.admin.listLiveRides();
  }
}
