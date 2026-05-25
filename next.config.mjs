/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Native module — never let it sneak into the Edge bundle.
  serverExternalPackages: ['@node-rs/argon2'],
};

export default nextConfig;
