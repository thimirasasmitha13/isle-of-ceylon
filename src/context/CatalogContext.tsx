import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { CatalogConfig, DEFAULT_CATALOG_CONFIG } from '../config/catalogConfig';
import {
  DEFAULT_SITE_POLICIES,
  DEFAULT_SITE_SEO,
  SitePoliciesConfig,
  SiteSeoConfig,
} from '../config/policiesAndSeo';
import { SpecialOccasionTheme } from '../config/specialOccasions';
import {
  DESTINATIONS,
  Destination,
  TOUR_PACKAGES,
  TourPackage,
} from '../data/sriLankaData';
import { FIREBASE_AUTH_ONLY } from '../firebase';
import {
  DEFAULT_SITE_CONTENT,
  loadPublishedCatalog,
  SiteContentConfig,
} from '../services/firestoreService';

interface CatalogContextValue {
  catalog: CatalogConfig;
  setCatalog: (next: CatalogConfig) => void;
  packages: TourPackage[];
  destinations: Destination[];
  siteContent: SiteContentConfig;
  seoConfig: SiteSeoConfig;
  policiesConfig: SitePoliciesConfig;
  customThemesMap: Record<string, SpecialOccasionTheme>;
  previewTheme: SpecialOccasionTheme | null;
  setPreviewTheme: (theme: SpecialOccasionTheme | null) => void;
  catalogLoading: boolean;
  catalogSource: 'defaults' | 'firestore';
  refreshCatalog: () => Promise<void>;
  resetCatalog: () => void;
}

const CatalogContext = createContext<CatalogContextValue>({
  catalog: DEFAULT_CATALOG_CONFIG,
  setCatalog: () => {},
  packages: TOUR_PACKAGES,
  destinations: DESTINATIONS,
  siteContent: DEFAULT_SITE_CONTENT,
  seoConfig: DEFAULT_SITE_SEO,
  policiesConfig: DEFAULT_SITE_POLICIES,
  customThemesMap: {},
  previewTheme: null,
  setPreviewTheme: () => {},
  catalogLoading: false,
  catalogSource: 'defaults',
  refreshCatalog: async () => {},
  resetCatalog: () => {},
});

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [catalog, setCatalog] = useState<CatalogConfig>(DEFAULT_CATALOG_CONFIG);
  const [packages, setPackages] = useState<TourPackage[]>(TOUR_PACKAGES);
  const [destinations, setDestinations] = useState<Destination[]>(DESTINATIONS);
  const [siteContent, setSiteContent] = useState<SiteContentConfig>(
    DEFAULT_SITE_CONTENT,
  );
  const [seoConfig, setSeoConfig] = useState<SiteSeoConfig>(DEFAULT_SITE_SEO);
  const [policiesConfig, setPoliciesConfig] = useState<SitePoliciesConfig>(
    DEFAULT_SITE_POLICIES,
  );
  const [customThemesMap, setCustomThemesMap] = useState<
    Record<string, SpecialOccasionTheme>
  >({});
  const [previewTheme, setPreviewTheme] = useState<SpecialOccasionTheme | null>(
    null,
  );
  const [catalogLoading, setCatalogLoading] = useState<boolean>(true);
  const [catalogSource, setCatalogSource] = useState<'defaults' | 'firestore'>(
    'defaults',
  );

  const refreshCatalog = useCallback(async () => {
    if (FIREBASE_AUTH_ONLY) {
      setCatalogLoading(false);
      setCatalogSource('defaults');
      return;
    }
    setCatalogLoading(true);
    try {
      const loaded = await loadPublishedCatalog();
      setCatalog(loaded.config);
      setPackages(loaded.packages);
      setDestinations(loaded.destinations);
      setSiteContent(loaded.siteContent);
      setSeoConfig(loaded.seoConfig);
      setPoliciesConfig(loaded.policiesConfig);
      setCustomThemesMap(loaded.customThemesMap);
      setCatalogSource(loaded.fromFirestore ? 'firestore' : 'defaults');
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  const resetCatalog = () => {
    setCatalog(DEFAULT_CATALOG_CONFIG);
    setPackages(TOUR_PACKAGES);
    setDestinations(DESTINATIONS);
    setSiteContent(DEFAULT_SITE_CONTENT);
    setSeoConfig(DEFAULT_SITE_SEO);
    setPoliciesConfig(DEFAULT_SITE_POLICIES);
    setCustomThemesMap({});
    setPreviewTheme(null);
    setCatalogSource('defaults');
  };

  return (
    <CatalogContext.Provider
      value={{
        catalog,
        setCatalog,
        packages,
        destinations,
        siteContent,
        seoConfig,
        policiesConfig,
        customThemesMap,
        previewTheme,
        setPreviewTheme,
        catalogLoading,
        catalogSource,
        refreshCatalog,
        resetCatalog,
      }}
    >
      {children}
    </CatalogContext.Provider>
  );
}

export function useCatalog(): CatalogContextValue {
  return useContext(CatalogContext);
}
