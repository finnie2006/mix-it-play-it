import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useState, useEffect } from "react";
import { LoadingScreen } from "@/components/LoadingScreen";
import Index from "./pages/Index";

const LOADING_SCREEN_DURATION_MS = 3000;

const App = () => {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setIsLoading(false), LOADING_SCREEN_DURATION_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <TooltipProvider>
      <LoadingScreen isVisible={isLoading} />
      <Toaster />
      {/* Single-page app: no router needed */}
      <Index />
    </TooltipProvider>
  );
};

export default App;
