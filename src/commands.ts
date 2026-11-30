/**
 * @file src/commands.ts
 * @description Handles and records Matter commands on bridged Zigbee endpoints.
 * @author Luca Liguori
 * @created 2026-11-29
 * @version 1.0.2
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

import fs from 'node:fs';
import path from 'node:path';

import type { CommandHandlerData, MatterbridgeEndpoint, SubscribeCommandData } from 'matterbridge';
import { db, debugStringify, hk, idn, ign, LogLevel, rs } from 'matterbridge/logger';
import { ColorControl, type Identify, LevelControl, OnOff } from 'matterbridge/matter/clusters';
import { kelvinToRGB, miredToKelvin } from 'matterbridge/utils';

import type { ZigbeeEntity } from './entity.js';
import type { ZigbeePlatform } from './module.js';

/** The subscription API types empty requests as undefined, and Matterbridge emits an empty object. */
type EmptyRequest = Record<string, never> | undefined;

/**
 * Format a Matter cluster and command name for the log
 *
 * @param {SubscribeCommandData<unknown>} data - The received command and cluster metadata.
 * @returns {string} The ANSI-formatted cluster and command name.
 */
function command(data: SubscribeCommandData<unknown>): string {
  return `${hk}${data.cluster}${db}.${hk}${data.command}${db}`;
}

/**
 * Format a device or group and endpoint for the log
 *
 * @param {ZigbeeEntity} entity - The Zigbee entity that received the command.
 * @param {MatterbridgeEndpoint} endpoint - The endpoint that received the command.
 * @returns {string} The ANSI-formatted target and endpoint name.
 */
function target(entity: ZigbeeEntity, endpoint: MatterbridgeEndpoint): string {
  const name = entity.isGroup ? `group ${ign}${entity.group?.friendly_name}` : `device ${idn}${entity.device?.friendly_name}`;
  return `${name}${rs}${db} endpoint ${entity.eidn}${endpoint.maybeId}${db}:${entity.eidn}${endpoint.maybeNumber}${db}`;
}

/**
 * Check whether a command targets a child endpoint
 *
 * @param {ZigbeeEntity} entity - The Zigbee entity that owns the endpoint.
 * @param {MatterbridgeEndpoint} endpoint - The endpoint that received the command.
 * @returns {boolean} True if the endpoint name differs from the entity name.
 */
export function isChildEndpoint(entity: ZigbeeEntity, endpoint: MatterbridgeEndpoint): boolean {
  return endpoint.deviceName !== entity.entityName;
}

/**
 * Append a Matter command to the plugin's command log in debug mode
 *
 * @param {ZigbeePlatform} platform - The platform that owns the plugin directory.
 * @param {CommandHandlerData | SubscribeCommandData<unknown>} data - The endpoint and request for the command.
 */
export function saveCommand(platform: ZigbeePlatform, data: CommandHandlerData | SubscribeCommandData<unknown>): void {
  if (platform.log.logLevel === LogLevel.DEBUG) {
    const filePath = path.join(platform.matterbridge.matterbridgePluginDirectory, platform.name, 'matter-commands.txt');
    const request = JSON.stringify(data.request) ?? '{}';
    fs.appendFileSync(filePath, `${new Date().toLocaleString()} - ` + data.endpoint.deviceName + ' ' + data.command + ' ' + request.replaceAll('\\"', '"') + '\n');
  }
}

/**
 * Log Identify commands after Matter executes them
 *
 * @param {ZigbeeEntity} entity - The Zigbee device or group that owns the endpoint.
 * @param {SubscribeCommandData<Identify.IdentifyRequest>} data - The executed Identify command.
 */
export function identifyCommand(entity: ZigbeeEntity, data: SubscribeCommandData<Identify.IdentifyRequest>): void {
  saveCommand(entity.platform, data);
  entity.log.debug(`Command ${command(data)} (${data.request.identifyTime}s) executed for ${target(entity, data.endpoint)}`);
}

/**
 * Queue the Zigbee On payload after Matter executes the command
 *
 * @param {ZigbeeEntity} entity - The Zigbee device or group that owns the endpoint.
 * @param {SubscribeCommandData<EmptyRequest>} data - The executed On command.
 */
export function onCommand(entity: ZigbeeEntity, data: SubscribeCommandData<EmptyRequest>): void {
  saveCommand(entity.platform, data);
  entity.log.debug(`Command ${command(data)} executed for ${target(entity, data.endpoint)}`);
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : undefined;
  entity.publishCache.setAttributes(data.endpoint, postfix);
  entity.publishCache.publish('on', { ['state' + (postfix ?? '')]: 'ON' });
}

