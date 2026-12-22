import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [react()],
  base: "./",
  server: {
    fs: { allow: [".."] },
  },
  build: {
    outDir: resolve(import.meta.dirname, "../react-admin"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "index.html"),
        shell: resolve(import.meta.dirname, "shell.html"),
      },
    },
  },
});
