import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
    },
  },
  envDir: path.resolve(import.meta.dirname),
  root: path.resolve(import.meta.dirname, "client"),
  publicDir: path.resolve(import.meta.dirname, "client", "public"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    host: true,
    // Inclui o IP local para permitir o acesso via http://192.168.1.163/ (porta 80).
    allowedHosts: ["localhost", "127.0.0.1", "192.168.1.163"],
    fs: {
      strict: true,
      // Definir `deny` substitui os padrões do Vite, por isso eles são repetidos.
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.*"],
    },
  },
});
