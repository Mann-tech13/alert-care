import { z } from "zod";

const apiBase = z.string().regex(/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\/?$/);
export const config = {
  apiBaseUrl: apiBase.parse(import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/$/, ""),
  appName: z
    .string()
    .trim()
    .min(1)
    .parse(import.meta.env.VITE_APP_NAME || "CareCircle"),
};
