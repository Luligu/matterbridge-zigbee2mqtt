/**
 * @file src/publishCache.ts
 * @description Batches Zigbee commands and tracks feedback suppression.
 * @author Luca Liguori
 * @created 2026-11-30
 * @version 1.0.0
 * @license Apache-2.0
 *
 * Copyright 2026 Luca Liguori.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { MatterbridgeEndpoint } from 'matterbridge';
import { CYAN, db, debugStringify, rs } from 'matterbridge/logger';
import { ColorControl, LevelControl, OnOff } from 'matterbridge/matter/clusters';
import { isValidArray, isValidNumber, isValidObject } from 'matterbridge/utils';

import type { ZigbeeEntity } from './entity.js';
import type { Payload } from './payloadTypes.js';

/**
 * Batches pending commands and tracks which incoming attributes to suppress after publication.
 */
export class PublishCache {
  /** Merged Zigbee2MQTT payload waiting to be published. */
  public cachePayload: Payload = {};

  /** Timer for publishing the queued payload. */
  public cachePublishTimeout: NodeJS.Timeout | undefined = undefined;

  /** Delay in milliseconds after the most recent command before publishing the queued payload. */
  public cachePublishTimeoutTime = 100;

  /** Timer for ending feedback suppression after publishing the queued payload. */
  public noUpdateTimeout: NodeJS.Timeout | undefined = undefined;

  /** Duration in milliseconds of feedback suppression after publishing the queued payload. */
  public noUpdateTimeoutTime = 2000;

  /** Whether incoming Zigbee2MQTT updates are currently suppressed. */
  public noUpdate = false;

  /** Payload keys to suppress while `noUpdate` is active. When undefined, suppress the entire update. */
  public noUpdateKeys: string[] | undefined = undefined;

  /** Whether to include a valid command transition time in the Zigbee2MQTT payload. */
  public transition = false;

  /**
   * Creates the command cache for one Zigbee entity.
   *
   * @param {ZigbeeEntity} entity - The entity that owns the cache.
   */
  constructor(private readonly entity: ZigbeeEntity) {}

  /**
   * Formats the entity name for cache logs.
   *
   * @returns {string} The formatted entity name.
   */
  private formatEntityName(): string {
    return `${this.entity.ien}${this.entity.entityName}${rs}${db}`;
  }

  /**
   * Collects the payload keys to suppress during the feedback window for a published payload.
   *
   * When turning a light off, Zigbee2MQTT may still report `state: 'ON'` with fading light
   * attributes (such as `brightness: 1`) during the transition, so those keys are suppressed
   * alongside the published `state` key.
   *
   * @param {Payload} payload - The payload being published.
   * @returns {string[]} The deduplicated keys to suppress.
   */
  private getNoUpdateKeys(payload: Payload): string[] {
    const keys = new Set<string>([...(this.noUpdateKeys ?? []), ...Object.keys(payload)]);
    for (const [key, value] of Object.entries(payload)) {
      if ((key === 'state' || key.startsWith('state_')) && value === 'OFF') {
        const postfix = key.slice('state'.length);
        for (const attribute of ['brightness', 'color_temp', 'color', 'color_mode']) {
          keys.add(attribute + postfix);
        }
      }
    }
    return [...keys];
  }

  /**
   * Cancel pending publication and feedback timers.
   */
  clearTimers(): void {
    clearTimeout(this.cachePublishTimeout);
    this.cachePublishTimeout = undefined;
    clearTimeout(this.noUpdateTimeout);
    this.noUpdateTimeout = undefined;
  }

  /**
   * Publish the cached commands with a delay of 100ms to group multiple commands into one.
   * It optimizes the number of messages sent to the MQTT broker for huge scenes on the controller.
   *
   * @param {string} command - The command to publish, defaults to 'unknown'
   * @param {Payload} payload - The optional payload to add to the cached publish payload
   * @param {number} transitionTime - The optional transition time to add to the cached publish payload
   */
  publish(command: string = 'unknown', payload?: Payload, transitionTime?: number | null): void {
    // Drop the cached value for the other color mode so it cannot override the latest color command.
    if (payload) {
      if (command === 'moveToColorTemperature') {
        for (const key of Object.keys(payload)) {
          if (key === 'color_temp' || key.startsWith('color_temp_')) {
            // oxlint-disable-next-line typescript/no-dynamic-delete
            delete this.cachePayload['color' + key.slice('color_temp'.length)];
          }
        }
      } else if (command === 'moveToColor' || command === 'moveToHueAndSaturation' || command === 'moveToHue' || command === 'moveToSaturation') {
        for (const key of Object.keys(payload)) {
          if (key === 'color' || key.startsWith('color_')) {
            // oxlint-disable-next-line typescript/no-dynamic-delete
            delete this.cachePayload['color_temp' + key.slice('color'.length)];
          }
        }
      }
      // Merge the new payload into the cache payload
      this.cachePayload = { ...this.cachePayload, ...payload };
    }
    // zigbee2mqtt transition is in seconds (also 0.1) and Matter transition is in tenths of seconds, so we convert it to zigbee2mqtt transition and we only add it if the transition is enabled and the transition time is valid
    if (this.transition && transitionTime && transitionTime / 10 >= 0) this.cachePayload['transition'] = transitionTime / 10;
    clearTimeout(this.cachePublishTimeout);
    this.cachePublishTimeout = setTimeout(() => {
      clearTimeout(this.cachePublishTimeout);
      this.cachePublishTimeout = undefined;
      if (isValidObject(this.cachePayload, 1)) this.entity.publishCommand(command, this.entity.entityName, this.cachePayload);
      this.noUpdate = true;
      this.noUpdateKeys = this.getNoUpdateKeys(this.cachePayload);
      this.cachePayload = {};
      this.entity.log.debug(`No update for 2 seconds to allow the device ${this.formatEntityName()} to update its state`);
      clearTimeout(this.noUpdateTimeout);
      this.noUpdateTimeout = setTimeout(() => {
        clearTimeout(this.noUpdateTimeout);
        this.noUpdateTimeout = undefined;
        this.noUpdate = false;
        this.noUpdateKeys = undefined;
        this.entity.log.debug(`No update is now reset for the device ${this.formatEntityName()}`);
      }, this.noUpdateTimeoutTime).unref();
    }, this.cachePublishTimeoutTime).unref();
  }

