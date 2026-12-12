import { ConsoleLogger, Injectable } from "@nestjs/common";

type LogFields = Readonly<Record<string, string | number | boolean>>;

@Injectable()
export class StructuredLogger {
  private readonly logger = new ConsoleLogger({ json: true });

  info(fields: LogFields): void {
    this.logger.log(fields);
  }

  warn(fields: LogFields): void {
    this.logger.warn(fields);
  }

  error(fields: LogFields): void {
    this.logger.error(fields);
  }
}
