/**
 * @file src/onOffCommands.ts
 * @description Subscribes to and handles Matter On/Off commands on bridged Zigbee endpoints.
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
import { OnOff } from 'matterbridge/matter/clusters';

import { command, isChildEndpoint, saveCommand, target } from './commands.js';
import type { ZigbeeEntity } from './entity.js';

/** The subscription API types empty requests as undefined, and Matterbridge emits an empty object. */
type EmptyRequest = Record<string, never> | undefined;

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
