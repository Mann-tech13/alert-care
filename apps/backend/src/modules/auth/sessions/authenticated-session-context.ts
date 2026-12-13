import type { SessionPlatform } from "./login.dto";

declare const authenticatedSession: unique symbol;

/** Only the future guard may supply this after validating the actual credential. */
export type AuthenticatedSessionContext = Readonly<{
  userId: string;
  sessionId: string;
  platform: SessionPlatform;
  [authenticatedSession]: true;
}>;
