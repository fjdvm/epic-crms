"use client";

import { useEffect } from "react";

/** Sends the browser on to the Portal login; the top loading bar is the only sign of the wait. */
export function SigningIn({
  loginUrl,
  navigate = (url) => window.location.replace(url),
}: {
  loginUrl: string;
  navigate?: (url: string) => void;
}) {
  useEffect(() => {
    navigate(loginUrl);
  }, [loginUrl, navigate]);

  return (
    <noscript>
      <meta httpEquiv="refresh" content={`0; url=${loginUrl}`} />
    </noscript>
  );
}
