import { Inject, Injectable } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer
} from "@nestjs/websockets";
import { Pool } from "pg";
import { Server, Socket } from "socket.io";
import { AuthService, AuthUser } from "../auth/auth.service";
import { PG_POOL } from "../common/database.module";

@Injectable()
@WebSocketGateway({ cors: true, namespace: "/realtime" })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Server;

  constructor(private readonly auth: AuthService, @Inject(PG_POOL) private readonly db: Pool) {}

  async handleConnection(client: Socket) {
    const user = this.authenticateSocket(client);
    if (!user) {
      client.disconnect(true);
      return;
    }
    client.data.user = user;
    client.join(`user:${user.sub}`);

    const rideId = client.handshake.query.ride_id;
    if (typeof rideId === "string" && await this.canJoinRide(user, rideId)) {
      client.join(rideRoom(rideId));
    }
  }

  @SubscribeMessage("board:subscribe")
  subscribeBoard(@ConnectedSocket() client: Socket, @MessageBody() body: { region_code: string; vehicle_type: string }) {
    const user = client.data.user as AuthUser | undefined;
    if (!user || !["driver", "admin"].includes(user.mode)) {
      return { subscribed: false, error: "Driver authentication required" };
    }
    client.join(boardRoom(body.region_code, body.vehicle_type));
    return { subscribed: true };
  }

  @SubscribeMessage("ride:join")
  async joinRide(@ConnectedSocket() client: Socket, @MessageBody() body: { ride_id: string }) {
    const user = client.data.user as AuthUser | undefined;
    if (!user || !await this.canJoinRide(user, body.ride_id)) {
      return { joined: false, error: "Ride access denied" };
    }
    client.join(rideRoom(body.ride_id));
    return { joined: true };
  }

  broadcastRidePosted(ride: any) {
    this.server?.to(boardRoom(ride.region_code, ride.vehicle_type)).emit("ride_posted", ride);
  }

  broadcastRideTaken(ride: any) {
    this.server?.to(boardRoom(ride.region_code, ride.vehicle_type)).emit("ride_taken", { ride_id: ride.id });
  }

  notifyRiderAccepted(ride: any) {
    this.server?.to(`user:${ride.rider_id}`).emit("ride_accepted", ride);
    this.server?.to(rideRoom(ride.id)).emit("ride_accepted", ride);
  }

  broadcastRideLocation(rideId: string, location: any) {
    this.server?.to(rideRoom(rideId)).emit("ride_location", location);
  }

  broadcastRideMessage(rideId: string, message: any) {
    this.server?.to(rideRoom(rideId)).emit("ride_message", message);
  }

  private authenticateSocket(client: Socket): AuthUser | null {
    const raw = client.handshake.auth?.token ?? client.handshake.headers.authorization;
    const token = typeof raw === "string" && raw.startsWith("Bearer ") ? raw.slice("Bearer ".length) : raw;
    if (typeof token !== "string") return null;
    try {
      return this.auth.verifyToken(token);
    } catch {
      return null;
    }
  }

  private async canJoinRide(user: AuthUser, rideId: string) {
    if (user.mode === "admin") return true;
    const result = await this.db.query("SELECT rider_id, driver_id FROM ride_requests WHERE id = $1", [rideId]);
    const ride = result.rows[0];
    return Boolean(ride && (ride.rider_id === user.sub || ride.driver_id === user.sub));
  }
}

function boardRoom(regionCode: string, vehicleType: string): string {
  return `board:${regionCode}:${vehicleType}`;
}

function rideRoom(rideId: string): string {
  return `ride:${rideId}`;
}
