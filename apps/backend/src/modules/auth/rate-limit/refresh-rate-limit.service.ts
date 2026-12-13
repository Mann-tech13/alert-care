import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApplicationError } from "../../../common/errors/application-error";
import { API_ERROR_CODES } from "../../../common/errors/error-codes";
import { PrismaService } from "../../../database/prisma.service";
import { Prisma } from "../../../generated/prisma/client";
import {
  advisoryLockId,
  copyToArrayBufferBytes,
  createRateLimitDigest,
  deriveRateLimitKey,
} from "../otp/otp.crypto";
import { canonicalizeClientIp } from "./client-ip";

export class RefreshRateLimited extends ApplicationError {
  constructor(readonly retryAfterSeconds: number) {
    super({
      code: API_ERROR_CODES.RATE_LIMITED,
      status: 429,
      publicMessage: "Too many refresh requests. Try again later.",
    });
  }
}

@Injectable()
export class RefreshRateLimitService {
  private readonly key?: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    const otpKey = config.get<Buffer>("authOtpHmacKey");
    this.key = otpKey && deriveRateLimitKey(otpKey);
  }

  async admit(clientIp: string | undefined): Promise<void> {
    try {
      if (!this.key) throw new Error("Missing rate-limit key.");
      const digest = createRateLimitDigest(this.key, "refresh-ip", canonicalizeClientIp(clientIp));
      const clientIpDigest = copyToArrayBufferBytes(digest);
      await this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SET LOCAL lock_timeout = '1500ms'`;
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(${advisoryLockId(digest)})::text`;
          const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`
          SELECT date_trunc('milliseconds', clock_timestamp()) AS now
        `;
          const boundary = new Date(now.getTime() - 900_000);
          const [blocking] = await tx.refreshRateLimitEvent.findMany({
            where: { clientIpDigest, admittedAt: { gt: boundary, lte: now } },
            orderBy: { admittedAt: "desc" },
            skip: 59,
            take: 1,
            select: { admittedAt: true },
          });
          if (blocking)
            throw new RefreshRateLimited(
              Math.max(1, Math.ceil((blocking.admittedAt.getTime() - boundary.getTime()) / 1000)),
            );
          await tx.refreshRateLimitEvent.create({ data: { clientIpDigest, admittedAt: now } });
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 2000,
          timeout: 5000,
        },
      );
    } catch (error) {
      if (error instanceof RefreshRateLimited) throw error;
      throw new ApplicationError({
        code: API_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
        status: 503,
        publicMessage: "Authentication is temporarily unavailable.",
      });
    }
  }
}
