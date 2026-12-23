/**
 * @file src/levelControlCommands.ts
 * @description Subscribes to and handles Matter Level Control commands on bridged Zigbee endpoints.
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
import { LevelControl, OnOff } from 'matterbridge/matter/clusters';

import { command, isChildEndpoint, saveCommand, target } from './commands.js';
import type { ZigbeeEntity } from './entity.js';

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
 * @returns {void} Publishes the Zigbee move when the light is on, using the device default rate when no rate is configured in Matter.
 */
export function moveCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.MoveRequest>): void {
  const rate = moveRate(data);
  saveCommand(entity.platform, data);
  if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
    return;
  }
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
 * @returns {void} Publishes the Zigbee step when the light is on and includes the transition when the device supports it.
 */
export function stepCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.StepRequest>): void {
  const amount = stepSize(data);
  saveCommand(entity.platform, data);
  if (data.endpoint.getAttribute(OnOff.id, 'onOff') === false) {
    entity.log.debug(`Command ${command(data)} ignored for ${target(entity, data.endpoint)} light OFF`);
    return;
  }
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
 * @returns {void} Publishes the Zigbee2MQTT stop value, also when the light is off.
 */
export function stopCommand(entity: ZigbeeEntity, data: SubscribeCommandData<LevelControl.StopRequest>): void {
  saveCommand(entity.platform, data);
  // Forward the stop also when Matter is OFF: MoveWithOnOff Down sets OFF at once while the light is still dimming.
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
