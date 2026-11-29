/**
 * @file src/commands.ts
 * @description Handles and records Matter commands on bridged Zigbee endpoints.
 * @author Luca Liguori
 * @created 2026-11-29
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

import fs from 'node:fs';
import path from 'node:path';

import type { CommandHandlerData, SubscribeCommandData } from 'matterbridge';
import { type AnsiLogger, LogLevel } from 'matterbridge/logger';
import type { Identify } from 'matterbridge/matter/clusters';

import type { ZigbeePlatform } from './module.js';

/**
 * Append a Matter command to the plugin's command log in debug mode
 *
 * @param {ZigbeePlatform} platform - The platform that owns the plugin directory.
 * @param {AnsiLogger} log - The entity logger whose level controls command recording.
 * @param {string} command - The Matter command name.
 * @param {CommandHandlerData} data - The endpoint and request for the command.
 */
export function saveCommands(platform: ZigbeePlatform, log: AnsiLogger, command: string, data: CommandHandlerData): void {
  if (log.logLevel === LogLevel.DEBUG) {
    const filePath = path.join(platform.matterbridge.matterbridgePluginDirectory, platform.name, 'matter-commands.txt');
    fs.appendFileSync(filePath, `${new Date().toLocaleString()} - ` + data.endpoint.deviceName + ' ' + command + ' ' + JSON.stringify(data.request).replaceAll('\\"', '"') + '\n');
  }
}

/**
 * Log Identify commands after Matter executes them
 *
 * @param {SubscribeCommandData<Identify.IdentifyRequest>} data - The executed Identify command.
 */
export function identifyCommandListener({ endpoint, request: { identifyTime } }: SubscribeCommandData<Identify.IdentifyRequest>): void {
  endpoint.log.debug(`Identify command executed for ${endpoint.deviceName} (${identifyTime}s)`);
}
