import { defineConfig } from "vitest/config";

import { project } from "../ci/project";

// The desktop app's static guards, in Node. Its end-to-end test is `test:app`, in Electron.
export default defineConfig({
  test: {
    projects: [project("desktop", "guards")],
  },
});
