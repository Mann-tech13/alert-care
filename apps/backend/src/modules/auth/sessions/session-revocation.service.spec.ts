import { randomUUID } from "node:crypto";
import { RequestContextStore } from "../../../common/context/request-context";
import { StructuredLogger } from "../../../common/logging/structured-logger";
import type { PrismaService } from "../../../database/prisma.service";
import type { AuthenticatedSessionContext } from "./authenticated-session-context";
import { SessionRevocationService } from "./session-revocation.service";

describe("session revocation boundaries", () => {
  const transaction = jest.fn();
  const logger = new StructuredLogger();
  const logged = jest.spyOn(logger, "error").mockImplementation(() => undefined);
  const requestContext = new RequestContextStore();
  const service = new SessionRevocationService(
    { $transaction: transaction } as unknown as PrismaService,
    logger,
    requestContext,
  );
  const actor = {
    userId: randomUUID(),
    sessionId: randomUUID(),
    platform: "WEB",
  } as AuthenticatedSessionContext;

  beforeEach(() => {
    transaction.mockReset();
    logged.mockClear();
  });

  it("rejects malformed target IDs before opening a transaction", async () => {
    await expect(service.revokeOtherSession(actor, "invalid-target")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("redacts credentials, identifiers, and database errors and never retries a failed transaction", async () => {
    const secrets = [
      actor.userId,
      actor.sessionId,
      "synthetic-cookie-credential",
      "synthetic-authorization",
      "synthetic-digest",
    ];
    transaction.mockRejectedValue(new Error(secrets.join(" ")));
    const error = await requestContext.run("request-fixture", () =>
      service.logout(actor).catch((failure: unknown) => failure),
    );
    expect(error).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", details: [] });
    expect(logged).toHaveBeenCalledWith({
      event: "auth.session.revocation_failed",
      category: "transaction_failure",
      requestId: "request-fixture",
    });
    const exposed = JSON.stringify({ error, log: logged.mock.calls });
    for (const secret of secrets) expect(exposed).not.toContain(secret);
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
