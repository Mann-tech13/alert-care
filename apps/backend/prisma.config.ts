import { config as loadDotEnv } from "dotenv";
import { resolve } from "node:path";
import { defineConfig } from "prisma/config";
import { validateEnvironment } from "./src/config/environment.schema";

loadDotEnv({ path: resolve(__dirname, ".env"), quiet: true });

const environment = validateEnvironment(process.env);

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    seed: "node dist/database/seed.js",
  },
  datasource: {
    url: environment.databaseUrl,
  },
});
