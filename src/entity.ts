/**
 * @file src/entity.ts
 * @description Shared behavior for Zigbee devices and groups.
 * @author Luca Liguori
 * @created 2023-12-29
 * @version 3.4.1
 * @license Apache-2.0
 *
 * Copyright 2023, 2024, 2025, 2026, 2027 Luca Liguori.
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

import EventEmitter from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

import { type CommandHandlerData, type CommandHandlerDataMap, type DeviceTypeDefinition, type MatterbridgeEndpoint, pump, waterValve } from 'matterbridge';
import { AnsiLogger, CYAN, db, debugStringify, dn, gn, hk, idn, ign, LogLevel, or, rs, TimestampFormat, YELLOW, zb } from 'matterbridge/logger';
import {
  BridgedDeviceBasicInformation,
  ColorControl,
  DoorLock,
  LevelControl,
  OnOff,
  PowerSource,
  Thermostat,
  ValveConfigurationAndControl,
  WindowCovering,
} from 'matterbridge/matter/clusters';
import { ClusterId, getClusterNameById, type Semtag } from 'matterbridge/matter/types';
import { deepCopy, deepEqual, fireAndForget, isValidArray, isValidNumber, isValidObject, kelvinToRGB, miredToKelvin, xyColorToRgbColor, xyToHsl } from 'matterbridge/utils';

import { type ZigbeeToMatter, z2ms } from './mapping.js';
import type { ZigbeePlatform } from './module.js';
import type { Payload, PayloadValue } from './payloadTypes.js';
import type { BridgeDevice, BridgeGroup } from './zigbee2mqttTypes.js';

/**
 * Options for a cluster behavior on an endpoint.
 */
export interface BehaviorOptions {
  clusterId: ClusterId;
  options: Record<string, boolean | number | bigint | string | object | null>;
}

/**
 * Represents a Zigbee entity: a group or a device.
 *
 * @class
 * @augments {EventEmitter}
 */
export class ZigbeeEntity extends EventEmitter {
  public log: AnsiLogger;
  public serial = '';
  protected platform: ZigbeePlatform;
  public device: BridgeDevice | undefined;
  public group: BridgeGroup | undefined;
  public entityName = '';
  public isDevice = false;
  public isGroup = false;
  public actions: string[] = [];
  protected en = '';
  protected ien = '';
  public bridgedDevice: MatterbridgeEndpoint | undefined;
  public eidn = or;
  protected lastPayload: Payload = {};
  private lastSeen = 0;
  protected ignoreFeatures: string[] = [];
  protected transition = false;
  protected propertyMap = new Map<
    string,
    {
      name: string;
      type: string;
      endpoint: string;
      values?: string;
      value_min?: number;
      value_max?: number;
      unit?: string;
      category?: string;
      description?: string;
      label?: string;
      action?: string;
    }
  >();

  // We save the tag list and device types and cluster servers and clients to avoid multiple lookups
  protected readonly mutableDevice = new Map<
    string,
    {
      tagList: Semtag[];
      deviceTypes: DeviceTypeDefinition[];
      clusterServersIds: ClusterId[];
      clusterServersOptions: BehaviorOptions[];
      clusterClientsIds: ClusterId[];
      clusterClientsOptions: BehaviorOptions[];
    }
  >();

  // Cache the commands
  protected cachePayload: Payload = {};
  protected cachePublishTimeout: NodeJS.Timeout | undefined = undefined;
  protected cachePublishTimeoutTime = 100;
  protected noUpdateTimeout: NodeJS.Timeout | undefined = undefined;
  protected noUpdateTimeoutTime = 2000;
  protected thermostatTimeout: NodeJS.Timeout | undefined = undefined;
  protected thermostatTimeoutTime = 5000;

  protected composedType = '';
  protected hasEndpoints = false;
  public isRouter = false;
  protected noUpdate = false;
  protected noUpdateKeys: string[] | undefined = undefined;

  protected readonly thermostatSystemModeLookup = ['off', 'auto', '', 'cool', 'heat', '', '', 'fan_only'];

