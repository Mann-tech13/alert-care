import { Transform } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsIn,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from "class-validator";
import type { AccessScope, WorkspaceRole } from "../../generated/prisma/client";

export class WorkspaceDto {
  @ApiProperty({ minLength: 1, maxLength: 100 })
  @Transform(({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 100)
  @Matches(/^[^\p{Cc}]+$/u)
  name!: string;
}

export class RolesDto {
  @ApiProperty({ enum: ["ADMIN", "PARENT", "CAREGIVER"], isArray: true })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(["ADMIN", "PARENT", "CAREGIVER"], { each: true })
  roles!: WorkspaceRole[];
}

export class InvitationDto extends RolesDto {
  @ApiProperty({ format: "email" })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class InvitationTokenDto {
  @ApiProperty({ minLength: 48, maxLength: 48, writeOnly: true })
  @IsString()
  @Length(48, 48)
  @Matches(/^cci1_[A-Za-z0-9_-]{43}$/)
  token!: string;
}

export class ScopesDto {
  @ApiProperty({ enum: ["VIEW", "MANAGE", "FOLLOWUP"], isArray: true })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(["VIEW", "MANAGE", "FOLLOWUP"], { each: true })
  scopes!: AccessScope[];
}

export class GrantDto extends ScopesDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  memberId!: string;
}

export class FamilyPageQuery {
  @ApiPropertyOptional({ type: String, default: "20", pattern: "^(?:[1-9]|[1-9][0-9]|100)$" })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/^(?:[1-9]|[1-9][0-9]|100)(?![\s\S])/)
  limit?: string;

  @ApiPropertyOptional({ minLength: 48, maxLength: 48 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{48}$/)
  cursor?: string;
}
