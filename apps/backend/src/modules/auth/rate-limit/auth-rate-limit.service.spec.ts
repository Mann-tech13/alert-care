import { evaluateOtpRateLimits } from "./auth-rate-limit.service";

const referenceTime = new Date("2026-12-07T12:00:00.000Z");
const eventAt = (offsetMs: number) => new Date(referenceTime.getTime() + offsetMs);

describe("evaluateOtpRateLimits", () => {
  it("permits a request when fewer than five email events are in the rolling window", () => {
    expect(
      evaluateOtpRateLimits({
        now: referenceTime,
        emailRequestTimes: [-240_000, -180_000, -120_000, -60_000].map(eventAt),
        ipRequestTimes: [],
      }),
    ).toEqual({ allowed: true });
  });

  it("blocks the sixth email request and calculates the earliest eligible time", () => {
    expect(
      evaluateOtpRateLimits({
        now: referenceTime,
        emailRequestTimes: [-300_000, -240_000, -180_000, -120_000, -61_000].map(eventAt),
        ipRequestTimes: [],
      }),
    ).toEqual({ allowed: false, retryAfterSeconds: 3_300 });
  });

  it("permits exactly at the 60-second cooldown and one-hour boundaries", () => {
    expect(
      evaluateOtpRateLimits({
        now: referenceTime,
        emailRequestTimes: [eventAt(-60_000), eventAt(-3_600_000)],
        ipRequestTimes: [],
      }),
    ).toEqual({ allowed: true });
  });

  it("blocks the twenty-first request from one IP", () => {
    const ipRequestTimes = Array.from({ length: 20 }, (_, index) =>
      eventAt(-3_600_000 + (index + 1) * 100_000),
    );

    expect(
      evaluateOtpRateLimits({ now: referenceTime, emailRequestTimes: [], ipRequestTimes }),
    ).toEqual({ allowed: false, retryAfterSeconds: 100 });
  });

  it("uses the latest unlock time across simultaneous limits and rounds upward", () => {
    const decision = evaluateOtpRateLimits({
      now: referenceTime,
      emailRequestTimes: [-200_000, -180_000, -160_000, -140_000, -120_000].map(eventAt),
      ipRequestTimes: Array.from({ length: 20 }, (_, index) =>
        eventAt(-3_550_000 + index * 100_000),
      ),
    });

    expect(decision).toEqual({ allowed: false, retryAfterSeconds: 3_400 });
  });

  it("returns a positive retry duration for an active cooldown", () => {
    expect(
      evaluateOtpRateLimits({
        now: referenceTime,
        emailRequestTimes: [eventAt(-59_500)],
        ipRequestTimes: [],
      }),
    ).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });
});
