import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  HttpCode,
} from "@nestjs/common";
import { ApiProperty, ApiPropertyOptional, ApiTags } from "@nestjs/swagger";
import { IsBoolean, IsIn, IsString, Length, Matches, ValidateIf } from "class-validator";
import type { AuthenticatedSessionContext } from "../auth/sessions/authenticated-session-context";
import { FamilyPageQuery } from "../families/family.dto";
import { AuthContext } from "../auth/auth-context.decorator";
import { DevicesService } from "./devices.service";

export class DeviceDto {
  @ApiProperty({ minLength: 16, maxLength: 128 })
  @Matches(/^[A-Za-z0-9_-]{16,128}$/)
  installationKey!: string;
  @ApiProperty({ enum: ["ANDROID"] })
  @IsIn(["ANDROID"])
  platform!: "ANDROID";
  @ApiProperty({ enum: ["GRANTED", "DENIED", "NOT_REQUESTED"] })
  @IsIn(["GRANTED", "DENIED", "NOT_REQUESTED"])
  permissionStatus!: string;
  @ApiPropertyOptional({ type: String, nullable: true, writeOnly: true })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @Length(1, 4096)
  @Matches(/^\S+$/)
  fcmToken?: string | null;
}
export class PreferencesDto {
  @ApiProperty()
  @IsBoolean()
  soundEnabled!: boolean;
  @ApiProperty()
  @IsBoolean()
  vibrationEnabled!: boolean;
}

@ApiTags("Android devices")
@Controller()
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}
  @Post("devices")
  @HttpCode(200)
  register(@AuthContext() auth: AuthenticatedSessionContext, @Body() body: DeviceDto) {
    return this.devices.register(auth, body);
  }
  @Get("devices")
  list(@AuthContext() auth: AuthenticatedSessionContext, @Query() query: FamilyPageQuery) {
    return this.devices.list(auth, query);
  }
  @Delete("devices/:id")
  deactivate(
    @AuthContext() auth: AuthenticatedSessionContext,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.devices.deactivate(auth, id);
  }
  @Get("me/notification-preferences")
  preferences(@AuthContext() auth: AuthenticatedSessionContext) {
    return this.devices.preferences(auth.userId);
  }
  @Patch("me/notification-preferences")
  updatePreferences(
    @AuthContext() auth: AuthenticatedSessionContext,
    @Body() body: PreferencesDto,
  ) {
    return this.devices.updatePreferences(auth.userId, body);
  }
}
