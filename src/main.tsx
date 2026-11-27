import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { colorSchemeService } from './services/colorSchemeService'
import { migrateLegacyPassword } from './services/passwordService'

// Set document title
document.title = 'X-Air Radio Control';

// Initialize color scheme on app load
colorSchemeService.getCurrentScheme();

// Older versions stored the end-user password in plain text; replace it with a hash
migrateLegacyPassword().catch(error => console.error('Password migration failed:', error));

createRoot(document.getElementById("root")!).render(<App />);