  /**
   * Creates an instance of ZigbeeEntity.
   *
   * @param {ZigbeePlatform} platform - The Zigbee platform instance.
   * @param {BridgeDevice | BridgeGroup} entity - The bridge device or group instance received from zigbee2mqtt.
   */
  constructor(platform: ZigbeePlatform, entity: BridgeDevice | BridgeGroup) {
    super();

    this.platform = platform;
    if (this.isValidDevice(entity)) {
      this.device = entity;
      this.entityName = entity.friendly_name;
      this.isDevice = true;
      this.en = dn;
      this.ien = idn;
    }
    if (this.isValidGroup(entity)) {
      this.group = entity;
      this.entityName = entity.friendly_name;
      this.isGroup = true;
      this.en = gn;
      this.ien = ign;
    }
    this.log = new AnsiLogger({
      logName: this.entityName,
      logTimestampFormat: TimestampFormat.TIME_MILLIS,
      logLevel: platform.config.debug ? LogLevel.DEBUG : platform.log.logLevel,
    });
    this.log.debug(`Created MatterEntity: ${this.entityName}`);

    this.platform.z2m.on('MESSAGE-' + this.entityName, (payload: Payload) => {
      // Check if the message is a duplicate that can be ingored cause only linkquality and last_seen have changed (action is always passed)
      const now = Date.now();
      if (
        now - this.lastSeen < 1000 * 60 &&
        deepEqual(this.lastPayload, payload, ['linkquality', 'last_seen', ...this.ignoreFeatures]) &&
        !Object.prototype.hasOwnProperty.call(this.lastPayload, 'action')
      ) {
        this.log.debug(`Skipping not changed ${platform.z2mDevicesRegistered ? 'MQTT message' : 'State update'} for accessory ${this.entityName}`);
        return;
      }
      this.lastSeen = Date.now();

      // Check and deep copy the payload
      if (deepEqual(this.lastPayload, payload, this.ignoreFeatures)) return;
      this.lastPayload = deepCopy(payload);
      if (Object.prototype.hasOwnProperty.call(this.lastPayload, 'action')) delete this.lastPayload.action;

      // Remove each key in ignoreFeatures from the payload copy
      for (const key of this.ignoreFeatures) {
        if (Object.prototype.hasOwnProperty.call(payload, key)) {
          // oxlint-disable-next-line typescript/no-dynamic-delete
          delete payload[key];
          this.log.debug(`Removed key ${CYAN}${key}${db} from payload`);
        }
      }

      if (this.bridgedDevice === undefined) {
        this.log.debug(`Skipping (no device) ${platform.z2mDevicesRegistered ? 'MQTT message' : 'State update'} for accessory ${this.entityName}`);
        return;
      }
      // Skip updates of all color attributes if state === OFF.
      // This runs before the no update window strips the published keys: after an off command the window removes state,
      // and a light that fades out (e.g. Philips Hue) reports a mid-fade brightness with state OFF that would otherwise
      // become the level the light is turned back on at.
      if ('state' in payload && payload.state === 'OFF') {
        this.log.debug(`*Skipping color attributes update (state is OFF) ${platform.z2mDevicesRegistered ? 'MQTT message' : 'State update'} for accessory ${this.entityName}`);
        for (const key of Object.keys(payload)) {
          // oxlint-disable-next-line typescript/no-dynamic-delete
          if (['brightness', 'color_temp', 'color', 'color_mode'].includes(key)) delete payload[key];
        }
      }
      if (this.noUpdate) {
        // Only skip the keys we just published (if known) so other features (e.g. power) are still updated
        if (this.noUpdateKeys) {
          for (const key of this.noUpdateKeys) {
            // oxlint-disable-next-line typescript/no-dynamic-delete
            delete payload[key];
          }
        }
        if (!this.noUpdateKeys || Object.keys(payload).length === 0) {
          this.log.debug(`Skipping (no update) ${platform.z2mDevicesRegistered ? 'MQTT message' : 'State update'} for accessory ${this.entityName}`);
          return;
        }
        this.log.debug(`Skipping (no update) keys ${CYAN}${this.noUpdateKeys.join(', ')}${db} for accessory ${this.entityName}`);
      }

      this.log.info(
        `${db}${platform.z2mDevicesRegistered ? 'MQTT message' : 'State update'} for device ${this.ien}${this.entityName}${rs}${db} payload: ${debugStringify(payload)}`,
      );

      // Parse the payload and update the accessory
      Object.entries(payload).forEach(([key, value]) => {
        // Skip null and undefined values
        if (value === undefined || value === null) return;
        if (this.bridgedDevice === undefined) return; // Typescript only check for undefined but we checked before

        // Modify voltage to battery_voltage
        // oxlint-disable-next-line no-param-reassign
        if (key === 'voltage' && this.isDevice && this.device?.power_source === 'Battery') key = 'battery_voltage';

        // Set batChargeLevel to critical if batter is less than 20%
        if (key === 'battery' && !('battery_low' in payload) && isValidNumber(value, 0, 100) && this.isDevice && this.device?.power_source === 'Battery') {
          if (value < 20) {
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Critical);
          } else if (value < 40) {
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Warning);
          } else {
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Ok);
          }
        }

        // Lookup the property in the propertyMap and ZigbeeToMatter table
        const propertyMap = this.propertyMap.get(key);
        if (propertyMap) {
          this.log.debug(
            `Payload entry ${CYAN}${key}${db} => name: ${CYAN}${propertyMap.name}${db} type: ${CYAN}${propertyMap.type === '' ? 'generic' : propertyMap.type}${db} ` +
              `endpoint: ${CYAN}${propertyMap.endpoint === '' ? 'main' : propertyMap.endpoint}${db}`,
          );
          if (propertyMap.name === 'state' && this.updateValveState(propertyMap.endpoint, value)) return;
          let z2m: ZigbeeToMatter | undefined;
          z2m = z2ms.find((z2m) => z2m.type === propertyMap?.type && z2m.property === propertyMap?.name);
          z2m ??= z2ms.find((z2m) => z2m.property === propertyMap?.name);
          if (z2m) {
            if (z2m.valueLookup && propertyMap.values && propertyMap.values !== '' && typeof value === 'string' && !propertyMap.values.includes(value)) {
              this.log.debug(`*Payload entry ${CYAN}${key}${db} value ${CYAN}${value}${db} not found in propertyMap values ${CYAN}${propertyMap.values}${db}`);
              return;
            }
            if (z2m.converter || z2m.valueLookup) {
              this.updateAttributeIfChanged(
                this.bridgedDevice,
                propertyMap === undefined || propertyMap.endpoint === '' ? undefined : propertyMap.endpoint,
                z2m.cluster,
                z2m.attribute,
                z2m.converter ? z2m.converter(value) : value,
                z2m.valueLookup,
              );
              return;
            }
          } else this.log.debug(`*Payload entry ${CYAN}${key}${db} not found in zigbeeToMatter converter`);
        } else this.log.debug(`*Payload entry ${CYAN}${key}${db} not found in propertyMap`);

        // Switch actions on the endpoints
        if (key === 'action' && typeof value === 'string' && value !== '') {
          const propertyMap = this.propertyMap.get('action_' + value);
          if (propertyMap) {
            // this.log.debug(`Payload entry ${CYAN}${value}${db} => name: ${CYAN}${propertyMap.name}${db} endpoint: ${CYAN}${propertyMap.endpoint}${db} action: ${CYAN}${propertyMap.action}${db}`);
            const child = this.bridgedDevice.getChildEndpointById(propertyMap.endpoint);
            if (child?.maybeNumber)
              fireAndForget(
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion
                child.triggerSwitchEvent(propertyMap.action as 'Single' | 'Double' | 'Long', this.log),
                this.log,
                `Error triggering switch event ${propertyMap.action} on ${propertyMap.endpoint}`,
              );
          } else this.log.debug(`*Payload entry ${CYAN}${'action_' + value}${db} not found in propertyMap`);
        }

        // WindowCovering
        // Zigbee2MQTT cover: 0 = fully closed, 100 = fully open (with invert_cover = false)
        // Matter WindowCovering: 0 = fully opened, 10000 = fully closed
        if (key === 'position' && this.isDevice && isValidNumber(value, 0, 100)) {
          this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'currentPositionLiftPercent100ths', value * 100);
        }
        if (key === 'moving' && this.isDevice) {
          // Removed code for reversed covers cause it was not working properly with some covers. Furthermore, zigbee2mqtt already handles reversed covers with its invert_cover configuration.
          if (value === 'UP') {
            const status = WindowCovering.MovementStatus.Opening;
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'operationalStatus', { global: status, lift: status });
          } else if (value === 'DOWN') {
            const status = WindowCovering.MovementStatus.Closing;
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'operationalStatus', { global: status, lift: status });
          } else if (value === 'STOP') {
            const status = WindowCovering.MovementStatus.Stopped;
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'operationalStatus', { global: status, lift: status });
            const position = this.bridgedDevice.getAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths', this.log);
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'currentPositionLiftPercent100ths', position);
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'targetPositionLiftPercent100ths', position);
          }
        }
        if (key === 'motor_state' && this.isDevice) {
          // Removed code for reversed covers cause it was not working properly with some covers. Furthermore, zigbee2mqtt already handles reversed covers with its invert_cover configuration.
          if (value === 'opening') {
            const status = WindowCovering.MovementStatus.Opening;
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'operationalStatus', { global: status, lift: status });
          } else if (value === 'closing') {
            const status = WindowCovering.MovementStatus.Closing;
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'operationalStatus', { global: status, lift: status });
          } else if (value === 'stopped') {
            const status = WindowCovering.MovementStatus.Stopped;
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'operationalStatus', { global: status, lift: status });
            const position = this.bridgedDevice.getAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths', this.log);
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'currentPositionLiftPercent100ths', position);
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, WindowCovering.id, 'targetPositionLiftPercent100ths', position);
          }
        }

        // Thermostat current_heating_setpoint is published and exposed like it is current_heating_setpoint and current_cooling_setpoint
        if (key === 'current_heating_setpoint' && 'system_mode' in payload && payload['system_mode'] === 'heat' && isValidNumber(value)) {
          this.updateAttributeIfChanged(this.bridgedDevice, undefined, Thermostat.id, 'occupiedHeatingSetpoint', value * 100);
        }
        if (key === 'current_heating_setpoint' && 'system_mode' in payload && payload['system_mode'] === 'cool' && isValidNumber(value)) {
          this.updateAttributeIfChanged(this.bridgedDevice, undefined, Thermostat.id, 'occupiedCoolingSetpoint', value * 100);
        }

        // ColorControl colorTemperatureMired (clamped to value_min and value_max) and colorMode
        if (key === 'color_temp' && 'color_mode' in payload && payload['color_mode'] === 'color_temp' && isValidNumber(value)) {
          this.updateAttributeIfChanged(this.bridgedDevice, undefined, ColorControl.id, 'colorMode', ColorControl.ColorMode.ColorTemperatureMireds);
          const colorTemp = this.propertyMap.get('color_temp');
          this.updateAttributeIfChanged(
            this.bridgedDevice,
            undefined,
            ColorControl.id,
            'colorTemperatureMireds',
            Math.max(colorTemp?.value_min ?? 147, Math.min(colorTemp?.value_max ?? 500, value)),
          );
        }
        // ColorControl currentHue, currentSaturation and colorMode
        // oxfmt-ignore
        if (key === 'color' && 'color_mode' in payload && payload['color_mode'] === 'hs') {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const { hue, saturation } = value as { hue: number; saturation: number };
          if(isValidNumber(hue, 0, 360) && isValidNumber(saturation, 0, 100)) {
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, ColorControl.id, 'colorMode', ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, ColorControl.id, 'currentHue', Math.round(hue / 360 * 254));
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, ColorControl.id, 'currentSaturation', Math.round(saturation / 100 * 254));
          }
        }
        // ColorControl currentX, currentY and colorMode
        // oxfmt-ignore
        if (key === 'color' && 'color_mode' in payload && payload['color_mode'] === 'xy') {
          // not supported by Apple Home so we convert xy to hue and saturation
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const { x, y } = value as { x: number; y: number };
          if (isValidNumber(x, 0, 1) && isValidNumber(y, 0, 1)) {
            const hsl = xyToHsl(x, y);
            const rgb = xyColorToRgbColor(x, y);
            this.log.debug(`ColorControl xyToHsl ${CYAN}${x}${db} ${CYAN}${y}${db} => h ${CYAN}${hsl.h}${db} s ${CYAN}${hsl.s}${db} l ${CYAN}${hsl.l}${db}`);
            this.log.debug(`ColorControl xyToRgb ${CYAN}${x}${db} ${CYAN}${y}${db} => r ${CYAN}${rgb.r}${db} g ${CYAN}${rgb.g}${db} b ${CYAN}${rgb.b}${db}`);
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, ColorControl.id, 'colorMode', ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, ColorControl.id, 'currentHue', Math.round(hsl.h / 360 * 254));
            this.updateAttributeIfChanged(this.bridgedDevice, undefined, ColorControl.id, 'currentSaturation', Math.round(hsl.s / 100 * 254));
          }
        }
      });
    });

    this.platform.z2m.on('ONLINE-' + this.entityName, () => {
      this.log.info(`ONLINE message for device ${this.ien}${this.entityName}${rs}`);
      const device = this.bridgedDevice;
      if (device?.maybeNumber !== undefined) {
        fireAndForget(
          (async (): Promise<void> => {
            await device.setAttribute(BridgedDeviceBasicInformation.id, 'reachable', true, this.log);
            await device.triggerEvent(BridgedDeviceBasicInformation.id, 'reachableChanged', { reachableNewValue: true }, this.log);
          })(),
          this.log,
          'Error setting reachable online',
        );
      }
    });

    this.platform.z2m.on('OFFLINE-' + this.entityName, () => {
      this.log.warn(`OFFLINE message for device ${this.ien}${this.entityName}${rs}`);
      const device = this.bridgedDevice;
      if (device?.maybeNumber !== undefined) {
        fireAndForget(
          (async (): Promise<void> => {
            await device.setAttribute(BridgedDeviceBasicInformation.id, 'reachable', false, this.log);
            await device.triggerEvent(BridgedDeviceBasicInformation.id, 'reachableChanged', { reachableNewValue: false }, this.log);
          })(),
          this.log,
          'Error setting reachable offline',
        );
      }
    });
  }

  /**
   * Destroys the ZigbeeEntity instance by clearing any active timeouts.
   *
   * @remarks
   * This method is used to clean up the ZigbeeEntity instance by clearing any active timeouts for color and thermostat operations.
   * It ensures that no further actions are taken on these timeouts after the entity is destroyed.
   */
  destroy(): void {
    this.removeAllListeners();
    if (this.cachePublishTimeout) clearTimeout(this.cachePublishTimeout);
    this.cachePublishTimeout = undefined;
    if (this.thermostatTimeout) clearTimeout(this.thermostatTimeout);
    this.thermostatTimeout = undefined;
    if (this.noUpdateTimeout) clearTimeout(this.noUpdateTimeout);
    this.noUpdateTimeout = undefined;
    this.device = undefined;
    this.group = undefined;
    this.bridgedDevice = undefined;
    this.mutableDevice.clear();
    this.propertyMap.clear();
  }

  isValidDevice(entity: BridgeDevice | BridgeGroup): entity is BridgeDevice {
    return 'ieee_address' in entity;
  }
  isValidGroup(entity: BridgeDevice | BridgeGroup): entity is BridgeGroup {
    return 'id' in entity;
  }

  /**
   * Publish the cached commands with a delay of 100ms to group multiple commands into one.
   * It optimizes the number of messages sent to the MQTT broker for huge scenes on the controller.
   *
   * @param {string} command - The command to publish, defaults to 'cachedPublishLight'
   * @param {Payload} payload - The optional payload to add to the cached publish payload
   * @param {number} transitionTime - The optional transition time to add to the cached publish payload
   */
  protected cachePublish(command: string = 'unknown', payload?: Payload, transitionTime?: number | null): void {
    if (command === 'moveToColorTemperature') {
      delete this.cachePayload['color'];
    } else if (command === 'moveToColor' || command === 'moveToHueSaturation' || command === 'moveToHue' || command === 'moveToSaturation') {
      delete this.cachePayload['color_temp'];
    }

    if (payload) this.cachePayload = { ...this.cachePayload, ...payload };
    // zigbee2mqtt transition is in seconds (also 0.1) and Matter transition is in tenths of seconds, so we convert it to zigbee2mqtt transition and we only add it if the transition is enabled and the transition time is valid
    if (this.transition && transitionTime && transitionTime / 10 >= 0) this.cachePayload['transition'] = transitionTime / 10;
    clearTimeout(this.cachePublishTimeout);
    this.cachePublishTimeout = setTimeout(() => {
      clearTimeout(this.cachePublishTimeout);
      this.cachePublishTimeout = undefined;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion typescript/non-nullable-type-assertion-style
      if (isValidObject(this.cachePayload, 1)) this.publishCommand(command, (this.isGroup ? this.group?.friendly_name : this.device?.friendly_name) as string, this.cachePayload);
      this.noUpdateKeys = [...new Set([...(this.noUpdateKeys ?? []), ...Object.keys(this.cachePayload)])];
      this.cachePayload = {};
      this.noUpdate = true;
      this.log.debug(
        `No update for 2 seconds to allow the device ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} to update its state`,
      );
      clearTimeout(this.noUpdateTimeout);
      this.noUpdateTimeout = setTimeout(() => {
        clearTimeout(this.noUpdateTimeout);
        this.noUpdateTimeout = undefined;
        this.log.debug(`No update is now reset for the device ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db}`);
        this.noUpdate = false;
        this.noUpdateKeys = undefined;
      }, this.noUpdateTimeoutTime).unref();
    }, this.cachePublishTimeoutTime).unref();
  }

  /**
   * Set the light attributes in the cache payload reading the clusters attributes.
   * It is used when turning on the light to send the current stored attributes in one message.
   *
   * @param {MatterbridgeEndpoint} endpoint - The endpoint to get the attributes from
   * @param {string} postfix - The postfix to add to the attribute names in the payload (e.g. '', '_1', '_2', etc.)
   */
  protected setCachePublishAttributes(endpoint: MatterbridgeEndpoint, postfix?: string): void {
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
        ? [endpoint.getAttribute(ColorControl.id, 'currentX') / 65535, endpoint.getAttribute(ColorControl.id, 'currentY') / 65535]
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
    // v8 ignore else
    if (endpoint.hasClusterServer(ColorControl.id)) {
      colorMode = endpoint.getAttribute(ColorControl.id, 'colorMode');
    } else if (endpoint.hasClusterServer(LevelControl.id)) {
      colorMode = 4;
    } else if (endpoint.hasClusterServer(OnOff.id)) {
      colorMode = 5;
    }
    this.log.debug(
      `Set attributes called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} colorMode ${CYAN}${lookupColorMode[colorMode]}${db} payload ${debugStringify(this.cachePayload)}`,
    );
  }

  private saveCommands(command: string, data: CommandHandlerData): void {
    // v8 ignore else
    if (this.log.logLevel === LogLevel.DEBUG) {
      const filePath = path.join(this.platform.matterbridge.matterbridgePluginDirectory, this.platform.name, 'matter-commands.txt');
      fs.appendFileSync(
        filePath,
        `${new Date().toLocaleString()} - ` + data.endpoint.deviceName + ' ' + command + ' ' + JSON.stringify(data.request).replaceAll('\\"', '"') + '\n',
      );
    }
  }

  // oxfmt-ignore
  protected  onCommandHandler(data: CommandHandlerData): void {
    this.saveCommands('on', data);
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === true) {
      this.log.debug(`Command on ignored for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} already ON`);
      return;
    }
    this.log.debug(`Command on called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber}`);
    const isChildEndpoint = data.endpoint.deviceName !== this.entityName;
    this.setCachePublishAttributes(data.endpoint, isChildEndpoint ? '_' + data.endpoint.id : undefined);
    this.cachePublish('on', { ['state' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: 'ON' });
  }

  // oxfmt-ignore
  protected  offCommandHandler(data: CommandHandlerData): void {
    this.saveCommands('off', data);
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
      this.log.debug(`Command off ignored for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} already OFF`);
      return;
    }
    this.log.debug(`Command off called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber}`);
    const isChildEndpoint = data.endpoint.deviceName !== this.entityName;
    this.cachePublish('off', { ['state' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: 'OFF' });
  }

  // oxfmt-ignore
  protected  toggleCommandHandler(data: CommandHandlerData): void {
    this.saveCommands('toggle', data);
    this.log.debug(`Command toggle called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber}`);
    const isChildEndpoint = data.endpoint.deviceName !== this.entityName;
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
      this.setCachePublishAttributes(data.endpoint, isChildEndpoint ? '_' + data.endpoint.id : undefined);
      this.cachePublish('toggle', { ['state' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: 'ON' });
    } else {
      this.cachePublish('toggle', { ['state' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: 'OFF' });
    }
  }

  // oxfmt-ignore
  protected  moveToLevelCommandHandler(data: CommandHandlerDataMap['LevelControl.moveToLevel']): void {
    this.saveCommands('moveToLevel', data);
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false || data.endpoint.getAttribute(LevelControl.id, 'currentLevel') === data.request.level) {
      this.log.debug(`Command moveToLevel ignored for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} light OFF or level unchanged`);
      return;
    }
    this.log.debug(`Command moveToLevel called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} request: ${data.request.level} transition: ${data.request.transitionTime}`);
    const isChildEndpoint = data.endpoint.deviceName !== this.entityName;
    this.cachePublish('moveToLevel', { ['brightness' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: data.request.level }, data.request.transitionTime);
  }

  // oxfmt-ignore
  protected  moveToLevelWithOnOffCommandHandler(data: CommandHandlerDataMap['LevelControl.moveToLevelWithOnOff']): void {
    this.saveCommands('moveToLevelWithOnOff', data);
    this.log.debug(`Command moveToLevelWithOnOff called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} request: ${data.request.level} transition: ${data.request.transitionTime}`);
    const isChildEndpoint = data.endpoint.deviceName !== this.entityName;
    if (data.request['level'] <= (data.endpoint.getAttribute(LevelControl.id, 'minLevel') ?? 1)) {
      if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
        this.log.debug(`*Command moveToLevelWithOnOff ignored for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} light OFF`);
        return;
      }
      data.endpoint.log.debug(`Command moveToLevelWithOnOff received with level <= minLevel(${data.endpoint.getAttribute(LevelControl.id, 'minLevel')}) => turn off the light`);
      this.cachePublish('moveToLevelWithOnOff', { ['state' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: 'OFF' }, data.request.transitionTime);
    } else {
      if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
        data.endpoint.log.debug(`Command moveToLevelWithOnOff received with level > minLevel(${data.endpoint.getAttribute(LevelControl.id, 'minLevel')}) and light is off => turn on the light with attributes`);
        this.cachePayload['state' + (isChildEndpoint ? '_' + data.endpoint.id : '')] = 'ON';
        this.setCachePublishAttributes(data.endpoint, isChildEndpoint ? '_' + data.endpoint.id : '');
      }
      this.cachePublish('moveToLevelWithOnOff', { ['brightness' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: data.request.level }, data.request.transitionTime); // Override the stored one
    }
  }

  // oxfmt-ignore
  protected  moveToColorTemperatureCommandHandler(data: CommandHandlerDataMap['ColorControl.moveToColorTemperature']): void {
    this.saveCommands('moveToColorTemperature', data);
    delete this.cachePayload['color'];
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false || (this.propertyMap.get('color_temp') && data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.ColorTemperatureMireds && data.endpoint.getAttribute(ColorControl.id, 'colorTemperatureMireds') === data.request.colorTemperatureMireds)) {
      this.log.debug(`*Command moveToColorTemperature ignored for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} light OFF or colorTemperatureMireds unchanged`);
      return;
    }
    this.log.debug(`Command moveToColorTemperature called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} request: ${data.request.colorTemperatureMireds} transition: ${data.request.transitionTime}`);
    const isChildEndpoint = data.endpoint.deviceName !== this.entityName;
    if (this.propertyMap.get('color_temp')) {
      this.cachePublish('moveToColorTemperature', { ['color_temp' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: data.request.colorTemperatureMireds }, data.request.transitionTime);
    } else {
      const rgb = kelvinToRGB(miredToKelvin(data.request.colorTemperatureMireds)); // Convert mireds to RGB
      this.cachePublish('moveToColorTemperature', { ['color' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: { r: rgb.r, g: rgb.g, b: rgb.b } }, data.request.transitionTime);
      this.log.debug(`Command moveToColorTemperature called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} but color_temp property is not available. Converting ${data.request.colorTemperatureMireds} to RGB ${debugStringify(rgb)}.`);
    }
  }

  // oxfmt-ignore
  protected  moveToColorCommandHandler(data: CommandHandlerDataMap['ColorControl.moveToColor']): void {
    this.saveCommands('moveToColor', data);
    delete this.cachePayload['color_temp'];
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false || (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentXAndCurrentY && data.endpoint.getAttribute(ColorControl.id, 'currentX') === data.request.colorX && data.endpoint.getAttribute(ColorControl.id, 'currentY') === data.request.colorY)) {
      this.log.debug(`Command moveToColor ignored for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} light OFF or color unchanged`);
      return;
    }
    this.log.debug(`Command moveToColor called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} request: X: ${data.request.colorX} Y: ${data.request.colorY} transition: ${data.request.transitionTime}`);
    const isChildEndpoint = data.endpoint.deviceName !== this.entityName;
    this.cachePublish('moveToColor', { ['color' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: { x: Math.round(data.request.colorX / 65536 * 10000) / 10000, y: Math.round(data.request.colorY / 65536 * 10000) / 10000 } }, data.request.transitionTime);
  }

  // oxfmt-ignore
  protected  moveToHueCommandHandler(data: CommandHandlerDataMap['ColorControl.moveToHue']): void {
    this.saveCommands('moveToHue', data);
    delete this.cachePayload['color_temp'];
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false || (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentHueAndCurrentSaturation && data.endpoint.getAttribute(ColorControl.id, 'currentHue') === data.request.hue)) {
      this.log.debug(`Command moveToHue ignored for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} light OFF or hue unchanged`);
      return;
    }
    this.log.debug(`Command moveToHue called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} request: ${data.request.hue} transition: ${data.request.transitionTime}`);
    const isChildEndpoint = data.endpoint.deviceName !== this.entityName;
    this.cachePublish('moveToHue', { ['color' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: { h: Math.round(data.request.hue / 254 * 360), s: Math.round(data.endpoint.getAttribute(ColorControl.id, 'currentSaturation') / 254 * 100) }}, data.request.transitionTime);
  }

  // oxfmt-ignore
  protected  moveToSaturationCommandHandler(data: CommandHandlerDataMap['ColorControl.moveToSaturation']): void {
    this.saveCommands('moveToSaturation', data);
    delete this.cachePayload['color_temp'];
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false || (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentHueAndCurrentSaturation && data.endpoint.getAttribute(ColorControl.id, 'currentSaturation') === data.request.saturation)) {
      this.log.debug(`Command moveToSaturation ignored for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} light OFF or saturation unchanged`);
      return;
    }
    this.log.debug(`Command moveToSaturation called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} request: ${data.request.saturation} transition: ${data.request.transitionTime}`);
    const isChildEndpoint = data.endpoint.deviceName !== this.entityName;
    this.cachePublish('moveToSaturation', { ['color' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: { h: Math.round(data.endpoint.getAttribute(ColorControl.id, 'currentHue') / 254 * 360), s: Math.round(data.request.saturation / 254 * 100) } }, data.request.transitionTime);
  }

  // oxfmt-ignore
  protected  moveToHueAndSaturationCommandHandler(data: CommandHandlerDataMap['ColorControl.moveToHueAndSaturation']): void {
    this.saveCommands('moveToHueAndSaturation', data);
    delete this.cachePayload['color_temp'];
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false || (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentHueAndCurrentSaturation && data.endpoint.getAttribute(ColorControl.id, 'currentHue') === data.request.hue && data.endpoint.getAttribute(ColorControl.id, 'currentSaturation') === data.request.saturation)) {
      this.log.debug(`Command moveToHueAndSaturation ignored for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} light OFF or hue/saturation unchanged`);
      return;
    }
    this.log.debug(`Command moveToHueAndSaturation called for ${this.ien}${this.isGroup ? this.group?.friendly_name : this.device?.friendly_name}${rs}${db} endpoint: ${data.endpoint?.maybeId}:${data.endpoint?.maybeNumber} request: ${data.request.hue} - ${data.request.saturation} transition: ${data.request.transitionTime}`);
    const isChildEndpoint = data.endpoint.deviceName !== this.entityName;
    this.cachePublish('moveToHueAndSaturation', { ['color' + (isChildEndpoint ? '_' + data.endpoint.id : '')]: { h: Math.round(data.request.hue / 254 * 360), s: Math.round(data.request.saturation / 254 * 100) } }, data.request.transitionTime);
  }

  protected addBridgedDeviceBasicInformation(): MatterbridgeEndpoint {
    if (!this.bridgedDevice) throw new Error('No bridged device');
    // Add BridgedDeviceBasicInformation cluster
    // oxlint-disable-next-line typescript/prefer-nullish-coalescing
    const softwareVersion = Number.parseInt(this.platform.z2mBridgeInfo?.version || '1');
    const softwareVersionString = `${this.platform.z2mBridgeInfo?.version} (commit ${this.platform.z2mBridgeInfo?.commit})`;
    const hardwareVersion = Number.parseInt(this.platform.matterbridge.matterbridgeVersion || '1');
    const hardwareVersionString = this.platform.matterbridge.matterbridgeVersion || 'unknown';
    if (this.isDevice && this.device?.friendly_name === 'Coordinator') {
      this.bridgedDevice.createDefaultBridgedDeviceBasicInformationClusterServer(
        this.device.friendly_name,
        this.serial,
        0xfff1,
        'zigbee2MQTT',
        'Coordinator',
        softwareVersion,
        softwareVersionString,
        hardwareVersion,
        hardwareVersionString,
      );
    } else if (this.isDevice && this.device) {
      this.bridgedDevice.createDefaultBridgedDeviceBasicInformationClusterServer(
        this.device.friendly_name,
        this.serial,
        0xfff1,
        this.device.definition ? this.device.definition.vendor : this.device.manufacturer,
        this.device.definition ? this.device.definition.model : this.device.model_id,
        softwareVersion,
        softwareVersionString,
        hardwareVersion,
        hardwareVersionString,
      );
    } else if (this.isGroup && this.group) {
      this.bridgedDevice.createDefaultBridgedDeviceBasicInformationClusterServer(
        this.group.friendly_name,
        this.serial,
        0xfff1,
        'zigbee2MQTT',
        'Group',
        softwareVersion,
        softwareVersionString,
        hardwareVersion,
        hardwareVersionString,
      );
    }
    return this.bridgedDevice;
  }

  protected addPowerSource(): MatterbridgeEndpoint {
    if (!this.bridgedDevice) throw new Error('No bridged device');
    // Add PowerSource device type and cluster
    if (this.isDevice) {
      if (this.device?.power_source === 'Battery') {
        this.bridgedDevice.createDefaultPowerSourceReplaceableBatteryClusterServer(100, PowerSource.BatChargeLevel.Ok);
      } else {
        this.bridgedDevice.createDefaultPowerSourceWiredClusterServer();
      }
    }
    if (this.isGroup) {
      this.bridgedDevice.createDefaultPowerSourceWiredClusterServer();
    }
    return this.bridgedDevice;
  }

  /**
   * Verifies that all required server clusters are present on the main endpoint and child endpoints.
   *
   * @param {MatterbridgeEndpoint} endpoint - The device endpoint to verify.
   * @returns {boolean} True if all required server clusters are present, false otherwise.
   *
   * @remarks
   * This method checks if all required server clusters are present on the main endpoint and its child endpoints.
   * It logs an error message if any required server cluster is missing and returns false. If all required server
   * clusters are present, it returns true.
   */
  protected verifyMutableDevice(endpoint: MatterbridgeEndpoint): boolean {
    if (!endpoint) return false;

    // Verify that all required server clusters are present in the main endpoint and in the child endpoints
    for (const deviceType of endpoint.getDeviceTypes()) {
      for (const clusterId of deviceType.requiredServerClusters) {
        if (!endpoint.hasClusterServer(clusterId)) {
          endpoint.addClusterServers([clusterId]);
          this.log.warn(
            `Endpoint with device type ${deviceType.name} (0x${deviceType.code.toString(16)}) requires cluster server ${getClusterNameById(clusterId)} (0x${clusterId.toString(16)}) but it is not present on endpoint`,
          );
        }
      }
    }

    // Verify that all required server clusters are present in the child endpoints
    for (const childEndpoint of endpoint.getChildEndpoints()) {
      for (const deviceType of childEndpoint.getDeviceTypes()) {
        for (const clusterId of deviceType.requiredServerClusters) {
          if (!childEndpoint.hasClusterServer(clusterId)) {
            childEndpoint.addClusterServers([clusterId]);
            this.log.warn(
              `Child endpoint with device type ${deviceType.name} (0x${deviceType.code.toString(16)}) requires cluster server ${getClusterNameById(clusterId)} (0x${clusterId.toString(16)}) but it is not present on child endpoint`,
            );
          }
        }
      }
    }
    return true;
  }

  /**
   * Configures the device by setting up the WindowCovering and DoorLock clusters if they are present.
   *
   * @returns {Promise<void>} A promise that resolves when the configuration is complete.
   *
   * @remarks
   * This method configures the device by checking for the presence of the WindowCovering and DoorLock clusters.
   * If the WindowCovering cluster is present, it sets the target as the current position and stops any ongoing
   * movement. If the DoorLock cluster is present, it retrieves the lock state and triggers the appropriate lock
   * operation event based on the current state.
   */
  async configure(): Promise<void> {
    if (this.bridgedDevice?.hasClusterServer(WindowCovering.id)) {
      this.log.info(`Configuring ${this.bridgedDevice?.deviceName} WindowCovering cluster`);
      await this.bridgedDevice?.setWindowCoveringTargetAsCurrentAndStopped();
    }
    if (this.bridgedDevice?.hasClusterServer(DoorLock.id)) {
      this.log.info(`Configuring ${this.bridgedDevice?.deviceName} DoorLock cluster`);
      const state = this.bridgedDevice?.getAttribute(DoorLock.id, 'lockState', this.log);
      if (this.bridgedDevice.maybeNumber) {
        if (state === DoorLock.LockState.Locked)
          await this.bridgedDevice?.triggerEvent(
            DoorLock.id,
            'lockOperation',
            { lockOperationType: DoorLock.LockOperationType.Lock, operationSource: DoorLock.OperationSource.Manual, userIndex: null, fabricIndex: null, sourceNode: null },
            this.log,
          );
        if (state === DoorLock.LockState.Unlocked)
          await this.bridgedDevice?.triggerEvent(
            DoorLock.id,
            'lockOperation',
            { lockOperationType: DoorLock.LockOperationType.Unlock, operationSource: DoorLock.OperationSource.Manual, userIndex: null, fabricIndex: null, sourceNode: null },
            this.log,
          );
      }
    }
    if (this.bridgedDevice?.hasClusterServer(ColorControl.id)) {
      this.log.info(`Configuring ${this.bridgedDevice?.deviceName} ColorControl cluster`);
      const colorTemp = this.propertyMap.get('color_temp');
      await this.bridgedDevice?.setAttribute(ColorControl.id, 'colorTempPhysicalMinMireds', colorTemp?.value_min ?? 147, this.log);
      await this.bridgedDevice?.setAttribute(ColorControl.id, 'colorTempPhysicalMaxMireds', colorTemp?.value_max ?? 500, this.log);
    }
  }

  /**
   * Updates the attribute of a cluster on a device endpoint if the value has changed.
   *
   * @param {Endpoint} deviceEndpoint - The device endpoint to update.
   * @param {string | undefined} childEndpointName - The name of the child endpoint, if any.
   * @param {number} clusterId - The ID of the cluster to update.
   * @param {string} attributeName - The name of the attribute to update.
   * @param {PayloadValue | null} value - The new value of the attribute.
   * @param {string[]} [lookup] - Optional lookup array for converting string values to indices.
   *
   * @remarks
   * This method checks if the specified attribute of a cluster on a device endpoint has changed. If the attribute
   * has changed, it updates the attribute with the new value. If a lookup array is provided, it converts string
   * values to their corresponding indices in the lookup array. The method logs the update process and handles any
   * errors that occur during the update.
   */
  protected updateAttributeIfChanged(
    deviceEndpoint: MatterbridgeEndpoint,
    childEndpointName: string | undefined,
    clusterId: number,
    attributeName: string,
    value: PayloadValue | null,
    lookup?: string[],
  ): void {
    if (value === undefined) return;
    if (childEndpointName && childEndpointName !== '') {
      // oxlint-disable-next-line no-param-reassign
      deviceEndpoint = this.bridgedDevice?.getChildEndpointById(childEndpointName) ?? deviceEndpoint;
    }
    // const cluster = deviceEndpoint.getClusterServerById(ClusterId(clusterId));
    if (!deviceEndpoint.hasClusterServer(ClusterId(clusterId))) {
      this.log.debug(
        `Update endpoint ${this.eidn}${deviceEndpoint.name}:${deviceEndpoint.number}${db}${childEndpointName ? ' (' + zb + childEndpointName + db + ')' : ''} cluster ${hk}${clusterId}${db}-${hk}${getClusterNameById(ClusterId(clusterId))}${db} not found: is z2m converter exposing all features?`,
      );
      return;
    }
    if (!deviceEndpoint.hasAttributeServer(ClusterId(clusterId), attributeName)) {
      this.log.debug(
        `Update endpoint ${this.eidn}${deviceEndpoint.name}:${deviceEndpoint.number}${db}${childEndpointName ? ' (' + zb + childEndpointName + db + ')' : ''} error attribute ${hk}${clusterId}${db}-${hk}${getClusterNameById(ClusterId(clusterId))}${db}.${hk}${attributeName}${db} not found`,
      );
      return;
    }
    if (lookup !== undefined) {
      // oxlint-disable-next-line unicorn/prefer-includes
      if (typeof value === 'string' && lookup.indexOf(value) !== -1) {
        // oxlint-disable-next-line no-param-reassign
        value = lookup.indexOf(value);
      } else {
        this.log.debug(
          `Update endpoint ${this.eidn}${deviceEndpoint.name}:${deviceEndpoint.name}:${deviceEndpoint.number}${db}${childEndpointName ? ' (' + zb + childEndpointName + db + ')' : ''} ` +
            `attribute ${hk}${getClusterNameById(ClusterId(clusterId))}${db}.${hk}${attributeName}${db} value ${zb}${typeof value === 'object' ? debugStringify(value) : value}${db} not found in lookup ${debugStringify(lookup)}`,
        );
        return;
      }
    }
    const localValue = deviceEndpoint.getAttribute(ClusterId(clusterId), attributeName);
    if (typeof value === 'object' ? deepEqual(value, localValue) : value === localValue) {
      this.log.debug(
        `Skip update endpoint ${deviceEndpoint.name}:${deviceEndpoint.maybeNumber}${childEndpointName ? ' (' + childEndpointName + ')' : ''} ` +
          `attribute ${getClusterNameById(ClusterId(clusterId))}.${attributeName} already ${typeof value === 'object' ? debugStringify(value) : value}`,
      );
      return;
    }
    this.log.info(
      `${db}Update endpoint ${this.eidn}${deviceEndpoint.name}:${deviceEndpoint.maybeNumber}${db}${childEndpointName ? ' (' + zb + childEndpointName + db + ')' : ''} ` +
        `attribute ${hk}${getClusterNameById(ClusterId(clusterId))}${db}.${hk}${attributeName}${db} from ${YELLOW}${typeof localValue === 'object' ? debugStringify(localValue) : localValue}${db} to ${YELLOW}${typeof value === 'object' ? debugStringify(value) : value}${db}`,
    );
    fireAndForget(
      deviceEndpoint.setAttribute(ClusterId(clusterId), attributeName, value),
      this.log,
      // oxlint-disable-next-line typescript/no-base-to-string typescript/restrict-template-expressions
      `Error setting attribute ${getClusterNameById(ClusterId(clusterId))}.${attributeName} to ${value}`,
    );
  }

  /**
   * Selects a binary modifier from the configured lists
   *
   * @returns {'valve' | 'pump' | undefined} The selected modifier, or undefined for an unchanged entity.
   */
  protected getBinaryModifier(): 'valve' | 'pump' | undefined {
    const config = this.platform.config;
    return config.valveList.includes(this.entityName) ? 'valve' : config.pumpList.includes(this.entityName) ? 'pump' : undefined;
  }

  /**
   * Updates a binary valve endpoint from the Zigbee2MQTT state feedback
   *
   * @param {string} endpointName - The property map endpoint name ('' for the main endpoint).
   * @param {PayloadValue} value - The state value reported by Zigbee2MQTT.
   * @returns {boolean} True if the endpoint is a valve and the value was handled, false otherwise.
   *
   * @remarks
   * The reported state is final, so TargetState is always cleared: a stale TargetState would make the next Open or Close a no-op.
   */
  protected updateValveState(endpointName: string, value: PayloadValue): boolean {
    const endpoint = endpointName === '' ? this.bridgedDevice : this.bridgedDevice?.getChildEndpointById(endpointName);
    if (!endpoint?.deviceTypes.has(waterValve.code)) return false;
    if (value !== 'ON' && value !== 'OFF') return true;
    const state = value === 'ON' ? ValveConfigurationAndControl.ValveState.Open : ValveConfigurationAndControl.ValveState.Closed;
    this.updateAttributeIfChanged(endpoint, undefined, ValveConfigurationAndControl.id, 'currentState', state);
    this.updateAttributeIfChanged(endpoint, undefined, ValveConfigurationAndControl.id, 'targetState', null);
    if (value === 'OFF') {
      this.updateAttributeIfChanged(endpoint, undefined, ValveConfigurationAndControl.id, 'openDuration', null);
      this.updateAttributeIfChanged(endpoint, undefined, ValveConfigurationAndControl.id, 'remainingDuration', null);
    }
    return true;
  }

  /**
   * Subscribes binary valve and pump attributes to their original Zigbee state properties
   *
   * @returns {void} No return value.
   */
  protected subscribeBinaryAttributes(): void {
    for (const [property, mapping] of this.propertyMap) {
      if (mapping.name !== 'state' || mapping.type !== 'switch') continue;
      const endpoint = mapping.endpoint === '' ? this.bridgedDevice : this.bridgedDevice?.getChildEndpointById(mapping.endpoint);
      if (!endpoint) continue;
      if (endpoint.deviceTypes.has(waterValve.code)) {
        endpoint.subscribeAttribute(ValveConfigurationAndControl, 'targetState', (newValue, oldValue) => {
          if (!this.bridgedDevice || newValue === oldValue) return;
          if (newValue === ValveConfigurationAndControl.ValveState.Open) {
            this.publishCommand('open', this.entityName, { [property]: 'ON' });
          } else if (newValue === ValveConfigurationAndControl.ValveState.Closed) {
            this.publishCommand('close', this.entityName, { [property]: 'OFF' });
          }
        });
      } else if (endpoint.deviceTypes.has(pump.code)) {
        endpoint.subscribeAttribute(OnOff, 'onOff', (newValue, oldValue, context) => {
          // Skip local changes (MQTT feedback) so device reports are not echoed back as commands
          if (!this.bridgedDevice || newValue === oldValue || context.fabric === undefined) return;
          this.publishCommand('onOff', this.entityName, { [property]: newValue ? 'ON' : 'OFF' });
        });
      }
    }
  }

  /**
   * Publishes a command to the specified entity with the given payload.
   *
   * @param {string} command - The command to execute.
   * @param {string} entityName - The name of the entity to publish the command to.
   * @param {Payload} payload - The payload of the command.
   *
   * @remarks
   * This method logs the execution of the command and publishes the command to the specified entity.
   * If the entity name starts with 'bridge/request', it publishes the payload without a 'set' suffix.
   * Otherwise, it publishes the payload with a 'set' suffix.
   */
  protected publishCommand(command: string, entityName: string, payload: Payload): void {
    this.log.debug(`PublishCommand ${command} called for ${this.ien}${entityName}${rs}${db} payload: ${debugStringify(payload)}`);
    if (entityName.startsWith('bridge/request')) {
      this.platform.publish(entityName, '', JSON.stringify(payload));
    } else {
      this.platform.publish(entityName, 'set', JSON.stringify(payload));
    }
  }

  /**
   * Logs the property map of the Zigbee entity.
   *
   * @remarks
   * This method iterates over the property map of the Zigbee entity and logs each property's details,
   * including its name, type, values, minimum and maximum values, unit, and endpoint.
   */
  protected logPropertyMap(): void {
    // Log properties
    this.propertyMap.forEach((value, key) => {
      this.log.debug(
        `Property ${CYAN}${key}${db} name ${CYAN}${value.name}${db} type ${CYAN}${value.type === '' ? 'generic' : value.type}${db} endpoint ${CYAN}${value.endpoint === '' ? 'main' : value.endpoint}${db} ` +
          `category ${CYAN}${value.category}${db} description ${CYAN}${value.description}${db} label ${CYAN}${value.label}${db} unit ${CYAN}${value.unit}${db} ` +
          `values ${CYAN}${value.values}${db} value_min ${CYAN}${value.value_min}${db} value_max ${CYAN}${value.value_max}${db}`,
      );
    });
  }
}

/**
 * Returns the Matter device type exposed for a binary modifier
 *
 * @param {'valve' | 'pump'} modifier - The binary modifier.
 * @returns {DeviceTypeDefinition} The waterValve or pump device type.
 */
export function binaryDeviceType(modifier: 'valve' | 'pump'): DeviceTypeDefinition {
  return modifier === 'valve' ? waterValve : pump;
}

/**
 * Creates the binary (no Level feature) ValveConfigurationAndControl cluster server with auto-close on the endpoint
 *
 * @param {MatterbridgeEndpoint} endpoint - The endpoint to add the cluster server to.
 * @returns {MatterbridgeEndpoint} The endpoint, for chaining.
 */
export function createBinaryValve(endpoint: MatterbridgeEndpoint): MatterbridgeEndpoint {
  return endpoint.createOnOffValveConfigurationAndControlClusterServer(undefined, 0, true);
}
