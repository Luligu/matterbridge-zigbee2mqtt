/**
 * @file vitest/commands.test.ts
 * @description Tests for Matter command forwarding and logging.
 * @author Luca Liguori
 */

import fs from 'node:fs';
import path from 'node:path';

import type { CommandHandlerData, MatterbridgeEndpoint } from 'matterbridge';
import { AnsiLogger, db, hk, ign, LogLevel, or, rs } from 'matterbridge/logger';
import { ColorControl, LevelControl } from 'matterbridge/matter/clusters';
import { setupTest } from 'matterbridge/test-utils/vitest';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';

import {
  identifyCommand,
  moveCommand,
  moveToLevelCommand,
  moveToLevelWithOnOffCommand,
  moveWithOnOffCommand,
  offCommand,
  onCommand,
  saveCommand,
  stepCommand,
  stepWithOnOffCommand,
  stopCommand,
  stopWithOnOffCommand,
  subscribeColorControlCommands,
} from '../src/commands.js';
import type { ZigbeeEntity } from '../src/entity.js';
import type { ZigbeePlatform } from '../src/module.js';
import type { PublishCache } from '../src/publishCache.js';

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

describe('saveCommand', () => {
  test('should append a command only when debug logging is enabled', () => {
    const data = { command: 'moveToLevel', endpoint: { deviceName: 'Living room dimmer' }, request: { level: 42 } } as unknown as CommandHandlerData;
    platform.log.logLevel = LogLevel.INFO;
    saveCommand(platform, data);
    expect(appendFile).not.toHaveBeenCalled();

    platform.log.logLevel = LogLevel.DEBUG;
    saveCommand(platform, data);
    expect(appendFile).toHaveBeenCalledExactlyOnceWith(commandLogPath, expect.stringMatching(/^.+ - Living room dimmer moveToLevel \{"level":42\}\n$/));
  });
});

