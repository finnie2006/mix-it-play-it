import { BridgeClient, BridgeMessage, bridgeClient } from './bridgeClient';

export interface Scene {
  id: number; // Scene slot number (0-63 for X-Air)
  name: string;
  description?: string;
  timestamp?: number;
  isCustom?: boolean; // Whether it's a user-saved scene
}

export interface SceneMetadata {
  scenes: Scene[];
  currentScene?: number;
  lastUpdated: string;
}

const SCENE_COUNT = 64;
const isValidSceneId = (id: unknown): id is number =>
  typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < SCENE_COUNT;

export class SceneService {
  private sceneListeners: Set<(scenes: Scene[]) => void> = new Set();
  private currentSceneListeners: Set<(sceneId: number) => void> = new Set();
  private scenes: Scene[] = [];
  private currentSceneId: number | null = null;

  constructor(private readonly bridge: BridgeClient = bridgeClient) {
    this.bridge.subscribe(message => this.handleMessage(message));
    // Ask for the scene list on every (re)connect
    this.bridge.onOpen(() => this.requestSceneList());
    this.bridge.start();
  }

  private handleMessage(message: BridgeMessage) {
    if (message.type === 'scene_list') {
      this.scenes = message.scenes || [];
      this.notifySceneListeners();
    } else if (message.type === 'current_scene' || message.type === 'scene_loaded') {
      if (isValidSceneId(message.sceneId)) {
        this.currentSceneId = message.sceneId;
        this.notifyCurrentSceneListeners(message.sceneId);
      }
    } else if (message.type === 'scene_saved') {
      // Refresh scene list to get updated metadata
      this.requestSceneList();
    }
  }

  // Request the list of available scenes from the mixer
  public requestSceneList() {
    this.bridge.send({ type: 'get_scene_list' });
  }

  // Load a scene by ID. Callers must have asked the user for confirmation.
  public async loadScene(sceneId: number): Promise<void> {
    if (!isValidSceneId(sceneId)) throw new Error(`Invalid scene slot: ${sceneId}`);
    console.log(`🎬 Loading scene ${sceneId}`);
    await this.bridge.request(
      { type: 'load_scene', sceneId },
      reply => reply.type === 'scene_loaded' && reply.sceneId === sceneId,
    );
  }

  // Save current mixer state to a scene slot. Callers must have asked before overwriting.
  public async saveScene(sceneId: number, name?: string): Promise<void> {
    if (!isValidSceneId(sceneId)) throw new Error(`Invalid scene slot: ${sceneId}`);
    console.log(`🎬 Saving scene ${sceneId}${name ? ` as "${name}"` : ''}`);
    await this.bridge.request(
      { type: 'save_scene', sceneId, name },
      reply => reply.type === 'scene_saved' && reply.sceneId === sceneId,
    );
  }

  // Get the list of available scenes
  public getScenes(): Scene[] {
    return this.scenes;
  }

  // Get current scene ID
  public getCurrentSceneId(): number | null {
    return this.currentSceneId;
  }

  // Subscribe to scene list updates
  public onScenesUpdate(callback: (scenes: Scene[]) => void) {
    this.sceneListeners.add(callback);
    // Immediately call with current scenes
    callback(this.scenes);
    return () => this.sceneListeners.delete(callback);
  }

  // Subscribe to current scene changes
  public onCurrentSceneChange(callback: (sceneId: number) => void) {
    this.currentSceneListeners.add(callback);
    if (this.currentSceneId !== null) {
      callback(this.currentSceneId);
    }
    return () => this.currentSceneListeners.delete(callback);
  }

  private notifySceneListeners() {
    this.sceneListeners.forEach(callback => callback(this.scenes));
  }

  private notifyCurrentSceneListeners(sceneId: number) {
    this.currentSceneListeners.forEach(callback => callback(sceneId));
  }

  public disconnect() {
    this.sceneListeners.clear();
    this.currentSceneListeners.clear();
  }

}

// Singleton instance
export const sceneService = new SceneService();
