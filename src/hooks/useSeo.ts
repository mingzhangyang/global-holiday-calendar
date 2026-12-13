import { useEffect } from 'react';

// Capture the document URL before useUrlStateSync replaces it with UI state.
// A bare homepage remains indexable after client-side navigation; a directly
// loaded filter/share URL is not an independent search landing page.
const isStateEntry = typeof window !== 'undefined' && window.location.search !== '';

export function useSeo(language: string) {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = language || 'en';
    if (isStateEntry) {
      document.head.querySelector('meta[name="robots"]')?.setAttribute('content', 'noindex, follow');
    }
    // Canonical, title, description, social metadata and the site JSON-LD
    // are stable in index.html. No synthetic hreflang for personalized views.
  }, [language]);
}
