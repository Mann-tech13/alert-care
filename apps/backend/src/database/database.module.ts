import { Module } from "@nestjs/common";
import { backendConfigProvider } from "../config/backend.config";
import { PrismaService } from "./prisma.service";

@Module({
  providers: [backendConfigProvider, PrismaService],
  exports: [PrismaService],
})
export class DatabaseModule {}
