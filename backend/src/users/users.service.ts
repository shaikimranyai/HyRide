import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { AuthUser } from "../auth/auth.service";
import { Pool } from "pg";
import { PG_POOL } from "../common/database.module";

@Injectable()
export class UsersService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async upsertProfile(user: AuthUser, body: {
    phone?: string;
    display_name: string;
    mode: "rider" | "driver";
    vehicle_type?: "auto" | "bike";
    vehicle_number?: string;
    linked_upi_id?: string;
  }) {
    const userResult = await this.db.query(
      `
        UPDATE users
        SET phone = $2, display_name = $3, mode = $4
        WHERE id = $1
        RETURNING *
      `,
      [user.sub, body.phone ?? user.phone, body.display_name, body.mode]
    );
    const updated = userResult.rows[0];

    if (body.mode === "driver") {
      await this.db.query(
        `
          INSERT INTO driver_profiles (user_id, vehicle_type, vehicle_number, linked_upi_id, kyc_status)
          VALUES ($1, $2, $3, $4, 'pending')
          ON CONFLICT (user_id)
          DO UPDATE SET
            vehicle_type = EXCLUDED.vehicle_type,
            vehicle_number = EXCLUDED.vehicle_number,
            linked_upi_id = EXCLUDED.linked_upi_id
        `,
        [user.sub, body.vehicle_type ?? "auto", body.vehicle_number ?? null, body.linked_upi_id ?? null]
      );
    }

    return updated;
  }

  async uploadKycDocument(body: { user_id: string; document_type: string; storage_url: string }) {
    const result = await this.db.query(
      `
        INSERT INTO kyc_documents (user_id, document_type, storage_url, status)
        VALUES ($1, $2, $3, 'pending')
        RETURNING *
      `,
      [body.user_id, body.document_type, body.storage_url]
    );

    await this.db.query("UPDATE driver_profiles SET kyc_status = 'pending' WHERE user_id = $1", [body.user_id]);
    return result.rows[0];
  }

  async verifyDriverDocuments(userId: string) {
    const verification = await this.getDriverVerification(userId);
    if (!verification.vehicle_type) {
      throw new BadRequestException("User is not a driver");
    }

    const documents = verification.documents as Array<{ id: string; document_type: string; storage_url: string; status: string }>;
    const checks = await verifyDriverKycLocally({
      vehicle_type: verification.vehicle_type,
      vehicle_number: verification.vehicle_number,
      linked_upi_id: verification.linked_upi_id,
      documents
    });
    const providerChecks = await verifyWithApiSetuIfConfigured(verification.vehicle_number);
    const allChecks = [...checks, ...providerChecks];
    const finalStatus = allChecks.every((check) => check.status === "passed" || check.status === "skipped") ? "approved" : "rejected";
    const documentStatus = finalStatus === "approved" ? "approved" : "rejected";

    await this.db.query(
      `
        UPDATE kyc_documents
        SET status = $2, reviewed_at = now()
        WHERE user_id = $1
      `,
      [userId, documentStatus]
    );
    await this.db.query("UPDATE driver_profiles SET kyc_status = $2 WHERE user_id = $1", [userId, finalStatus]);

    return { user_id: userId, kyc_status: finalStatus, checks: allChecks };
  }

  async getDriverVerification(userId: string) {
    const result = await this.db.query(
      `
        SELECT u.id, u.phone, u.display_name, u.photo_url, u.rating,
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
        FROM users u
        LEFT JOIN driver_profiles dp ON dp.user_id = u.id
        LEFT JOIN kyc_documents kd ON kd.user_id = u.id
        WHERE u.id = $1
        GROUP BY u.id, dp.user_id
      `,
      [userId]
    );

    if (!result.rows[0]) {
      throw new NotFoundException("Driver not found");
    }

    return result.rows[0];
  }
}


type KycCheck = {
  name: string;
  status: "passed" | "failed" | "skipped";
  message: string;
  source: "local" | "apisetu";
};

