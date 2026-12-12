import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Injectable,
  type ExceptionFilter,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { API_ERROR_CODES } from "../errors/error-codes";
import { ApplicationError } from "../errors/application-error";
import { StructuredLogger } from "../logging/structured-logger";
import { getRequestId } from "../middleware/request-id.middleware";
import type { ApiErrorResponse } from "../types/api-response.types";

interface MappedException {
  status: number;
  code: string;
  message: string;
  details: ApiErrorResponse["error"]["details"];
}

const HTTP_ERROR_CONTRACTS: Record<number, { code: string; message: string }> = {
  [HttpStatus.BAD_REQUEST]: {
    code: API_ERROR_CODES.INVALID_INPUT,
    message: "Invalid input",
  },
  [HttpStatus.UNAUTHORIZED]: {
    code: API_ERROR_CODES.UNAUTHENTICATED,
    message: "Authentication required",
  },
  [HttpStatus.FORBIDDEN]: {
    code: API_ERROR_CODES.FORBIDDEN_ROLE,
    message: "Forbidden",
  },
  [HttpStatus.NOT_FOUND]: {
    code: API_ERROR_CODES.NOT_FOUND,
    message: "Resource not found",
  },
  [HttpStatus.CONFLICT]: {
    code: API_ERROR_CODES.CONFLICT,
    message: "Conflict",
  },
  [HttpStatus.UNPROCESSABLE_ENTITY]: {
    code: API_ERROR_CODES.INVALID_INPUT,
    message: "Invalid input",
  },
  [HttpStatus.TOO_MANY_REQUESTS]: {
    code: API_ERROR_CODES.RATE_LIMITED,
    message: "Too many requests",
  },
  [HttpStatus.SERVICE_UNAVAILABLE]: {
    code: API_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
    message: "Service temporarily unavailable",
  },
  [HttpStatus.INTERNAL_SERVER_ERROR]: {
    code: API_ERROR_CODES.INTERNAL_SERVER_ERROR,
    message: "Internal server error",
  },
};

@Injectable()
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: StructuredLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();

    if (response.headersSent) {
      this.logger.warn({ event: "http.exception.after_headers_sent" });
      return;
    }

    const requestId = getRequestId(response);
    const mapped = mapException(exception);

    if (!(exception instanceof HttpException)) {
      const exceptionType = safeExceptionType(exception);
      this.logger.error({
        event: "http.exception.unhandled",
        requestId,
        exceptionType,
      });
    }

    response.setHeader("X-Request-Id", requestId);
    response.status(mapped.status);

    if (request.method.toUpperCase() === "HEAD") {
      response.end();
      return;
    }

    const body: ApiErrorResponse = {
      error: {
        code: mapped.code,
        message: mapped.message,
        details: mapped.details,
      },
      meta: { requestId },
    };
    response.json(body);
  }
}

function safeExceptionType(exception: unknown): string {
  const type = exception instanceof Error ? exception.constructor.name : typeof exception;
  return /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(type) ? type : "UnknownError";
}

function mapException(exception: unknown): MappedException {
  if (exception instanceof ApplicationError) {
    return {
      status: exception.getStatus(),
      code: exception.code,
      message: exception.publicMessage,
      details: exception.details,
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const contract = HTTP_ERROR_CONTRACTS[status];
    if (contract) {
      return {
        status,
        ...contract,
        details: [],
      };
    }

    return {
      status,
      code: API_ERROR_CODES.HTTP_ERROR,
      message: "Request failed",
      details: [],
    };
  }

  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    code: API_ERROR_CODES.INTERNAL_SERVER_ERROR,
    message: "Internal server error",
    details: [],
  };
}
