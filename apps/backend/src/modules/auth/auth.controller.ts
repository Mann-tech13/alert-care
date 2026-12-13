import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ConfigService } from "@nestjs/config";
import type { Response } from "express";
import { ApplicationError } from "../../common/errors/application-error";
import { API_ERROR_CODES } from "../../common/errors/error-codes";
import type { NodeEnvironment } from "../../config/environment.schema";
import { AuthAccountService } from "./auth-account.service";
import { ProfileUpdateDto, RefreshDto, SessionListQuery } from "./auth-http.dto";
import { authRequired, forbiddenTransport } from "./auth-transport";
import { AuthAccess } from "./authentication.guard";
import type { AuthenticatedRequest } from "./authentication.guard";
import { CsrfService } from "./csrf.service";
import { RequestOtpDto } from "./otp/dto/request-otp.dto";
import { OtpService } from "./otp/otp.service";
import {
  OtpDeliveryUnavailableError,
  OtpRateLimitExceededError,
  OtpRequestInputError,
} from "./otp/otp.types";
import { OtpVerificationRateLimitError } from "./otp/otp-verification.types";
import {
  RefreshRateLimited,
  RefreshRateLimitService,
} from "./rate-limit/refresh-rate-limit.service";
import { LoginDto } from "./sessions/login.dto";
import { SessionIssuanceService } from "./sessions/session-issuance.service";
import { SessionRefreshService } from "./sessions/session-refresh.service";
import { SessionRevocationService } from "./sessions/session-revocation.service";
import { webSessionClearCookiePolicy, webSessionCookiePolicy } from "./sessions/web-session-cookie";

function actor(request: AuthenticatedRequest) {
  if (!request.auth) throw authRequired();
  return request.auth;
}

function unavailable(): ApplicationError {
  return new ApplicationError({
    code: API_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
    status: 503,
    publicMessage: "Authentication is temporarily unavailable.",
  });
}

function retryAfter(response: Response, seconds: number): void {
  response.setHeader("Retry-After", String(seconds));
}

@ApiTags("Authentication")
@Controller("auth")
export class AuthController {
  private readonly nodeEnv: NodeEnvironment;

  constructor(
    config: ConfigService,
    private readonly csrf: CsrfService,
    private readonly otp: OtpService,
    private readonly issuance: SessionIssuanceService,
    private readonly refreshService: SessionRefreshService,
    private readonly refreshLimit: RefreshRateLimitService,
    private readonly revocation: SessionRevocationService,
    private readonly accounts: AuthAccountService,
  ) {
    this.nodeEnv = config.getOrThrow<NodeEnvironment>("nodeEnv");
  }

  @Get("csrf")
  @AuthAccess("csrf")
  @ApiOperation({ summary: "Bootstrap a browser CSRF proof" })
  csrfProof(@Req() request: AuthenticatedRequest, @Res({ passthrough: true }) response: Response) {
    const session =
      request.auth && request.authExpiresAt
        ? { id: request.auth.sessionId, expiresAt: request.authExpiresAt }
        : undefined;
    return this.csrf.issue(request, response, session);
  }

  @Post("otp/request")
  @AuthAccess("otp")
  @HttpCode(202)
  @ApiOperation({ summary: "Request an email verification code" })
  async requestOtp(
    @Body() body: RequestOtpDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    try {
      if (!request.ip) throw unavailable();
      return await this.otp.requestOtp({ email: body.email, clientIp: request.ip });
    } catch (error) {
      if (error instanceof OtpDeliveryUnavailableError && error.rejectedReceipt)
        return error.rejectedReceipt;
      if (error instanceof OtpRateLimitExceededError) {
        retryAfter(response, error.retryAfterSeconds);
        throw new ApplicationError({
          code: API_ERROR_CODES.RATE_LIMITED,
          status: 429,
          publicMessage: "Too many verification code requests. Try again later.",
        });
      }
      if (error instanceof OtpRequestInputError) {
        throw new ApplicationError({
          code: API_ERROR_CODES.INVALID_INPUT,
          status: 400,
          publicMessage: "Invalid verification code request.",
        });
      }
      throw unavailable();
    }
  }

  @Post("otp/verify")
  @AuthAccess("otp")
  @HttpCode(200)
  @ApiOperation({ summary: "Verify an email code and issue a session" })
  async verifyOtp(
    @Body() body: LoginDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (body.platform !== request.authTransport) throw forbiddenTransport();
    if (!request.ip) throw unavailable();
    try {
      const issued = await this.issuance.issueFromOtp(body, request.ip);
      if (issued.platform === "ANDROID") return issued;
      const { sessionToken, ...safe } = issued;
      const policy = webSessionCookiePolicy(this.nodeEnv, issued.expiresAt);
      if (!policy) throw unavailable();
      response.cookie(policy.name, sessionToken, policy.options);
      this.csrf.clearPreauth(response);
      return safe;
    } catch (error) {
      if (error instanceof OtpVerificationRateLimitError)
        retryAfter(response, error.retryAfterSeconds);
      throw error;
    }
  }

  @Post("refresh")
  @AuthAccess("refresh")
  @HttpCode(200)
  @ApiOperation({ summary: "Rotate Android session credentials" })
  async refresh(
    @Body() body: RefreshDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    try {
      await this.refreshLimit.admit(request.ip);
      return await this.refreshService.refresh(body);
    } catch (error) {
      if (error instanceof RefreshRateLimited) retryAfter(response, error.retryAfterSeconds);
      throw error;
    }
  }

  @Post("logout")
  @HttpCode(204)
  @ApiOperation({ summary: "Revoke the current session" })
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const context = actor(request);
    await this.revocation.logout(context);
    if (context.platform === "WEB") {
      const policy = webSessionClearCookiePolicy(this.nodeEnv);
      response.clearCookie(policy.name, policy.options);
    }
  }

  @Get("sessions")
  @ApiOperation({ summary: "List active owned sessions" })
  sessions(@Req() request: AuthenticatedRequest, @Query() query: SessionListQuery) {
    return this.accounts.sessions(actor(request), query);
  }

  @Delete("sessions/:sessionId")
  @HttpCode(204)
  @ApiOperation({ summary: "Revoke another owned session" })
  revoke(@Req() request: AuthenticatedRequest, @Param("sessionId") sessionId: string) {
    return this.revocation.revokeOtherSession(actor(request), sessionId);
  }
}

@ApiTags("Authentication")
@Controller("me")
export class AuthProfileController {
  constructor(private readonly accounts: AuthAccountService) {}

  @Get()
  @ApiOperation({ summary: "Get your profile and active memberships" })
  profile(@Req() request: AuthenticatedRequest) {
    return this.accounts.profile(actor(request).userId);
  }

  @Patch()
  @ApiOperation({ summary: "Update your display name" })
  update(@Req() request: AuthenticatedRequest, @Body() body: ProfileUpdateDto) {
    if (!request.is("application/json")) throw forbiddenTransport();
    return this.accounts.updateDisplayName(actor(request).userId, body.displayName);
  }
}
