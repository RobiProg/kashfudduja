import { defineConfig } from "prisma/config";
import { loadLocalEnv } from "./src/lib/env/load-local-env";

loadLocalEnv();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Uses direct/unpooled Neon connection string for Prisma CLI migrations (docs/NEON_DATABASE.md).
    // Empty fallback allows `prisma generate` in CI/build without database credentials;
    // migration commands require a real DATABASE_URL_UNPOOLED.
    url: process.env.DATABASE_URL_UNPOOLED ?? "",
  },
});
