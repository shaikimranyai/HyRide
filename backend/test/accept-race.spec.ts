import { ConflictException } from "@nestjs/common";
import { RidesService } from "../src/rides/rides.service";

describe("RidesService.acceptRide", () => {
  it("allows exactly one driver to accept when requests race", async () => {
    let accepted = false;
    const query = jest.fn<Promise<any>, any[]>(async (sql: string) => {
        if (String(sql).includes("FROM driver_profiles")) {
          return { rowCount: 1, rows: [{ kyc_status: "approved" }] };
        }
        await new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * 5)));
        if (accepted) {
          return { rowCount: 0, rows: [] };
        }
        accepted = true;
        return {
          rowCount: 1,
          rows: [{ id: "ride-1", status: "accepted", driver_id: "winner", rider_id: "rider-1", region_code: "hyd", vehicle_type: "auto" }]
        };
      })
    const db = { query };
    const realtime = {
      broadcastRideTaken: jest.fn(),
      notifyRiderAccepted: jest.fn(),
      broadcastRideMessage: jest.fn()
    };
    const service = new RidesService(db as any, {} as any, realtime as any);

    const attempts = await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) => service.acceptRide("ride-1", { driver_id: `driver-${index}` }))
    );

    const fulfilled = attempts.filter((attempt) => attempt.status === "fulfilled");
    const rejected = attempts.filter((attempt) => attempt.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(19);
    expect(rejected.every((attempt) => (attempt as PromiseRejectedResult).reason instanceof ConflictException)).toBe(true);
    expect(db.query).toHaveBeenCalledTimes(40);
    const acceptSql = query.mock.calls.map((call) => String(call[0])).find((sql) => sql.includes("WHERE id = $1 AND status = 'open'"));
    expect(acceptSql).toBeDefined();
    expect(realtime.broadcastRideTaken).toHaveBeenCalledTimes(1);
    expect(realtime.notifyRiderAccepted).toHaveBeenCalledTimes(1);
  });
});
