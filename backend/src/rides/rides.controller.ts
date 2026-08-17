import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { AuthUser } from "../auth/auth.service";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import {
  AcceptRideDto,
  BoardQueryDto,
  ConfirmPickupDto,
  CancelRideDto,
  CreateRideRequestDto,
  NavigationQueryDto,
  RideLocationDto,
  RideMessageDto
} from "./dto";
import { RidesService } from "./rides.service";

@Controller("v1/rides")
export class RidesController {
  constructor(private readonly rides: RidesService) {}

  @Post()
  createRide(@CurrentUser() user: AuthUser, @Body() body: CreateRideRequestDto) {
    return this.rides.createRide({ ...body, rider_id: user.sub });
  }

  @Get("board")
  getBoard(@Query() query: BoardQueryDto) {
    return this.rides.getBoard(query);
  }

  @Post(":id/accept")
  acceptRide(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() _body: AcceptRideDto) {
    return this.rides.acceptRide(id, { driver_id: user.sub });
  }

  @Post(":id/cancel")
  cancelRide(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: CancelRideDto) {
    return this.rides.cancelRide(id, { ...body, rider_id: user.sub });
  }

  @Get(":id/rider-view")
  getRiderView(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.rides.getRiderView(id, user.sub);
  }

  @Get(":id/rider-tracking")
  getRiderTracking(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.rides.getRiderTracking(id, user.sub);
  }

  @Get(":id/navigation")
  getNavigation(@CurrentUser() user: AuthUser, @Param("id") id: string, @Query() query: NavigationQueryDto) {
    return this.rides.getNavigation(id, query, user.sub);
  }

  @Post(":id/confirm-pickup")
  confirmPickup(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: ConfirmPickupDto) {
    return this.rides.confirmPickup(id, { ...body, driver_id: user.sub });
  }

  @Post(":id/location")
  addLocation(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: RideLocationDto) {
    return this.rides.addLocation(id, { ...body, user_id: user.sub });
  }

  @Post(":id/messages")
  addMessage(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: RideMessageDto) {
    return this.rides.addMessage(id, { ...body, sender_id: user.sub });
  }
}
