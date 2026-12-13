export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;
export const HORIZON_DAYS = 14;

export function localClock(timezone: string) {
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  function wall(instant: number) {
    const parts = Object.fromEntries(
      format.formatToParts(instant).map(({ type, value }) => [type, value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
  }
  return {
    date: (instant: number) => wall(instant).slice(0, 10),
    instant(date: string, time: string) {
      const local = `${date}T${time}:00`;
      const target = Date.parse(local + "Z");
      const offsets = [-DAY, 0, DAY].map((delta) => {
        const sample = target + delta;
        return Date.parse(wall(sample) + "Z") - sample;
      });
      const matches = offsets
        .map((offset) => target - offset)
        .filter((candidate) => wall(candidate) === local);
      return matches.length ? new Date(Math.min(...matches)) : null;
    },
  };
}
