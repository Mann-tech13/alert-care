import {
  CallHandler,
  ExecutionContext,
  Injectable,
  StreamableFile,
  type NestInterceptor,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { Readable } from "node:stream";
import { Reflector } from "@nestjs/core";
import { map, type Observable } from "rxjs";
import { SKIP_RESPONSE_ENVELOPE } from "../decorators/skip-response-envelope.decorator";
import { getRequestId } from "../middleware/request-id.middleware";
import {
  ApiResponseEnvelope,
  PaginatedResult,
  type ApiPaginatedResponse,
  type ApiSuccessResponse,
} from "../types/api-response.types";

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const skipEnvelope = this.reflector.getAllAndOverride<boolean>(SKIP_RESPONSE_ENVELOPE, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (skipEnvelope) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const requestId = getRequestId(response);

    return next.handle().pipe(
      map((result: unknown) => {
        if (shouldBypassEnvelope(request, response, result)) {
          return result;
        }

        if (result instanceof PaginatedResult) {
          const paginatedResponse: ApiPaginatedResponse<unknown> = {
            data: result.data,
            page: result.page,
            meta: { requestId },
          };
          return paginatedResponse;
        }

        if (result instanceof ApiResponseEnvelope) {
          const successResponse: ApiSuccessResponse<unknown> = {
            data: result.data === undefined ? null : result.data,
            meta: { requestId },
          };
          return successResponse;
        }

        const successResponse: ApiSuccessResponse<unknown> = {
          data: result === undefined ? null : result,
          meta: { requestId },
        };
        return successResponse;
      }),
    );
  }
}

function shouldBypassEnvelope(request: Request, response: Response, result: unknown): boolean {
  if (
    request.method.toUpperCase() === "HEAD" ||
    response.statusCode === 204 ||
    response.statusCode === 205 ||
    (response.statusCode >= 300 && response.statusCode < 400) ||
    response.headersSent ||
    response.getHeader("Location") !== undefined ||
    Buffer.isBuffer(result) ||
    result instanceof Readable ||
    result instanceof StreamableFile
  ) {
    return true;
  }

  const contentType = response.getHeader("Content-Type");
  return typeof contentType === "string" && !isJsonContentType(contentType);
}

function isJsonContentType(contentType: string): boolean {
  const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
  return mediaType === "application/json" || mediaType.endsWith("+json");
}
