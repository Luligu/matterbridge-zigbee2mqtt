/**
 * @file vitest/publishCache.test.ts
 * @description Tests for Zigbee command batching and feedback suppression.
 * @author Luca Liguori
 */

import type { MatterbridgeEndpoint } from 'matterbridge';
import { type AnsiLogger, CYAN, db, debugStringify, idn, rs } from 'matterbridge/logger';
import { ColorControl, LevelControl, OnOff } from 'matterbridge/matter/clusters';
import { setupTest } from 'matterbridge/test-utils/vitest';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { ZigbeeEntity } from '../src/entity.js';
import { PublishCache } from '../src/publishCache.js';

await setupTest('PublishCache', false);

describe('PublishCache', () => {
  const entityName = 'Living room light';
  const formattedName = `${idn}${entityName}${rs}${db}`;
  const debug = vi.fn<AnsiLogger['debug']>();
  const publishCommand = vi.fn<ZigbeeEntity['publishCommand']>();
  const entity = { entityName, ien: idn, log: { debug }, publishCommand } as unknown as ZigbeeEntity;
  let cache: PublishCache;

  beforeEach(() => {
    vi.useFakeTimers();
    debug.mockClear();
    publishCommand.mockClear();
    cache = new PublishCache(entity);
  });

  afterEach(() => {
    cache.clearTimers();
    vi.useRealTimers();
  });

  test('should merge commands and publish once after the last command', () => {
    cache.publish('on', { state: 'ON', brightness: 40 });
    vi.advanceTimersByTime(50);
    cache.publish('moveToLevel', { brightness: 100 });

    vi.advanceTimersByTime(99);
    expect(publishCommand).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(publishCommand).toHaveBeenCalledExactlyOnceWith('moveToLevel', entityName, { state: 'ON', brightness: 100 });
    expect(cache.cachePayload).toEqual({});
    expect(cache.cachePublishTimeout).toBeUndefined();
  });

  test('should deduplicate suppressed keys and reset them after the last publish', () => {
    cache.publish('on', { state: 'ON' });
    vi.advanceTimersByTime(100);

    expect(cache.noUpdate).toBe(true);
    expect(cache.noUpdateKeys).toEqual(['state']);
    expect(debug).toHaveBeenCalledWith(`No update for 2 seconds to allow the device ${formattedName} to update its state`);

    vi.advanceTimersByTime(1000);
    cache.publish('moveToLevel', { state: 'ON', brightness: 80 });
    vi.advanceTimersByTime(100);
    expect(cache.noUpdateKeys).toEqual(['state', 'brightness']);

    vi.advanceTimersByTime(1999);
    expect(cache.noUpdate).toBe(true);
    vi.advanceTimersByTime(1);
    expect(cache.noUpdate).toBe(false);
    expect(cache.noUpdateKeys).toBeUndefined();
    expect(cache.noUpdateTimeout).toBeUndefined();
    expect(debug).toHaveBeenLastCalledWith(`No update is now reset for the device ${formattedName}`);
  });

  test.each([
    { command: 'off', payload: { state: 'OFF' }, expected: ['state', 'brightness', 'color_temp', 'color', 'color_mode'] },
    { command: 'off', payload: { state_left: 'OFF' }, expected: ['state_left', 'brightness_left', 'color_temp_left', 'color_left', 'color_mode_left'] },
    { command: 'moveToLevelWithOnOff', payload: { state: 'OFF' }, expected: ['state', 'brightness', 'color_temp', 'color', 'color_mode'] },
  ])('should also suppress light attributes when $command turns off ($payload)', ({ command, payload, expected }) => {
    cache.publish(command, payload);
    vi.advanceTimersByTime(100);

    expect(cache.noUpdate).toBe(true);
    expect(cache.noUpdateKeys).toEqual(expected);
  });

  test('should skip an empty publish and use the default command for a queued payload', () => {
    cache.publish();
    vi.advanceTimersByTime(100);
    expect(publishCommand).not.toHaveBeenCalled();

    cache.publish('on', { state: 'ON' });
    cache.publish();
    vi.advanceTimersByTime(100);
    expect(publishCommand).toHaveBeenCalledExactlyOnceWith('unknown', entityName, { state: 'ON' });
  });

  test('should cancel both pending timers when cleared', () => {
    cache.publish('on', { state: 'ON' });
    vi.advanceTimersByTime(100);
    cache.publish('off', { state: 'OFF' });
    expect(vi.getTimerCount()).toBe(2);

    cache.clearTimers();

    expect(cache.cachePublishTimeout).toBeUndefined();
    expect(cache.noUpdateTimeout).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(2000);
    expect(publishCommand).toHaveBeenCalledExactlyOnceWith('on', entityName, { state: 'ON' });
    expect(debug).toHaveBeenCalledTimes(1);
  });

  describe('flushAndSend', () => {
    test('should send the queued payload immediately and cancel the scheduled publish', () => {
      cache.publish('on', { state: 'ON', brightness: 40 });
      cache.publish('moveToLevel', { brightness: 100 });
      expect(publishCommand).not.toHaveBeenCalled();

      cache.flushAndSend();

      expect(publishCommand).toHaveBeenCalledExactlyOnceWith('unknown', entityName, { state: 'ON', brightness: 100 });
      expect(cache.cachePayload).toEqual({});
      expect(cache.cachePublishTimeout).toBeUndefined();
      vi.advanceTimersByTime(cache.cachePublishTimeoutTime);
      expect(publishCommand).toHaveBeenCalledTimes(1);
    });

    test('should restart feedback suppression and retain the previous keys when flushing an off command', () => {
      cache.publish('moveToLevel', { brightness: 100 });
      vi.advanceTimersByTime(cache.cachePublishTimeoutTime);
      vi.advanceTimersByTime(1000);
      cache.publish('off', { state_left: 'OFF' });

      cache.flushAndSend('off');

      expect(publishCommand).toHaveBeenLastCalledWith('off', entityName, { state_left: 'OFF' });
      expect(cache.noUpdate).toBe(true);
      expect(cache.noUpdateKeys).toEqual(['brightness', 'state_left', 'brightness_left', 'color_temp_left', 'color_left', 'color_mode_left']);
      expect(vi.getTimerCount()).toBe(1);

      vi.advanceTimersByTime(cache.noUpdateTimeoutTime - 1);
      expect(cache.noUpdate).toBe(true);
      vi.advanceTimersByTime(1);
      expect(cache.noUpdate).toBe(false);
      expect(cache.noUpdateKeys).toBeUndefined();
      expect(cache.noUpdateTimeout).toBeUndefined();
    });

    test('should skip publishing when the cache is empty', () => {
      cache.flushAndSend();

      expect(publishCommand).not.toHaveBeenCalled();
      expect(cache.noUpdate).toBe(true);
      expect(cache.noUpdateKeys).toEqual([]);
      expect(cache.noUpdateTimeout).toBeDefined();
    });
  });

  test('should drop cached color when the latest command sets color temperature', () => {
    cache.publish('moveToColor', { color: { x: 0.5, y: 0.25 }, brightness: 50 });
    cache.publish('moveToColorTemperature', { color_temp: 275 });
    vi.advanceTimersByTime(100);

    expect(publishCommand).toHaveBeenCalledExactlyOnceWith('moveToColorTemperature', entityName, { brightness: 50, color_temp: 275 });
  });

  test.each(['moveToColor', 'moveToHueAndSaturation', 'moveToHue', 'moveToSaturation'])('should drop cached color temperature when the latest command is %s', (command) => {
    const color = { h: 180, s: 50 };
    cache.publish('moveToColorTemperature', { color_temp: 275 });
    cache.publish(command, { color });
    vi.advanceTimersByTime(100);

    expect(publishCommand).toHaveBeenCalledExactlyOnceWith(command, entityName, { color });
  });

  test('should drop only the matching child endpoint color or color_temp cache entry', () => {
    cache.publish('moveToColor', { color: { x: 0.1, y: 0.2 }, color_white: { r: 1, g: 2, b: 3 }, color_rgb: { h: 10, s: 20 } });
    cache.publish('moveToColorTemperature', { color_temp_white: 300 });
    vi.advanceTimersByTime(100);

    expect(publishCommand).toHaveBeenCalledExactlyOnceWith('moveToColorTemperature', entityName, {
      color: { x: 0.1, y: 0.2 },
      color_rgb: { h: 10, s: 20 },
      color_temp_white: 300,
    });

    publishCommand.mockClear();
    cache.publish('moveToColorTemperature', { color_temp: 250, color_temp_white: 300, color_temp_rgb: 350 });
    cache.publish('moveToHueAndSaturation', { color_white: { h: 180, s: 50 }, brightness_white: 120 });
    vi.advanceTimersByTime(100);

    expect(publishCommand).toHaveBeenCalledExactlyOnceWith('moveToHueAndSaturation', entityName, {
      color_temp: 250,
      color_temp_rgb: 350,
      color_white: { h: 180, s: 50 },
      brightness_white: 120,
    });
  });

  test.each([
    { enabled: true, time: 15, payload: { brightness: 50, transition: 1.5 } },
    { enabled: false, time: 15, payload: { brightness: 50 } },
    { enabled: true, time: undefined, payload: { brightness: 50 } },
    { enabled: true, time: null, payload: { brightness: 50 } },
    { enabled: true, time: 0, payload: { brightness: 50 } },
    { enabled: true, time: -10, payload: { brightness: 50 } },
  ])('should publish the expected transition with support=$enabled and time=$time', ({ enabled, time, payload }) => {
    cache.transition = enabled;
    cache.publish('moveToLevel', { brightness: 50 }, time);
    vi.advanceTimersByTime(100);

    expect(publishCommand).toHaveBeenCalledExactlyOnceWith('moveToLevel', entityName, payload);
  });

  describe('setAttributes', () => {
    test.each([
      {
        mode: 'ColorTemperatureMireds',
        attributes: { colorMode: ColorControl.ColorMode.ColorTemperatureMireds, colorTemperatureMireds: 275 },
        payload: { color_temp: 275 },
      },
      {
        mode: 'CurrentHueAndCurrentSaturation',
        attributes: { colorMode: ColorControl.ColorMode.CurrentHueAndCurrentSaturation, currentHue: 127, currentSaturation: 191 },
        payload: { color: { h: 180, s: 75 } },
      },
      {
        mode: 'CurrentXAndCurrentY',
        attributes: { colorMode: ColorControl.ColorMode.CurrentXAndCurrentY, currentX: 41448, currentY: 20031 },
        // Dividing by 65535 would round to 0.6325 and 0.3057.
        payload: { color: { x: 0.6324, y: 0.3056 } },
      },
    ])('should capture brightness and $mode for both main and child endpoints', ({ mode, attributes, payload }) => {
      const endpoint = makeEndpoint([ColorControl.id, LevelControl.id], { currentLevel: 254, ...attributes });
      const expected = { brightness: 254, ...payload };

      cache.setAttributes(endpoint);
      expect(cache.cachePayload).toEqual(expected);
      expect(debug).toHaveBeenLastCalledWith(`Set attributes called for ${formattedName} colorMode ${CYAN}${mode}${db} payload ${debugStringify(expected)}`);

      cache.setAttributes(endpoint, '_left');
      const childPayload = Object.fromEntries(Object.entries(expected).map(([key, value]) => [`${key}_left`, value]));
      expect(cache.cachePayload).toEqual({ ...expected, ...childPayload });
    });

    test.each([
      { name: 'missing color attributes', attributes: { colorMode: ColorControl.ColorMode.CurrentHueAndCurrentSaturation } },
      { name: 'incomplete color pairs', attributes: { colorMode: ColorControl.ColorMode.CurrentXAndCurrentY, currentHue: 127, currentX: 21845 } },
      {
        name: 'no reported color mode',
        attributes: {
          colorTemperatureMireds: 275,
          currentHue: 127,
          currentSaturation: 191,
          currentX: 21845,
          currentY: 43690,
        },
      },
    ])('should skip color with $name', ({ attributes }) => {
      cache.setAttributes(makeEndpoint([ColorControl.id], attributes));

      expect(cache.cachePayload).toEqual({});
    });

    test.each([
      { mode: 'Brightness', clusters: [LevelControl.id, OnOff.id], level: 1, payload: { brightness: 1 } },
      { mode: 'Brightness', clusters: [LevelControl.id], level: 0, payload: {} },
      { mode: 'Brightness', clusters: [LevelControl.id], level: 255, payload: {} },
      { mode: 'OnOff', clusters: [OnOff.id], level: undefined, payload: {} },
      { mode: 'Unknown', clusters: [], level: undefined, payload: {} },
    ])('should log $mode and capture only supported levels when currentLevel is $level', ({ mode, clusters, level, payload }) => {
      const attributes = level === undefined ? {} : { currentLevel: level };
      cache.setAttributes(makeEndpoint(clusters, attributes));

      expect(cache.cachePayload).toEqual(payload);
      expect(debug).toHaveBeenLastCalledWith(`Set attributes called for ${formattedName} colorMode ${CYAN}${mode}${db} payload ${debugStringify(payload)}`);
    });
  });
});

/**
 * Creates the endpoint fixture used to read light attributes.
 *
 * @param {number[]} clusters - Cluster servers present on the endpoint.
 * @param {Record<string, number | undefined>} attributes - Stored attribute values by name.
 * @returns {MatterbridgeEndpoint} Endpoint exposing the stored light attributes.
 */
function makeEndpoint(clusters: number[], attributes: Record<string, number | undefined>): MatterbridgeEndpoint {
  return {
    hasClusterServer: (cluster: number) => clusters.includes(cluster),
    hasAttributeServer: (cluster: number, attribute: string) => clusters.includes(cluster) && Object.hasOwn(attributes, attribute),
    getAttribute: (_cluster: number, attribute: string) => attributes[attribute],
  } as unknown as MatterbridgeEndpoint;
}
