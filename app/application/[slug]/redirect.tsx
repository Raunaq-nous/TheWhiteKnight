"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function SlugRedirect({ slug }: { slug: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/application/?slug=${slug}`);
  }, [slug, router]);

  return (
    <main className="page">
      Redirecting...
    </main>
  );
}
