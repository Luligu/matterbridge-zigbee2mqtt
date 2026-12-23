/**
 * @file src/colorControlCommands.ts
 * @description Subscribes to and handles Matter Color Control commands on bridged Zigbee endpoints.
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

import type { MatterbridgeEndpoint, SubscribeCommandData } from 'matterbridge';
import { debugStringify } from 'matterbridge/logger';
import { ColorControl, OnOff } from 'matterbridge/matter/clusters';
import { kelvinToRGB, miredToKelvin } from 'matterbridge/utils';

import { command, isChildEndpoint, saveCommand, target } from './commands.js';
import type { ZigbeeEntity } from './entity.js';

/**
 * Read a color attribute as the command left it
 *
 * The listener runs before the transaction of the command is committed, so `getAttribute()` still returns the
 * value from before the command. The pending value includes the clamping and the color mode conversion.
 *
 * @param {SubscribeCommandData<unknown>} data - The executed Color Control command.
 * @param {'colorTemperatureMireds' | 'currentHue' | 'currentSaturation' | 'currentX' | 'currentY'} attribute - An attribute the endpoint supports.
 * @returns {number} The pending value in Matter units.
 */
function pendingAttribute(data: SubscribeCommandData<unknown>, attribute: 'colorTemperatureMireds' | 'currentHue' | 'currentSaturation' | 'currentX' | 'currentY'): number {
  return Number(data.attributes[attribute]);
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
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  const hasColorTemp = entity.hasProperty('color_temp' + postfix);
  // oxlint-disable-next-line typescript/no-dynamic-delete
  delete entity.publishCache.cachePayload['color' + postfix];
  // The request may exceed the physical limits of the endpoint: the pending color temperature is already clamped.
  const colorTemperatureMireds = pendingAttribute(data, 'colorTemperatureMireds');
  if (
    data.endpoint.getAttribute(OnOff.id, 'onOff') === false ||
    (hasColorTemp &&
      data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.ColorTemperatureMireds &&
      data.endpoint.getAttribute(ColorControl.id, 'colorTemperatureMireds') === colorTemperatureMireds)
  ) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF or colorTemperatureMireds unchanged`);
    return;
  }
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} request: ${data.request.colorTemperatureMireds} transition: ${data.request.transitionTime}`,
  );
  if (hasColorTemp) {
    entity.publishCache.publish('moveToColorTemperature', { ['color_temp' + postfix]: colorTemperatureMireds }, data.request.transitionTime);
  } else {
    // oxlint-disable-next-line typescript/no-dynamic-delete
    delete entity.publishCache.cachePayload['color_temp' + postfix];
    const rgb = kelvinToRGB(miredToKelvin(colorTemperatureMireds));
    entity.publishCache.publish('moveToColorTemperature', { ['color' + postfix]: { r: rgb.r, g: rgb.g, b: rgb.b } }, data.request.transitionTime);
    entity.log.debug(
      `Command ${command(data)} called for ${target(entity, data.endpoint)} but color_temp${postfix} property is not available. Converting ${colorTemperatureMireds} to RGB ${debugStringify(rgb)}.`,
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
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  // oxlint-disable-next-line typescript/no-dynamic-delete
  delete entity.publishCache.cachePayload['color_temp' + postfix];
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
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  // oxlint-disable-next-line typescript/no-dynamic-delete
  delete entity.publishCache.cachePayload['color_temp' + postfix];
  if (
    data.endpoint.getAttribute(OnOff.id, 'onOff') === false ||
    (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentHueAndCurrentSaturation &&
      data.endpoint.getAttribute(ColorControl.id, 'currentHue') === data.request.hue)
  ) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF or hue unchanged`);
    return;
  }
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)} request: ${data.request.hue} transition: ${data.request.transitionTime}`);
  entity.publishCache.publish(
    'moveToHue',
    { ['color' + postfix]: { h: Math.round((data.request.hue / 254) * 360), s: Math.round((pendingAttribute(data, 'currentSaturation') / 254) * 100) } },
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
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  // oxlint-disable-next-line typescript/no-dynamic-delete
  delete entity.publishCache.cachePayload['color_temp' + postfix];
  if (
    data.endpoint.getAttribute(OnOff.id, 'onOff') === false ||
    (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.CurrentHueAndCurrentSaturation &&
      data.endpoint.getAttribute(ColorControl.id, 'currentSaturation') === data.request.saturation)
  ) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF or saturation unchanged`);
    return;
  }
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)} request: ${data.request.saturation} transition: ${data.request.transitionTime}`);
  entity.publishCache.publish(
    'moveToSaturation',
    { ['color' + postfix]: { h: Math.round((pendingAttribute(data, 'currentHue') / 254) * 360), s: Math.round((data.request.saturation / 254) * 100) } },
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
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  // oxlint-disable-next-line typescript/no-dynamic-delete
  delete entity.publishCache.cachePayload['color_temp' + postfix];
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
  entity.publishCache.publish(
    'moveToHueAndSaturation',
    { ['color' + postfix]: { h: Math.round((data.request.hue / 254) * 360), s: Math.round((data.request.saturation / 254) * 100) } },
    data.request.transitionTime,
  );
}

/**
 * Convert a Matter color Move request to a signed Zigbee2MQTT rate
 *
 * Matter sends an unsigned rate in units per second and a separate stop/up/down mode.
 * Zigbee2MQTT takes a signed number, or 'stop' to end the movement.
 *
 * @param {Pick<ColorControl.MoveHueRequest, 'moveMode' | 'rate'>} request - The Matter Move request.
 * @returns {number | 'stop'} The Zigbee2MQTT rate, positive for up and negative for down, or 'stop'.
 */
function colorMoveRate(request: Pick<ColorControl.MoveHueRequest, 'moveMode' | 'rate'>): number | 'stop' {
  if (request.moveMode === ColorControl.MoveMode.Stop) return 'stop';
  return request.moveMode === ColorControl.MoveMode.Up ? request.rate : -request.rate;
}

/**
 * Convert a Matter color Step request to a signed Zigbee2MQTT step size
 *
 * @param {Pick<ColorControl.StepHueRequest, 'stepMode' | 'stepSize'>} request - The Matter Step request.
 * @returns {number} The Zigbee2MQTT step size, positive for up and negative for down.
 */
function colorStepSize(request: Pick<ColorControl.StepHueRequest, 'stepMode' | 'stepSize'>): number {
  return request.stepMode === ColorControl.StepMode.Up ? request.stepSize : -request.stepSize;
}

/**
 * Forward a continuous hue move in hue units per second
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.MoveHueRequest>} data - The executed MoveHue command.
 * @returns {void} Publishes the Zigbee hue move when the light is on, or its stop value in any state when the move mode is Stop.
 */
export function moveHueCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.MoveHueRequest>): void {
  const rate = colorMoveRate(data.request);
  saveCommand(entity.platform, data);
  // A stop is forwarded also when Matter is OFF: MoveWithOnOff Down sets OFF at once while the light is still dimming.
  if (rate !== 'stop' && data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
    // Matterbridge has already set the cluster, so the On command sends the final color.
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
    return;
  }
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)} mode: ${ColorControl.MoveMode[data.request.moveMode]} rate: ${data.request.rate} steps/s`);
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, { ['hue_move' + postfix]: rate });
}

/**
 * Forward a hue step with the signed change in hue units
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.StepHueRequest>} data - The executed StepHue command, with transition time in tenths of a second.
 * @returns {void} Publishes the Zigbee hue step, with the transition when the device supports it, when the light is on.
 */
export function stepHueCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.StepHueRequest>): void {
  const amount = colorStepSize(data.request);
  saveCommand(entity.platform, data);
  if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
    // Matterbridge has already set the cluster, so the On command sends the final color.
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
    return;
  }
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} mode: ${ColorControl.StepMode[data.request.stepMode]} size: ${data.request.stepSize} transition: ${data.request.transitionTime}`,
  );
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  const payload = { ['hue_step' + postfix]: amount };
  if (entity.publishCache.transition && typeof data.request.transitionTime === 'number') payload['transition'] = data.request.transitionTime / 10;
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, payload);
}

