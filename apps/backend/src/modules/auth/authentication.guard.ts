import { Injectable, SetMetadata } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import type { Request, Response } from "express";
import { ApplicationError } from "../../common/errors/application-error";
import { API_ERROR_CODES } from "../../common/errors/error-codes";
import type { NodeEnvironment } from "../../config/environment.schema";
import { PrismaService } from "../../database/prisma.service";
import {
  authRequired,
  cookieValue,
  forbiddenTransport,
  isMutation,
  isNativeTransport,
  singleHeader,
} from "./auth-transport";
import { CsrfService } from "./csrf.service";
import type { AuthenticatedSessionContext } from "./sessions/authenticated-session-context";
import { digestSessionCredential } from "./sessions/session-credentials";
import { webSessionClearCookiePolicy } from "./sessions/web-session-cookie";

const accessMode = Symbol("authentication-mode");
type AccessMode = "public" | "otp" | "refresh" | "csrf";
export const AuthAccess = (mode: AccessMode) => SetMetadata(accessMode, mode);
export type AuthenticatedRequest = Request & {
  auth?: AuthenticatedSessionContext;
  authExpiresAt?: Date;
  authTransport?: "WEB" | "ANDROID";
};

@Injectable()
export class AuthenticationGuard implements CanActivate {
  private readonly webCookie: string;
  private readonly production: boolean;

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly csrf: CsrfService,
    config: ConfigService,
  ) {
    const environment = config.getOrThrow<NodeEnvironment>("nodeEnv");
    this.webCookie = webSessionClearCookiePolicy(environment).name;
    this.production = environment === "production";
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const mode = this.reflector.getAllAndOverride<AccessMode>(accessMode, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (mode === "public") return true;
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    http.getResponse<Response>().setHeader("Cache-Control", "no-store");
    if (this.production && !request.secure) throw forbiddenTransport();
    const native = isNativeTransport(request);
    const authorization = singleHeader(request, "authorization");
    const cookie = cookieValue(request, this.webCookie);
    if (authorization && cookie) throw authRequired();
    request.authTransport = native ? "ANDROID" : "WEB";

    if (mode === "otp" || mode === "refresh") {
      if (authorization || !request.is("application/json")) throw forbiddenTransport();
      if (mode === "refresh" && !native) throw forbiddenTransport();
      if (!native) this.csrf.requireProof(request, "preauth");
      return true;
    }

    if (mode === "csrf") {
      if (native || authorization) throw forbiddenTransport();
      if (singleHeader(request, "x-csrf-bootstrap") === "preauth") return true;
    }
    const bearer = authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/i)?.[1];
    const credential = native ? bearer : cookie;
    if (!credential || (native ? !!cookie : !!authorization)) throw authRequired();
    let digest: string;
    try {
      digest = digestSessionCredential(native ? "androidAccess" : "webSession", credential);
    } catch {
      throw authRequired();
    }
    const platform = native ? "ANDROID" : "WEB";
    let session: { id: string; userId: string; expiresAt: Date } | undefined;
    try {
      [session] = await this.prisma.$queryRaw<{ id: string; userId: string; expiresAt: Date }[]>`
        WITH reference AS MATERIALIZED (SELECT clock_timestamp() AS now)
        SELECT s."id", s."user_id" AS "userId", s."expires_at" AS "expiresAt"
        FROM "sessions" s JOIN "users" u ON u."id" = s."user_id" CROSS JOIN reference
        WHERE s."token_digest" = ${digest} AND s."platform" = ${platform}
          AND s."revoked_at" IS NULL AND s."expires_at" > reference.now
          AND (s."platform" = 'WEB' OR s."access_expires_at" > reference.now)
          AND u."status" = 'ACTIVE' AND u."email_verified_at" IS NOT NULL
      `;
    } catch {
      throw new ApplicationError({
        code: API_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
        status: 503,
        publicMessage: "Authentication is temporarily unavailable.",
      });
    }
    if (!session) throw authRequired();
    if (!native && isMutation(request.method))
      this.csrf.requireProof(request, "session", session.id);
    request.auth = {
      userId: session.userId,
      sessionId: session.id,
      platform,
    } as AuthenticatedSessionContext;
    request.authExpiresAt = session.expiresAt;
    return true;
  }
}
