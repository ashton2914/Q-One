import { useCallback, useEffect, useState } from "react";
import { BlueprintBackdrop } from "./components/BlueprintBackdrop";
import { TopNav } from "./components/TopNav";
import { AboutStage } from "./components/AboutStage";
import { ProductStage } from "./components/ProductStage";
import { DocPage } from "./components/DocPage";
import { parseGuideSlug, resolveLocalizedSlug } from "./lib/docs";
import { GUIDE_AVAILABLE_SLUGS } from "./lib/guideCatalog";
import {
  detectInitialSiteLocale,
  getSiteMessages,
  saveSiteLocale,
  type SiteLocale,
} from "./lib/i18n";
import {
  buildHashRoute,
  parseHashRoute,
  type RouteState,
  type TabId,
} from "./lib/router";

export function App() {
  const [route, setRoute] = useState<RouteState>(() =>
    parseHashRoute(typeof window !== "undefined" ? window.location.hash : ""),
  );

  const [locale, setLocale] = useState<SiteLocale>(() => {
    const initialRoute = parseHashRoute(
      typeof window !== "undefined" ? window.location.hash : "",
    );
    const routeLocale =
      initialRoute.tab === "doc" && initialRoute.docSlug
        ? parseGuideSlug(initialRoute.docSlug).locale
        : null;
    return detectInitialSiteLocale(routeLocale);
  });

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    const onHashChange = () => {
      const nextRoute = parseHashRoute(window.location.hash);
      setRoute(nextRoute);
      if (nextRoute.tab === "doc" && nextRoute.docSlug) {
        const docLocale = parseGuideSlug(nextRoute.docSlug).locale;
        setLocale(docLocale);
        saveSiteLocale(docLocale);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = useCallback(
    (tab: TabId, docSlug?: string) => {
      const resolvedDocSlug =
        tab === "doc" && !docSlug
          ? resolveLocalizedSlug("README.md", locale, GUIDE_AVAILABLE_SLUGS)
          : docSlug;
      const nextHash = buildHashRoute(tab, resolvedDocSlug);
      if (window.location.hash !== nextHash) {
        window.location.hash = nextHash;
      } else {
        setRoute(parseHashRoute(nextHash));
      }
      if (typeof window !== "undefined") {
        window.scrollTo(0, 0);
      }
    },
    [locale],
  );

  const handleChangeLocale = useCallback(
    (nextLocale: SiteLocale) => {
      setLocale(nextLocale);
      saveSiteLocale(nextLocale);

      if (route.tab === "doc") {
        const logicalSlug = route.docSlug
          ? parseGuideSlug(route.docSlug).logicalSlug
          : "README.md";
        const targetSlug = resolveLocalizedSlug(
          logicalSlug,
          nextLocale,
          GUIDE_AVAILABLE_SLUGS,
        );
        const nextHash = buildHashRoute("doc", targetSlug);
        if (window.location.hash !== nextHash) {
          window.location.hash = nextHash;
        }
      }
    },
    [route.docSlug, route.tab],
  );

  const deploymentDocSlug = resolveLocalizedSlug(
    "qone-server-deployment.md",
    locale,
    GUIDE_AVAILABLE_SLUGS,
  );
  const messages = getSiteMessages(locale);

  return (
    <div className="relative flex min-h-screen flex-col bg-surface-chrome text-ink-primary">
      <BlueprintBackdrop />
      <TopNav
        activeTab={route.tab}
        locale={locale}
        onNavigate={(tab) => navigate(tab)}
        onChangeLocale={handleChangeLocale}
      />

      <main className="relative z-10 flex-1">
        {route.tab === "doc" ? (
          <DocPage
            docSlug={route.docSlug}
            locale={locale}
            onSelectDoc={(slug) => navigate("doc", slug)}
          />
        ) : route.tab === "about" ? (
          <AboutStage
            locale={locale}
            onNavigate={(tab) => navigate(tab)}
          />
        ) : (
          <ProductStage
            tab={route.tab}
            locale={locale}
            deploymentDocSlug={deploymentDocSlug}
            onOpenDeploymentDoc={() => navigate("doc", deploymentDocSlug)}
            onOpenServer={() => navigate("server")}
          />
        )}
      </main>

      <footer className="relative z-10 border-t border-border-subtle bg-surface-chrome/80 py-5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 font-mono text-[11px] text-ink-subtle sm:px-6">
          <span>{messages.footerTagline}</span>
          <span>{messages.footerLicense}</span>
        </div>
      </footer>
    </div>
  );
}
