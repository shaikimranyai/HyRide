import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "crypto";
import { Pool } from "pg";
import { PG_POOL } from "../common/database.module";

export interface AuthUser {
  sub: string;
  phone: string;
  mode: "rider" | "driver" | "admin";
  exp: number;
}

@Injectable()
export class AuthService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  startOtp(phone: string) {
    return {
      phone,
      otp_session_id: `dev-${Date.now()}`,
      provider: process.env.OTP_PROVIDER ?? "stub",
      dev_code: process.env.NODE_ENV === "production" ? undefined : "123456"
    };
  }

  async verifyOtp(body: { phone: string; code: string; mode?: "rider" | "driver" | "admin"; display_name?: string }) {
    const devOtp = process.env.DEV_OTP_CODE ?? "123456";
    if ((process.env.OTP_PROVIDER ?? "stub") === "stub" && body.code !== devOtp) {
      throw new UnauthorizedException("Invalid OTP code");
    }

    const mode = body.mode ?? (body.phone === (process.env.ADMIN_PHONE ?? "+919999999999") ? "admin" : "rider");
    const result = await this.db.query(
      `
        INSERT INTO users (phone, display_name, mode)
        VALUES ($1, $2, $3)
        ON CONFLICT (phone)
        DO UPDATE SET mode = EXCLUDED.mode, display_name = COALESCE(EXCLUDED.display_name, users.display_name)
        RETURNING id, phone, display_name, mode
      `,
      [body.phone, body.display_name ?? (mode === "admin" ? "Admin" : "User"), mode]
    );
    const user = result.rows[0];
    return {
      user,
      access_token: signToken({
        sub: user.id,
        phone: user.phone,
        mode: user.mode,
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7
      })
    };
  }

  verifyToken(token: string): AuthUser {
    const [payloadPart, signature] = token.split(".");
    if (!payloadPart || !signature) {
      throw new UnauthorizedException("Invalid auth token");
    }
    const expected = sign(payloadPart);
    if (!safeEqual(signature, expected)) {
      throw new UnauthorizedException("Invalid auth token signature");
    }
    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as AuthUser;
    if (!payload.sub || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException("Auth token expired");
    }
    return payload;
  }
}

function signToken(payload: AuthUser) {
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${payloadPart}.${sign(payloadPart)}`;
}

function sign(payloadPart: string) {
  return createHmac("sha256", process.env.AUTH_TOKEN_SECRET ?? "local-dev-auth-secret")
    .update(payloadPart)
    .digest("base64url");
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
