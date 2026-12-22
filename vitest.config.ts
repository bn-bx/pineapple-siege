import { configDefaults, defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 30000,
    // artifacts/ holds git-ignored evidence, including old copies of the suite.
    exclude: [...configDefaults.exclude, "artifacts/**"],
  },
});
