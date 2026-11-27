import { useCallback, useEffect, useState } from 'react';

/**
 * Tracks and toggles fullscreen state, using the Electron IPC bridge when
 * available and the browser Fullscreen API otherwise.
 */
export function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const electronAPI = window.electronAPI;

    if (electronAPI) {
      let cancelled = false;
      electronAPI.fullscreen
        .getState()
        .then(state => {
          if (!cancelled) setIsFullscreen(state.isFullScreen);
        })
        .catch(error => console.warn('Could not read fullscreen state:', error));

      const unsubscribe = electronAPI.fullscreen.onFullscreenChanged((_event, value) => {
        setIsFullscreen(value);
      });

      return () => {
        cancelled = true;
        unsubscribe?.();
      };
    }

    const handleChange = () => setIsFullscreen(!!document.fullscreenElement);
    handleChange();
    document.addEventListener('fullscreenchange', handleChange);
    return () => document.removeEventListener('fullscreenchange', handleChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      const electronAPI = window.electronAPI;
      if (electronAPI) {
        await electronAPI.fullscreen.setFullscreen(!isFullscreen);
      } else if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (error) {
      console.warn('Fullscreen not supported or failed:', error);
    }
  }, [isFullscreen]);

  return { isFullscreen, toggleFullscreen };
}
