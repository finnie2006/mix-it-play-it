import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useState, useEffect } from "react";
import { LoadingScreen } from "@/components/LoadingScreen";
import Index from "./pages/Index";
import { TitleBar, hasCustomTitleBar } from "@/components/TitleBar";
import { ErrorBoundary } from "@/components/ErrorBoundary";

const LOADING_SCREEN_DURATION_MS = 3000;

const App = () => {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setIsLoading(false), LOADING_SCREEN_DURATION_MS);
    return () => clearTimeout(timer);
  }, []);

  const page = (
    <>
      <LoadingScreen isVisible={isLoading} />
      <Toaster />
      {/* Single-page app: no router needed. The boundary keeps an error from leaving an empty window */}
      <ErrorBoundary>
        <Index />
      </ErrorBoundary>
    </>
  );

  return (
    <TooltipProvider>
      {hasCustomTitleBar ? (
        // Own title bar on top; the page scrolls below it
        <div className="flex h-screen flex-col [--titlebar-h:2rem]">
          <TitleBar />
          <div className="relative min-h-0 flex-1 overflow-auto">{page}</div>
        </div>
      ) : (
        page
      )}
    </TooltipProvider>
  );
};

export default App;