  /**
   * Send the cached payload immediately and restart feedback suppression
   *
   * @param {string} command - The command name used when publishing the cached payload.
   * @returns {void} Clears the cache and starts a new feedback timer.
   */
  flushAndSend(command: string = 'unknown'): void {
    this.clearTimers();
    if (isValidObject(this.cachePayload, 1)) this.entity.publishCommand(command, this.entity.entityName, this.cachePayload);
    this.noUpdate = true;
    this.noUpdateKeys = this.getNoUpdateKeys(this.cachePayload);
    this.cachePayload = {};
    this.noUpdateTimeout = setTimeout(() => {
      this.noUpdateTimeout = undefined;
      this.noUpdate = false;
      this.noUpdateKeys = undefined;
    }, this.noUpdateTimeoutTime).unref();
  }

  /**
   * Set the light attributes in the cache payload reading the clusters attributes.
   * It is used when turning on the light to send the current stored attributes in one message.
   *
   * @param {MatterbridgeEndpoint} endpoint - The endpoint to get the attributes from
   * @param {string} postfix - The postfix to add to the attribute names in the payload (e.g. '', '_1', '_2', etc.)
   */
  setAttributes(endpoint: MatterbridgeEndpoint, postfix?: string): void {
    // We need to add the cluster attributes if we are turning on the light and it was off
    const brightness = endpoint.hasAttributeServer(LevelControl.id, 'currentLevel') ? endpoint.getAttribute(LevelControl.id, 'currentLevel') : undefined;
    // zigbee2mqtt brightness and Matter currentLevel share the range 1-254 (see the brightness converter)
    if (isValidNumber(brightness, 1, 254)) this.cachePayload['brightness' + (postfix ?? '')] = brightness;
    const color_temp =
      endpoint.hasClusterServer(ColorControl.id) &&
      endpoint.hasAttributeServer(ColorControl.id, 'colorTemperatureMireds') &&
      endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.ColorTemperatureMireds
        ? endpoint.getAttribute(ColorControl.id, 'colorTemperatureMireds')
        : undefined;
    if (isValidNumber(color_temp)) this.cachePayload['color_temp' + (postfix ?? '')] = color_temp;
    const hs_color =
      endpoint.hasClusterServer(ColorControl.id) &&
      endpoint.hasAttributeServer(ColorControl.id, 'currentHue') &&
      endpoint.hasAttributeServer(ColorControl.id, 'currentSaturation') &&
      endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentHueAndCurrentSaturation
        ? [Math.round((endpoint.getAttribute(ColorControl.id, 'currentHue') / 254) * 360), Math.round((endpoint.getAttribute(ColorControl.id, 'currentSaturation') / 254) * 100)]
        : undefined;
    if (isValidArray(hs_color, 2)) {
      this.cachePayload['color' + (postfix ?? '')] = { h: hs_color[0], s: hs_color[1] };
    }
    const xy_color =
      endpoint.hasClusterServer(ColorControl.id) &&
      endpoint.hasAttributeServer(ColorControl.id, 'currentX') &&
      endpoint.hasAttributeServer(ColorControl.id, 'currentY') &&
      endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentXAndCurrentY
        ? [
            // Matter 1.6.1 Application Cluster § 3.2.7.5 and § 3.2.7.6: x = CurrentX / 65536 and y = CurrentY / 65536. Rounded like the color commands.
            Math.round((endpoint.getAttribute(ColorControl.id, 'currentX') / 65536) * 10000) / 10000,
            Math.round((endpoint.getAttribute(ColorControl.id, 'currentY') / 65536) * 10000) / 10000,
          ]
        : undefined;
    if (isValidArray(xy_color, 2)) this.cachePayload['color' + (postfix ?? '')] = { x: xy_color[0], y: xy_color[1] };
    const lookupColorMode = [
      'CurrentHueAndCurrentSaturation',
      'CurrentXAndCurrentY',
      'ColorTemperatureMireds',
      'EnhancedCurrentHueAndCurrentSaturation',
      'Brightness',
      'OnOff',
      'Unknown',
    ];
    let colorMode = 6;
    if (endpoint.hasClusterServer(ColorControl.id)) {
      colorMode = endpoint.getAttribute(ColorControl.id, 'colorMode');
    } else if (endpoint.hasClusterServer(LevelControl.id)) {
      colorMode = 4;
    } else if (endpoint.hasClusterServer(OnOff.id)) {
      colorMode = 5;
    }
    this.entity.log.debug(`Set attributes called for ${this.formatEntityName()} colorMode ${CYAN}${lookupColorMode[colorMode]}${db} payload ${debugStringify(this.cachePayload)}`);
  }
}