/**
 * Forward a continuous saturation move in saturation units per second
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.MoveSaturationRequest>} data - The executed MoveSaturation command.
 * @returns {void} Publishes the Zigbee saturation move when the light is on, or its stop value in any state when the move mode is Stop.
 */
export function moveSaturationCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.MoveSaturationRequest>): void {
  const rate = colorMoveRate(data.request);
  saveCommand(entity.platform, data);
  // A stop is forwarded also when Matter is OFF: MoveWithOnOff Down sets OFF at once while the light is still dimming.
  if (rate !== 'stop' && data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
    // Matterbridge has already set the cluster, so the On command sends the final color.
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
    return;
  }
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)} mode: ${ColorControl.MoveMode[data.request.moveMode]} rate: ${data.request.rate} steps/s`);
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, { ['saturation_move' + postfix]: rate });
}

/**
 * Forward a saturation step with the signed change in saturation units
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.StepSaturationRequest>} data - The executed StepSaturation command, with transition time in tenths of a second.
 * @returns {void} Publishes the Zigbee saturation step, with the transition when the device supports it, when the light is on.
 */
export function stepSaturationCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.StepSaturationRequest>): void {
  const amount = colorStepSize(data.request);
  saveCommand(entity.platform, data);
  if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
    // Matterbridge has already set the cluster, so the On command sends the final color.
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
    return;
  }
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} mode: ${ColorControl.StepMode[data.request.stepMode]} size: ${data.request.stepSize} transition: ${data.request.transitionTime}`,
  );
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  const payload = { ['saturation_step' + postfix]: amount };
  if (entity.publishCache.transition && typeof data.request.transitionTime === 'number') payload['transition'] = data.request.transitionTime / 10;
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, payload);
}

