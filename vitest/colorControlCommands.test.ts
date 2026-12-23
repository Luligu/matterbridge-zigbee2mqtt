/**
 * @file vitest/colorControlCommands.test.ts
 * @description Tests for the Matter Color Control command listeners.
 * @author Luca Liguori
 */

import { ColorControl } from 'matterbridge/matter/clusters';
import { setupTest } from 'matterbridge/test-utils/vitest';
import { kelvinToRGB, miredToKelvin } from 'matterbridge/utils';
import { describe, expect, test } from 'vitest';

import {
  moveColorCommand,
  moveColorTemperatureCommand,
  moveHueCommand,
  moveSaturationCommand,
  moveToColorCommand,
  moveToColorTemperatureCommand,
  moveToHueAndSaturationCommand,
  moveToHueCommand,
  moveToSaturationCommand,
  stepColorCommand,
  stepColorTemperatureCommand,
  stepHueCommand,
  stepSaturationCommand,
  stopMoveStepCommand,
  subscribeColorControlCommands,
} from '../src/colorControlCommands.js';
import { runCommand, runSubscribedCommands } from './commandsTestSetup.js';

await setupTest('ColorControlCommands', false);

const { Stop, Up, Down } = ColorControl.MoveMode;
const StepUp = ColorControl.StepMode.Up;
const StepDown = ColorControl.StepMode.Down;
const { ColorTemperatureMireds: CT, CurrentXAndCurrentY: XY, CurrentHueAndCurrentSaturation: HS } = ColorControl.ColorMode;
const colorTemp = { properties: ['color_temp'] };
const noLimits = { colorTemperatureMinimumMireds: 0, colorTemperatureMaximumMireds: 0 };
const physical = { colorTempPhysicalMinMireds: 153, colorTempPhysicalMaxMireds: 500 };

/**
 * Convert a color temperature to the RGB color the plugin publishes
 *
 * @param {number} mireds - The color temperature in mireds.
 * @returns {{ r: number; g: number; b: number }} The RGB color.
 */
function rgb(mireds: number): { r: number; g: number; b: number } {
  const { r, g, b } = kelvinToRGB(miredToKelvin(mireds));
  return { r, g, b };
}

