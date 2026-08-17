import { Global, Module } from "@nestjs/common";
import { Pool } from "pg";

export const PG_POOL = Symbol("PG_POOL");

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      useFactory: () =>
        new Pool({
          connectionString: process.env.DATABASE_URL ?? "postgres://app:app@localhost:5432/ride_marketplace"
        })
    }
  ],
  exports: [PG_POOL]
})
export class DatabaseModule {}
