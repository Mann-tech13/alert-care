import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiHeader, ApiTags } from "@nestjs/swagger";
import { AuthContext } from "../auth/auth-context.decorator";
import { FamilyPageQuery } from "../families/family.dto";
import {
  DateQuery,
  DoseQuery,
  DoseResponseDto,
  MedicationCreateDto,
  MedicationQuery,
  MedicationUpdateDto,
  ScheduleDto,
  ScheduleUpdateDto,
  VersionDto,
} from "./medication.dto";
import { MedicationsService } from "./medications.service";
import { DosesService } from "./doses.service";

@ApiTags("Medication and doses")
@Controller()
export class MedicationsController {
  constructor(
    private readonly medications: MedicationsService,
    private readonly doses: DosesService,
  ) {}

  @Post("parents/:id/medications")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  create(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: MedicationCreateDto,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.medications.create(actor.userId, id, body, key);
  }

  @Get("parents/:id/medications")
  list(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: MedicationQuery,
  ) {
    return this.medications.list(actor.userId, id, query);
  }

  @Get("medications/:id")
  get(@AuthContext() actor: { userId: string }, @Param("id", ParseUUIDPipe) id: string) {
    return this.medications.get(actor.userId, id);
  }

  @Patch("medications/:id")
  update(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: MedicationUpdateDto,
  ) {
    return this.medications.update(actor.userId, id, body);
  }

  @Post("medications/:id/pause")
  @HttpCode(200)
  pause(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ) {
    return this.medications.update(actor.userId, id, body, "PAUSED");
  }

  @Post("medications/:id/resume")
  @HttpCode(200)
  resume(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ) {
    return this.medications.update(actor.userId, id, body, "ACTIVE");
  }

  @Post("medications/:id/archive")
  @HttpCode(200)
  archive(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ) {
    return this.medications.update(actor.userId, id, body, "ARCHIVED");
  }

  @Post("medications/:id/schedules")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  createSchedule(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: ScheduleDto,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.medications.createSchedule(actor.userId, id, body, key);
  }

  @Get("workspaces/:id/schedules")
  workspaceSchedules(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FamilyPageQuery,
  ) {
    return this.medications.workspaceSchedules(actor.userId, id, query);
  }

  @Get("schedules/:id")
  getSchedule(@AuthContext() actor: { userId: string }, @Param("id", ParseUUIDPipe) id: string) {
    return this.medications.getSchedule(actor.userId, id);
  }

  @Patch("schedules/:id")
  updateSchedule(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: ScheduleUpdateDto,
  ) {
    return this.medications.updateSchedule(actor.userId, id, body);
  }

  @Post("schedules/:id/pause")
  @HttpCode(200)
  pauseSchedule(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ) {
    return this.medications.updateSchedule(actor.userId, id, body, "PAUSED");
  }

  @Post("schedules/:id/resume")
  @HttpCode(200)
  resumeSchedule(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ) {
    return this.medications.updateSchedule(actor.userId, id, body, "ACTIVE");
  }

  @Post("schedules/:id/archive")
  @HttpCode(200)
  archiveSchedule(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ) {
    return this.medications.updateSchedule(actor.userId, id, body, "ARCHIVED");
  }

  @Get("parents/:id/doses")
  listDoses(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: DoseQuery,
  ) {
    return this.doses.list(actor.userId, id, query);
  }

  @Get("doses/:id")
  getDose(@AuthContext() actor: { userId: string }, @Param("id", ParseUUIDPipe) id: string) {
    return this.doses.get(actor.userId, id);
  }

  @Post("doses/:id/responses")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @HttpCode(200)
  respond(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: DoseResponseDto,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.doses.respond(actor.userId, id, body, key);
  }

  @Get("parents/:id/dashboard")
  parentDashboard(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: DateQuery,
  ) {
    return this.doses.dashboard(actor.userId, id, query.date);
  }

  @Get("workspaces/:id/dashboard")
  workspaceDashboard(
    @AuthContext() actor: { userId: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: DateQuery,
  ) {
    return this.doses.workspaceDashboard(actor.userId, id, query.date);
  }
}
