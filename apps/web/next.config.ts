import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@skpm/registry"],
  // 스킬 원본 파일(127MB)을 서버리스 번역에 포함하지 않도록 추적 제외
  outputFileTracingExcludes: {
    "*": ["../../packages/registry/skills/**"],
  },
};

export default nextConfig;
