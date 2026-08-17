import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { AuthUser } from "../auth/auth.service";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { UsersService } from "./users.service";

@Controller("v1/users")
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post("profile")
  createProfile(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      phone?: string;
      display_name: string;
      mode: "rider" | "driver";
      vehicle_type?: "auto" | "bike";
      vehicle_number?: string;
      linked_upi_id?: string;
    }
  ) {
    return this.users.upsertProfile(user, body);
  }

  @Post("kyc/documents")
  uploadKycDocument(@CurrentUser() user: AuthUser, @Body() body: { document_type: string; storage_url: string }) {
    return this.users.uploadKycDocument({ ...body, user_id: user.sub });
  }

  @Post("drivers/:id/verify-documents")
  verifyDriverDocuments(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.users.verifyDriverDocuments(user.mode === "admin" ? id : user.sub);
  }

  @Get("drivers/:id/verification")
  getDriverVerification(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.users.getDriverVerification(user.mode === "admin" ? id : user.sub);
  }
}
