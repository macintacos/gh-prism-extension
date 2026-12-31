import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";
import { WxtVitest } from "wxt/testing/vitest-plugin";

export default defineConfig({
  plugins: [WxtVitest(), tailwindcss()],
  // Vitest stubs CSS imports, ?raw and ?inline too; the sheets the tests read are opted in.
  test: {
    css: {
      include: [
        /diffs\/order\.css/,
        /guide\/chapters\.css/,
        /guide\/stack\.css/,
        /diffs\/wrap-lines\.css/,
        /conversation\/frame\.css/,
        /conversation\/reviewer-files\.css/,
        /diffstat-view\.css/,
        /message-view\.css/,
        /subject-badge\.css/,
        /loading-view\.css/,
        /ui\/diff-loading\.css/,
        /notice\.css/,
        /owner-section\.css/,
        /ui\/pr-owners-toolbar\.css/,
      ],
    },
  },
});
