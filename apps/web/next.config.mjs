/** @type {import('next').NextConfig} */
export default {
  // Same origin for the browser: /api/* is proxied to nginx on the compose network.
  async rewrites() {
    return [{ source: '/api/:path*', destination: 'http://nginx/:path*' }];
  },
};
