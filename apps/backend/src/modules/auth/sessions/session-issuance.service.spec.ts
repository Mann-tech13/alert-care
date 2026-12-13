import { createHash, randomUUID } from "node:crypto";
import { RequestContextStore } from "../../../common/context/request-context";
import { StructuredLogger } from "../../../common/logging/structured-logger";
import { createGlobalValidationPipe } from "../../../common/pipes/global-validation.pipe";
import type { PrismaService } from "../../../database/prisma.service";
import type { OtpVerificationService } from "../otp/otp-verification.service";
import {
  digestSessionCredential,
  generateSessionCredential,
  TOKEN_RANDOM_BYTES,
} from "./session-credentials";
import { SessionIssuanceService } from "./session-issuance.service";
import { LoginDto } from "./login.dto";

const input = { email: "person@example.test", challengeId: randomUUID(), code: "012345" };
const userId = randomUUID();
const ip = "192.0.2.1";
const issuedAt = new Date("2026-12-13T12:34:56.789Z");
const absoluteExpiry = new Date(issuedAt.getTime() + 2_592_000_000);
const accessExpiry = new Date(issuedAt.getTime() + 900_000);

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function setup(commit = Promise.resolve()) {
  const create = jest.fn(async () => ({ id: randomUUID() }));
  const tx = {
    $queryRaw: jest
      .fn()
      .mockResolvedValueOnce([{ id: userId }])
      .mockResolvedValueOnce([{ issuedAt }])
      .mockResolvedValue([]),
    session: { create },
  };
  const admit = jest.fn().mockResolvedValue({ id: randomUUID() });
  const verify = jest.fn().mockResolvedValue({ verified: true, userId });
  const reachedCommit = deferred();
  const transaction = jest.fn(async (run: (client: typeof tx) => Promise<unknown>) => {
    const result = await run(tx);
    reachedCommit.resolve();
    await commit;
    return result;
  });
  const logger = new StructuredLogger();
  const errorLog = jest.spyOn(logger, "error").mockImplementation(() => undefined);
  const service = new SessionIssuanceService(
    { $transaction: transaction } as unknown as PrismaService,
    { admit, verifyInTransaction: verify } as unknown as OtpVerificationService,
    logger,
    new RequestContextStore(),
  );
  return { service, admit, verify, create, reachedCommit, transaction, tx, errorLog };
}

describe("session credentials", () => {
  it.each([
    ["webSession", "ccw1_"],
    ["androidAccess", "cca1_"],
    ["androidRefresh", "ccr1_"],
  ] as const)(
    "generates canonical 256-bit %s credentials and hashes the complete credential",
    (purpose, prefix) => {
      const first = generateSessionCredential(purpose);
      const second = generateSessionCredential(purpose);
      const payload = first.slice(prefix.length);
      expect(first.startsWith(prefix)).toBe(true);
      expect(payload).toHaveLength(43);
      expect(Buffer.from(payload, "base64url")).toHaveLength(TOKEN_RANDOM_BYTES);
      expect(Buffer.from(payload, "base64url").toString("base64url")).toBe(payload);
      expect(first).not.toBe(second);
      expect(digestSessionCredential(purpose, first)).toBe(
        createHash("sha256").update(first, "ascii").digest("hex"),
      );
      expect(() => digestSessionCredential(purpose, first + "=")).toThrow(
        "Invalid session credential.",
      );
      expect(() => digestSessionCredential(purpose, first.slice(0, -1) + "!")).toThrow(
        "Invalid session credential.",
      );
    },
  );

  it("rejects cross-purpose credentials and noncanonical trailing bits", () => {
    const token = generateSessionCredential("webSession");
    expect(() => digestSessionCredential("androidAccess", token)).toThrow(
      "Invalid session credential.",
    );
    expect(() => digestSessionCredential("webSession", "ccw1_" + "A".repeat(42) + "B")).toThrow(
      "Invalid session credential.",
    );
  });
});