/**
 * Queue the Zigbee Off payload after Matter executes the command
 *
 * @param {ZigbeeEntity} entity - The Zigbee device or group that owns the endpoint.
 * @param {SubscribeCommandData<EmptyRequest>} data - The executed Off command.
 */
export function offCommand(entity: ZigbeeEntity, data: SubscribeCommandData<EmptyRequest>): void {
  saveCommand(entity.platform, data);
  entity.log.debug(`Command ${command(data)} executed for ${target(entity, data.endpoint)}`);
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.publish('off', { ['state' + postfix]: 'OFF' });
}

/**
 * Queue the Zigbee brightness payload for a MoveToLevel command
 *
 * @param {ZigbeeEntity} entity - The Zigbee device or group that owns the endpoint.
 * @param {SubscribeCommandData<LevelControl.MoveToLevelRequest>} data - The received MoveToLevel command, with transition time in tenths of a second.
 * @returns {void} Queues brightness within the endpoint's level bounds unless the light is off or the clamped level is unchanged.
 */
export function moveToLevelCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.MoveToLevelRequest>): void {
  saveCommand(entity.platform, data);
  // Level Control initializes both bounds before it can emit a command.
  const minLevel = data.endpoint.getAttribute(LevelControl, 'minLevel') ?? 1;
  const maxLevel = data.endpoint.getAttribute(LevelControl, 'maxLevel') ?? 254;
  // Matterbridge emits the original request even when Matter.js clamps the target level.
  const level = Math.min(Math.max(data.request.level, minLevel), maxLevel);
  if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false || data.endpoint.getAttribute(LevelControl.id, 'currentLevel') === level) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF or level unchanged`);
    return;
  }
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)} request: ${data.request.level} transition: ${data.request.transitionTime}`);
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.publish('moveToLevel', { ['brightness' + postfix]: level }, data.request.transitionTime);
}

/**
 * Queue the Zigbee brightness and state payload for a MoveToLevelWithOnOff command
 *
 * @param {ZigbeeEntity} entity - The Zigbee device or group that owns the endpoint.
 * @param {SubscribeCommandData<LevelControl.MoveToLevelRequest>} data - The received MoveToLevelWithOnOff command, with transition time in tenths of a second.
 * @returns {void} Queues off at or below the minimum level, or clamped brightness and any attributes needed to turn on.
 */
export function moveToLevelWithOnOffCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.MoveToLevelRequest>): void {
  saveCommand(entity.platform, data);
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)} request: ${data.request.level} transition: ${data.request.transitionTime}`);
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  // Level Control initializes both bounds before it can emit a command.
  const minLevel = data.endpoint.getAttribute(LevelControl, 'minLevel') ?? 1;
  const maxLevel = data.endpoint.getAttribute(LevelControl, 'maxLevel') ?? 254;
  const level = Math.min(Math.max(data.request.level, minLevel), maxLevel);
  if (level <= minLevel) {
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
      entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
      return;
    }
    data.endpoint.log.debug(`Command moveToLevelWithOnOff received with level <= minLevel(${minLevel}) => turn off the light`);
    entity.publishCache.publish('moveToLevelWithOnOff', { ['state' + postfix]: 'OFF' }, data.request.transitionTime);
  } else {
    if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
      data.endpoint.log.debug(`Command moveToLevelWithOnOff received with level > minLevel(${minLevel}) and light is off => turn on the light with attributes`);
      entity.publishCache.cachePayload['state' + postfix] = 'ON';
      entity.publishCache.setAttributes(data.endpoint, postfix);
    }
    entity.publishCache.publish('moveToLevelWithOnOff', { ['brightness' + postfix]: level }, data.request.transitionTime); // Override the stored one
  }
}

/**
 * Convert a Matter Move request to a signed Zigbee2MQTT brightness rate
 *
 * Matter sends an unsigned rate in brightness levels per second and a separate up/down mode.
 * A null rate uses the Matter endpoint's DefaultMoveRate when available.
 *
 * Zigbee uses the same units and a separate mode. It reserves 255 (0xff) for the Zigbee
 * device's DefaultMoveRate. If the device lacks that attribute, it should move as fast
 * as it can. This conversion caps literal rates at 254 and uses 255 if no Matter rate resolves.
 *
 * Zigbee2MQTT takes a signed number. For example, -40 becomes Down at 40 levels per second.
 *
 * @param {SubscribeCommandData<LevelControl.MoveRequest>} data - The endpoint and Matter Move request.
 * @returns {number} The Zigbee2MQTT rate, positive for up and negative for down.
 */
function moveRate({ endpoint, request }: SubscribeCommandData<LevelControl.MoveRequest>): number {
  let rate = request.rate;
  if (rate === null && endpoint.hasAttributeServer(LevelControl, 'defaultMoveRate')) {
    rate = endpoint.getAttribute(LevelControl, 'defaultMoveRate') ?? null;
  }
  // Zigbee reserves 0xff for the default movement rate.
  const amount = rate === null ? 0xff : Math.min(rate, 0xfe);
  return request.moveMode === LevelControl.MoveMode.Up ? amount : -amount;
}

/**
 * Convert a Matter Step request to a signed Zigbee2MQTT step size
 *
 * @param {SubscribeCommandData<LevelControl.StepRequest>} data - The endpoint and Matter Step request.
 * @returns {number} The Zigbee2MQTT step size, positive for up and negative for down.
 */
function stepSize({ request }: SubscribeCommandData<LevelControl.StepRequest>): number {
  return request.stepMode === LevelControl.StepMode.Up ? request.stepSize : -request.stepSize;
}

/**
 * Forward a continuous brightness move in levels per second
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<LevelControl.MoveRequest>} data - The executed Move command.
 * @returns {void} Publishes the Zigbee move using the device default rate when no rate is configured in Matter.
 */
export function moveCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.MoveRequest>): void {
  const rate = moveRate(data);
  saveCommand(entity.platform, data);
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} mode: ${data.request.moveMode === LevelControl.MoveMode.Up ? 'Up' : 'Down'} rate: ${data.request.rate} steps/s`,
  );
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, { ['brightness_move' + postfix]: rate });
}