describe('level command listeners', () => {
  test.each([
    ['moveToLevel', 0, 40, { minLevel: 1, maxLevel: 150 }, { brightness: 1 }],
    ['moveToLevel', 0, 1, { minLevel: 1, maxLevel: 150 }, undefined],
    ['moveToLevel', 200, 40, { minLevel: 1, maxLevel: 150 }, { brightness: 150 }],
    ['moveToLevel', 255, 40, {}, { brightness: 254 }],
    ['moveToLevelWithOnOff', 0, 40, { minLevel: 1, maxLevel: 150 }, { state: 'OFF' }],
    ['moveToLevelWithOnOff', 200, 40, { minLevel: 1, maxLevel: 150 }, { brightness: 150 }],
    ['moveToLevelWithOnOff', 0, 40, {}, { state: 'OFF' }],
  ] as const)('should respect endpoint level bounds for %s at %i from %i with %j', (command, level, currentLevel, bounds, expectedPayload) => {
    const name = 'Living room dimmer';
    const log = { debug: vi.fn<AnsiLogger['debug']>(), logLevel: LogLevel.INFO };
    const publish = vi.fn<PublishCache['publish']>();
    const entity = { platform, entityName: name, device: { friendly_name: name }, log, publishCache: { publish } } as unknown as ZigbeeEntity;
    const attributes: Record<string, number | boolean> = { onOff: true, currentLevel, ...bounds };
    const endpoint = { deviceName: name, log, getAttribute: (_cluster: unknown, attribute: string) => attributes[attribute] } as unknown as MatterbridgeEndpoint;
    const data = { cluster: 'levelControl', command, endpoint, request: { level, transitionTime: 10 } } as Parameters<typeof moveToLevelCommand>[1];

    const listener = command === 'moveToLevel' ? moveToLevelCommand : moveToLevelWithOnOffCommand;
    listener(entity, data);

    expect(publish.mock.calls).toEqual(expectedPayload ? [[command, expectedPayload, 10]] : []);
  });

  test.each([
    ['caps a literal rate at 254', 'move', LevelControl.MoveMode.Up, 255, false, undefined, { brightness_move: 254 }],
    ['uses the Zigbee default when the attribute is missing', 'move', LevelControl.MoveMode.Down, null, false, undefined, { brightness_move: -255 }],
    ['uses the configured Matter default', 'moveWithOnOff', LevelControl.MoveMode.Down, null, true, 35, { brightness_move_onoff: -35 }],
    ['uses the Zigbee default when the Matter default has no value', 'moveWithOnOff', LevelControl.MoveMode.Down, null, true, null, { brightness_move_onoff: -255 }],
  ] as const)('should publish the expected move rate when it %s', (_description, command, moveMode, rate, hasDefaultMoveRate, defaultMoveRate, expectedPayload) => {
    const name = 'Living room dimmer';
    const cacheCalls = vi.fn();
    const entity = {
      platform,
      entityName: name,
      device: { friendly_name: name },
      log: { debug: vi.fn<AnsiLogger['debug']>() },
      publishCache: {
        transition: false,
        flushAndSend: () => cacheCalls('flushAndSend'),
        publish: (...args: Parameters<PublishCache['publish']>) => cacheCalls('publish', ...args),
      },
    } as unknown as ZigbeeEntity;
    const endpoint = {
      deviceName: name,
      hasAttributeServer: (cluster: unknown, attribute: string) => cluster === LevelControl && attribute === 'defaultMoveRate' && hasDefaultMoveRate,
      getAttribute: (cluster: unknown, attribute: string) => (cluster === LevelControl && attribute === 'defaultMoveRate' ? defaultMoveRate : undefined),
    } as unknown as MatterbridgeEndpoint;
    const data = { cluster: 'levelControl', command, endpoint, request: { moveMode, rate, optionsMask: {}, optionsOverride: {} } } as Parameters<typeof moveCommand>[1];

    const listener = command === 'move' ? moveCommand : moveWithOnOffCommand;
    listener(entity, data);

    expect(cacheCalls.mock.calls).toEqual([['flushAndSend'], ['publish', command, expectedPayload]]);
  });

  test.each([
    ['step', stepCommand, LevelControl.StepMode.Up, 20, true, { brightness_step: 20 }],
    ['step', stepCommand, LevelControl.StepMode.Down, 20, false, { brightness_step: -20 }],
    ['stepWithOnOff', stepWithOnOffCommand, LevelControl.StepMode.Up, 20, true, { brightness_step_onoff: 20 }],
    ['stepWithOnOff', stepWithOnOffCommand, LevelControl.StepMode.Down, 20, false, { brightness_step_onoff: -20 }],
  ] as const)('should publish a signed step size for %s %s', (command, listener, stepMode, stepSize, transition, expectedPayload) => {
    const name = 'Living room dimmer';
    const cacheCalls = vi.fn();
    const entity = {
      platform,
      entityName: name,
      device: { friendly_name: name },
      log: { debug: vi.fn<AnsiLogger['debug']>(), logLevel: LogLevel.DEBUG },
      publishCache: {
        transition,
        flushAndSend: () => cacheCalls('flushAndSend'),
        publish: (...args: Parameters<PublishCache['publish']>) => cacheCalls('publish', ...args),
      },
    } as unknown as ZigbeeEntity;
    const endpoint = { deviceName: name, id: 'main', maybeId: 'main', maybeNumber: 3 } as unknown as MatterbridgeEndpoint;
    const data = { cluster: 'levelControl', command, endpoint, request: { stepMode, stepSize, transitionTime: null } } as Parameters<typeof stepCommand>[1];

    listener(entity, data);

    expect(cacheCalls.mock.calls).toEqual([['flushAndSend'], ['publish', command, expectedPayload]]);
  });

  test.each([
    ['stop', stopCommand, { brightness_move: 'stop' }],
    ['stopWithOnOff', stopWithOnOffCommand, { brightness_move_onoff: 'stop' }],
  ] as const)('should flush the cache and publish %s without a suffix on the main endpoint', (command, listener, expectedPayload) => {
    const name = 'Living room dimmer';
    const cacheCalls = vi.fn();
    const entity = {
      platform,
      entityName: name,
      device: { friendly_name: name },
      log: { debug: vi.fn<AnsiLogger['debug']>() },
      publishCache: {
        flushAndSend: () => cacheCalls('flushAndSend'),
        publish: (...args: Parameters<PublishCache['publish']>) => cacheCalls('publish', ...args),
      },
    } as unknown as ZigbeeEntity;
    const endpoint = { deviceName: name, id: 'main', maybeId: 'main', maybeNumber: 3 } as unknown as MatterbridgeEndpoint;
    const data = { cluster: 'levelControl', command, endpoint, request: { optionsMask: {}, optionsOverride: {} } } as Parameters<typeof stopCommand>[1];

    listener(entity, data);

    expect(cacheCalls.mock.calls).toEqual([['flushAndSend'], ['publish', command, expectedPayload]]);
  });
});

