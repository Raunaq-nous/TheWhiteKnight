/** @type {import('next').NextConfig} */
const nextConfig = {
  images: { unoptimized: true },
  poweredByHeader: false,
  // Other sites may not show this one inside theirs, guess file types, or learn which page a link was pressed on.
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
      { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, { key: "Permissions-Policy", value: "geolocation=(), microphone=(), payment=(self \"https://checkout.razorpay.com\" \"https://api.razorpay.com\")" },
    ] }];
  },
  // pdf-parse and pdfjs-dist use workers and canvas which can't be bundled by webpack.
  // Load them as native Node.js modules at runtime instead.
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "better-sqlite3", "@node-rs/bcrypt"],
};
module.exports = nextConfig;

