import { Body, Controller, Post } from "@nestjs/common";
import { FareEstimateDto } from "./dto";
import { PricingService } from "./pricing.service";
import { Public } from "../auth/decorators/public.decorator";

@Controller("v1/fare")
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Public()
  @Post("estimate")
  estimate(@Body() body: FareEstimateDto) {
    return this.pricing.estimate(body);
  }
}
