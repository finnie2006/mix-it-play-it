import { FaderMapping, SettingsService, SpeakerMuteConfig } from './settingsService';
import { RadioSoftwareConfig } from './settingsService';
import { BridgeClient, bridgeClient } from './bridgeClient';
import { IntegrationStateService, integrationStateService } from './integrationStateService';

export interface FaderState {
  channel: number;
  value: number;
  isActive: boolean;
  lastTriggered?: number;
  commandExecuted: boolean;
  muted?: boolean; // Track mute state
}

export class FaderMappingService {
  private faderStates: Map<number, FaderState> = new Map();
  private mappings: FaderMapping[] = [];
  private radioConfig: RadioSoftwareConfig | null = null;
  private speakerMuteConfig: SpeakerMuteConfig | null = null;
  private isSpeakerMuted: boolean = false;
  private statusUpdateCallback?: (channel: number, isActive: boolean, commandExecuted: boolean) => void;

  constructor(
    private readonly bridge: BridgeClient = bridgeClient,
    private readonly integrationState: IntegrationStateService = integrationStateService,
  ) {
    this.loadSettings();
    this.bridge.subscribe(message => {
      if (message.type === 'radio_command_result') {
        if (message.success) {
          console.log(`✅ Radio command executed successfully: ${message.command}`);
        } else {
          console.error(`❌ Radio command failed: ${message.command} - ${message.error}`);
        }
      }
    });
    // The bridge forgets the radio config when it restarts, so send it on every (re)connect
    this.bridge.onOpen(() => this.sendRadioConfigToBridge());
    this.bridge.start();
  }

  private sendRadioConfigToBridge() {
    if (this.radioConfig && this.bridge.send({ type: 'radio_config', config: this.radioConfig })) {
      console.log('📻 Sent radio config to bridge server');
    }
  }

  private loadSettings() {
    const settings = SettingsService.loadSettings();
    this.mappings = settings.faderMappings.filter(m => m.enabled);
    this.radioConfig = settings.radioSoftware.enabled ? settings.radioSoftware : null;
    this.speakerMuteConfig = settings.speakerMute.enabled ? settings.speakerMute : null;
    console.log(`🎚️ Loaded ${this.mappings.length} active fader mappings`);
    
    if (this.speakerMuteConfig) {
      console.log(`🔇 Speaker mute enabled for channels: ${this.speakerMuteConfig.triggerChannels.join(', ')}`);
    }

    // Send updated config to bridge if connected
    this.sendRadioConfigToBridge();
    this.integrationState.sendCompanionConfig(settings.companion);
    if (!this.speakerMuteConfig) {
      this.integrationState.update({ onAir: false, speakerMuted: false });
    }
  }

  public reloadSettings() {
    this.loadSettings();
  }

  public onStatusUpdate(callback: (channel: number, isActive: boolean, commandExecuted: boolean) => void) {
    this.statusUpdateCallback = callback;
  }

