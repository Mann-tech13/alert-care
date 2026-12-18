import {
  Body,
  Controller,
  createParamDecorator,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import { ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { authRequired } from "../auth/auth-transport";
import type { AuthenticatedRequest } from "../auth/authentication.guard";
import { FamiliesService } from "./families.service";
import {
  FamilyPageQuery,
  GrantDto,
  InvitationDto,
  InvitationTokenDto,
  RolesDto,
  ScopesDto,
  WorkspaceDto,
} from "./family.dto";
import { InvitationsService } from "./invitations.service";
import { ParentAccessService } from "./parent-access.service";

const Actor = createParamDecorator((_data: unknown, execution: ExecutionContext) => {
  const actor = execution.switchToHttp().getRequest<AuthenticatedRequest>().auth;
  if (!actor) throw authRequired();
  return actor.userId;
});

@ApiTags("Families")
@Controller("workspaces")
export class FamiliesController {
  constructor(
    private readonly families: FamiliesService,
    private readonly invitations: InvitationsService,
    private readonly parents: ParentAccessService,
  ) {}

  @Post()
  create(@Actor() actor: string, @Body() body: WorkspaceDto) {
    return this.families.create(actor, body.name);
  }

  @Get()
  list(@Actor() actor: string, @Query() query: FamilyPageQuery) {
    return this.families.list(actor, query);
  }

  @Get(":id")
  get(@Actor() actor: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.families.get(actor, id);
  }

  @Patch(":id")
  rename(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: WorkspaceDto,
  ) {
    return this.families.rename(actor, id, body.name);
  }

  @Get(":id/members")
  members(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FamilyPageQuery,
  ) {
    return this.families.listMembers(actor, id, query);
  }

  @Get(":id/members/:memberId")
  member(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("memberId", ParseUUIDPipe) memberId: string,
  ) {
    return this.families.getMember(actor, id, memberId);
  }

  @Patch(":id/members/:memberId")
  roles(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("memberId", ParseUUIDPipe) memberId: string,
    @Body() body: RolesDto,
  ) {
    return this.families.changeMember(actor, id, memberId, body.roles);
  }

  @Delete(":id/members/:memberId")
  remove(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("memberId", ParseUUIDPipe) memberId: string,
  ) {
    return this.families.changeMember(actor, id, memberId, null);
  }

  @Get(":id/invitations")
  listInvitations(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FamilyPageQuery,
  ) {
    return this.invitations.list(actor, id, query);
  }

  @Post(":id/invitations")
  invite(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: InvitationDto,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.invitations.create(actor, id, body, key);
  }

  @Get(":id/parents")
  roster(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FamilyPageQuery,
  ) {
    return this.parents.roster(actor, id, query);
  }
}

@ApiTags("Family Invitations")
@Controller("invitations")
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post("preview")
  preview(@Actor() actor: string, @Body() body: InvitationTokenDto) {
    return this.invitations.preview(actor, body.token);
  }

  @Post("accept")
  accept(
    @Actor() actor: string,
    @Body() body: InvitationTokenDto,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.invitations.decide(actor, body.token, true, key);
  }

  @Post("decline")
  decline(@Actor() actor: string, @Body() body: InvitationTokenDto) {
    return this.invitations.decide(actor, body.token, false);
  }

  @Get(":id")
  get(@Actor() actor: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.invitations.get(actor, id);
  }

  @Post(":id/resend")
  resend(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.invitations.resend(actor, id, key);
  }

  @Post(":id/cancel")
  cancel(@Actor() actor: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.invitations.cancel(actor, id);
  }
}

@ApiTags("Parent Access")
@Controller("parents")
export class ParentAccessController {
  constructor(private readonly parents: ParentAccessService) {}

  @Get(":id")
  @ApiOkResponse({
    description:
      "Authorized Parent detail with the caller’s current medication-management capability.",
    schema: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            workspaceId: { type: "string", format: "uuid" },
            memberId: { type: "string", format: "uuid" },
            userId: { type: "string", format: "uuid" },
            timezone: { type: "string" },
            displayName: { type: "string", nullable: true },
            canManageMedications: { type: "boolean" },
          },
        },
        meta: { type: "object", properties: { requestId: { type: "string" } } },
      },
    },
  })
  get(@Actor() actor: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.parents.get(actor, id);
  }

  @Get(":id/follow-up-recipients")
  @ApiOkResponse({
    description: "Current eligible recipients for an Admin with MANAGE consent.",
    schema: {
      type: "object",
      properties: {
        data: {
          type: "array",
          items: {
            type: "object",
            properties: {
              memberId: { type: "string", format: "uuid" },
              displayName: { type: "string", nullable: true },
            },
          },
        },
        page: {
          type: "object",
          properties: {
            nextCursor: { type: "string", nullable: true },
            hasMore: { type: "boolean" },
          },
        },
        meta: { type: "object", properties: { requestId: { type: "string" } } },
      },
    },
  })
  followupRecipients(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FamilyPageQuery,
  ) {
    return this.parents.followupRecipients(actor, id, query);
  }

  @Get(":id/access-grants")
  grants(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FamilyPageQuery,
  ) {
    return this.parents.grants(actor, id, query);
  }

  @Post(":id/access-grants")
  grant(@Actor() actor: string, @Param("id", ParseUUIDPipe) id: string, @Body() body: GrantDto) {
    return this.parents.grant(actor, id, body.memberId, body.scopes);
  }

  @Patch(":id/access-grants/:grantId")
  editGrant(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("grantId", ParseUUIDPipe) grantId: string,
    @Body() body: ScopesDto,
  ) {
    return this.parents.updateGrant(actor, id, grantId, body.scopes);
  }

  @Delete(":id/access-grants/:grantId")
  revoke(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("grantId", ParseUUIDPipe) grantId: string,
  ) {
    return this.parents.updateGrant(actor, id, grantId, []);
  }

  @Get(":id/consent")
  consent(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FamilyPageQuery,
  ) {
    return this.parents.consent(actor, id, query);
  }

  @Post(":id/consent/revoke")
  revokeAll(@Actor() actor: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.parents.revokeAll(actor, id);
  }

  @Get(":id/access-requests")
  requests(
    @Actor() actor: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FamilyPageQuery,
  ) {
    return this.parents.requests(actor, id, query);
  }

  @Post(":id/access-requests")
  request(@Actor() actor: string, @Param("id", ParseUUIDPipe) id: string, @Body() body: ScopesDto) {
    return this.parents.request(actor, id, body.scopes);
  }
}

@ApiTags("Parent Access")
@Controller("access-requests")
export class AccessRequestsController {
  constructor(private readonly parents: ParentAccessService) {}

  @Get()
  outgoing(@Actor() actor: string, @Query() query: FamilyPageQuery) {
    return this.parents.outgoing(actor, query);
  }

  @Post(":id/approve")
  approve(@Actor() actor: string, @Param("id", ParseUUIDPipe) id: string, @Body() body: ScopesDto) {
    return this.parents.decide(actor, id, "APPROVED", body.scopes);
  }

  @Post(":id/decline")
  decline(@Actor() actor: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.parents.decide(actor, id, "DECLINED");
  }

  @Post(":id/cancel")
  cancel(@Actor() actor: string, @Param("id", ParseUUIDPipe) id: string) {
    return this.parents.decide(actor, id, "CANCELLED");
  }
}
