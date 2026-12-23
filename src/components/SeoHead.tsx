import { useEffect } from 'react';
import { useCatalog } from '../context/CatalogContext';

function upsertMetaByName(name: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!content) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.name = name;
    document.head.appendChild(el);
  }
  el.content = content;
}

function upsertMetaByProperty(property: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[property="${property}"]`);
  if (!content) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute('property', property);
    document.head.appendChild(el);
  }
  el.content = content;
}

export function SeoHead() {
  const { seoConfig, siteContent } = useCatalog();

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const title = seoConfig.seoTitle.trim() || 'Ceylon Horizon — Beyond Travel, Discover Sri Lanka';
    const description =
      seoConfig.seoDescription.trim() ||
      'Bespoke luxury travel experiences across Sri Lanka.';
    const origin =
      seoConfig.canonicalBaseUrl.trim().replace(/\/+$/, '') ||
      (typeof window !== 'undefined' ? window.location.origin : '');
    const currentPath =
      typeof window !== 'undefined' ? window.location.pathname : '/';
    const canonicalUrl = origin ? `${origin}${currentPath === '/' ? '' : currentPath}` : '';

    const ogImage = seoConfig.ogImageUrl.trim()
      ? seoConfig.ogImageUrl.startsWith('http')
        ? seoConfig.ogImageUrl
        : origin
          ? `${origin}${seoConfig.ogImageUrl.startsWith('/') ? '' : '/'}${seoConfig.ogImageUrl}`
          : seoConfig.ogImageUrl
      : '';

    document.title = title;
    upsertMetaByName('description', description);
    upsertMetaByName('keywords', seoConfig.keywords.trim());
    upsertMetaByName(
      'google-site-verification',
      seoConfig.googleSearchConsoleMeta.trim(),
    );

    upsertMetaByProperty('og:title', title);
    upsertMetaByProperty('og:description', description);
    upsertMetaByProperty('og:type', 'website');
    if (canonicalUrl) upsertMetaByProperty('og:url', canonicalUrl);
    if (ogImage) upsertMetaByProperty('og:image', ogImage);

    upsertMetaByName('twitter:title', title);
    upsertMetaByName('twitter:description', description);
    if (ogImage) upsertMetaByName('twitter:image', ogImage);

    if (canonicalUrl) {
      let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.rel = 'canonical';
        document.head.appendChild(canonical);
      }
      canonical.href = canonicalUrl;
    }

    // Structured Data (Schema.org TravelAgency)
    const ldId = 'ceylon-horizon-jsonld';
    let ldScript = document.getElementById(ldId) as HTMLScriptElement | null;
    if (!ldScript) {
      ldScript = document.createElement('script');
      ldScript.id = ldId;
      ldScript.type = 'application/ld+json';
      document.head.appendChild(ldScript);
    }

    const schemaData: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'TravelAgency',
      name: seoConfig.businessName || 'Ceylon Horizon',
      legalName: seoConfig.businessLegalName || 'Ceylon Horizon Private Travel Concierge',
      description,
      ...(origin ? { url: origin } : {}),
      ...(ogImage ? { image: ogImage } : {}),
      ...(siteContent.conciergeEmail ? { email: siteContent.conciergeEmail } : {}),
      ...(siteContent.conciergePhone ? { telephone: siteContent.conciergePhone } : {}),
      areaServed: {
        '@type': 'Country',
        name: seoConfig.businessCountry || 'Sri Lanka',
      },
      ...(siteContent.officeAddress
        ? {
            address: {
              '@type': 'PostalAddress',
              streetAddress: siteContent.officeAddress,
              addressCountry: 'LK',
            },
          }
        : {}),
    };

    ldScript.textContent = JSON.stringify(schemaData);
  }, [seoConfig, siteContent]);

  // Optional Google Analytics 4 loader when valid GA4 Measurement ID is configured
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const gaId = seoConfig.googleAnalyticsId.trim();
    if (!/^G-[A-Z0-9]{6,20}$/i.test(gaId)) return;

    const existing = document.querySelector<HTMLScriptElement>(
      `script[data-ceylon-ga="${gaId}"]`,
    );
    if (existing) return;

    const tagScript = document.createElement('script');
    tagScript.async = true;
    tagScript.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
    tagScript.setAttribute('data-ceylon-ga', gaId);
    document.head.appendChild(tagScript);

    const initScript = document.createElement('script');
    initScript.setAttribute('data-ceylon-ga-init', gaId);
    initScript.textContent = `window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', '${gaId}');`;
    document.head.appendChild(initScript);
  }, [seoConfig.googleAnalyticsId]);

  return null;
}