  public processFaderUpdate(channel: number, value: number) {
    // Update fader state
    const currentState = this.faderStates.get(channel) || {
      channel,
      value: 0,
      isActive: false,
      commandExecuted: false,
      muted: false
    };

    const previousValue = currentState.value;
    currentState.value = value;
    // Store before the speaker-mute check: it reads faderStates, and must see a
    // channel's very first update (e.g. a mic that is already open at startup).
    this.faderStates.set(channel, currentState);

    // Process speaker mute logic
    this.processSpeakerMute();

    // Find mappings for this channel (using name-based or position-based matching)
    const relevantMappings = this.mappings.filter(mapping => {
      const mappingChannel = this.getMappingChannelByName(mapping);
      
      if (mapping.isStereo) {
        return channel === mappingChannel; // Only consider the primary channel for stereo mappings
      }
      return channel === mappingChannel;
    });

    let isActive = false;
    let commandExecuted = false;

    for (const mapping of relevantMappings) {
      // Check for fade up trigger
      const shouldTriggerFadeUp = this.shouldTriggerFadeUp(mapping, channel, value, previousValue);
      
      // Check for fade down trigger
      const shouldTriggerFadeDown = this.shouldTriggerFadeDown(mapping, channel, value, previousValue);

      // --- Listen to mute logic ---
      let isMuted = false;
      if (mapping.listenToMute) {
        if (typeof currentState.muted === 'boolean') {
          isMuted = currentState.muted;
        }
      }

      if (shouldTriggerFadeUp) {
        // If listenToMute is enabled and currently muted, do NOT run the start command
        if (!(mapping.listenToMute && isMuted)) {
          console.log(`🎚️ Triggering fade UP mapping for channel ${channel}: ${mapping.command}`);
          this.executeCommand(mapping.command);
          commandExecuted = true;
          currentState.lastTriggered = Date.now();
        } else {
          console.log(`⏸️ Fade UP ignored for channel ${channel} (muted, listenToMute enabled)`);
        }
      }

      if (shouldTriggerFadeDown && mapping.fadeDownCommand) {
        console.log(`🎚️ Triggering fade DOWN mapping for channel ${channel}: ${mapping.fadeDownCommand}`);
        this.executeCommand(mapping.fadeDownCommand);
        commandExecuted = true;
        currentState.lastTriggered = Date.now();
      }

      // Check if fader is above threshold (active state)
      if (value >= mapping.threshold) {
        isActive = true;
      }
    }

    currentState.isActive = isActive;
    currentState.commandExecuted = commandExecuted;
    this.faderStates.set(channel, currentState);

    // Notify status update
    if (this.statusUpdateCallback && relevantMappings.length > 0) {
      this.statusUpdateCallback(channel, isActive, commandExecuted);
    }
  }

  private shouldTriggerFadeUp(mapping: FaderMapping, channel: number, currentValue: number, previousValue: number): boolean {
    // Only trigger when crossing the threshold upwards
    const wasAboveThreshold = previousValue >= mapping.threshold;
    const isAboveThreshold = currentValue >= mapping.threshold;

    // Trigger when going from below threshold to above threshold
    return !wasAboveThreshold && isAboveThreshold;
  }

  private shouldTriggerFadeDown(mapping: FaderMapping, channel: number, currentValue: number, previousValue: number): boolean {
    if (!mapping.fadeDownThreshold || !mapping.fadeDownCommand) {
      return false;
    }

    // Only trigger when crossing the fade down threshold downwards
    const wasAboveFadeDownThreshold = previousValue >= mapping.fadeDownThreshold;
    const isBelowFadeDownThreshold = currentValue < mapping.fadeDownThreshold;

    // Trigger when going from above fade down threshold to below fade down threshold
    return wasAboveFadeDownThreshold && isBelowFadeDownThreshold;
  }

  private async executeCommand(command: string) {
    if (!this.radioConfig) {
      console.warn('⚠️ Radio software not configured, cannot execute command');
      return;
    }

    try {
      console.log(`📻 Executing ${this.radioConfig.type} command: ${command}`);
      console.log(`📻 Target: ${this.radioConfig.host}:${this.radioConfig.port}`);

      await this.sendRadioCommandThroughBridge(command);

    } catch (error) {
      console.error('❌ Failed to execute radio command:', error);
    }
  }

  private async sendRadioCommandThroughBridge(command: string): Promise<void> {
    if (!this.bridge.send({ type: 'radio_command', command })) {
      throw new Error('Bridge connection not available');
    }
    console.log(`🌐 Sent command to bridge: ${command}`);
  }