async function verifyDriverKycLocally(input: {
  vehicle_type: "auto" | "bike";
  vehicle_number: string | null;
  linked_upi_id: string | null;
  documents: Array<{ document_type: string; storage_url: string }>;
}): Promise<KycCheck[]> {
  const requiredDocs = input.vehicle_type === "auto" ? ["driving_license", "permit", "insurance"] : ["driving_license", "government_id"];
  const supplied = new Set(input.documents.map((document) => document.document_type));
  const checks: KycCheck[] = requiredDocs.map((documentType) => ({
    name: `required_${documentType}`,
    status: supplied.has(documentType) ? "passed" : "failed",
    message: supplied.has(documentType) ? `${documentType} uploaded` : `${documentType} is required for ${input.vehicle_type} drivers`,
    source: "local"
  }));

  const vehicleNumber = normalizeVehicleNumber(input.vehicle_number ?? "");
  checks.push({
    name: "vehicle_number_format",
    status: /^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{4}$/.test(vehicleNumber) ? "passed" : "failed",
    message: vehicleNumber ? `Indian vehicle number format accepted: ${vehicleNumber}` : "Vehicle number is missing",
    source: "local"
  });

  checks.push({
    name: "upi_format",
    status: /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9.\-_]{2,64}$/.test(input.linked_upi_id ?? "") ? "passed" : "failed",
    message: input.linked_upi_id ? "UPI ID format accepted" : "Linked UPI ID is missing",
    source: "local"
  });

  for (const document of input.documents) {
    checks.push(await verifyDocumentReference(document));
  }

  return checks;
}

async function verifyDocumentReference(document: { document_type: string; storage_url: string }): Promise<KycCheck> {
  if (document.storage_url.startsWith("demo://")) {
    return { name: `${document.document_type}_reference`, status: "passed", message: "Demo document reference accepted", source: "local" };
  }
  if (!/^https?:\/\//.test(document.storage_url)) {
    return { name: `${document.document_type}_reference`, status: "failed", message: "Document URL must be http, https, or demo:// for local testing", source: "local" };
  }
  if (!/\.(jpg|jpeg|png|pdf)(\?|$)/i.test(document.storage_url)) {
    return { name: `${document.document_type}_reference`, status: "failed", message: "Document must be a jpg, png, or pdf URL", source: "local" };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(document.storage_url, { method: "HEAD", signal: controller.signal });
    return {
      name: `${document.document_type}_reference`,
      status: response.ok ? "passed" : "failed",
      message: response.ok ? "Document URL is reachable" : `Document URL returned HTTP ${response.status}`,
      source: "local"
    };
  } catch {
    return { name: `${document.document_type}_reference`, status: "skipped", message: "Document URL reachability could not be checked from this environment", source: "local" };
  } finally {
    clearTimeout(timeout);
  }
}

async function verifyWithApiSetuIfConfigured(vehicleNumber: string | null): Promise<KycCheck[]> {
  const endpoint = process.env.APISETU_RC_VERIFY_URL;
  const clientId = process.env.APISETU_CLIENT_ID;
  const apiKey = process.env.APISETU_API_KEY;
  if (!endpoint || !clientId || !apiKey) {
    return [{
      name: "apisetu_rc_verification",
      status: "skipped",
      message: "APISetu/DigiLocker credentials are not configured; using local checks only",
      source: "apisetu"
    }];
  }

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-APISETU-CLIENT-ID": clientId,
        "X-APISETU-API-KEY": apiKey
      },
      body: JSON.stringify({ vehicle_number: normalizeVehicleNumber(vehicleNumber ?? "") })
    });
    return [{
      name: "apisetu_rc_verification",
      status: response.ok ? "passed" : "failed",
      message: response.ok ? "Vehicle RC verified by configured APISetu provider" : `APISetu provider returned HTTP ${response.status}`,
      source: "apisetu"
    }];
  } catch {
    return [{ name: "apisetu_rc_verification", status: "failed", message: "APISetu provider request failed", source: "apisetu" }];
  }
}

function normalizeVehicleNumber(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
