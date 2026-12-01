import { createRoot } from 'react-dom/client';
import { TooltipProvider } from '@/components/ui/tooltip';
import { BridgeClient } from '@/services/bridgeClient';
import { RemoteDashboard } from './RemoteDashboard';
import { bridgeAddress } from './bridgeAddress';
import '../index.css';
import { initLanguage } from '@/i18n/i18n';

initLanguage();

// The browser dashboard served by the bridge at /dashboard (view only)
const { host, port, token } = bridgeAddress(window.location, import.meta.env.DEV);
const bridge = new BridgeClient();
bridge.configure({ host, port, token, params: { view: 'dashboard' } });
const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(host);

createRoot(document.getElementById('root')!).render(
  <TooltipProvider>
    <RemoteDashboard bridge={bridge} hasToken={!!token} isLocal={isLocal} />
  </TooltipProvider>,
);