describe('command listeners', () => {
  test('should record Identify and log its duration and target for a group', () => {
    const debug = vi.fn<AnsiLogger['debug']>();
    const entity = { platform, isGroup: true, group: { friendly_name: 'Hall lights' }, log: { debug, logLevel: LogLevel.DEBUG }, eidn: or } as unknown as ZigbeeEntity;
    const endpoint = { deviceName: 'Hall lights', maybeId: 'hallLights', maybeNumber: 2 } as unknown as MatterbridgeEndpoint;
    const data = { cluster: 'identify', command: 'identify', endpoint, request: { identifyTime: 5 } } as Parameters<typeof identifyCommand>[1];

    identifyCommand(entity, data);

    expect(appendFile).toHaveBeenCalledExactlyOnceWith(commandLogPath, expect.stringContaining(' - Hall lights identify {"identifyTime":5}\n'));
    expect(debug).toHaveBeenCalledExactlyOnceWith(
      `Command ${hk}identify${db}.${hk}identify${db} (5s) executed for group ${ign}Hall lights${rs}${db} endpoint ${or}hallLights${db}:${or}2${db}`,
    );
  });

  test.each([
    ['main', 'on', 'ON', onCommand],
    ['child', 'on', 'ON', onCommand],
    ['main', 'off', 'OFF', offCommand],
    ['child', 'off', 'OFF', offCommand],
  ] as const)('should record and queue the %s endpoint command for %s', (endpointKind, command, expectedState, listener) => {
    const name = 'Living room dimmer';
    const deviceName = endpointKind === 'child' ? 'Living room dimmer left' : name;
    const postfix = endpointKind === 'child' ? '_left' : '';
    const publish = vi.fn<PublishCache['publish']>();
    const setAttributes = vi.fn<PublishCache['setAttributes']>();
    const entity = {
      platform,
      entityName: name,
      device: { friendly_name: name },
      isGroup: false,
      eidn: or,
      log: { debug: vi.fn<AnsiLogger['debug']>(), logLevel: LogLevel.DEBUG },
      publishCache: { publish, setAttributes },
    } as unknown as ZigbeeEntity;
    const endpoint = { deviceName, id: 'left', maybeId: 'left', maybeNumber: 3 } as unknown as MatterbridgeEndpoint;
    const data = { cluster: 'onOff', command, endpoint, request: command === 'on' ? {} : undefined } as Parameters<typeof onCommand>[1];

    listener(entity, data);

    expect(appendFile).toHaveBeenCalledExactlyOnceWith(commandLogPath, expect.stringContaining(` - ${deviceName} ${command} {}\n`));
    expect(publish).toHaveBeenCalledExactlyOnceWith(command, { ['state' + postfix]: expectedState });
    expect(setAttributes.mock.calls).toEqual(expectedState === 'ON' ? [[endpoint, postfix || undefined]] : []);
  });
});

describe('Color Control subscriptions', () => {
  test('should subscribe only to MoveToColor when the endpoint exposes XY without color temperature or hue', () => {
    const entity = { platform } as ZigbeeEntity;
    const subscribeCommand = vi.fn();
    const endpoint = {
      hasAttributeServer: (cluster: unknown, attribute: string) => cluster === ColorControl && attribute === 'currentX',
      subscribeCommand,
    } as unknown as MatterbridgeEndpoint;

    subscribeColorControlCommands(entity, endpoint);

    expect(subscribeCommand).toHaveBeenCalledExactlyOnceWith(ColorControl, 'moveToColor', expect.any(Function));
  });
});
