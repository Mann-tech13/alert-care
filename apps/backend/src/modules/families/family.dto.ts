import { Transform } from "class-transformer";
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
  @Transform(({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 100)
  @Matches(/^[^\p{Cc}]+$/u)
  name!: string;
}

export class RolesDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(["ADMIN", "PARENT", "CAREGIVER"], { each: true })
  roles!: WorkspaceRole[];
}

export class InvitationDto extends RolesDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class InvitationTokenDto {
  @IsString()
  @Length(48, 48)
  @Matches(/^cci1_[A-Za-z0-9_-]{43}$/)
  token!: string;
}

export class ScopesDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(["VIEW", "MANAGE", "FOLLOWUP"], { each: true })
  scopes!: AccessScope[];
}

export class GrantDto extends ScopesDto {
  @IsUUID()
  memberId!: string;
}

export class FamilyPageQuery {
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/^(?:[1-9]|[1-9][0-9]|100)(?![\s\S])/)
  limit?: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{48}$/)
  cursor?: string;
}
