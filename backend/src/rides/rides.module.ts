import { Module, forwardRef } from "@nestjs/common";
import { PricingModule } from "../pricing/pricing.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { RidesController } from "./rides.controller";
import { RidesService } from "./rides.service";

@Module({
  imports: [PricingModule, forwardRef(() => RealtimeModule)],
  controllers: [RidesController],
  providers: [RidesService],
  exports: [RidesService]
})
export class RidesModule {}
