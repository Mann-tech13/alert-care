import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DatabaseModule } from "../../database/database.module";
import { MedicationsModule } from "../medications/medications.module";
import { AlertsController } from "./alerts.controller";
import { DevicesController } from "./devices.controller";
import { DevicesService } from "./devices.service";
import { NotificationWorker } from "./notification-worker";
import { PushCredentials } from "./push-credentials";
import { createPushProvider, PUSH_PROVIDER } from "./push-provider";

@Module({
  imports: [DatabaseModule, MedicationsModule],
  controllers: [AlertsController, DevicesController],
  providers: [
    DevicesService,
    NotificationWorker,
    PushCredentials,
    { provide: PUSH_PROVIDER, useFactory: createPushProvider, inject: [ConfigService] },
  ],
  exports: [NotificationWorker],
})
export class NotificationsModule {}
