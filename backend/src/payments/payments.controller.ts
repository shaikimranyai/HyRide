import { Body, Controller, Param, Post } from "@nestjs/common";
import { AuthUser } from "../auth/auth.service";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { PaymentsService } from "./payments.service";

@Controller("v1/payments")
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post("upi-intents")
  createUpiIntent(@CurrentUser() user: AuthUser, @Body() body: { ride_id: string; driver_id?: string; amount: number }) {
    return this.payments.createUpiIntent({ ...body, rider_id: user.sub });
  }

  @Post(":id/confirm")
  confirmSandboxPayment(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.payments.confirmSandboxPayment(id, user.sub);
  }
}
