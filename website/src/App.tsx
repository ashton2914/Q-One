import { useCallback, useEffect, useState } from "react";
import { BlueprintBackdrop } from "./components/BlueprintBackdrop";
import { TopNav } from "./components/TopNav";
import { ProductStage } from "./components/ProductStage";
import { DocPage } from "./components/DocPage";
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

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = useCallback((tab: TabId, docSlug?: string) => {
    const nextHash = buildHashRoute(tab, docSlug);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    } else {
      setRoute(parseHashRoute(nextHash));
    }
  }, []);

  return (
    <div className="relative flex min-h-screen flex-col bg-surface-chrome text-ink-primary">
      <BlueprintBackdrop />
      <TopNav activeTab={route.tab} onNavigate={(tab) => navigate(tab)} />

      <main className="relative z-10 flex-1">
        {route.tab === "doc" ? (
          <DocPage
            docSlug={route.docSlug}
            onSelectDoc={(slug) => navigate("doc", slug)}
          />
        ) : (
          <ProductStage
            tab={route.tab}
            onOpenDeploymentDoc={() =>
              navigate("doc", "qone-server-deployment.md")
            }
          />
        )}
      </main>

      <footer className="relative z-10 border-t border-border-subtle bg-surface-chrome/80 py-5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 font-mono text-[11px] text-ink-subtle sm:px-6">
          <span>Q-One — Quality in One</span>
          <span>MIT License</span>
        </div>
      </footer>
    </div>
  );
}