/**
 * Resolve the color temperature limits of a Matter Move request
 *
 * A Matter limit of 0 means the physical limit of the endpoint, and any other limit stays within the physical range.
 *
 * @param {SubscribeCommandData<Pick<ColorControl.MoveColorTemperatureRequest, 'colorTemperatureMinimumMireds' | 'colorTemperatureMaximumMireds'>>} data - The endpoint and the request with the limits in mireds.
 * @returns {{ minimum: number; maximum: number }} The limits in mireds.
 */
function colorTemperatureLimits({
  endpoint,
  request,
}: SubscribeCommandData<Pick<ColorControl.MoveColorTemperatureRequest, 'colorTemperatureMinimumMireds' | 'colorTemperatureMaximumMireds'>>): { minimum: number; maximum: number } {
  const physicalMinimum: number = endpoint.getAttribute(ColorControl.id, 'colorTempPhysicalMinMireds');
  let physicalMaximum: number = endpoint.getAttribute(ColorControl.id, 'colorTempPhysicalMaxMireds');
  // Matter uses 0xfeff when the endpoint has no physical maximum.
  if (physicalMaximum === 0) physicalMaximum = 0xfeff;
  const minimum = request.colorTemperatureMinimumMireds === 0 ? physicalMinimum : request.colorTemperatureMinimumMireds;
  const maximum = request.colorTemperatureMaximumMireds === 0 ? physicalMaximum : request.colorTemperatureMaximumMireds;
  return {
    minimum: Math.min(Math.max(minimum, physicalMinimum), physicalMaximum),
    maximum: Math.min(Math.max(maximum, physicalMinimum), physicalMaximum),
  };
}

