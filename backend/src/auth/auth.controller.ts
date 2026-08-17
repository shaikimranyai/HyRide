import { Body, Controller, Post } from "@nestjs/common";
import { Public } from "./decorators/public.decorator";
import { AuthService } from "./auth.service";

@Controller("v1/auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post("otp/start")
  startOtp(@Body() body: { phone: string }) {
    return this.auth.startOtp(body.phone);
  }

  @Public()
  @Post("otp/verify")
  verifyOtp(@Body() body: { phone: string; code: string; mode?: "rider" | "driver" | "admin"; display_name?: string }) {
    return this.auth.verifyOtp(body);
  }
}