/**
 * Forward a continuous brightness move that can change the light's on/off state
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<LevelControl.MoveRequest>} data - The executed MoveWithOnOff command.
 * @returns {void} Publishes the Zigbee move with on/off.
 */
export function moveWithOnOffCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.MoveRequest>): void {
  const rate = moveRate(data);
  saveCommand(entity.platform, data);
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} mode: ${data.request.moveMode === LevelControl.MoveMode.Up ? 'Up' : 'Down'} rate: ${data.request.rate} steps/s`,
  );
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, { ['brightness_move_onoff' + postfix]: rate });
}

/**
 * Forward a brightness step with the signed change in levels
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<LevelControl.StepRequest>} data - The executed Step command, with transition time in tenths of a second.
 * @returns {void} Publishes the Zigbee step and includes the transition when the device supports it.
 */
export function stepCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.StepRequest>): void {
  const amount = stepSize(data);
  saveCommand(entity.platform, data);
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} mode: ${data.request.stepMode === LevelControl.StepMode.Up ? 'Up' : 'Down'} size: ${data.request.stepSize} transition: ${data.request.transitionTime}`,
  );
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  const payload = { ['brightness_step' + postfix]: amount };
  if (entity.publishCache.transition && typeof data.request.transitionTime === 'number') payload['transition'] = data.request.transitionTime / 10;
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, payload);
}

/**
 * Forward a brightness step that can change the light's on/off state
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<LevelControl.StepRequest>} data - The executed StepWithOnOff command, with transition time in tenths of a second.
 * @returns {void} Publishes the Zigbee step with on/off and includes a supported transition.
 */
export function stepWithOnOffCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.StepRequest>): void {
  const amount = stepSize(data);
  saveCommand(entity.platform, data);
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} mode: ${data.request.stepMode === LevelControl.StepMode.Up ? 'Up' : 'Down'} size: ${data.request.stepSize} transition: ${data.request.transitionTime}`,
  );
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  const payload = { ['brightness_step_onoff' + postfix]: amount };
  if (entity.publishCache.transition && typeof data.request.transitionTime === 'number') payload['transition'] = data.request.transitionTime / 10;
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, payload);
}

/**
 * Stop the Zigbee endpoint's active brightness movement
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<LevelControl.StopRequest>} data - The executed Stop command.
 * @returns {void} Publishes the Zigbee2MQTT stop value.
 */
export function stopCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.StopRequest>): void {
  saveCommand(entity.platform, data);
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)}`);
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, { ['brightness_move' + postfix]: 'stop' });
}

/**
 * Forward a StopWithOnOff command to the Zigbee endpoint
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<LevelControl.StopRequest>} data - The executed StopWithOnOff command.
 * @returns {void} Publishes the Zigbee2MQTT stop value for the move with on/off property.
 */
