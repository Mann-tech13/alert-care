import {
  ArgumentsHost,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { ApplicationError } from "../errors/application-error";
import { API_ERROR_CODES } from "../errors/error-codes";
import { StructuredLogger } from "../logging/structured-logger";
import { REQUEST_ID_LOCAL } from "../middleware/request-id.middleware";
import { GlobalExceptionFilter } from "./global-exception.filter";

const REQUEST_ID = "c06c0e0a-30f8-41b8-8ee8-d38c2ffb5a10";

describe(GlobalExceptionFilter.name, () => {
  let filter: GlobalExceptionFilter;
  const logger = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  beforeEach(() => {
    filter = new GlobalExceptionFilter(logger as unknown as StructuredLogger);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("maps an application error and preserves its safe structured details", () => {
    const { host, response } = createHost();
    const exception = new ApplicationError({
      code: API_ERROR_CODES.INVALID_INPUT,
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      publicMessage: "The request is invalid",
      details: [{ field: "name", code: "REQUIRED", message: "This field is required" }],
    });

    filter.catch(exception, host);

    expect(response.status).toHaveBeenCalledWith(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: API_ERROR_CODES.INVALID_INPUT,
        message: "The request is invalid",
        details: [{ field: "name", code: "REQUIRED", message: "This field is required" }],
      },
      meta: { requestId: REQUEST_ID },
    });
  });

  it.each([
    [new BadRequestException("private details"), 400, "INVALID_INPUT", "Invalid input"],
    [
      new UnauthorizedException("private details"),
      401,
      "UNAUTHENTICATED",
      "Authentication required",
    ],
    [new ForbiddenException("private details"), 403, "FORBIDDEN_ROLE", "Forbidden"],
    [new NotFoundException("private details"), 404, "NOT_FOUND", "Resource not found"],
    [new ConflictException("private details"), 409, "CONFLICT", "Conflict"],
    [new UnprocessableEntityException("private details"), 422, "INVALID_INPUT", "Invalid input"],
    [
      new HttpException("private details", HttpStatus.TOO_MANY_REQUESTS),
      429,
      "RATE_LIMITED",
      "Too many requests",
    ],
    [
      new ServiceUnavailableException("private details"),
      503,
      "TEMPORARILY_UNAVAILABLE",
      "Service temporarily unavailable",
    ],
  ])("maps HTTP status %i to its safe API error", (exception, status, code, message) => {
    const { host, response } = createHost();

    filter.catch(exception, host);

    expect(response.status).toHaveBeenCalledWith(status);
    expect(response.json).toHaveBeenCalledWith({
      error: { code, message, details: [] },
      meta: { requestId: REQUEST_ID },
    });
    expect(JSON.stringify(response.json.mock.calls[0][0])).not.toContain("private details");
  });

  it("sanitizes unexpected exceptions and logs only request ID and exception type", () => {
    const { host, response } = createHost();

    filter.catch(new Error("SQL, password, and medication details"), host);

    expect(response.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: API_ERROR_CODES.INTERNAL_SERVER_ERROR,
        message: "Internal server error",
        details: [],
      },
      meta: { requestId: REQUEST_ID },
    });
    expect(JSON.stringify(response.json.mock.calls[0][0])).not.toContain("password");
    expect(logger.error).toHaveBeenCalledWith({
      event: "http.exception.unhandled",
      requestId: REQUEST_ID,
      exceptionType: "Error",
    });
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(
      "SQL, password, and medication details",
    );
  });

  it("uses a safe generic contract for unmapped HTTP exceptions", () => {
    const { host, response } = createHost();

    filter.catch(new HttpException("private details", 418), host);

    expect(response.status).toHaveBeenCalledWith(418);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: API_ERROR_CODES.HTTP_ERROR,
        message: "Request failed",
        details: [],
      },
      meta: { requestId: REQUEST_ID },
    });
  });

  it("preserves the status and omits the body for HEAD errors", () => {
    const { host, response } = createHost("HEAD");

    filter.catch(new NotFoundException(), host);

    expect(response.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(response.end).toHaveBeenCalledTimes(1);
    expect(response.json).not.toHaveBeenCalled();
  });
});

function createHost(method = "GET"): {
  host: ArgumentsHost;
  response: {
    locals: Record<string, string>;
    headersSent: boolean;
    setHeader: jest.Mock;
    status: jest.Mock;
    json: jest.Mock;
    end: jest.Mock;
  };
} {
  const response = {
    locals: { [REQUEST_ID_LOCAL]: REQUEST_ID },
    headersSent: false,
    setHeader: jest.fn(),
    status: jest.fn(),
    json: jest.fn(),
    end: jest.fn(),
  };
  response.status.mockReturnValue(response);

  const host = {
    switchToHttp: () => ({
      getResponse: () => response as unknown as Response,
      getRequest: () => ({ method }) as Request,
    }),
  } as unknown as ArgumentsHost;

  return { host, response };
}
