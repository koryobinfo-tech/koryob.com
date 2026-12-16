import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  server: {
    host: "0.0.0.0",
    fs: { allow: [".."] },
    proxy: {
      "/api": {
        target: process.env.BURGER_DEV_API_URL || "http://127.0.0.1:5001",
        changeOrigin: true,
      },
      "/media": {
        target: process.env.BURGER_DEV_API_URL || "http://127.0.0.1:5001",
        changeOrigin: true,
      },
      "/health": {
        target: process.env.BURGER_DEV_API_URL || "http://127.0.0.1:5001",
        changeOrigin: true,
      },
    },
  },
  build: { target: "chrome80" },
});