export function stopWithOnOffCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.StopRequest>): void {
  saveCommand(entity.platform, data);
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)}`);
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, { ['brightness_move_onoff' + postfix]: 'stop' });
}

/**
 * Queue a Zigbee color temperature or its RGB fallback
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.MoveToColorTemperatureRequest>} data - The request in mireds, with transition time in tenths of a second.
 * @returns {void} Queues the color temperature or RGB payload when the light is on and the target has changed.
 */
export function moveToColorTemperatureCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.MoveToColorTemperatureRequest>): void {
  saveCommand(entity.platform, data);
  delete entity.publishCache.cachePayload['color'];
  if (
    data.endpoint.getAttribute(OnOff.id, 'onOff') === false ||
    (entity.hasProperty('color_temp') &&
      data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.ColorTemperatureMireds &&
      data.endpoint.getAttribute(ColorControl.id, 'colorTemperatureMireds') === data.request.colorTemperatureMireds)
  ) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF or colorTemperatureMireds unchanged`);
    return;
  }
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} request: ${data.request.colorTemperatureMireds} transition: ${data.request.transitionTime}`,
  );
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  if (entity.hasProperty('color_temp')) {
    entity.publishCache.publish('moveToColorTemperature', { ['color_temp' + postfix]: data.request.colorTemperatureMireds }, data.request.transitionTime);
  } else {
    const rgb = kelvinToRGB(miredToKelvin(data.request.colorTemperatureMireds));
    entity.publishCache.publish('moveToColorTemperature', { ['color' + postfix]: { r: rgb.r, g: rgb.g, b: rgb.b } }, data.request.transitionTime);
    entity.log.debug(
      `Command ${command(data)} called for ${target(entity, data.endpoint)} but color_temp property is not available. Converting ${data.request.colorTemperatureMireds} to RGB ${debugStringify(rgb)}.`,
    );
  }
}

/**
 * Queue a Zigbee XY color payload
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.MoveToColorRequest>} data - The Matter XY coordinates and transition time in tenths of a second.
 * @returns {void} Queues the normalized XY coordinates when the light is on and the target has changed.
 */
export function moveToColorCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.MoveToColorRequest>): void {
  saveCommand(entity.platform, data);
  delete entity.publishCache.cachePayload['color_temp'];
  if (
    data.endpoint.getAttribute(OnOff.id, 'onOff') === false ||
    (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentXAndCurrentY &&
      data.endpoint.getAttribute(ColorControl.id, 'currentX') === data.request.colorX &&
      data.endpoint.getAttribute(ColorControl.id, 'currentY') === data.request.colorY)
  ) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF or color unchanged`);
    return;
  }
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} request: X: ${data.request.colorX} Y: ${data.request.colorY} transition: ${data.request.transitionTime}`,
  );
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.publish(
    'moveToColor',
    { ['color' + postfix]: { x: Math.round((data.request.colorX / 65536) * 10000) / 10000, y: Math.round((data.request.colorY / 65536) * 10000) / 10000 } },
    data.request.transitionTime,
  );
}

/**
 * Queue a Zigbee color payload with the requested hue and current saturation
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.MoveToHueRequest>} data - The Matter hue and transition time in tenths of a second.
 * @returns {void} Queues the hue in degrees and saturation in percent when the light is on and the target has changed.
 */
export function moveToHueCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.MoveToHueRequest>): void {
  saveCommand(entity.platform, data);
  delete entity.publishCache.cachePayload['color_temp'];
  if (
    data.endpoint.getAttribute(OnOff.id, 'onOff') === false ||
    (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentHueAndCurrentSaturation &&
      data.endpoint.getAttribute(ColorControl.id, 'currentHue') === data.request.hue)
  ) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF or hue unchanged`);
    return;
  }
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)} request: ${data.request.hue} transition: ${data.request.transitionTime}`);
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.publish(
    'moveToHue',
    { ['color' + postfix]: { h: Math.round((data.request.hue / 254) * 360), s: Math.round((data.endpoint.getAttribute(ColorControl.id, 'currentSaturation') / 254) * 100) } },
    data.request.transitionTime,
  );
}

/**
 * Queue a Zigbee color payload with the current hue and requested saturation
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.MoveToSaturationRequest>} data - The Matter saturation and transition time in tenths of a second.
 * @returns {void} Queues the hue in degrees and saturation in percent when the light is on and the target has changed.
 */
export function moveToSaturationCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.MoveToSaturationRequest>): void {
  saveCommand(entity.platform, data);
  delete entity.publishCache.cachePayload['color_temp'];
  if (
    data.endpoint.getAttribute(OnOff.id, 'onOff') === false ||
    (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentHueAndCurrentSaturation &&
      data.endpoint.getAttribute(ColorControl.id, 'currentSaturation') === data.request.saturation)
  ) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF or saturation unchanged`);
    return;
  }
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)} request: ${data.request.saturation} transition: ${data.request.transitionTime}`);
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.publish(
    'moveToSaturation',
    { ['color' + postfix]: { h: Math.round((data.endpoint.getAttribute(ColorControl.id, 'currentHue') / 254) * 360), s: Math.round((data.request.saturation / 254) * 100) } },
    data.request.transitionTime,
  );
}

/**
 * Queue a Zigbee color payload with the requested hue and saturation
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.MoveToHueAndSaturationRequest>} data - The Matter hue, saturation, and transition time in tenths of a second.
 * @returns {void} Queues the hue in degrees and saturation in percent when the light is on and the target has changed.
 */
export function moveToHueAndSaturationCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.MoveToHueAndSaturationRequest>): void {
  saveCommand(entity.platform, data);
  delete entity.publishCache.cachePayload['color_temp'];
  if (
    data.endpoint.getAttribute(OnOff.id, 'onOff') === false ||
    (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentHueAndCurrentSaturation &&
      data.endpoint.getAttribute(ColorControl.id, 'currentHue') === data.request.hue &&
      data.endpoint.getAttribute(ColorControl.id, 'currentSaturation') === data.request.saturation)
  ) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF or hue/saturation unchanged`);
    return;
  }
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} request: ${data.request.hue} - ${data.request.saturation} transition: ${data.request.transitionTime}`,
  );
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.publish(
    'moveToHueAndSaturation',
    { ['color' + postfix]: { h: Math.round((data.request.hue / 254) * 360), s: Math.round((data.request.saturation / 254) * 100) } },
    data.request.transitionTime,
  );
}

/**
 * Subscribe an endpoint to the Matter On and Off commands
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {MatterbridgeEndpoint} endpoint - The endpoint with an On/Off server.
 * @returns {void} Registers the On and Off subscriptions.
 */
export function subscribeOnOffCommands(entity: ZigbeeEntity, endpoint: MatterbridgeEndpoint): void {
  endpoint.subscribeCommand(OnOff, 'on', (data) => onCommand(entity, data));
  endpoint.subscribeCommand(OnOff, 'off', (data) => offCommand(entity, data));
}

/**
 * Subscribe an endpoint to the Matter Level Control commands the plugin forwards
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {MatterbridgeEndpoint} endpoint - The endpoint with a Level Control server.
 * @returns {void} Registers the Level Control subscriptions.
 */
export function subscribeLevelControlCommands(entity: ZigbeeEntity, endpoint: MatterbridgeEndpoint): void {
  endpoint.subscribeCommand(LevelControl, 'moveToLevel', (data) => moveToLevelCommand(entity, data));
  endpoint.subscribeCommand(LevelControl, 'moveToLevelWithOnOff', (data) => moveToLevelWithOnOffCommand(entity, data));
  endpoint.subscribeCommand(LevelControl, 'move', (data) => moveCommand(entity, data));
  endpoint.subscribeCommand(LevelControl, 'moveWithOnOff', (data) => moveWithOnOffCommand(entity, data));
  endpoint.subscribeCommand(LevelControl, 'step', (data) => stepCommand(entity, data));
  endpoint.subscribeCommand(LevelControl, 'stepWithOnOff', (data) => stepWithOnOffCommand(entity, data));
  endpoint.subscribeCommand(LevelControl, 'stop', (data) => stopCommand(entity, data));
  endpoint.subscribeCommand(LevelControl, 'stopWithOnOff', (data) => stopWithOnOffCommand(entity, data));
}

/**
 * Subscribe an endpoint to the Matter Color Control commands the plugin forwards
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {MatterbridgeEndpoint} endpoint - The endpoint with a Color Control server.
 * @returns {void} Registers the supported Color Control subscriptions.
 */
export function subscribeColorControlCommands(entity: ZigbeeEntity, endpoint: MatterbridgeEndpoint): void {
  if (endpoint.hasAttributeServer(ColorControl, 'colorTemperatureMireds')) {
    endpoint.subscribeCommand(ColorControl, 'moveToColorTemperature', (data) => moveToColorTemperatureCommand(entity, data));
  }
  if (endpoint.hasAttributeServer(ColorControl, 'currentX')) {
    endpoint.subscribeCommand(ColorControl, 'moveToColor', (data) => moveToColorCommand(entity, data));
  }
  if (endpoint.hasAttributeServer(ColorControl, 'currentHue')) {
    endpoint.subscribeCommand(ColorControl, 'moveToHue', (data) => moveToHueCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'moveToSaturation', (data) => moveToSaturationCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'moveToHueAndSaturation', (data) => moveToHueAndSaturationCommand(entity, data));
  }
}
