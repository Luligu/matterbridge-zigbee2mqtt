/**
 * @file src/identifyCommands.ts
 * @description Handles Matter Identify commands on bridged Zigbee endpoints.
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

import type { SubscribeCommandData } from 'matterbridge';
import type { Identify } from 'matterbridge/matter/clusters';

import { command, saveCommand, target } from './commands.js';
import type { ZigbeeEntity } from './entity.js';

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
