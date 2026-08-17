import { Module } from "@nestjs/common";
import { PricingController } from "./pricing.controller";
import { PricingService } from "./pricing.service";
import { MapsDistanceProvider } from "./maps-distance.provider";

@Module({
  controllers: [PricingController],
  providers: [PricingService, MapsDistanceProvider],
  exports: [PricingService]
})
export class PricingModule {}
