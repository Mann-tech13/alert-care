import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { ApplicationError } from "../../common/errors/application-error";
import { API_ERROR_CODES } from "../../common/errors/error-codes";
import { cookieValue, forbiddenTransport, singleHeader } from "./auth-transport";
import type { NodeEnvironment } from "../../config/environment.schema";

type ProofPurpose = "preauth" | "session";
const noncePattern = /^[A-Za-z0-9_-]{43}$/;

@Injectable()
export class CsrfService {
  private readonly key?: Buffer;
  private readonly origins: readonly string[];
  private readonly secure: boolean;
  private readonly nonceCookie: string;

  constructor(config: ConfigService) {
    this.key = config.get<Buffer>("authCsrfHmacKey");
    this.origins = config.get<string[]>("corsOrigins") ?? [];
    this.secure = config.get<NodeEnvironment>("nodeEnv") === "production";
    this.nonceCookie = this.secure ? "__Host-carecircle_csrf_nonce" : "carecircle_csrf_nonce_dev";
  }

  requireOrigin(request: Request): void {
    const origin = singleHeader(request, "origin");
    if (
      !origin ||
      !this.origins.includes(origin) ||
      (this.secure && (!request.secure || origin !== `https://${singleHeader(request, "host")}`))
    ) {
      throw forbiddenTransport();
    }
  }

  issue(
    request: Request,
    response: Response,
    session?: { id: string; expiresAt: Date },
  ): { proof: string } {
    if (singleHeader(request, "x-csrf-bootstrap") !== (session ? "session" : "preauth"))
      throw forbiddenTransport();
    if (request.headers.origin !== undefined) this.requireOrigin(request);
    if (
      this.secure &&
      (!request.secure || !this.origins.includes(`https://${singleHeader(request, "host")}`))
    ) {
      throw forbiddenTransport();
    }
    const site = singleHeader(request, "sec-fetch-site");
    if (site && site !== "same-origin") throw forbiddenTransport();
    const now = Date.now();
    if (session) {
      return {
        proof: this.sign(
          "session",
          session.id,
          Math.min(now + 3_600_000, session.expiresAt.getTime()),
        ),
      };
    }
    const nonce = randomBytes(32).toString("base64url");
    const expiry = now + 900_000;
    const proof = this.sign("preauth", nonce, expiry);
    response.cookie(this.nonceCookie, nonce, {
      httpOnly: true,
      secure: this.secure,
      sameSite: "lax",
      path: "/",
      expires: new Date(expiry),
    });
    return { proof };
  }

  requireProof(request: Request, purpose: ProofPurpose, sessionId?: string): void {
    this.requireOrigin(request);
    const binding = purpose === "session" ? sessionId : cookieValue(request, this.nonceCookie);
    const proof = singleHeader(request, "x-csrf-proof");
    const match = proof?.match(/^([0-9]{13})\.([A-Za-z0-9_-]{43})$/);
    if (
      !binding ||
      (purpose === "preauth" && !noncePattern.test(binding)) ||
      !match ||
      proof?.length !== 57 ||
      Number(match[1]) <= Date.now()
    )
      throw forbiddenTransport();
    const expected = this.signature(purpose, binding, Number(match[1]));
    const actual = Buffer.from(match[2], "ascii");
    if (!timingSafeEqual(Buffer.from(expected, "ascii"), actual)) throw forbiddenTransport();
  }

  clearPreauth(response: Response): void {
    response.clearCookie(this.nonceCookie, {
      httpOnly: true,
      secure: this.secure,
      sameSite: "lax",
      path: "/",
    });
  }

  private sign(purpose: ProofPurpose, binding: string, expiresAt: number): string {
    return `${expiresAt}.${this.signature(purpose, binding, expiresAt)}`;
  }

  private signature(purpose: ProofPurpose, binding: string, expiresAt: number): string {
    if (!this.key)
      throw new ApplicationError({
        code: API_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
        status: 503,
        publicMessage: "Authentication is temporarily unavailable.",
      });
    return createHmac("sha256", this.key)
      .update(JSON.stringify([1, purpose, binding, expiresAt]))
      .digest("base64url");
  }
}
