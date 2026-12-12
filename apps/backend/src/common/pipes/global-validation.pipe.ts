import { ValidationPipe } from "@nestjs/common";
import { createValidationException } from "./validation-exception.factory";

export function createGlobalValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: false },
    exceptionFactory: createValidationException,
  });
}
