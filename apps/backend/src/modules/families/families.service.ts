import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import type { WorkspaceRole } from "../../generated/prisma/client";
import { updateMembership } from "./family-lifecycle";
import {
  familyError,
  hasRole,
  lockWorkspace,
  membership,
  memberRoles,
  page,
  pageArgs,
  verifyCursor,
} from "./family-policy";
import type { FamilyPageQuery } from "./family.dto";

const workspaceSelect = { id: true, name: true, createdAt: true, updatedAt: true } as const;
const rosterInclude = { ...memberRoles, user: { select: { displayName: true } } } as const;
const describeMember = (row: {
  id: string;
  userId: string;
  roles: { role: WorkspaceRole }[];
  user: { displayName: string | null };
  status: string;
}) => ({
  id: row.id,
  userId: row.userId,
  displayName: row.user.displayName,
  roles: row.roles.map(({ role }) => role),
  status: row.status,
});

@Injectable()
export class FamiliesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(actor: string, name: string) {
    return this.prisma.$transaction(async (tx) => {
      const workspace = await tx.familyWorkspace.create({
        data: { createdBy: actor, name },
        select: workspaceSelect,
      });
      const member = await tx.workspaceMember.create({
        data: { workspaceId: workspace.id, userId: actor },
      });
      await tx.workspaceMemberRole.create({
        data: { workspaceId: workspace.id, memberId: member.id, role: "ADMIN" },
      });
      return { ...workspace, memberId: member.id, roles: ["ADMIN"] };
    });
  }

  async list(actor: string, query: FamilyPageQuery) {
    const args = pageArgs(query);
    const where = { userId: actor, status: "ACTIVE", workspace: { status: "ACTIVE" } } as const;
    await verifyCursor(args, (id) =>
      this.prisma.workspaceMember.findFirst({ where: { ...where, id }, select: { id: true } }),
    );
    const rows = await this.prisma.workspaceMember.findMany({
      ...args,
      where,
      include: { ...memberRoles, workspace: { select: workspaceSelect } },
    });
    return page(rows, args.take, (row) => ({
      ...row.workspace,
      memberId: row.id,
      roles: row.roles.map(({ role }) => role),
    }));
  }

  async get(actor: string, workspaceId: string) {
    const member = await membership(this.prisma, workspaceId, actor);
    const workspace = await this.prisma.familyWorkspace.findUniqueOrThrow({
      where: { id: workspaceId },
      select: workspaceSelect,
    });
    return { ...workspace, memberId: member.id, roles: member.roles.map(({ role }) => role) };
  }

  rename(actor: string, workspaceId: string, name: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      await membership(tx, workspaceId, actor, true);
      return tx.familyWorkspace.update({
        where: { id: workspaceId },
        data: { name },
        select: workspaceSelect,
      });
    });
  }

  async listMembers(actor: string, workspaceId: string, query: FamilyPageQuery) {
    await membership(this.prisma, workspaceId, actor);
    const args = pageArgs(query);
    const where = { workspaceId, status: "ACTIVE" } as const;
    await verifyCursor(args, (id) =>
      this.prisma.workspaceMember.findFirst({ where: { ...where, id }, select: { id: true } }),
    );
    const rows = await this.prisma.workspaceMember.findMany({
      ...args,
      where,
      include: rosterInclude,
    });
    return page(rows, args.take, describeMember);
  }

  async getMember(actor: string, workspaceId: string, memberId: string) {
    await membership(this.prisma, workspaceId, actor);
    const target = await this.prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId, status: "ACTIVE" },
      include: rosterInclude,
    });
    if (!target) throw familyError(404, "Member not found.");
    return describeMember(target);
  }

  changeMember(
    actor: string,
    workspaceId: string,
    memberId: string,
    roles: WorkspaceRole[] | null,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockWorkspace(tx, workspaceId);
      const editor = await membership(tx, workspaceId, actor);
      if (!hasRole(editor, "ADMIN") && (roles || editor.id !== memberId)) {
        throw familyError(403, "Administrator role required.");
      }
      const target = await tx.workspaceMember.findFirst({
        where: { id: memberId, workspaceId, status: "ACTIVE" },
        include: memberRoles,
      });
      if (!target) throw familyError(404, "Member not found.");
      const updated = await updateMembership(tx, actor, target, roles ?? []);
      return {
        id: updated.id,
        status: updated.status,
        roles: updated.roles.map(({ role }) => role),
      };
    });
  }
}
