import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained server for the container image (see Dockerfile).
  output: "standalone",
  // The two old Management tabs became one screen; keep their bookmarks working.
  async redirects() {
    return [
      { source: "/management/payment-management", destination: "/settings/orders", permanent: true },
      { source: "/management/delivery-management", destination: "/settings/orders", permanent: true },
      // Settings became one page of tabs, with each person's Email notifications inside it.
      { source: "/management/commerce-settings", destination: "/settings/orders", permanent: true },
      { source: "/email-notifications", destination: "/settings/email-notifications", permanent: true },
      // Fulfilment and Payments took their sidebar names, Delivery and Transactions (owner's decision, 2026-11-30).
      { source: "/fulfilment", destination: "/delivery", permanent: true },
      { source: "/fulfilment/:path*", destination: "/delivery/:path*", permanent: true },
      { source: "/payments", destination: "/transactions", permanent: true },
      { source: "/payments/:path*", destination: "/transactions/:path*", permanent: true },
      // Returns are refund-only and nothing comes back, so the page is Refund requests (owner's decision, 2026-12-06).
      { source: "/returns", destination: "/refund-requests", permanent: true },
      { source: "/returns/:path*", destination: "/refund-requests/:path*", permanent: true },
    ];
  },
  experimental: {
    // Revisiting a page within 3 minutes reuses the client cache, so it shows instantly instead of
    // refetching. Server Actions that change data call revalidatePath, which clears this cache.
    staleTimes: { dynamic: 180, static: 180 },
    // A reply can carry a 5 MB image; the default 1 MB would refuse it before CREOMS can say why.
    serverActions: { bodySizeLimit: "6mb" },
  },
};

export default nextConfig;
