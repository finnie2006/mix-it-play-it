// Texts of the dialogs the main process shows itself, in the language of the page.
// Until the page has said which language it shows, the system language decides.
import { app } from 'electron';

const TEXTS = {
  en: {
    onAirTitle: 'Something is on air',
    onAirDetail: 'Closing X-Air Radio Control stops the players and carts that are playing now.',
    keepRunning: 'Keep running',
    closeAnyway: 'Close anyway',
    portBusyTitle: 'The bridge port is in use',
    portBusyDetail: 'Another program uses port {port}, which X-Air Radio Control needs to talk to the mixer. ' +
      'Close that program and choose Try again. Without it the app runs, but cannot reach the mixer.',
    noFreePortDetail: 'Port {port} and the ports {from} to {to} are all in use by other programs, so the bridge cannot start. ' +
      'Close one of those programs and choose Try again. Without it the app runs, but cannot reach the mixer.',
    tryAgain: 'Try again',
    continueWithoutMixer: 'Continue without mixer',
    quit: 'Quit',
  },
  nl: {
    onAirTitle: 'Er is iets on air',
    onAirDetail: 'Als je X-Air Radio Control sluit, stoppen de spelers en carts die nu spelen.',
    keepRunning: 'Laten draaien',
    closeAnyway: 'Toch sluiten',
    portBusyTitle: 'De bridge-poort is bezet',
    portBusyDetail: 'Een ander programma gebruikt poort {port}, die X-Air Radio Control nodig heeft om met de mixer te praten. ' +
      'Sluit dat programma en kies Opnieuw proberen. Zonder de poort draait de app wel, maar zonder mixer.',
    noFreePortDetail: 'Poort {port} en de poorten {from} tot en met {to} zijn allemaal bezet door andere programma\'s, dus de bridge kan niet starten. ' +
      'Sluit een van die programma\'s en kies Opnieuw proberen. Zonder de poort draait de app wel, maar zonder mixer.',
    tryAgain: 'Opnieuw proberen',
    continueWithoutMixer: 'Doorgaan zonder mixer',
    quit: 'Afsluiten',
  },
};

let language = null;

/** Called with the language the page shows ('en' or 'nl'). */
export function setMainLanguage(value) {
  if (typeof value === 'string' && value in TEXTS) language = value;
}

function currentLanguage() {
  if (language) return language;
  try {
    return app.getLocale().toLowerCase().startsWith('nl') ? 'nl' : 'en';
  } catch {
    return 'en';
  }
}

export function mainText(key, values = {}) {
  const text = TEXTS[currentLanguage()][key] ?? TEXTS.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match));
}
