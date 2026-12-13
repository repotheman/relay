/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    agentUpgrade: 'security',
  },
  images: {
    unoptimized: true,
  },
  allowedDevOrigins: ['ffdf-27-100-12-221.ngrok-free.app'],
}

export default nextConfig
