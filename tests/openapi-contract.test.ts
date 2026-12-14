import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function collectApiV1RoutePaths(dir: string, prefix = ""): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const paths: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const normalizedSegment = entry.name.replace(/^\[(.+)\]$/, "{$1}");
      paths.push(...collectApiV1RoutePaths(fullPath, `${prefix}/${normalizedSegment}`));
    } else if (entry.isFile() && entry.name === "route.ts") {
      paths.push(prefix || "/");
    }
  }
  return paths.sort();
}

describe("KWOMS OpenAPI 3.x contract coverage", () => {
  it("documents every /api/v1 Route Handler in src/contracts/openapi.json", () => {
    const specPath = path.resolve(process.cwd(), "src", "contracts", "openapi.json");
    const spec = JSON.parse(readFileSync(specPath, "utf8")) as {
      openapi: string;
      paths: Record<string, unknown>;
    };

    expect(spec.openapi).toMatch(/^3\.0\.\d+$/);

    const apiRoot = path.resolve(process.cwd(), "src", "app", "api", "v1");
    const routePaths = collectApiV1RoutePaths(apiRoot);

    for (const routePath of routePaths) {
      expect(spec.paths).toHaveProperty(routePath);
    }
  });
});
