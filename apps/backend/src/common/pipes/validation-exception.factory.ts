import { HttpStatus } from "@nestjs/common";
import type { ValidationError } from "class-validator";
import { ApplicationError } from "../errors/application-error";
import { API_ERROR_CODES } from "../errors/error-codes";
import type { ApiErrorDetail } from "../types/api-response.types";

const MAX_DETAILS = 20;
const MAX_DEPTH = 5;

export function createValidationException(errors: ValidationError[]): ApplicationError {
  const details = collectDetails(errors).sort(
    (left, right) =>
      (left.field ?? "").localeCompare(right.field ?? "") ||
      (left.code ?? "").localeCompare(right.code ?? ""),
  );

  return new ApplicationError({
    code: API_ERROR_CODES.INVALID_INPUT,
    status: HttpStatus.BAD_REQUEST,
    publicMessage: "Invalid input",
    details: details.slice(0, MAX_DETAILS),
  });
}

function collectDetails(errors: ValidationError[], parentPath = "", depth = 0): ApiErrorDetail[] {
  if (depth > MAX_DEPTH) {
    return [];
  }

  const details: ApiErrorDetail[] = [];
  for (const error of errors) {
    const segment = safePathSegment(error.property);
    const field = (
      parentPath
        ? segment.startsWith("[")
          ? `${parentPath}${segment}`
          : `${parentPath}.${segment}`
        : segment
    ).slice(0, 160);

    for (const constraint of Object.keys(error.constraints ?? {}).sort()) {
      const unknownField = constraint === "whitelistValidation";
      const required = constraint === "isDefined";
      details.push({
        field,
        code: unknownField ? "UNKNOWN_FIELD" : required ? "REQUIRED" : "INVALID_VALUE",
        message: unknownField ? "Unknown field" : required ? "Required" : "Invalid value",
      });
    }

    if (error.children?.length) {
      details.push(...collectDetails(error.children, field, depth + 1));
    }
  }

  return details;
}

function safePathSegment(property: string): string {
  if (/^(0|[1-9]\d{0,2})$/.test(property)) {
    return `[${property}]`;
  }
  if (/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(property)) {
    return property;
  }
  return "field";
}
