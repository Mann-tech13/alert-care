import { localClock } from "./schedule-clock";

describe("schedule wall clock", () => {
  const eastern = localClock("America/New_York");

  it("skips nonexistent spring-forward times", () => {
    expect(eastern.instant("2026-03-08", "02:30")).toBeNull();
  });

  it("uses the earlier instant for repeated fall-back times", () => {
    expect(eastern.instant("2026-11-01", "01:30")?.toISOString()).toBe("2026-11-01T05:30:00.000Z");
  });

  it("handles a fractional offset and UTC date rollover", () => {
    const india = localClock("Asia/Kolkata");
    const instant = india.instant("2026-12-13", "03:30")!;
    expect(instant.toISOString()).toBe("2026-12-12T22:00:00.000Z");
    expect(india.date(instant.getTime())).toBe("2026-12-13");
  });
});
