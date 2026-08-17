import { Inject, Injectable } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../common/database.module";

@Injectable()
export class AdminService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async createPricingConfig(body: {
    region_code: string;
    vehicle_type: "auto" | "bike";
    base_fare: number;
    per_km_rate: number;
    per_min_rate: number;
    platform_fee: number;
  }) {
    await this.db.query(
      `
        UPDATE pricing_config
        SET active_to = now()
        WHERE region_code = $1 AND vehicle_type = $2 AND active_to IS NULL
      `,
      [body.region_code, body.vehicle_type]
    );

    const result = await this.db.query(
      `
        INSERT INTO pricing_config (region_code, vehicle_type, base_fare, per_km_rate, per_min_rate, platform_fee)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
      `,
      [body.region_code, body.vehicle_type, body.base_fare, body.per_km_rate, body.per_min_rate, body.platform_fee]
    );

    return result.rows[0];
  }

  async updateRegionVehicleFlag(body: { region_code: string; vehicle_type: "auto" | "bike"; enabled: boolean; board_radius_km?: number }) {
    const result = await this.db.query(
      `
        UPDATE region_vehicle_flags
        SET enabled = $3, board_radius_km = COALESCE($4, board_radius_km)
        WHERE region_code = $1 AND vehicle_type = $2
        RETURNING *
      `,
      [body.region_code, body.vehicle_type, body.enabled, body.board_radius_km ?? null]
    );

    return result.rows[0];
  }

  async listKycQueue() {
    const result = await this.db.query(
      `
        SELECT u.id AS user_id, u.phone, u.display_name,
          dp.vehicle_type, dp.vehicle_number, dp.linked_upi_id, dp.kyc_status,
          COALESCE(
            json_agg(
              json_build_object(
                'id', kd.id,
                'document_type', kd.document_type,
                'storage_url', kd.storage_url,
                'status', kd.status,
                'created_at', kd.created_at
              )
            ) FILTER (WHERE kd.id IS NOT NULL),
            '[]'::json
          ) AS documents
        FROM driver_profiles dp
        JOIN users u ON u.id = dp.user_id
        LEFT JOIN kyc_documents kd ON kd.user_id = u.id
        WHERE dp.kyc_status = 'pending'
        GROUP BY u.id, dp.user_id
        ORDER BY max(kd.created_at) DESC NULLS LAST
      `
    );

    return result.rows;
  }

  async reviewDriverKyc(body: { user_id: string; status: "approved" | "rejected"; reviewer_id?: string }) {
    await this.db.query(
      `
        UPDATE kyc_documents
        SET status = $2, reviewed_by = $3, reviewed_at = now()
        WHERE user_id = $1 
      `,
      [body.user_id, body.status, body.reviewer_id ?? null]
    );

    const result = await this.db.query(
      `
        UPDATE driver_profiles
        SET kyc_status = $2
        WHERE user_id = $1 
        RETURNING *
      `,
      [body.user_id, body.status]
    );

    return result.rows[0];
  }

  async getSummary() {
    const result = await this.db.query(
      `
        SELECT
          (SELECT count(*)::int FROM driver_profiles WHERE kyc_status = 'pending') AS pending_kyc,
          (SELECT count(*)::int FROM driver_profiles WHERE kyc_status = 'approved') AS approved_drivers,
          (SELECT count(*)::int FROM ride_requests WHERE status = 'open') AS open_rides,
          (SELECT count(*)::int FROM ride_requests WHERE status IN ('accepted', 'driver_arrived', 'in_progress')) AS active_rides,
          (SELECT count(*)::int FROM ride_requests WHERE created_at > now() - interval '24 hours') AS rides_24h
      `
    );
    return result.rows[0];
  }

  async listPricingConfig() {
    const result = await this.db.query(
      `
        SELECT DISTINCT ON (region_code, vehicle_type)
          region_code, vehicle_type, base_fare, per_km_rate, per_min_rate, platform_fee, active_from
        FROM pricing_config
        WHERE active_to IS NULL
        ORDER BY region_code, vehicle_type, active_from DESC
      `
    );
    return result.rows;
  }

  async listVehicleFlags() {
    const result = await this.db.query("SELECT * FROM region_vehicle_flags ORDER BY region_code, vehicle_type");
    return result.rows;
  }

  async listLiveRides() {
    const result = await this.db.query(
      `
        SELECT *
        FROM ride_requests
        ORDER BY created_at DESC
        LIMIT 100
      `
    );
    return result.rows;
  }
}