describe('Color Control absolute command listeners', () => {
  test.each([
    ['the color temperature changes', { onOff: true, colorMode: CT, colorTemperatureMireds: 250 }, colorTemp, { color_temp: 300 }],
    ['the color mode is not color temperature', { onOff: true, colorMode: HS, colorTemperatureMireds: 300 }, colorTemp, { color_temp: 300 }],
    ['the endpoint is a child', { onOff: true, colorMode: CT, colorTemperatureMireds: 250 }, { properties: ['color_temp_left'], child: true }, { color_temp_left: 300 }],
    [
      'the entity has only root color_temp but child has none',
      { onOff: true, colorMode: CT, colorTemperatureMireds: 300 },
      { ...colorTemp, child: true },
      { color_left: rgb(300) },
    ],
    ['the entity has no color_temp property', { onOff: true, colorMode: CT, colorTemperatureMireds: 300 }, {}, { color: rgb(300) }],
    ['the color temperature is unchanged', { onOff: true, colorMode: CT, colorTemperatureMireds: 300 }, colorTemp, undefined],
    ['the child color temperature is unchanged', { onOff: true, colorMode: CT, colorTemperatureMireds: 300 }, { properties: ['color_temp_left'], child: true }, undefined],
    ['the light is off', { onOff: false, colorMode: CT, colorTemperatureMireds: 250 }, colorTemp, undefined],
  ] as const)('should queue the color temperature for moveToColorTemperature when %s', (_description, attributes, options, expectedPayload) => {
    const request = { colorTemperatureMireds: 300, transitionTime: 10 };
    const { calls } = runCommand(moveToColorTemperatureCommand, 'colorControl', 'moveToColorTemperature', request, {
      ...options,
      attributes,
      pending: { ...attributes, colorMode: CT, colorTemperatureMireds: 300 },
    });

    expect(calls).toEqual(expectedPayload ? [['publish', 'moveToColorTemperature', expectedPayload, 10]] : []);
  });

  test.each([
    ['above the maximum', 600, 250, 500, colorTemp, { color_temp: 500 }],
    ['below the minimum', 100, 250, 153, colorTemp, { color_temp: 153 }],
    ['above the maximum without color_temp', 600, 250, 500, {}, { color: rgb(500) }],
    ['above the maximum already reached', 600, 500, 500, colorTemp, undefined],
  ] as const)(
    'should use the clamped color temperature for moveToColorTemperature when the request is %s',
    (_description, requested, current, clamped, options, expectedPayload) => {
      const request = { colorTemperatureMireds: requested, transitionTime: 10 };
      const { calls } = runCommand(moveToColorTemperatureCommand, 'colorControl', 'moveToColorTemperature', request, {
        ...options,
        attributes: { onOff: true, colorMode: CT, colorTemperatureMireds: current },
        pending: { colorMode: CT, colorTemperatureMireds: clamped },
      });

      expect(calls).toEqual(expectedPayload ? [['publish', 'moveToColorTemperature', expectedPayload, 10]] : []);
    },
  );

  test.each([
    ['moveToHue', moveToHueCommand, { hue: 127 }, { currentHue: 127, currentSaturation: 127 }, { h: 180, s: 50 }],
    ['moveToSaturation', moveToSaturationCommand, { saturation: 127 }, { currentHue: 127, currentSaturation: 127 }, { h: 180, s: 50 }],
  ] as const)('should publish the color converted by the command and not the stale attributes for %s in XY mode', (command, listener, request, pending, expectedColor) => {
    const { calls } = runCommand(
      listener,
      'colorControl',
      command,
      { ...request, transitionTime: 10 },
      {
        attributes: { onOff: true, colorMode: XY, currentHue: 10, currentSaturation: 254 },
        pending: { colorMode: HS, ...pending },
      },
    );

    expect(calls).toEqual([['publish', command, { color: expectedColor }, 10]]);
  });

  test.each([
    ['X changes', { onOff: true, colorMode: XY, currentX: 100, currentY: 30000 }, false, 'color'],
    ['Y changes', { onOff: true, colorMode: XY, currentX: 32000, currentY: 100 }, false, 'color'],
    ['the color mode is not XY', { onOff: true, colorMode: HS, currentX: 32000, currentY: 30000 }, false, 'color'],
    ['the endpoint is a child', { onOff: true, colorMode: HS, currentX: 32000, currentY: 30000 }, true, 'color_left'],
    ['the color is unchanged', { onOff: true, colorMode: XY, currentX: 32000, currentY: 30000 }, false, undefined],
    ['the light is off', { onOff: false, colorMode: HS, currentX: 32000, currentY: 30000 }, false, undefined],
  ] as const)('should queue the XY color for moveToColor when %s', (_description, attributes, child, expectedKey) => {
    const request = { colorX: 32000, colorY: 30000, transitionTime: 10 };
    const { calls } = runCommand(moveToColorCommand, 'colorControl', 'moveToColor', request, { attributes, child });

    expect(calls).toEqual(expectedKey ? [['publish', 'moveToColor', { [expectedKey]: { x: 0.4883, y: 0.4578 } }, 10]] : []);
  });

  test.each([
    ['moveToHue', moveToHueCommand, { hue: 127 }, { onOff: true, colorMode: HS, currentHue: 10, currentSaturation: 254 }, false, { h: 180, s: 100 }],
    ['moveToHue', moveToHueCommand, { hue: 127 }, { onOff: true, colorMode: XY, currentHue: 127, currentSaturation: 254 }, true, { h: 180, s: 100 }],
    ['moveToHue', moveToHueCommand, { hue: 127 }, { onOff: true, colorMode: HS, currentHue: 127, currentSaturation: 254 }, false, undefined],
    ['moveToHue', moveToHueCommand, { hue: 127 }, { onOff: false, colorMode: XY, currentHue: 10, currentSaturation: 254 }, false, undefined],
    ['moveToSaturation', moveToSaturationCommand, { saturation: 127 }, { onOff: true, colorMode: HS, currentHue: 254, currentSaturation: 10 }, false, { h: 360, s: 50 }],
    ['moveToSaturation', moveToSaturationCommand, { saturation: 127 }, { onOff: true, colorMode: XY, currentHue: 254, currentSaturation: 127 }, true, { h: 360, s: 50 }],
    ['moveToSaturation', moveToSaturationCommand, { saturation: 127 }, { onOff: true, colorMode: HS, currentHue: 254, currentSaturation: 127 }, false, undefined],
    ['moveToSaturation', moveToSaturationCommand, { saturation: 127 }, { onOff: false, colorMode: XY, currentHue: 254, currentSaturation: 10 }, false, undefined],
    [
      'moveToHueAndSaturation',
      moveToHueAndSaturationCommand,
      { hue: 127, saturation: 127 },
      { onOff: true, colorMode: HS, currentHue: 10, currentSaturation: 127 },
      false,
      { h: 180, s: 50 },
    ],
    [
      'moveToHueAndSaturation',
      moveToHueAndSaturationCommand,
      { hue: 127, saturation: 127 },
      { onOff: true, colorMode: HS, currentHue: 127, currentSaturation: 10 },
      false,
      { h: 180, s: 50 },
    ],
    [
      'moveToHueAndSaturation',
      moveToHueAndSaturationCommand,
      { hue: 127, saturation: 127 },
      { onOff: true, colorMode: XY, currentHue: 127, currentSaturation: 127 },
      true,
      { h: 180, s: 50 },
    ],
    [
      'moveToHueAndSaturation',
      moveToHueAndSaturationCommand,
      { hue: 127, saturation: 127 },
      { onOff: true, colorMode: HS, currentHue: 127, currentSaturation: 127 },
      false,
      undefined,
    ],
    [
      'moveToHueAndSaturation',
      moveToHueAndSaturationCommand,
      { hue: 127, saturation: 127 },
      { onOff: false, colorMode: XY, currentHue: 10, currentSaturation: 10 },
      false,
      undefined,
    ],
  ] as const)('should queue the hue and saturation for %s with %j from %j when child is %s', (command, listener, request, attributes, child, expectedColor) => {
    const { calls } = runCommand(listener, 'colorControl', command, { ...request, transitionTime: 10 }, { attributes, child });

    expect(calls).toEqual(expectedColor ? [['publish', command, { [child ? 'color_left' : 'color']: expectedColor }, 10]] : []);
  });
});

