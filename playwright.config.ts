import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

const PORT = "3998"; // not 3000 (your real server) or 3999 (npm test)

export default defineConfig({
  testDir: "e2e",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure", // a recording of the run, for debugging
  },
  // Playwright starts the real app before the tests and stops it afterwards.
  // It gets a fresh throwaway library, so your own library.db is never touched.
  webServer: {
    command: `node -e "fs.rmSync(process.env.DB_PATH, { force: true })" && node scan.ts demo-music && node server.ts`,
    url: `http://localhost:${PORT}/api/albums`,
    env: {
      PORT,
      DB_PATH: path.join(tmpdir(), "music-e2e.db"),
      COVERS_DIR: path.join(tmpdir(), "music-e2e-covers"),
    },
  },
});