  private processSpeakerMute() {
    if (!this.speakerMuteConfig) return;

    // Get effective trigger channels (supporting name-based mapping)
    const effectiveTriggerChannels = this.getEffectiveSpeakerMuteTriggerChannels();

    // Check if any trigger channels are above threshold AND not muted
    const shouldMute = effectiveTriggerChannels.some(channel => {
      const state = this.faderStates.get(channel);
      // Only trigger if channel is above threshold AND not muted
      return state && state.value >= this.speakerMuteConfig!.threshold && !state.muted;
    });
    this.integrationState.update({ onAir: shouldMute });

    // Only send command if mute state has changed. The state is only updated when the
    // command actually went out, so a dropped command is retried on the next fader update.
    if (shouldMute !== this.isSpeakerMuted) {
      if (shouldMute) {
        console.log(`🔇 Muting speakers - mic channels active (channels: ${effectiveTriggerChannels.join(', ')})`);
      } else {
        console.log(`🔊 Unmuting speakers - no mic channels active`);
      }
      if (this.sendSpeakerMuteCommand(shouldMute)) {
        this.isSpeakerMuted = shouldMute;
        this.integrationState.update({ speakerMuted: shouldMute });
      }
    }
  }

  /** Returns true when the new state took effect (sent, or indicator-only mode). */
  private sendSpeakerMuteCommand(mute: boolean): boolean {
    if (!this.speakerMuteConfig) return false;

    // If mute type is 'none', don't send any OSC command (indicator only)
    if (this.speakerMuteConfig.muteType === 'none') {
      console.log(`🔇 Speaker mute in indicator-only mode - no command sent (state: ${mute ? 'muted' : 'unmuted'})`);
      return true;
    }

    let oscCommand: { address: string; args: { type: string; value: number | string }[] };

    if (this.speakerMuteConfig.muteType === 'bus') {
      // Bus mute: /bus/1/mix/on with 0 (mute) or 1 (unmute)
      oscCommand = {
        address: `/bus/${this.speakerMuteConfig.busNumber || 1}/mix/on`,
        args: [{ type: 'i', value: mute ? 0 : 1 }]
      };
    } else {
      // Mute group: /config/mute/1 with 1 (activate) or 0 (deactivate)
      oscCommand = {
        address: `/config/mute/${this.speakerMuteConfig.muteGroupNumber || 1}`,
        args: [{ type: 'i', value: mute ? 1 : 0 }]
      };
    }

    const message = {
      type: 'osc',
      address: oscCommand.address,
      args: oscCommand.args
    };

    if (!this.bridge.send(message)) return false;
    console.log(`🔇 Sent speaker ${mute ? 'mute' : 'unmute'} command: ${oscCommand.address}`);
    return true;
  }

  public getFaderState(channel: number): FaderState | undefined {
    return this.faderStates.get(channel);
  }

  public getActiveMappings(): FaderMapping[] {
    return this.mappings;
  }

  public getAllMappings(): FaderMapping[] {
    return this.mappings;
  }

  public isChannelMapped(channel: number): boolean {
    return this.mappings.some(mapping => {
      const mappingChannel = this.getMappingChannelByName(mapping);
      
      if (mapping.isStereo) {
        return channel === mappingChannel || channel === mappingChannel + 1;
      }
      return channel === mappingChannel;
    });
  }

  public getMappingForChannel(channel: number): FaderMapping | undefined {
    return this.mappings.find(mapping => {
      const mappingChannel = this.getMappingChannelByName(mapping);
      
      if (mapping.isStereo) {
        return channel === mappingChannel || channel === mappingChannel + 1;
      }
      return channel === mappingChannel;
    });
  }

  public getSpeakerMuteStatus(): { enabled: boolean; isMuted: boolean; triggerChannels: number[] } {
    const effectiveChannels = this.getEffectiveSpeakerMuteTriggerChannels();
    return {
      enabled: !!this.speakerMuteConfig,
      isMuted: this.isSpeakerMuted,
      triggerChannels: effectiveChannels
    };
  }

  // NEW: Get effective trigger channels for speaker mute (supporting name-based mapping)
  private getEffectiveSpeakerMuteTriggerChannels(): number[] {
    if (!this.speakerMuteConfig) return [];

    // If following channel names, look up current positions of those names
    if (this.speakerMuteConfig.followChannelNames && this.speakerMuteConfig.triggerChannelNames) {
      const effectiveChannels: number[] = [];
      
      for (const channelName of this.speakerMuteConfig.triggerChannelNames) {
        const foundChannel = this.findChannelByName(channelName);
        if (foundChannel !== null) {
          effectiveChannels.push(foundChannel);
        } else {
          console.warn(`⚠️ Speaker mute trigger channel with name "${channelName}" not found`);
        }
      }
      
      return effectiveChannels;
    }

    // Fall back to traditional channel positions
    return this.speakerMuteConfig.triggerChannels || [];
  }

