/**
 * @file vitest/levelControlCommands.test.ts
 * @description Tests for the Matter Level Control command listeners.
 * @author Luca Liguori
 */

import { LevelControl } from 'matterbridge/matter/clusters';
import { setupTest } from 'matterbridge/test-utils/vitest';
import { describe, expect, test } from 'vitest';

import {
  moveCommand,
  moveToLevelCommand,
  moveToLevelWithOnOffCommand,
  moveWithOnOffCommand,
  stepCommand,
  stepWithOnOffCommand,
  stopCommand,
  stopWithOnOffCommand,
  subscribeLevelControlCommands,
} from '../src/levelControlCommands.js';
import { runCommand, runSubscribedCommands } from './commandsTestSetup.js';

await setupTest('LevelControlCommands', false);

const { Up, Down } = LevelControl.MoveMode;
const bounds = { minLevel: 1, maxLevel: 150 };

describe('Level Control command listeners', () => {
  test.each([
    ['clamps to the minimum level', 0, { onOff: true, currentLevel: 40, ...bounds }, false, { brightness: 1 }],
    ['clamps to the maximum level', 200, { onOff: true, currentLevel: 40, ...bounds }, false, { brightness: 150 }],
    ['uses the default bounds', 255, { onOff: true, currentLevel: 40 }, false, { brightness: 254 }],
    ['targets a child endpoint', 100, { onOff: true, currentLevel: 40, ...bounds }, true, { brightness_left: 100 }],
    ['finds the clamped level unchanged', 0, { onOff: true, currentLevel: 1, ...bounds }, false, undefined],
    ['finds the light off', 100, { onOff: false, currentLevel: 40, ...bounds }, false, undefined],
  ] as const)('should queue the brightness for moveToLevel when it %s', (_description, level, attributes, child, expectedPayload) => {
    const { calls } = runCommand(moveToLevelCommand, 'levelControl', 'moveToLevel', { level, transitionTime: 10 }, { attributes, child });

    expect(calls).toEqual(expectedPayload ? [['publish', 'moveToLevel', expectedPayload, 10]] : []);
  });

  test.each([
    ['turns off at the minimum level', 0, { onOff: true, ...bounds }, false, { state: 'OFF' }],
    ['turns off at the default minimum level', 0, { onOff: true }, false, { state: 'OFF' }],
    ['clamps to the maximum level', 200, { onOff: true, ...bounds }, false, { brightness: 150 }],
    ['targets a child endpoint', 100, { onOff: true, ...bounds }, true, { brightness_left: 100 }],
    ['finds the light already off at the minimum level', 0, { onOff: false, ...bounds }, false, undefined],
  ] as const)('should queue the state or brightness for moveToLevelWithOnOff when it %s', (_description, level, attributes, child, expectedPayload) => {
    const { calls } = runCommand(moveToLevelWithOnOffCommand, 'levelControl', 'moveToLevelWithOnOff', { level, transitionTime: 10 }, { attributes, child });

    expect(calls).toEqual(expectedPayload ? [['publish', 'moveToLevelWithOnOff', expectedPayload, 10]] : []);
  });

  test('should turn the light on with its stored attributes for moveToLevelWithOnOff when the light is off', () => {
    const request = { level: 100, transitionTime: 10 };
    const { calls, cachePayload, endpoint } = runCommand(moveToLevelWithOnOffCommand, 'levelControl', 'moveToLevelWithOnOff', request, { attributes: { onOff: false } });

    expect(cachePayload).toEqual({ state: 'ON' });
    expect(calls).toEqual([
      ['setAttributes', endpoint, ''],
      ['publish', 'moveToLevelWithOnOff', { brightness: 100 }, 10],
    ]);
  });

  test.each([
    ['caps a literal rate at 254', 'move', moveCommand, Up, 255, {}, { brightness_move: 254 }],
    ['uses the Zigbee default without a Matter default', 'move', moveCommand, Down, null, {}, { brightness_move: -255 }],
    ['targets a child endpoint', 'move', moveCommand, Up, 10, { child: true }, { brightness_move_left: 10 }],
    [
      'uses the configured Matter default',
      'moveWithOnOff',
      moveWithOnOffCommand,
      Down,
      null,
      { attributeServers: ['defaultMoveRate'], attributes: { defaultMoveRate: 35 } },
      { brightness_move_onoff: -35 },
    ],
    [
      'uses the Zigbee default when the Matter default has no value',
      'moveWithOnOff',
      moveWithOnOffCommand,
      Down,
      null,
      { attributeServers: ['defaultMoveRate'] },
      { brightness_move_onoff: -255 },
    ],
    ['targets a child endpoint', 'moveWithOnOff', moveWithOnOffCommand, Up, 30, { child: true }, { brightness_move_onoff_left: 30 }],
  ] as const)('should publish the signed move rate when it %s for %s', (_description, command, listener, moveMode, rate, options, expectedPayload) => {
    const { calls } = runCommand(listener, 'levelControl', command, { moveMode, rate }, options);

    expect(calls).toEqual([['flushAndSend'], ['publish', command, expectedPayload]]);
  });

  test.each([
    ['step', stepCommand, LevelControl.StepMode.Up, 15, { transition: true }, { brightness_step: 20, transition: 1.5 }],
    ['step', stepCommand, LevelControl.StepMode.Down, null, { transition: true }, { brightness_step: -20 }],
    ['step', stepCommand, LevelControl.StepMode.Up, 15, { child: true }, { brightness_step_left: 20 }],
    ['stepWithOnOff', stepWithOnOffCommand, LevelControl.StepMode.Up, 0, { transition: true }, { brightness_step_onoff: 20, transition: 0 }],
    ['stepWithOnOff', stepWithOnOffCommand, LevelControl.StepMode.Down, null, { transition: true }, { brightness_step_onoff: -20 }],
    ['stepWithOnOff', stepWithOnOffCommand, LevelControl.StepMode.Up, 15, { child: true }, { brightness_step_onoff_left: 20 }],
  ] as const)('should publish the signed step size for %s with mode %s, transition time %s and %j', (command, listener, stepMode, transitionTime, options, expectedPayload) => {
    const { calls } = runCommand(listener, 'levelControl', command, { stepMode, stepSize: 20, transitionTime }, options);

    expect(calls).toEqual([['flushAndSend'], ['publish', command, expectedPayload]]);
  });

  test.each([
    ['stop', stopCommand, false, { brightness_move: 'stop' }],
    ['stop', stopCommand, true, { brightness_move_left: 'stop' }],
    ['stopWithOnOff', stopWithOnOffCommand, false, { brightness_move_onoff: 'stop' }],
    ['stopWithOnOff', stopWithOnOffCommand, true, { brightness_move_onoff_left: 'stop' }],
  ] as const)('should flush the cache and publish the stop value for %s in any on/off state when child is %s', (command, listener, child, expectedPayload) => {
    for (const onOff of [true, false]) {
      const { calls } = runCommand(listener, 'levelControl', command, { optionsMask: {}, optionsOverride: {} }, { child, attributes: { onOff } });

      expect(calls).toEqual([['flushAndSend'], ['publish', command, expectedPayload]]);
    }
  });

  test.each([
    ['move', moveCommand, { moveMode: Up, rate: 10 }],
    ['step', stepCommand, { stepMode: LevelControl.StepMode.Up, stepSize: 20, transitionTime: 10 }],
  ] as const)('should not flush the cache or publish %s when the light is off', (command, listener, request) => {
    const { calls } = runCommand(listener, 'levelControl', command, request, { attributes: { onOff: false } });

    expect(calls).toEqual([]);
  });
});

describe('Level Control command subscriptions', () => {
  test('should route every Level Control command to its listener when the endpoint is subscribed', () => {
    const names = ['moveToLevel', 'moveToLevelWithOnOff', 'move', 'moveWithOnOff', 'step', 'stepWithOnOff', 'stop', 'stopWithOnOff'];
    const request = { level: 100, moveMode: Up, rate: 10, stepMode: LevelControl.StepMode.Up, stepSize: 10, transitionTime: 0 };
    const { subscribed, published } = runSubscribedCommands(subscribeLevelControlCommands, 'levelControl', request, { attributes: { onOff: true, currentLevel: 40 } });

    expect(subscribed).toEqual(names.map((name) => [LevelControl, name]));
    expect(published).toEqual(names);
  });
});
