import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../database/database.module";
import { EmailModule } from "../email/email.module";
import {
  AccessRequestsController,
  FamiliesController,
  InvitationsController,
  ParentAccessController,
} from "./families.controller";
import { FamiliesService } from "./families.service";
import { InvitationsService } from "./invitations.service";
import { ParentAccessService } from "./parent-access.service";

@Module({
  imports: [DatabaseModule, EmailModule],
  controllers: [
    FamiliesController,
    InvitationsController,
    ParentAccessController,
    AccessRequestsController,
  ],
  providers: [FamiliesService, InvitationsService, ParentAccessService],
  exports: [ParentAccessService],
})
export class FamiliesModule {}
