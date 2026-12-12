import { Global, Module } from "@nestjs/common";
import { RequestContextStore } from "./context/request-context";
import { StructuredLogger } from "./logging/structured-logger";
import { RequestIdMiddleware } from "./middleware/request-id.middleware";

@Global()
@Module({
  providers: [RequestContextStore, StructuredLogger, RequestIdMiddleware],
  exports: [RequestContextStore, StructuredLogger, RequestIdMiddleware],
})
export class CommonModule {}
