import { Transform } from "class-transformer";
import { IsString, Length, Matches, ValidateIf } from "class-validator";

export class RefreshDto {
  @IsString()
  @Length(48, 48)
  @Matches(/^ccr1_[A-Za-z0-9_-]+$/)
  refreshToken!: string;
}

export class SessionListQuery {
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/^(?:[1-9]|[1-9][0-9]|100)(?![\s\S])/)
  limit?: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{48}$/)
  cursor?: string;
}

export class ProfileUpdateDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value))
  @ValidateIf((_, value: unknown) => value !== null)
  @IsString()
  @Length(1, 80)
  @Matches(/^[^\p{Cc}]+$/u)
  displayName!: string | null;
}
