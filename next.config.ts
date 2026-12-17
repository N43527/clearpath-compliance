import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // cacheComponents is deliberately off. Every page in this app reads the live
  // review queue, and a reviewer seeing a cached queue would claim work that
  // someone else already took. Correctness over render speed here.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
