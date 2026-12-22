import { defineConfig } from "vite";
import { rmSync, writeFileSync, mkdirSync } from "node:fs";
import type { Connect } from "vite";
import { fileURLToPath } from "node:url";
import { buildVersion } from "./scripts/build-version";
const version = buildVersion(fileURLToPath(new URL(".", import.meta.url)));
const saveBenchmark: Connect.NextHandleFunction = (request, response, next) => {
  if (
    !["/__benchmark-report", "/__benchmark-scene"].includes(
      request.url ?? "",
    ) ||
    request.method !== "POST"
  )
    return next();
  let body = "";
  const limit = request.url === "/__benchmark-scene" ? 16_000_000 : 2_000_000;
  request.on("data", (chunk) => {
    body += chunk;
    if (body.length > limit) request.destroy();
  });
  request.on("end", () => {
    try {
      const report = JSON.parse(body);
      if (request.url === "/__benchmark-scene") {
        if (
          typeof report.image !== "string" ||
          !report.image.startsWith("data:image/png;base64,")
        )
          throw Error("Invalid scene image");
        const name = "artifacts/PERFORMANCE_SCENE_" + Date.now() + ".png";
        mkdirSync("artifacts", { recursive: true });
        writeFileSync(name, Buffer.from(report.image.slice(22), "base64"));
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ path: name }));
        return;
      }
      if (!Array.isArray(report)) throw Error("Invalid report");
      const name = "artifacts/PERFORMANCE_NATIVE_" + Date.now() + ".json";
      mkdirSync("artifacts", { recursive: true });
      writeFileSync(name, JSON.stringify(report, null, 2));
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ path: name }));
    } catch {
      response.statusCode = 400;
      response.end("Invalid report");
    }
  });
};
export default defineConfig({
  plugins: [
    {
      name: "commit-count-version",
      transformIndexHtml(html) {
        return html.replaceAll("__BUILD_VERSION__", version.version);
      },
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "version.json",
          source: JSON.stringify(version) + "\n",
        });
      },
    },
    {
      name: "local-performance-report",
      configureServer(server) {
        server.middlewares.use(saveBenchmark);
      },
      configurePreviewServer(server) {
        server.middlewares.use(saveBenchmark);
      },
    },
    {
      name: "omit-unsplit-terrain",
      apply: "build",
      closeBundle() {
        rmSync("dist/world.bin", { force: true });
        // The source sculpt and visual review package are development evidence,
        // not runtime assets. In particular sculpt.json is too large for Pages.
        rmSync("dist/review", { recursive: true, force: true });
        rmSync("dist/statue-review.html", { force: true });
      },
    },
  ],
  base: "./",
  worker: { format: "es" },
  build: {
    // Not "assets": that folder's v177 names are cached on the live domain as
    // HTML. See "Missing files and caching" in docs/DEPLOYMENT.md.
    assetsDir: "build",
    rollupOptions: {
      input: {
        game: "index.html",
        chain: "chain.html",
        performance: "performance.html",
      },
    },
    target: "es2022",
    chunkSizeWarningLimit: 1500,
  },
  // `npm run dev:chain` runs the coin server; without it the coin is offline.
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/cards": "http://127.0.0.1:8787",
    },
  },
});
