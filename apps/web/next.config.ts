import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

initOpenNextCloudflareForDev();

const nextConfig: NextConfig = {
  transpilePackages: ["@skillbrew/registry"],
  // 스킬 원본 파일(127MB)을 서버리스 번들에 포함하지 않도록 추적 제외
  outputFileTracingExcludes: {
    "*": ["../../packages/registry/skills/**"],
  },
};

export default nextConfig;
