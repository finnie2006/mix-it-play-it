/** Port 8080 is where the bridge listens unless another program holds it. */
export const DEFAULT_BRIDGE_PORT = 8080;

/**
 * Port of the bridge on this computer. The desktop app picks it at start (8080, or a free
 * port nearby when another program has 8080); in a plain browser it is the default.
 */
export const localBridgePort = (): number =>
  (typeof window !== 'undefined' && window.electronAPI?.bridgePort) || DEFAULT_BRIDGE_PORT;
