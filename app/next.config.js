/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Keep native Node.js addons out of the webpack bundle
    serverComponentsExternalPackages: ['@resvg/resvg-js', 'better-sqlite3'],
  },
  webpack: (config) => {
    config.externals.push('pino-pretty', 'lokijs', 'encoding');
    return config;
  },
}
module.exports = nextConfig
