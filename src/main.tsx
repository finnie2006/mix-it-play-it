import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { colorSchemeService } from './services/colorSchemeService'
import { appearanceService } from './services/appearanceService'
import { migrateLegacyPassword } from './services/passwordService'
import { initLanguage } from './i18n/i18n'
import { APP_NAME } from './lib/appName'

// Set document title
document.title = APP_NAME;

// Page language, and tell the desktop app which one (for its own dialogs)
initLanguage();

// Initialize color scheme on app load
colorSchemeService.getCurrentScheme();
// Accent colour and interface scale of this computer
appearanceService.get();

// Older versions stored the end-user password in plain text; replace it with a hash
migrateLegacyPassword().catch(error => console.error('Password migration failed:', error));

createRoot(document.getElementById("root")!).render(<App />);