  // Add this new method to process mute changes
  public processMuteUpdate(channel: number, muted: boolean) {
    // Store mute state in faderStates for use in processFaderUpdate
    const state = this.faderStates.get(channel) || { channel, value: 0, isActive: false, commandExecuted: false };
    state.muted = muted;
    this.faderStates.set(channel, state);

    // Process speaker mute logic when mute state changes
    this.processSpeakerMute();

    // Find mappings for this channel that listen to mute
    const relevantMappings = this.mappings.filter(
      mapping => mapping.listenToMute && (
        (mapping.isStereo && (channel === mapping.channel || channel === mapping.channel + 1)) ||
        (!mapping.isStereo && channel === mapping.channel)
      )
    );

    for (const mapping of relevantMappings) {
      if (muted) {
        // Mute = Stop command
        if (mapping.fadeDownCommand) {
          this.executeCommand(mapping.fadeDownCommand);
        }
      } else {
        // Unmute = Play command, but only if fader is above 0
        if (mapping.command && state.value > 0) {
          console.log(`🎚️ Unmute triggered start command for channel ${channel} (fader: ${state.value.toFixed(1)}%)`);
          this.executeCommand(mapping.command);
        } else if (mapping.command && state.value === 0) {
          console.log(`⏸️ Unmute ignored for channel ${channel} (fader at 0%)`);
        }
      }
    }
  }

  // NEW: Channel name-based mapping methods
  public findChannelByName(channelName: string): number | null {
    const channelNames = SettingsService.getAllChannelNames();
    for (const [channel, name] of Object.entries(channelNames)) {
      if (name && name.toLowerCase().trim() === channelName.toLowerCase().trim()) {
        return parseInt(channel);
      }
    }
    return null;
  }

  public getMappingChannelByName(mapping: FaderMapping): number {
    // If followChannelName is enabled, look up the current channel name dynamically
    if (mapping.followChannelName && mapping.channelName) {
      // Always get the current channel names from the mixer
      const currentChannelNames = SettingsService.getAllChannelNames();
      
      // Find which channel currently has the name we're looking for
      for (const [channelNum, currentName] of Object.entries(currentChannelNames)) {
        if (currentName && currentName.toLowerCase().trim() === mapping.channelName.toLowerCase().trim()) {
          return parseInt(channelNum);
        }
      }
      
      console.warn(`⚠️ Channel with name "${mapping.channelName}" not found, falling back to channel ${mapping.channel}`);
    }
    // Fall back to original channel number
    return mapping.channel;
  }

  public updateMappingWithChannelName(mappingId: string, channelName: string): void {
    SettingsService.updateFaderMapping(mappingId, { channelName });
    this.reloadSettings();
  }

  // NEW: Update mapping to follow channel name and cache the current name
  public setMappingFollowChannelName(mappingId: string, followChannelName: boolean, currentChannelName?: string): void {
    const updates: Partial<FaderMapping> = { 
      followChannelName,
      channelName: followChannelName ? currentChannelName : undefined
    };
    SettingsService.updateFaderMapping(mappingId, updates);
    this.reloadSettings();
  }

  // NEW: Refresh channel names for all mappings that follow channel names
  // Note: With dynamic lookup in getMappingChannelByName, this method is largely obsolete
  // but kept for compatibility and potential future use
  public refreshFollowedChannelNames(): void {
    // Since we now do dynamic lookups, we don't need to update cached names
    // The getMappingChannelByName method will always find the current channel with the target name
    console.log('🔄 Channel name mappings use dynamic lookup - no refresh needed');
  }
}

// Create singleton instance
export const faderMappingService = new FaderMappingService();
