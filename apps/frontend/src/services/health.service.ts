import { z } from "zod";
import { api } from "../lib/api/client";

const health = z.object({ status: z.literal("ok"), service: z.literal("carecircle-api") });
export const getBackendHealth = (signal?: AbortSignal) => api.raw("/health", health, { signal });