describe("internal session issuance", () => {
  it("normalizes the login DTO, preserves leading zeros, and rejects implicit conversion", async () => {
    const pipe = createGlobalValidationPipe();
    const validate = (body: unknown) => pipe.transform(body, { type: "body", metatype: LoginDto });
    await expect(
      validate({ ...input, email: " Person@Example.test ", platform: "WEB" }),
    ).resolves.toMatchObject({ ...input, platform: "WEB" });
    await expect(validate({ ...input, platform: "WEB", code: 12345 })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(validate({ ...input, platform: "android" })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });

  it.each([
    "clientIp",
    "userId",
    "sessionId",
    "sessionToken",
    "accessToken",
    "refreshToken",
    "role",
    "expiresAt",
  ])("rejects caller-supplied %s before verification admission", async (field) => {
    const { service, admit } = setup();
    const body = { ...input, platform: "WEB" as const, [field]: "unexpected-value" };
    await expect(service.issueFromOtp(body, ip)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(admit).not.toHaveBeenCalled();
  });

  it("persists a digest-only web session and releases the minimal result after commit", async () => {
    const commit = deferred();
    const { service, admit, create, reachedCommit, verify, tx } = setup(commit.promise);
    const delivered = jest.fn();
    const pending = service.issueFromOtp({ ...input, platform: "WEB" }, ip);
    void pending.then(delivered);
    await reachedCommit.promise;
    expect(delivered).not.toHaveBeenCalled();
    commit.resolve();
    const issued = await pending;
    if (issued.platform !== "WEB") throw new Error("Expected web session");
    expect(issued).toEqual({
      sessionId: expect.any(String),
      user: { id: userId },
      platform: "WEB",
      expiresAt: absoluteExpiry,
      sessionToken: expect.any(String),
    });
    expect(verify).toHaveBeenCalledWith(tx, { id: expect.any(String) });
    expect(admit).toHaveBeenCalledTimes(1);
    expect(admit).toHaveBeenCalledWith(input, ip);
    expect(create).toHaveBeenCalledWith({
      data: {
        userId,
        platform: "WEB",
        expiresAt: absoluteExpiry,
        createdAt: issuedAt,
        updatedAt: issuedAt,
        lastSeenAt: issuedAt,
        tokenDigest: digestSessionCredential("webSession", issued.sessionToken),
      },
      select: { id: true },
    });
    expect(JSON.stringify(create.mock.calls)).not.toContain(issued.sessionToken);
  });

  it("persists independent Android access and refresh digests with exact absolute lifetimes", async () => {
    const { service, create } = setup();
    const issued = await service.issueFromOtp({ ...input, platform: "ANDROID" }, ip);
    if (issued.platform !== "ANDROID") throw new Error("Expected Android session");
    expect(issued).toEqual({
      sessionId: expect.any(String),
      user: { id: userId },
      platform: "ANDROID",
      expiresAt: absoluteExpiry,
      accessExpiresAt: accessExpiry,
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
    });
    expect(issued.accessToken.slice(5)).not.toBe(issued.refreshToken.slice(5));
    expect(create).toHaveBeenCalledWith({
      data: {
        userId,
        platform: "ANDROID",
        expiresAt: absoluteExpiry,
        accessExpiresAt: accessExpiry,
        createdAt: issuedAt,
        updatedAt: issuedAt,
        lastSeenAt: issuedAt,
        tokenDigest: digestSessionCredential("androidAccess", issued.accessToken),
        refreshTokenDigest: digestSessionCredential("androidRefresh", issued.refreshToken),
      },
      select: { id: true },
    });
    for (const credential of [issued.accessToken, issued.refreshToken]) {
      expect(JSON.stringify(create.mock.calls)).not.toContain(credential);
    }
  });

  it("surfaces generic OTP rejection only after the transaction has completed", async () => {
    const { service, create, verify, reachedCommit } = setup();
    verify.mockResolvedValue({ verified: false });
    await expect(service.issueFromOtp({ ...input, platform: "WEB" }, ip)).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    await reachedCommit.promise;
    expect(create).not.toHaveBeenCalled();
  });

  it("returns only a sanitized error when commit fails", async () => {
    const commit = deferred();
    const sensitive = [input.email, input.code, ip, "raw-credential-sentinel", "digest-sentinel"];
    const { service, reachedCommit, transaction, errorLog } = setup(
      commit.promise.then(() => {
        throw new Error(sensitive.join(" "));
      }),
    );
    const pending = service.issueFromOtp({ ...input, platform: "ANDROID" }, ip);
    const assertion = expect(pending).rejects.toMatchObject({
      code: "TEMPORARILY_UNAVAILABLE",
      publicMessage: "Session issuance is temporarily unavailable.",
      details: [],
    });
    await reachedCommit.promise;
    commit.resolve();
    await assertion;
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(errorLog).toHaveBeenCalledWith({
      event: "auth.login.transaction_failed",
      category: "transaction_failure",
      platform: "ANDROID",
    });
    for (const value of sensitive) expect(JSON.stringify(errorLog.mock.calls)).not.toContain(value);
  });

  it("rejects an ineligible user before persisting a session", async () => {
    const { service, create, tx } = setup();
    tx.$queryRaw.mockReset().mockResolvedValue([]);
    await expect(service.issueFromOtp({ ...input, platform: "WEB" }, ip)).rejects.toMatchObject({
      code: "TEMPORARILY_UNAVAILABLE",
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("issues separate sessions for the same verified user", async () => {
    const { service, tx, create } = setup();
    tx.$queryRaw.mockResolvedValueOnce([{ id: userId }]).mockResolvedValueOnce([{ issuedAt }]);
    const first = await service.issueFromOtp({ ...input, platform: "WEB" }, ip);
    const second = await service.issueFromOtp({ ...input, platform: "WEB" }, ip);
    if (first.platform !== "WEB" || second.platform !== "WEB")
      throw new Error("Expected web sessions");
    expect(first.sessionId).not.toBe(second.sessionId);
    expect(first.sessionToken).not.toBe(second.sessionToken);
    expect(create).toHaveBeenCalledTimes(2);
  });
});