describe('Color Control relative command listeners', () => {
  test.each([
    ['moveHue', moveHueCommand, { moveMode: Up, rate: 20 }, {}, { hue_move: 20 }],
    ['moveHue', moveHueCommand, { moveMode: Down, rate: 20 }, {}, { hue_move: -20 }],
    ['moveHue', moveHueCommand, { moveMode: Stop, rate: 0 }, {}, { hue_move: 'stop' }],
    ['moveHue', moveHueCommand, { moveMode: Up, rate: 20 }, { child: true }, { hue_move_left: 20 }],
    ['moveSaturation', moveSaturationCommand, { moveMode: Down, rate: 15 }, {}, { saturation_move: -15 }],
    ['moveSaturation', moveSaturationCommand, { moveMode: Up, rate: 15 }, { child: true }, { saturation_move_left: 15 }],
    ['moveColorTemperature', moveColorTemperatureCommand, { moveMode: Up, rate: 30, ...noLimits }, colorTemp, { color_temp_move: { rate: 30 } }],
    [
      'moveColorTemperature',
      moveColorTemperatureCommand,
      { moveMode: Down, rate: 30, colorTemperatureMinimumMireds: 200, colorTemperatureMaximumMireds: 400 },
      colorTemp,
      { color_temp_move: { rate: -30, minimum: 200, maximum: 400 } },
    ],
    ['moveColorTemperature', moveColorTemperatureCommand, { moveMode: Stop, rate: 0, ...noLimits }, colorTemp, { color_temp_move: 'stop' }],
    [
      'moveColorTemperature',
      moveColorTemperatureCommand,
      { moveMode: Up, rate: 30, ...noLimits },
      { properties: ['color_temp_left'], child: true },
      { color_temp_move_left: { rate: 30 } },
    ],
  ] as const)('should publish a signed rate or stop for %s with %j and %j', (command, listener, request, options, expectedPayload) => {
    const { calls } = runCommand(listener, 'colorControl', command, request, options);

    expect(calls).toEqual([['flushAndSend'], ['publish', command, expectedPayload]]);
  });

  test.each([
    ['stepHue', stepHueCommand, { stepMode: StepUp, stepSize: 20, transitionTime: 15 }, { transition: true }, { hue_step: 20, transition: 1.5 }],
    ['stepHue', stepHueCommand, { stepMode: StepDown, stepSize: 20, transitionTime: null }, { transition: true }, { hue_step: -20 }],
    ['stepHue', stepHueCommand, { stepMode: StepUp, stepSize: 20, transitionTime: 15 }, { child: true }, { hue_step_left: 20 }],
    ['stepSaturation', stepSaturationCommand, { stepMode: StepUp, stepSize: 15, transitionTime: 10 }, { transition: true }, { saturation_step: 15, transition: 1 }],
    ['stepSaturation', stepSaturationCommand, { stepMode: StepDown, stepSize: 15, transitionTime: null }, { transition: true }, { saturation_step: -15 }],
    ['stepSaturation', stepSaturationCommand, { stepMode: StepUp, stepSize: 15, transitionTime: 10 }, { child: true }, { saturation_step_left: 15 }],
    [
      'stepColorTemperature',
      stepColorTemperatureCommand,
      { stepMode: StepDown, stepSize: 50, transitionTime: 10, ...noLimits },
      { ...colorTemp, transition: true },
      { color_temp_step: -50, transition: 1 },
    ],
    [
      'stepColorTemperature',
      stepColorTemperatureCommand,
      { stepMode: StepUp, stepSize: 50, transitionTime: null, ...noLimits },
      { ...colorTemp, transition: true },
      { color_temp_step: 50 },
    ],
    [
      'stepColorTemperature',
      stepColorTemperatureCommand,
      { stepMode: StepUp, stepSize: 50, transitionTime: 10, ...noLimits },
      { properties: ['color_temp_left'], child: true },
      { color_temp_step_left: 50 },
    ],
  ] as const)('should publish a signed step size for %s with %j and %j', (command, listener, request, options, expectedPayload) => {
    const { calls } = runCommand(listener, 'colorControl', command, request, options);

    expect(calls).toEqual([['flushAndSend'], ['publish', command, expectedPayload]]);
  });

  test.each([
    // Matterbridge sets each axis of MoveColor to its limit: 65279 for a positive rate, 0 for a negative one.
    ['moveColor', moveColorCommand, { rateX: 100, rateY: -100 }, false, undefined, { currentX: 65279, currentY: 0 }, { x: 0.9961, y: 0 }],
    ['stepColor', stepColorCommand, { stepX: 1000, stepY: -1000, transitionTime: 10 }, false, 10, { currentX: 33000, currentY: 29000 }, { x: 0.5035, y: 0.4425 }],
    ['stepColor', stepColorCommand, { stepX: 40000, stepY: -40000, transitionTime: 0 }, true, 0, { currentX: 72000, currentY: -10000 }, { x: 0.9961, y: 0 }],
  ] as const)('should queue the pending XY color for %s with %j when child is %s', (command, listener, request, child, transitionTime, pending, expectedColor) => {
    const { calls } = runCommand(listener, 'colorControl', command, request, { child, pending });

    expect(calls).toEqual([['publish', command, { [child ? 'color_left' : 'color']: expectedColor }, transitionTime]]);
  });

  test.each([
    // MoveColor sets X to its limit and keeps the Y converted from hue and saturation (zero rate).
    ['moveColor', moveColorCommand, { rateX: 100, rateY: 0 }, undefined, { x: 0.9961, y: 0.4082 }],
    ['stepColor', stepColorCommand, { stepX: 1000, stepY: -1000, transitionTime: 10 }, 10, { x: 0.1933, y: 0.3251 }],
  ] as const)(
    'should publish the XY converted by the command and not the stale attributes for %s in hue and saturation mode',
    (command, listener, request, transitionTime, expectedColor) => {
      const { calls } = runCommand(listener, 'colorControl', command, request, {
        attributes: { colorMode: ColorControl.ColorMode.CurrentHueAndCurrentSaturation, currentX: 23000, currentY: 21000 },
        pending: { colorMode: ColorControl.ColorMode.CurrentXAndCurrentY, currentX: command === 'moveColor' ? 65279 : 12669, currentY: command === 'moveColor' ? 26750 : 21309 },
      });

      expect(calls).toEqual([['publish', command, { color: expectedColor }, transitionTime]]);
    },
  );

  test.each([
    ['moveColorTemperature', moveColorTemperatureCommand, { moveMode: Up, rate: 30, ...noLimits }, physical, false, undefined, 500],
    [
      'moveColorTemperature',
      moveColorTemperatureCommand,
      { moveMode: Down, rate: 30, colorTemperatureMinimumMireds: 200, colorTemperatureMaximumMireds: 0 },
      physical,
      false,
      undefined,
      200,
    ],
    [
      'moveColorTemperature',
      moveColorTemperatureCommand,
      { moveMode: Up, rate: 30, colorTemperatureMinimumMireds: 0, colorTemperatureMaximumMireds: 400 },
      { colorTempPhysicalMinMireds: 153, colorTempPhysicalMaxMireds: 0 },
      false,
      undefined,
      400,
    ],
    ['moveColorTemperature', moveColorTemperatureCommand, { moveMode: Up, rate: 30, ...noLimits }, physical, true, undefined, 500],
    // The pending color temperature is the end point of the step, set by Matterbridge.
    ['stepColorTemperature', stepColorTemperatureCommand, { stepMode: StepUp, stepSize: 50, transitionTime: 10, ...noLimits }, physical, false, 10, 350],
    ['stepColorTemperature', stepColorTemperatureCommand, { stepMode: StepDown, stepSize: 200, transitionTime: 10, ...noLimits }, physical, true, 10, 153],
  ] as const)(
    'should queue the final color temperature as RGB for %s with %j and %j when the entity has no color_temp property',
    (command, listener, request, limits, child, transitionTime, mireds) => {
      const { calls, cachePayload } = runCommand(listener, 'colorControl', command, request, {
        child,
        attributes: { colorTemperatureMireds: 250, ...limits },
        pending: { colorTemperatureMireds: mireds },
        initialCachePayload: { color_temp: 250, color_temp_left: 275 },
      });

      expect(cachePayload).toEqual(child ? { color_temp: 250 } : { color_temp_left: 275 });
      expect(calls).toEqual([['publish', command, { [child ? 'color_left' : 'color']: rgb(mireds) }, transitionTime]]);
    },
  );

  test('should keep the current color when moveColorTemperature stops and the entity has no color_temp property', () => {
    const initialCachePayload = { color: { h: 1, s: 2 }, color_temp: 200 };
    const attributes = { onOff: true, colorMode: HS, currentX: 23000, currentY: 21000, colorTemperatureMireds: 250, ...physical };
    const { calls, cachePayload } = runCommand(
      moveColorTemperatureCommand,
      'colorControl',
      'moveColorTemperature',
      { moveMode: Stop, rate: 0, ...noLimits },
      { attributes, initialCachePayload },
    );

    expect(calls).toEqual([]);
    expect(cachePayload).toEqual(initialCachePayload);
  });

  test.each([
    ['moveHue', moveHueCommand, { moveMode: Up, rate: 20 }, {}],
    ['stepHue', stepHueCommand, { stepMode: StepUp, stepSize: 20, transitionTime: 15 }, {}],
    ['moveSaturation', moveSaturationCommand, { moveMode: Down, rate: 15 }, {}],
    ['stepSaturation', stepSaturationCommand, { stepMode: StepUp, stepSize: 15, transitionTime: 10 }, {}],
    ['moveColor', moveColorCommand, { rateX: 100, rateY: -100 }, {}],
    ['stepColor', stepColorCommand, { stepX: 1000, stepY: -1000, transitionTime: 10 }, {}],
    ['moveColorTemperature', moveColorTemperatureCommand, { moveMode: Up, rate: 30, ...noLimits }, colorTemp],
    ['moveColorTemperature', moveColorTemperatureCommand, { moveMode: Stop, rate: 0, ...noLimits }, {}],
    ['stepColorTemperature', stepColorTemperatureCommand, { stepMode: StepUp, stepSize: 50, transitionTime: 10, ...noLimits }, colorTemp],
    ['stepColorTemperature', stepColorTemperatureCommand, { stepMode: StepUp, stepSize: 50, transitionTime: 10, ...noLimits }, {}],
  ] as const)('should not publish %s with %j and %j when the light is off', (command, listener, request, options) => {
    const attributes = { onOff: false, currentX: 32000, currentY: 30000, colorTemperatureMireds: 250, ...physical };
    const { calls } = runCommand(listener, 'colorControl', command, request, { ...options, attributes });

    expect(calls).toEqual([]);
  });

  test.each([
    ['moveHue', moveHueCommand, { moveMode: Stop, rate: 0 }, {}, { hue_move: 'stop' }],
    ['moveSaturation', moveSaturationCommand, { moveMode: Stop, rate: 0 }, {}, { saturation_move: 'stop' }],
    ['moveColorTemperature', moveColorTemperatureCommand, { moveMode: Stop, rate: 0, ...noLimits }, colorTemp, { color_temp_move: 'stop' }],
  ] as const)('should publish the stop value for %s when the light is off', (command, listener, request, options, expectedPayload) => {
    const { calls } = runCommand(listener, 'colorControl', command, request, { ...options, attributes: { onOff: false } });

    expect(calls).toEqual([['flushAndSend'], ['publish', command, expectedPayload]]);
  });

  test.each([
    ['color temperature mode', { ...colorTemp, attributes: { colorMode: CT } }, { color_temp_move: 'stop' }],
    ['color temperature mode on a child', { properties: ['color_temp_left'], attributes: { colorMode: CT }, child: true }, { color_temp_move_left: 'stop' }],
    ['color temperature mode without color_temp', { attributes: { colorMode: CT } }, undefined],
    ['color temperature mode on a child without color_temp_left', { ...colorTemp, attributes: { colorMode: CT }, child: true }, undefined],
    ['hue and saturation mode', { attributeServers: ['currentHue'], attributes: { colorMode: HS } }, { hue_move: 'stop', saturation_move: 'stop' }],
    ['XY mode on a child', { attributeServers: ['currentHue'], attributes: { colorMode: XY }, child: true }, { hue_move_left: 'stop', saturation_move_left: 'stop' }],
    ['XY mode without hue', { attributes: { colorMode: XY } }, undefined],
    ['color temperature mode with the light off', { ...colorTemp, attributes: { onOff: false, colorMode: CT } }, { color_temp_move: 'stop' }],
    [
      'hue and saturation mode with the light off',
      { attributeServers: ['currentHue'], attributes: { onOff: false, colorMode: HS } },
      { hue_move: 'stop', saturation_move: 'stop' },
    ],
  ] as const)('should stop the movement of the current color mode for stopMoveStep and moveColor with zero rates in %s', (_description, options, expectedPayload) => {
    const request = { optionsMask: {}, optionsOverride: {} };
    const stopMoveStep = runCommand(stopMoveStepCommand, 'colorControl', 'stopMoveStep', request, options);
    const moveColor = runCommand(moveColorCommand, 'colorControl', 'moveColor', { ...request, rateX: 0, rateY: 0 }, options);

    expect(stopMoveStep.calls).toEqual(expectedPayload ? [['flushAndSend'], ['publish', 'stopMoveStep', expectedPayload]] : []);
    expect(moveColor.calls).toEqual(expectedPayload ? [['flushAndSend'], ['publish', 'moveColor', expectedPayload]] : []);
  });

  test('should clear only the targeted child color or color_temp cache entry while preserving root and sibling entries', () => {
    const initial = { color: { h: 1, s: 2 }, color_left: { h: 3, s: 4 }, color_right: { h: 5, s: 6 }, color_temp: 200, color_temp_left: 250, color_temp_right: 300 };

    const ctResult = runCommand(
      moveToColorTemperatureCommand,
      'colorControl',
      'moveToColorTemperature',
      { colorTemperatureMireds: 300, transitionTime: 0 },
      {
        child: true,
        properties: ['color_temp_left'],
        attributes: { onOff: true, colorMode: CT, colorTemperatureMireds: 250 },
        initialCachePayload: initial,
      },
    );
    expect(ctResult.cachePayload).toEqual({
      color: { h: 1, s: 2 },
      color_right: { h: 5, s: 6 },
      color_temp: 200,
      color_temp_left: 250,
      color_temp_right: 300,
    });

    const colorResult = runCommand(
      moveToColorCommand,
      'colorControl',
      'moveToColor',
      { colorX: 32000, colorY: 30000, transitionTime: 0 },
      {
        child: true,
        attributes: { onOff: true, colorMode: HS, currentX: 100, currentY: 100 },
        initialCachePayload: initial,
      },
    );
    expect(colorResult.cachePayload).toEqual({
      color: { h: 1, s: 2 },
      color_left: { h: 3, s: 4 },
      color_right: { h: 5, s: 6 },
      color_temp: 200,
      color_temp_right: 300,
    });

    const fallbackResult = runCommand(
      moveColorTemperatureCommand,
      'colorControl',
      'moveColorTemperature',
      { moveMode: Up, rate: 30, ...noLimits },
      { child: true, attributes: { onOff: true, colorTemperatureMireds: 250, ...physical }, initialCachePayload: initial },
    );
    expect(fallbackResult.cachePayload.color_left).toBeUndefined();
    expect(fallbackResult.cachePayload.color).toEqual({ h: 1, s: 2 });
    expect(fallbackResult.cachePayload.color_right).toEqual({ h: 5, s: 6 });

    const stepColorResult = runCommand(
      stepColorCommand,
      'colorControl',
      'stepColor',
      { stepX: 1000, stepY: -1000, transitionTime: 10 },
      { child: true, pending: { currentX: 33000, currentY: 29000 }, initialCachePayload: initial },
    );
    expect(stepColorResult.cachePayload.color_temp_left).toBeUndefined();
    expect(stepColorResult.cachePayload.color_temp).toBe(200);
    expect(stepColorResult.cachePayload.color_temp_right).toBe(300);
  });
});

