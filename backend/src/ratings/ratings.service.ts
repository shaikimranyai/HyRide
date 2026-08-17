import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../common/database.module";

@Injectable()
export class RatingsService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async createRating(body: { ride_id: string; reviewer_id: string; reviewee_id: string; stars: number; comment?: string }) {
    const rideResult = await this.db.query("SELECT rider_id, driver_id, status FROM ride_requests WHERE id = $1", [body.ride_id]);
    const ride = rideResult.rows[0];
    if (!ride) throw new NotFoundException("Ride not found");
    const participants = new Set([ride.rider_id, ride.driver_id].filter(Boolean));
    if (!participants.has(body.reviewer_id) || !participants.has(body.reviewee_id) || body.reviewer_id === body.reviewee_id) {
      throw new ForbiddenException("Ratings are limited to ride participants");
    }
    if (!["in_progress", "completed"].includes(ride.status)) {
      throw new BadRequestException("Ride must be started before rating");
    }

    const result = await this.db.query(
      `
        INSERT INTO ratings (ride_id, reviewer_id, reviewee_id, stars, comment)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (ride_id, reviewer_id)
        DO UPDATE SET stars = EXCLUDED.stars, comment = EXCLUDED.comment
        RETURNING *
      `,
      [body.ride_id, body.reviewer_id, body.reviewee_id, body.stars, body.comment ?? null]
    );

    return result.rows[0];
  }
}
