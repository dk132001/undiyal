const apiUrl = process.env.UNDIYAL_API_URL || "http://127.0.0.1:8080";
export default {
  distDir: process.env.UNDIYAL_DIST_DIR || ".next",
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiUrl}/api/:path*`,
      },
    ];
  },
  devIndicators: false,
};
