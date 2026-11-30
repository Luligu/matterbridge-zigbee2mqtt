/**
 * @file vitest/commands.test.ts
 * @description Tests for the shared Matter command helpers.
 * @author Luca Liguori
 */

import fs from 'node:fs';
import path from 'node:path';

import type { CommandHandlerData, MatterbridgeEndpoint } from 'matterbridge';
import { AnsiLogger, db, hk, idn, ign, LogLevel, or, rs } from 'matterbridge/logger';
import { setupTest } from 'matterbridge/test-utils/vitest';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';

import { command, isChildEndpoint, saveCommand, target } from '../src/commands.js';
import type { ZigbeeEntity } from '../src/entity.js';
import type { ZigbeePlatform } from '../src/module.js';

await setupTest('Commands', false);

const platform = {
  name: 'matterbridge-zigbee2mqtt',
  log: new AnsiLogger({ logName: 'Commands', logLevel: LogLevel.DEBUG }),
  matterbridge: { matterbridgePluginDirectory: 'plugins' },
} as unknown as ZigbeePlatform;
const commandLogPath = path.join('plugins', 'matterbridge-zigbee2mqtt', 'matter-commands.txt');
let appendFile: MockInstance<typeof fs.appendFileSync>;

beforeEach(() => {
  appendFile = vi.spyOn(fs, 'appendFileSync').mockImplementation(() => {});
});

afterEach(() => {
  appendFile.mockRestore();
});

describe('command helpers', () => {
  test('should append a command only when debug logging is enabled', () => {
    const data = { command: 'moveToLevel', endpoint: { deviceName: 'Living room dimmer' }, request: { level: 42 } } as unknown as CommandHandlerData;
    platform.log.logLevel = LogLevel.INFO;
    saveCommand(platform, data);
    expect(appendFile).not.toHaveBeenCalled();

    platform.log.logLevel = LogLevel.DEBUG;
    saveCommand(platform, data);
    expect(appendFile).toHaveBeenCalledExactlyOnceWith(commandLogPath, expect.stringMatching(/^.+ - Living room dimmer moveToLevel \{"level":42\}\n$/));
  });

  test('should append an empty object when the command has no request', () => {
    const data = { command: 'off', endpoint: { deviceName: 'Living room dimmer' }, request: undefined } as unknown as CommandHandlerData;
    platform.log.logLevel = LogLevel.DEBUG;
    saveCommand(platform, data);
    expect(appendFile).toHaveBeenCalledExactlyOnceWith(commandLogPath, expect.stringContaining(' - Living room dimmer off {}\n'));
  });

  test('should format the cluster and command name', () => {
    expect(command({ cluster: 'identify', command: 'identify' } as Parameters<typeof command>[0])).toBe(`${hk}identify${db}.${hk}identify${db}`);
  });

  test.each([
    ['group', { isGroup: true, group: { friendly_name: 'Hall lights' }, eidn: or }, `group ${ign}Hall lights`],
    ['device', { isGroup: false, device: { friendly_name: 'Hall light' }, eidn: or }, `device ${idn}Hall light`],
  ] as const)('should format the %s and endpoint', (_kind, entity, expectedName) => {
    const endpoint = { maybeId: 'hallLights', maybeNumber: 2 } as unknown as MatterbridgeEndpoint;
    expect(target(entity as unknown as ZigbeeEntity, endpoint)).toBe(`${expectedName}${rs}${db} endpoint ${or}hallLights${db}:${or}2${db}`);
  });

  test('should detect a child endpoint when the endpoint name differs from the entity name', () => {
    const entity = { entityName: 'Hall light' } as ZigbeeEntity;
    expect(isChildEndpoint(entity, { deviceName: 'Hall light' } as MatterbridgeEndpoint)).toBe(false);
    expect(isChildEndpoint(entity, { deviceName: 'Hall light left' } as MatterbridgeEndpoint)).toBe(true);
  });
});
