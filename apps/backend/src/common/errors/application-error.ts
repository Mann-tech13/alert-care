import { HttpException } from "@nestjs/common";
import type { ApiErrorDetail } from "../types/api-response.types";
import type { ApiErrorCode } from "./error-codes";

export interface ApplicationErrorOptions {
  code: ApiErrorCode;
  status: number;
  publicMessage: string;
  details?: readonly ApiErrorDetail[];
}

export class ApplicationError extends HttpException {
  readonly code: ApiErrorCode;
  readonly publicMessage: string;
  readonly details: readonly ApiErrorDetail[];

  constructor(options: ApplicationErrorOptions) {
    super(options.publicMessage, options.status);
    this.name = ApplicationError.name;
    this.code = options.code;
    this.publicMessage = options.publicMessage;
    this.details = options.details ?? [];
  }
}
