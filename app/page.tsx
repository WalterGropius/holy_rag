'use client';

import dynamic from 'next/dynamic';

// The app is fully client-side (localStorage-backed conversations), so render
// it without SSR to avoid hydration mismatches.
const App = dynamic(() => import('@/components/App'), { ssr: false });

export default function Page() {
  return <App />;
}
