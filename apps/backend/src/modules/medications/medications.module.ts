import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../database/database.module";
import { FamiliesModule } from "../families/families.module";
import { MedicationsController } from "./medications.controller";
import { MedicationsService } from "./medications.service";
import { DosesService } from "./doses.service";

@Module({
  imports: [DatabaseModule, FamiliesModule],
  controllers: [MedicationsController],
  providers: [MedicationsService, DosesService],
  exports: [DosesService],
})
export class MedicationsModule {}