/**
 * Queue the final color temperature of a Move or Step command as a Zigbee RGB color
 *
 * Zigbee2MQTT only moves and steps the color temperature of a light with the color_temp property.
 * Without it the plugin sends the final state: Matterbridge sets the cluster straight to the
 * destination of the command, so the light gets that color temperature converted to RGB, as
 * MoveToColorTemperature does.
 *
 * The listener runs before the transaction of the command is committed, so the caller computes the
 * destination from the request or reads it from the pending attributes.
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<unknown>} data - The executed MoveColorTemperature or StepColorTemperature command.
 * @param {number} colorTemperatureMireds - The destination of the command in mireds.
 * @param {number} [transitionTime] - The transition time of the command in tenths of a second.
 * @returns {void} Queues the RGB payload.
 */
function publishFinalColorTemperature(entity: ZigbeeEntity, data: SubscribeCommandData<unknown>, colorTemperatureMireds: number, transitionTime?: number): void {
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  // oxlint-disable-next-line typescript/no-dynamic-delete
  delete entity.publishCache.cachePayload['color' + postfix];
  // oxlint-disable-next-line typescript/no-dynamic-delete
  delete entity.publishCache.cachePayload['color_temp' + postfix];
  const rgb = kelvinToRGB(miredToKelvin(colorTemperatureMireds));
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} but color_temp${postfix} property is not available. Converting the final ${colorTemperatureMireds} to RGB ${debugStringify(rgb)}.`,
  );
  entity.publishCache.publish(data.command, { ['color' + postfix]: { r: rgb.r, g: rgb.g, b: rgb.b } }, transitionTime);
}

/**
 * Queue the final XY color of a Move or Step command as a Zigbee XY color
 *
 * Zigbee2MQTT has no converter to move or step the XY color. The plugin sends the final state
 * instead: Matterbridge sets the cluster straight to the destination of the command, so the
 * light gets those XY coordinates, as MoveToColor does.
 *
 * The listener runs before the transaction of the command is committed, so the caller reads the
 * destination with {@link pendingAttribute}.
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<unknown>} data - The executed MoveColor or StepColor command.
 * @param {number} colorX - The destination X coordinate in Matter units.
 * @param {number} colorY - The destination Y coordinate in Matter units.
 * @param {number} [transitionTime] - The transition time of the command in tenths of a second.
 * @returns {void} Queues the normalized XY coordinates.
 */
function publishFinalColor(entity: ZigbeeEntity, data: SubscribeCommandData<unknown>, colorX: number, colorY: number, transitionTime?: number): void {
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  // oxlint-disable-next-line typescript/no-dynamic-delete
  delete entity.publishCache.cachePayload['color_temp' + postfix];
  entity.publishCache.publish(
    data.command,
    { ['color' + postfix]: { x: Math.round((colorX / 65536) * 10000) / 10000, y: Math.round((colorY / 65536) * 10000) / 10000 } },
    transitionTime,
  );
}

/**
 * Queue the final XY color for a continuous XY move
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.MoveColorRequest>} data - The executed MoveColor command, with rates in XY units per second.
 * @returns {void} Queues the XY end point of the move, set by Matterbridge in the cluster when the light is on, or publishes the stop values in any state when both rates are zero.
 */
export function moveColorCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.MoveColorRequest>): void {
  if (data.request.rateX === 0 && data.request.rateY === 0) {
    // Matter 1.6.1 Application Cluster § 3.2.8.12.4: Two zero rates only stop any previous command of the cluster, like StopMoveStep, and keep the color mode.
    stopMoveStepCommand(entity, data);
    return;
  }
  saveCommand(entity.platform, data);
  if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
    // Matterbridge has already set the cluster, so the On command sends the final color.
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
    return;
  }
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)} rate: X: ${data.request.rateX} Y: ${data.request.rateY} steps/s`);
  // Matterbridge does not animate the move: it sets each axis with a nonzero rate straight to its limit, 65279 (positive rate) or 0 (negative rate),
  // and keeps an axis with a zero rate, converted from hue and saturation or color temperature when the command switches the color mode to XY.
  publishFinalColor(entity, data, pendingAttribute(data, 'currentX'), pendingAttribute(data, 'currentY'));
}

