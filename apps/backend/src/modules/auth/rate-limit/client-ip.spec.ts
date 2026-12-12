import { canonicalizeClientIp } from "./client-ip";

describe("canonicalizeClientIp", () => {
  it.each([
    ["192.0.2.7", "192.0.2.7"],
    ["2001:0DB8:0000:0000:0000:0000:0000:0001", "2001:db8::1"],
    ["2001:db8::1", "2001:db8::1"],
    ["::ffff:192.0.2.7", "192.0.2.7"],
    ["::ffff:c000:207", "192.0.2.7"],
  ])("canonicalizes %s", (input, expected) => {
    expect(canonicalizeClientIp(input)).toBe(expected);
  });

  it.each([undefined, null, "", "not-an-ip", "192.0.2.999", "2001:db8:::1"])(
    "rejects invalid client IP %s",
    (input) => {
      expect(() => canonicalizeClientIp(input)).toThrow(TypeError);
    },
  );
});
