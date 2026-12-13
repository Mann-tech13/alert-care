import { Type } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Matches,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import type {
  DoseResponseAction,
  MedicationStatus,
  RecurrenceType,
  ReminderMode,
} from "../../generated/prisma/client";
import { FamilyPageQuery } from "../families/family.dto";

const provided = (_object: unknown, value: unknown) => value !== undefined;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export class RecurrenceDto {
  @ApiProperty({ enum: ["DAILY", "WEEKLY"] })
  @IsIn(["DAILY", "WEEKLY"])
  type!: RecurrenceType;
  @ApiPropertyOptional({ type: [Number], example: [1, 3, 5] })
  @ValidateIf(provided)
  @IsArray()
  @ArrayUnique()
  @IsIn([1, 2, 3, 4, 5, 6, 7], { each: true })
  daysOfWeek?: number[];
}
export class ScheduleDto {
  @ApiProperty({ type: [String], example: ["09:00", "21:00"] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(24)
  @ArrayUnique()
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/, { each: true })
  localTimes!: string[];
  @ApiPropertyOptional({ default: "Asia/Kolkata" })
  @ValidateIf(provided)
  @IsString()
  @Length(1, 100)
  timezone?: string;
  @ApiProperty({ type: RecurrenceDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => RecurrenceDto)
  recurrence!: RecurrenceDto;
  @ApiProperty({ format: "date" })
  @Matches(datePattern)
  @IsISO8601({ strict: true })
  startDate!: string;
  @ApiPropertyOptional({ format: "date" })
  @ValidateIf(provided)
  @Matches(datePattern)
  @IsISO8601({ strict: true })
  endDate?: string;
  @ApiProperty({ enum: ["GENTLE", "CONFIRMATION_REQUESTED", "FAMILY_FOLLOWUP"] })
  @IsIn(["GENTLE", "CONFIRMATION_REQUESTED", "FAMILY_FOLLOWUP"])
  mode!: ReminderMode;
  @ApiPropertyOptional({ enum: [15, 30, 60, 120] })
  @ValidateIf(provided)
  @IsIn([15, 30, 60, 120])
  graceMinutes?: number;
  @ApiPropertyOptional({ default: false })
  @ValidateIf(provided)
  @IsBoolean()
  repeatEnabled?: boolean;
  @ApiPropertyOptional({ minimum: 1 })
  @ValidateIf(provided)
  @IsInt()
  @Min(1)
  repeatMinutes?: number;
  @ApiPropertyOptional({ type: [String], format: "uuid" })
  @ValidateIf(provided)
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID("4", { each: true })
  followupMemberIds?: string[];
}
export class VersionDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}
export class ScheduleUpdateDto extends ScheduleDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}
export class MedicationCreateDto {
  @ApiProperty()
  @IsString()
  @Length(1, 150)
  @Matches(/\S/)
  name!: string;
  @ApiProperty()
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  doseInstructions!: string;
  @ApiPropertyOptional()
  @ValidateIf(provided)
  @IsString()
  @Length(0, 1000)
  notes?: string;
  @ApiProperty({ type: [ScheduleDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ScheduleDto)
  schedules!: ScheduleDto[];
}
export class MedicationUpdateDto extends VersionDto {
  @ApiPropertyOptional()
  @ValidateIf(provided)
  @IsString()
  @Length(1, 150)
  @Matches(/\S/)
  name?: string;
  @ApiPropertyOptional()
  @ValidateIf(provided)
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  doseInstructions?: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  @ValidateIf((_object: unknown, value: unknown) => value != null)
  @IsString()
  @Length(0, 1000)
  notes?: string | null;
}
export class MedicationQuery extends FamilyPageQuery {
  @ApiPropertyOptional({ enum: ["ACTIVE", "PAUSED", "ARCHIVED"] })
  @ValidateIf(provided)
  @IsIn(["ACTIVE", "PAUSED", "ARCHIVED"])
  status?: MedicationStatus;
}
export class DoseResponseDto extends VersionDto {
  @ApiProperty({ enum: ["TAKEN", "SKIPPED"] })
  @IsIn(["TAKEN", "SKIPPED"])
  action!: DoseResponseAction;
  @ApiPropertyOptional({ format: "date-time" })
  @ValidateIf(provided)
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/(?:Z|[+-]\d\d:\d\d)$/)
  clientOccurredAt?: string;
}
export class DateQuery {
  @ApiPropertyOptional({ format: "date" })
  @ValidateIf(provided)
  @Matches(datePattern)
  @IsISO8601({ strict: true })
  date?: string;
}
export class DoseQuery extends FamilyPageQuery {
  @ApiPropertyOptional({ format: "date" })
  @ValidateIf(provided)
  @Matches(datePattern)
  @IsISO8601({ strict: true })
  from?: string;
  @ApiPropertyOptional({ format: "date" })
  @ValidateIf(provided)
  @Matches(datePattern)
  @IsISO8601({ strict: true })
  to?: string;
  @ApiPropertyOptional({
    enum: ["SCHEDULED", "DUE", "UNCONFIRMED", "TAKEN_REPORTED", "SKIPPED_REPORTED", "CANCELLED"],
  })
  @ValidateIf(provided)
  @IsIn(["SCHEDULED", "DUE", "UNCONFIRMED", "TAKEN_REPORTED", "SKIPPED_REPORTED", "CANCELLED"])
  status?:
    "SCHEDULED" | "DUE" | "UNCONFIRMED" | "TAKEN_REPORTED" | "SKIPPED_REPORTED" | "CANCELLED";
}
