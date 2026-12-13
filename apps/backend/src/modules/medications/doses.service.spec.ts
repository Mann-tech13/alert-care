import { isInResponseWindow } from "./doses.service";
import { DAY } from "./schedule-clock";

it("allows the scheduled instant and exactly seven days, with no grace outside the window", () => {
  const due = new Date("2026-01-01T00:00:00.000Z");
  expect(isInResponseWindow(due, new Date(due.getTime() - 1))).toBe(false);
  expect(isInResponseWindow(due, due)).toBe(true);
  expect(isInResponseWindow(due, new Date(due.getTime() + 7 * DAY))).toBe(true);
  expect(isInResponseWindow(due, new Date(due.getTime() + 7 * DAY + 1))).toBe(false);
});
