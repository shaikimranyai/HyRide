import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../common/database.module";

@Injectable()
export class PaymentsService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async createUpiIntent(body: { ride_id: string; rider_id: string; driver_id?: string; amount: number }) {
    const ride = await this.db.query(
      `
        SELECT rr.*, dp.linked_upi_id, u.display_name AS driver_name
        FROM ride_requests rr
        LEFT JOIN driver_profiles dp ON dp.user_id = rr.driver_id
        LEFT JOIN users u ON u.id = rr.driver_id
        WHERE rr.id = $1
      `,
      [body.ride_id]
    );
    const row = ride.rows[0];
    if (!row) {
      throw new NotFoundException("Ride not found");
    }
    if (row.rider_id !== body.rider_id) {
      throw new ForbiddenException("Only the ride rider can create payment");
    }
    if (!row.driver_id || row.status !== "in_progress") {
      throw new BadRequestException("Payment can be created only after pickup is confirmed");
    }
    if (Number(body.amount) !== Number(row.offered_fare)) {
      throw new BadRequestException("Payment amount must match the accepted ride offer");
    }

    const aggregator = process.env.PAYMENTS_PROVIDER ?? "upi-sandbox";
    const paymentId = `${aggregator}_demo_${Date.now()}`;
    const result = await this.db.query(
      `
        INSERT INTO payment_records (ride_id, rider_id, driver_id, offered_fare, platform_fee, aggregator, aggregator_payment_id, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'created')
        RETURNING *
      `,
      [body.ride_id, body.rider_id, row.driver_id, row.offered_fare, 5, aggregator, paymentId]
    );

    return {
      ...result.rows[0],
      custody: false,
      sandbox: aggregator === "upi-sandbox",
      upi_uri: makeUpiUri({
        payeeVpa: row.linked_upi_id ?? "driver@upi",
        payeeName: row.driver_name ?? "Driver",
        amount: Number(row.offered_fare),
        note: `Ride ${row.id}`
      })
    };
  }

  async confirmSandboxPayment(paymentRecordId: string, riderId: string) {
    const payment = await this.db.query("SELECT * FROM payment_records WHERE id = $1", [paymentRecordId]);
    const row = payment.rows[0];
    if (!row) throw new NotFoundException("Payment record not found");
    if (row.rider_id !== riderId) throw new ForbiddenException("Only the ride rider can confirm payment");
    if ((process.env.PAYMENTS_PROVIDER ?? "upi-sandbox") !== "upi-sandbox") {
      throw new BadRequestException("Manual confirmation is available only in sandbox payment mode");
    }

    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const paid = await client.query(
        `
          UPDATE payment_records
          SET status = 'paid'
          WHERE id = $1
          RETURNING *
        `,
        [paymentRecordId]
      );
      await client.query(
        `
          UPDATE ride_requests
          SET status = 'completed', completed_at = now()
          WHERE id = $1 AND rider_id = $2 AND status = 'in_progress'
        `,
        [row.ride_id, riderId]
      );
      await client.query("COMMIT");
      return { ...paid.rows[0], ride_completed: true };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}

function makeUpiUri(input: { payeeVpa: string; payeeName: string; amount: number; note: string }) {
  const params = new URLSearchParams({
    pa: input.payeeVpa,
    pn: input.payeeName,
    am: input.amount.toFixed(2),
    cu: "INR",
    tn: input.note
  });
  return `upi://pay?${params.toString()}`;
}