describe('Color Control command subscriptions', () => {
  test.each([
    [[], CT, []],
    [['colorTemperatureMireds'], CT, ['moveToColorTemperature', 'moveColorTemperature', 'stepColorTemperature', 'stopMoveStep']],
    [['currentX'], HS, ['moveToColor', 'moveColor', 'stepColor']],
    [['currentHue'], XY, ['moveToHue', 'moveToSaturation', 'moveToHueAndSaturation', 'moveHue', 'stepHue', 'moveSaturation', 'stepSaturation', 'stopMoveStep']],
  ] as const)('should route the supported Color Control commands to their listeners when the endpoint exposes %j', (attributeServers, colorMode, names) => {
    const request = {
      colorTemperatureMireds: 300,
      colorX: 32000,
      colorY: 30000,
      hue: 127,
      saturation: 127,
      moveMode: Up,
      rate: 10,
      rateX: 10,
      rateY: 10,
      stepMode: StepUp,
      stepSize: 10,
      stepX: 10,
      stepY: 10,
      transitionTime: 0,
      ...noLimits,
    };
    const attributes = { onOff: true, colorMode, colorTemperatureMireds: 250, currentX: 1, currentY: 1, currentHue: 10, currentSaturation: 10 };
    const { subscribed, published } = runSubscribedCommands(subscribeColorControlCommands, 'colorControl', request, {
      ...colorTemp,
      attributeServers,
      attributes,
      pending: { ...attributes, colorTemperatureMireds: 300 },
    });

    expect(subscribed).toEqual(names.map((name) => [ColorControl, name]));
    expect(published).toEqual(names);
  });
});
