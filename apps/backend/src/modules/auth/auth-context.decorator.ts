import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { authRequired } from "./auth-transport";
import type { AuthenticatedRequest } from "./authentication.guard";

export const AuthContext = createParamDecorator((_data: unknown, execution: ExecutionContext) => {
  const actor = execution.switchToHttp().getRequest<AuthenticatedRequest>().auth;
  if (!actor) throw authRequired();
  return actor;
});
