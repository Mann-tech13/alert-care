import { Controller, Get, Param, ParseUUIDPipe, Patch, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../../database/prisma.service";
import type { Prisma } from "../../generated/prisma/client";
import { FamilyPageQuery } from "../families/family.dto";
import {
  familyError,
  lockWorkspace,
  membership,
  page,
  pageArgs,
  verifyCursor,
} from "../families/family-policy";
import { DosesService } from "../medications/doses.service";
import { AuthContext } from "../auth/auth-context.decorator";
import { careNow } from "../medications/schedule-engine";

const alertSelect = {
  id: true,
  workspaceId: true,
  subjectId: true,
  kind: true,
  dueAt: true,
  expiresAt: true,
  status: true,
  readAt: true,
  attempts: {
    select: { id: true, attemptNo: true, status: true, startedAt: true, finishedAt: true },
    orderBy: [{ startedAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.AlertIntentSelect;

function visibleFeed(actor: string, now: Date): Prisma.AlertIntentWhereInput {
  return {
    recipientUserId: actor,
    dueAt: { lte: now },
    workspace: { status: "ACTIVE" },
    recipientMember: { status: "ACTIVE" },
    occurrence: {
      parent: {
        status: "ACTIVE",
        member: { status: "ACTIVE", roles: { some: { role: "PARENT" } } },
        user: { status: "ACTIVE" },
      },
    },
    OR: [
      { kind: { in: ["INITIAL", "REPEAT"] }, occurrence: { parent: { userId: actor } } },
      {
        kind: "FAMILY_FOLLOWUP",
        recipientMember: { roles: { some: { role: { in: ["ADMIN", "CAREGIVER"] } } } },
        occurrence: {
          parent: {
            accessGrants: {
              some: {
                status: "ACTIVE",
                scopes: { hasEvery: ["VIEW", "FOLLOWUP"] },
                grantee: { status: "ACTIVE", userId: actor },
              },
            },
          },
        },
      },
    ],
  };
}

@ApiTags("Alerts")
@Controller()
export class AlertsController {
  constructor(
    private readonly db: PrismaService,
    private readonly doses: DosesService,
  ) {}

  private async alerts(
    tx: Prisma.TransactionClient,
    where: Prisma.AlertIntentWhereInput,
    query: FamilyPageQuery,
  ) {
    const args = pageArgs(query);
    await verifyCursor(args, (id) =>
      tx.alertIntent.findFirst({ where: { AND: [where, { id }] }, select: { id: true } }),
    );
    return page(
      await tx.alertIntent.findMany({
        ...args,
        where,
        orderBy: [{ dueAt: "desc" }, { id: "desc" }],
        select: alertSelect,
      }),
      args.take,
      (row) => row,
    );
  }

  @Get("parents/:id/alerts")
  parentAlerts(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FamilyPageQuery,
  ) {
    return this.doses.withParent(actor.userId, id, (tx, parent, now) =>
      this.alerts(
        tx,
        {
          occurrence: { parentId: id },
          dueAt: { lte: now },
          ...(parent.userId === actor.userId
            ? {}
            : { OR: [{ recipientUserId: parent.userId }, visibleFeed(actor.userId, now)] }),
        },
        query,
      ),
    );
  }

  @Get("me/notifications")
  async feed(@AuthContext() actor: { userId: string }, @Query() query: FamilyPageQuery) {
    return this.alerts(this.db, visibleFeed(actor.userId, await careNow(this.db)), query);
  }

  @Patch("me/notifications/:id/read")
  markRead(@AuthContext() actor: { userId: string }, @Param("id", ParseUUIDPipe) id: string) {
    return this.db.$transaction(async (tx) => {
      const ref = await tx.alertIntent.findFirst({
        where: { id, recipientUserId: actor.userId },
        select: { workspaceId: true },
      });
      if (!ref) throw familyError(404, "Alert not found.");
      await membership(tx, ref.workspaceId, actor.userId);
      await lockWorkspace(tx, ref.workspaceId);
      const now = await careNow(tx);
      const alert = await tx.alertIntent.findFirst({
        where: { AND: [{ id }, visibleFeed(actor.userId, now)] },
        select: { id: true, readAt: true },
      });
      if (!alert) throw familyError(404, "Alert not found.");
      if (alert.readAt) return alert;
      return tx.alertIntent.update({
        where: { id },
        data: { readAt: now },
        select: { id: true, readAt: true },
      });
    });
  }
}
