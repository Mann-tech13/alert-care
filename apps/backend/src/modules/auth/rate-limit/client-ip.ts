import { isIP } from "node:net";

export function canonicalizeClientIp(value: unknown): string {
  if (typeof value !== "string") {
    throw new TypeError("Trusted client IP is required");
  }

  const address = value.trim();
  const version = isIP(address);
  if (version === 4) {
    return address
      .split(".")
      .map((part) => String(Number(part)))
      .join(".");
  }
  if (version !== 6) {
    throw new TypeError("Trusted client IP is invalid");
  }

  const groups = expandIpv6(address);
  const bytes = Buffer.alloc(16);
  groups.forEach((group, index) => bytes.writeUInt16BE(group, index * 2));
  if (isIpv4MappedAddress(bytes)) {
    return Array.from(bytes.subarray(12), (part) => String(part)).join(".");
  }
  return compressIpv6(groups);
}

function expandIpv6(value: string): number[] {
  let address = value.toLowerCase();
  const lastColon = address.lastIndexOf(":");
  const ipv4Tail = address.slice(lastColon + 1);
  if (ipv4Tail.includes(".")) {
    const octets = ipv4Tail.split(".").map(Number);
    if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part > 255)) {
      throw new TypeError("Trusted client IP is invalid");
    }
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    address = `${address.slice(0, lastColon)}:${high}:${low}`;
  }

  const halves = address.split("::");
  if (halves.length > 2) {
    throw new TypeError("Trusted client IP is invalid");
  }
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) {
    throw new TypeError("Trusted client IP is invalid");
  }
  const values = [...left, ...Array.from({ length: missing }, () => "0"), ...right].map((part) =>
    Number.parseInt(part, 16),
  );
  if (values.length !== 8 || values.some((part) => !Number.isInteger(part) || part > 0xffff)) {
    throw new TypeError("Trusted client IP is invalid");
  }
  return values;
}

function isIpv4MappedAddress(bytes: Buffer): boolean {
  return (
    bytes.subarray(0, 10).every((part) => part === 0) && bytes[10] === 0xff && bytes[11] === 0xff
  );
}

function compressIpv6(groups: readonly number[]): string {
  let bestStart = -1;
  let bestLength = 1;
  for (let index = 0; index < groups.length;) {
    if (groups[index] !== 0) {
      index += 1;
      continue;
    }
    let end = index;
    while (end < groups.length && groups[end] === 0) {
      end += 1;
    }
    if (end - index > bestLength) {
      bestStart = index;
      bestLength = end - index;
    }
    index = end;
  }

  if (bestStart < 0) {
    return groups.map((group) => group.toString(16)).join(":");
  }
  const left = groups
    .slice(0, bestStart)
    .map((group) => group.toString(16))
    .join(":");
  const right = groups
    .slice(bestStart + bestLength)
    .map((group) => group.toString(16))
    .join(":");
  return `${left}::${right}`;
}
