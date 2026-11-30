/**
 * @file src/commands.ts
 * @description Shared helpers to log and record Matter commands on bridged Zigbee endpoints.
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
import { db, hk, idn, ign, LogLevel, rs } from 'matterbridge/logger';

import type { ZigbeeEntity } from './entity.js';
import type { ZigbeePlatform } from './module.js';

/**
 * Format a Matter cluster and command name for the log
 *
 * @param {SubscribeCommandData<unknown>} data - The received command and cluster metadata.
 * @returns {string} The ANSI-formatted cluster and command name.
 */
export function command(data: SubscribeCommandData<unknown>): string {
  return `${hk}${data.cluster}${db}.${hk}${data.command}${db}`;
}

/**
 * Format a device or group and endpoint for the log
 *
 * @param {ZigbeeEntity} entity - The Zigbee entity that received the command.
 * @param {MatterbridgeEndpoint} endpoint - The endpoint that received the command.
 * @returns {string} The ANSI-formatted target and endpoint name.
 */
export function target(entity: ZigbeeEntity, endpoint: MatterbridgeEndpoint): string {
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
