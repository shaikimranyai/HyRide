import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AuthModule } from "./auth/auth.module";
import { UsersModule } from "./users/users.module";
import { PricingModule } from "./pricing/pricing.module";
import { RidesModule } from "./rides/rides.module";
import { RealtimeModule } from "./realtime/realtime.module";
import { PaymentsModule } from "./payments/payments.module";
import { RatingsModule } from "./ratings/ratings.module";
import { AdminModule } from "./admin/admin.module";
import { LocationsModule } from "./locations/locations.module";
import { DatabaseModule } from "./common/database.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    AuthModule,
    UsersModule,
    PricingModule,
    RidesModule,
    RealtimeModule,
    PaymentsModule,
    RatingsModule,
    AdminModule,
    LocationsModule
  ]
})
export class AppModule {}
