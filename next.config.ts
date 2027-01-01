import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_QUICK_QUIZ: process.env.QUIZ_DISABLED === 'true' ? 'off' : 'on',
  },
  outputFileTracingIncludes: { '/api/quiz': ['./node_modules/unpdf/**/*'] },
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
