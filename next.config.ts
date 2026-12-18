import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Stamp the build into the client bundle so a tab loaded from an older
  // deployment can be detected rather than silently failing.
  //
  // Server Action ids are hashed per build. A page served by build A that
  // posts to build B gets "Failed to find Server Action" — which surfaces as a
  // blank error page right after the user pressed a button, with no hint that
  // the cause is a deploy they never saw. Any app that ships during the day
  // hits this; the platform-level fix is Skew Protection, which routes a
  // request back to the deployment that served the page.
  deploymentId: process.env.VERCEL_DEPLOYMENT_ID,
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
