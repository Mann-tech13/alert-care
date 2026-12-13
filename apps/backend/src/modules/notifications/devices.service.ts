import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import { authRequired } from "../auth/auth-transport";
import type { AuthenticatedSessionContext } from "../auth/sessions/authenticated-session-context";
import type { FamilyPageQuery } from "../families/family.dto";
import { familyError, page, pageArgs, verifyCursor } from "../families/family-policy";
import { careNow } from "../medications/schedule-engine";
import type { DeviceDto, PreferencesDto } from "./devices.controller";
import { PushCredentials } from "./push-credentials";

const deviceSelect = {
  id: true,
  platform: true,
  permissionStatus: true,
  status: true,
  lastSeenAt: true,
  createdAt: true,
} as const;
const clear = { fcmTokenCiphertext: null, fcmTokenHmac: null };
const preferencesSelect = { soundEnabled: true, vibrationEnabled: true } as const;

@Injectable()
export class DevicesService {
  constructor(
    private readonly db: PrismaService,
    private readonly credentials: PushCredentials,
  ) {}

  private async lock(
    tx: Prisma.TransactionClient,
    auth: AuthenticatedSessionContext,
    prior?: { userId: string; sessionId: string } | null,
  ) {
    if (auth.platform !== "ANDROID") throw familyError(403, "Android session required.");
    await tx.$queryRaw`SELECT id FROM users
      WHERE id IN (${auth.userId}::uuid, ${prior?.userId ?? auth.userId}::uuid) ORDER BY id FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM sessions
      WHERE id IN (${auth.sessionId}::uuid, ${prior?.sessionId ?? auth.sessionId}::uuid) ORDER BY id FOR UPDATE`;
    const now = await careNow(tx);
    const active = await tx.session.findFirst({
      where: {
        id: auth.sessionId,
        userId: auth.userId,
        platform: "ANDROID",
        revokedAt: null,
        expiresAt: { gt: now },
        accessExpiresAt: { gt: now },
        user: { status: "ACTIVE", emailVerifiedAt: { not: null } },
      },
      select: { id: true },
    });
    if (!active) throw authRequired();
    return now;
  }

  async register(auth: AuthenticatedSessionContext, dto: DeviceDto) {
    try {
      return await this.db.$transaction(async (tx) => {
        const prior = await tx.deviceInstallation.findUnique({
          where: { installationKey: dto.installationKey },
          select: { userId: true, sessionId: true },
        });
        const now = await this.lock(tx, auth, prior);
        const existing = await tx.deviceInstallation.findUnique({
          where: { installationKey: dto.installationKey },
        });
        if (
          existing &&
          (existing.userId !== prior?.userId ||
            existing.sessionId !== prior.sessionId ||
            (existing.userId !== auth.userId && existing.status !== "INACTIVE"))
        )
          throw familyError(409, "Installation unavailable.");
        const token =
          dto.fcmToken && dto.permissionStatus === "GRANTED"
            ? this.credentials.protect(dto.fcmToken)
            : dto.fcmToken === null ||
                dto.permissionStatus !== "GRANTED" ||
                existing?.sessionId !== auth.sessionId
              ? clear
              : {};
        const data = {
          ...token,
          userId: auth.userId,
          sessionId: auth.sessionId,
          status: "ACTIVE" as const,
          permissionStatus: dto.permissionStatus,
          lastSeenAt: now,
        };
        return existing
          ? tx.deviceInstallation.update({ where: { id: existing.id }, data, select: deviceSelect })
          : tx.deviceInstallation.create({
              data: { ...data, platform: "ANDROID", installationKey: dto.installationKey },
              select: deviceSelect,
            });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
        throw familyError(409, "Installation or notification token unavailable.");
      throw error;
    }
  }

  async list(auth: AuthenticatedSessionContext, query: FamilyPageQuery) {
    if (auth.platform !== "ANDROID") throw familyError(403, "Android session required.");
    const where = { userId: auth.userId };
    const args = pageArgs(query);
    await verifyCursor(args, (id) =>
      this.db.deviceInstallation.findFirst({ where: { ...where, id }, select: { id: true } }),
    );
    return page(
      await this.db.deviceInstallation.findMany({ ...args, where, select: deviceSelect }),
      args.take,
      (row) => row,
    );
  }

  deactivate(auth: AuthenticatedSessionContext, id: string) {
    return this.db.$transaction(async (tx) => {
      const lastSeenAt = await this.lock(tx, auth);
      const result = await tx.deviceInstallation.updateManyAndReturn({
        where: { id, userId: auth.userId },
        data: { ...clear, status: "INACTIVE", lastSeenAt },
        select: deviceSelect,
      });
      if (!result.length) throw familyError(404, "Installation not found.");
      return result[0];
    });
  }

  async preferences(userId: string) {
    return (
      (await this.db.notificationPreference.findUnique({
        where: { userId },
        select: preferencesSelect,
      })) ?? { soundEnabled: true, vibrationEnabled: true }
    );
  }

  updatePreferences(userId: string, dto: PreferencesDto) {
    return this.db.notificationPreference.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: dto,
      select: preferencesSelect,
    });
  }
}
