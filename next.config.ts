import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin the project root so a stray lockfile in a parent folder is never picked up.
  outputFileTracingRoot: __dirname,
  poweredByHeader: false,
  // Lets a production check build run beside the dev server without sharing its folder.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Only the voting widget may be shown inside other sites; every other page refuses to be framed.
  async headers() {
    const base = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ];
    return [
      { source: "/embed/:path*", headers: base },
      { source: "/((?!embed/).*)", headers: [...base, { key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: "frame-ancestors 'none'" }] },
    ];
  },
};

export default nextConfig;
