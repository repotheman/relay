/** @type {import('next').NextConfig} */
const nextConfig = {
  // Invite links carry room IDs in the query string. Do not log request URLs
  // or forward arbitrary browser output into the server terminal.
  logging: { incomingRequests: false, browserToTerminal: false, serverFunctions: false },
  experimental: {
    agentUpgrade: 'security',
  },
  images: {
    unoptimized: true,
  },
  allowedDevOrigins: ['e229-27-100-12-202.ngrok-free.app'],
}

export default nextConfig
