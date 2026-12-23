import { defineConfig } from "@playwright/test";
import { fixtureTarget } from "./fixtureTarget";

const target = fixtureTarget();
const report = process.env.SYNTROPIC_JSON_REPORT;
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  outputDir: process.env.SYNTROPIC_TEST_OUTPUT,
  timeout: 120_000,
  expect: { timeout: 40_000 },
  use: {
    baseURL: target.url,
    launchOptions: {
      executablePath: process.env.SYNTROPIC_CHROMIUM || undefined,
      args: ["--disable-dev-shm-usage"],
    },
  },
  reporter: report ? [["list"], ["json", { outputFile: report }]] : "list",
  workers: 1,
});