/**
 * Queue the final XY color for an XY step
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.StepColorRequest>} data - The executed StepColor command, with transition time in tenths of a second.
 * @returns {void} Queues the XY coordinates after the step, within the Matter XY range, when the light is on.
 */
export function stepColorCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.StepColorRequest>): void {
  saveCommand(entity.platform, data);
  if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
    // Matterbridge has already set the cluster, so the On command sends the final color.
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
    return;
  }
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} size: X: ${data.request.stepX} Y: ${data.request.stepY} transition: ${data.request.transitionTime}`,
  );
  // The pending coordinates already include the step and the conversion from the previous color mode. Matter limits them to 0xfeff.
  const colorX = Math.min(Math.max(pendingAttribute(data, 'currentX'), 0), 0xfeff);
  const colorY = Math.min(Math.max(pendingAttribute(data, 'currentY'), 0), 0xfeff);
  publishFinalColor(entity, data, colorX, colorY, data.request.transitionTime);
}

/**
 * Forward a continuous color temperature move in mireds per second
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.MoveColorTemperatureRequest>} data - The executed MoveColorTemperature command, with optional limits in mireds.
 * @returns {void} Publishes the Zigbee color temperature move with any non-zero limits when the light is on, or its stop value in any state when the move mode is Stop.
 */
export function moveColorTemperatureCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.MoveColorTemperatureRequest>): void {
  const rate = colorMoveRate(data.request);
  saveCommand(entity.platform, data);
  // A stop is forwarded also when Matter is OFF: MoveWithOnOff Down sets OFF at once while the light is still dimming.
  if (rate !== 'stop' && data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
    // Matterbridge has already set the cluster, so the On command sends the final color.
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
    return;
  }
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  if (!entity.hasProperty('color_temp' + postfix)) {
    if (rate === 'stop') {
      // Stop keeps the color mode, so the color temperature may be stale. The fallback never starts a move, so there is nothing to stop.
      entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} no color temperature movement to stop`);
      return;
    }
    // The move ends at the limit of its direction.
    const { minimum, maximum } = colorTemperatureLimits(data);
    publishFinalColorTemperature(entity, data, rate > 0 ? maximum : minimum);
    return;
  }
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)} mode: ${ColorControl.MoveMode[data.request.moveMode]} rate: ${data.request.rate} steps/s`);
  // A Matter limit of 0 means the physical limit, which is the Zigbee2MQTT default when the limit is omitted.
  const limits: { minimum?: number; maximum?: number } = {};
  if (data.request.colorTemperatureMinimumMireds > 0) limits.minimum = data.request.colorTemperatureMinimumMireds;
  if (data.request.colorTemperatureMaximumMireds > 0) limits.maximum = data.request.colorTemperatureMaximumMireds;
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, { ['color_temp_move' + postfix]: rate === 'stop' ? rate : { rate, ...limits } });
}

/**
 * Forward a color temperature step with the signed change in mireds
 *
 * Zigbee2MQTT does not take the limits of the step, so the device stops at its own.
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.StepColorTemperatureRequest>} data - The executed StepColorTemperature command, with transition time in tenths of a second.
 * @returns {void} Publishes the Zigbee color temperature step, with the transition when the device supports it, when the light is on.
 */
export function stepColorTemperatureCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.StepColorTemperatureRequest>): void {
  const amount = colorStepSize(data.request);
  saveCommand(entity.platform, data);
  if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
    // Matterbridge has already set the cluster, so the On command sends the final color.
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
    return;
  }
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  if (!entity.hasProperty('color_temp' + postfix)) {
    // The pending color temperature already includes the step, its limits and the conversion from the previous color mode.
    publishFinalColorTemperature(entity, data, pendingAttribute(data, 'colorTemperatureMireds'), data.request.transitionTime);
    return;
  }
  entity.log.debug(
    `Command ${command(data)} called for ${target(entity, data.endpoint)} mode: ${ColorControl.StepMode[data.request.stepMode]} size: ${data.request.stepSize} transition: ${data.request.transitionTime}`,
  );
  const payload = { ['color_temp_step' + postfix]: amount };
  if (entity.publishCache.transition && typeof data.request.transitionTime === 'number') payload['transition'] = data.request.transitionTime / 10;
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, payload);
}

/**
 * Stop the Zigbee endpoint's active color movement
 *
 * Zigbee2MQTT has no single stop for color, so the stop goes to the movement of the current color mode:
 * color temperature in color temperature mode, hue and saturation otherwise.
 *
 * @param {ZigbeeEntity} entity - The device or group that owns the endpoint.
 * @param {SubscribeCommandData<ColorControl.StopMoveStepRequest>} data - The executed StopMoveStep command.
 * @returns {void} Publishes the Zigbee2MQTT stop values when the endpoint supports the movement, also when the light is off.
 */
export function stopMoveStepCommand(entity: ZigbeeEntity, data: SubscribeCommandData<ColorControl.StopMoveStepRequest>): void {
  saveCommand(entity.platform, data);
  // Forward the stop also when Matter is OFF: MoveWithOnOff Down sets OFF at once while the light is still dimming.
  const postfix = isChildEndpoint(entity, data.endpoint) ? '_' + data.endpoint.id : '';
  let payload: Record<string, 'stop'>;
  if (data.endpoint.getAttribute(ColorControl.id, 'colorMode') === ColorControl.ColorMode.ColorTemperatureMireds) {
    if (!entity.hasProperty('color_temp' + postfix)) {
      entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} color_temp${postfix} property is not available`);
      return;
    }
    payload = { ['color_temp_move' + postfix]: 'stop' };
  } else {
    if (!data.endpoint.hasAttributeServer(ColorControl, 'currentHue')) {
      entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} hue and saturation are not available`);
      return;
    }
    payload = { ['hue_move' + postfix]: 'stop', ['saturation_move' + postfix]: 'stop' };
  }
  entity.log.debug(`Command ${command(data)} called for ${target(entity, data.endpoint)}`);
  entity.publishCache.flushAndSend();
  entity.publishCache.publish(data.command, payload);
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
    endpoint.subscribeCommand(ColorControl, 'moveColorTemperature', (data) => moveColorTemperatureCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'stepColorTemperature', (data) => stepColorTemperatureCommand(entity, data));
  }
  if (endpoint.hasAttributeServer(ColorControl, 'currentX')) {
    endpoint.subscribeCommand(ColorControl, 'moveToColor', (data) => moveToColorCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'moveColor', (data) => moveColorCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'stepColor', (data) => stepColorCommand(entity, data));
  }
  if (endpoint.hasAttributeServer(ColorControl, 'currentHue')) {
    endpoint.subscribeCommand(ColorControl, 'moveToHue', (data) => moveToHueCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'moveToSaturation', (data) => moveToSaturationCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'moveToHueAndSaturation', (data) => moveToHueAndSaturationCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'moveHue', (data) => moveHueCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'stepHue', (data) => stepHueCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'moveSaturation', (data) => moveSaturationCommand(entity, data));
    endpoint.subscribeCommand(ColorControl, 'stepSaturation', (data) => stepSaturationCommand(entity, data));
  }
  if (endpoint.hasAttributeServer(ColorControl, 'colorTemperatureMireds') || endpoint.hasAttributeServer(ColorControl, 'currentHue')) {
    endpoint.subscribeCommand(ColorControl, 'stopMoveStep', (data) => stopMoveStepCommand(entity, data));
  }
}
