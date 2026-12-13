import { Transform } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsString, Length, Matches, ValidateIf } from "class-validator";

export class RefreshDto {
  @ApiProperty({ minLength: 48, maxLength: 48, writeOnly: true })
  @IsString()
  @Length(48, 48)
  @Matches(/^ccr1_[A-Za-z0-9_-]+$/)
  refreshToken!: string;
}

export class SessionListQuery {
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

export class ProfileUpdateDto {
  @ApiProperty({ type: String, nullable: true, minLength: 1, maxLength: 80 })
  @Transform(({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value))
  @ValidateIf((_, value: unknown) => value !== null)
  @IsString()
  @Length(1, 80)
  @Matches(/^[^\p{Cc}]+$/u)
  displayName!: string | null;
}
