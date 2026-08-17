import { Body, Controller, Post } from "@nestjs/common";
import { AuthUser } from "../auth/auth.service";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { RatingsService } from "./ratings.service";

@Controller("v1/ratings")
export class RatingsController {
  constructor(private readonly ratings: RatingsService) {}

  @Post()
  createRating(@CurrentUser() user: AuthUser, @Body() body: { ride_id: string; reviewee_id: string; stars: number; comment?: string }) {
    return this.ratings.createRating({ ...body, reviewer_id: user.sub });
  }
}
