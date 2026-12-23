/**
 * @file vitest/entity.test.ts
 * @description Tests for ZigbeeEntity.
 * @author Luca Liguori
 */

const NAME = 'Entity';
const MATTER_PORT = 6001;
const MATTER_CREATE_ONLY = true;

import { type MatterbridgeEndpoint, type PlatformMatterbridge, waterValve } from 'matterbridge';
import { CYAN, db, debugStringify, LogLevel } from 'matterbridge/logger';
import { ColorControl, DoorLock, PowerSource, Thermostat } from 'matterbridge/matter/clusters';
import {
  createServerNode,
  createTestEnvironment,
  destroyTestEnvironment,
  flushServerNode,
  getMatterbridge,
  loggerDebugSpy,
  loggerInfoSpy,
  loggerLogSpy,
  setDebug,
  setupTest,
  startServerNode,
  stopServerNode,
} from 'matterbridge/test-utils/vitest';

import { ZigbeeEntity } from '../src/entity.js';
import type { ZigbeePlatform } from '../src/module.js';
import { createEntityTestPlatform, mockEntityMqtt } from './entityTestSetup.js';

const { z2mStartSpy } = mockEntityMqtt();

await setupTest(NAME, false);

describe('Test ZigbeeEntity', () => {
  let matterbridge: PlatformMatterbridge;
  let platform: ZigbeePlatform;

  beforeAll(async () => {
    await createTestEnvironment();
    await createServerNode(MATTER_PORT);
    if (!MATTER_CREATE_ONLY) await startServerNode();
    matterbridge = getMatterbridge();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await setDebug(false);
  });

  afterAll(async () => {
    if (MATTER_CREATE_ONLY) await flushServerNode();
    else await stopServerNode();
    await destroyTestEnvironment();
    vi.restoreAllMocks();
  });

  test('create the ZigbeePlatform', async () => {
    platform = createEntityTestPlatform(matterbridge);
    expect(platform).toBeDefined();
    expect(z2mStartSpy).toHaveBeenCalled();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringMatching(/^Initializing platform /));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringMatching(/^Connecting to MQTT broker/));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringMatching(/^Created zigbee2mqtt dynamic platform/));
  });

  test('MESSAGE update skips when bridged device is missing', () => {
    const entity = new ZigbeeEntity(platform, { id: 9001, friendly_name: 'No bridged device', description: '', members: [], scenes: [] });

    platform.z2m.emit('MESSAGE-No bridged device', { state: 'ON' });

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('Skipping (no device) MQTT message for accessory No bridged device'));
    entity.destroy();
  });

  test('MESSAGE update skips when noUpdate is set', () => {
    const entity = new ZigbeeEntity(platform, { id: 9002, friendly_name: 'No update entity', description: '', members: [], scenes: [] });
    entity.bridgedDevice = {} as MatterbridgeEndpoint;
    entity.publishCache.noUpdate = true;

    platform.z2m.emit('MESSAGE-No update entity', { state: 'ON' });

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('Skipping (no update) MQTT message for accessory No update entity'));
    entity.destroy();
  });

  test('MESSAGE update skips only the published keys when noUpdateKeys is set', () => {
    const entity = new ZigbeeEntity(platform, { id: 9005, friendly_name: 'No update keys entity', description: '', members: [], scenes: [] });
    entity.bridgedDevice = {} as MatterbridgeEndpoint;
    entity.publishCache.noUpdate = true;
    entity.publishCache.noUpdateKeys = ['state'];

    platform.z2m.emit('MESSAGE-No update keys entity', { state: 'OFF', power: 0 });

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Skipping (no update) keys ${CYAN}state${db} for accessory No update keys entity`));
    expect(loggerDebugSpy).not.toHaveBeenCalledWith(expect.stringContaining('Skipping (no update) MQTT message for accessory No update keys entity'));
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`payload: ${debugStringify({ power: 0 })}`));

    vi.clearAllMocks();
    platform.z2m.emit('MESSAGE-No update keys entity', { state: 'ON' });

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('Skipping (no update) MQTT message for accessory No update keys entity'));
    entity.destroy();
  });

  test('MESSAGE update skips brightness with state OFF when the no update window strips state', () => {
    const entity = new ZigbeeEntity(platform, { id: 9006, friendly_name: 'No update off entity', description: '', members: [], scenes: [] });
    entity.bridgedDevice = {} as MatterbridgeEndpoint;
    entity.publishCache.noUpdate = true;
    entity.publishCache.noUpdateKeys = ['state'];

    // A light that fades out reports a mid-fade brightness together with state OFF right after the off command
    platform.z2m.emit('MESSAGE-No update off entity', { state: 'OFF', brightness: 25, color_temp: 455, color_mode: 'color_temp', power: 0 });

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('Skipping color attributes update (state is OFF) MQTT message for accessory No update off entity'));
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`payload: ${debugStringify({ power: 0 })}`));

    vi.clearAllMocks();
    platform.z2m.emit('MESSAGE-No update off entity', { state: 'OFF', brightness: 25 });

    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('Skipping (no update) MQTT message for accessory No update off entity'));
    expect(loggerInfoSpy).not.toHaveBeenCalledWith(expect.stringContaining('MQTT message for device'));
    entity.destroy();
  });

  test('MESSAGE update skips light attributes with state ON during the no update window after off', () => {
    vi.useFakeTimers();
    const entity = new ZigbeeEntity(platform, { id: 9007, friendly_name: 'No update off fade entity', description: '', members: [], scenes: [] });
    try {
      entity.bridgedDevice = {} as MatterbridgeEndpoint;
      entity.publishCache.publish('off', { state: 'OFF' });
      vi.advanceTimersByTime(100);
      vi.clearAllMocks();

      // A light fading out after an off command may still report state ON with brightness 1 for a while
      platform.z2m.emit('MESSAGE-No update off fade entity', {
        state: 'ON',
        brightness: 1,
        color_temp: 455,
        color: { x: 0.5, y: 0.4 },
        color_mode: 'color_temp',
        power: 0,
      });

      expect(loggerDebugSpy).toHaveBeenCalledWith(
        expect.stringContaining(`Skipping (no update) keys ${CYAN}state, brightness, color_temp, color, color_mode${db} for accessory No update off fade entity`),
      );
      expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`payload: ${debugStringify({ power: 0 })}`));

      vi.clearAllMocks();
      platform.z2m.emit('MESSAGE-No update off fade entity', { state: 'ON', brightness: 1 });

      expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('Skipping (no update) MQTT message for accessory No update off fade entity'));
      expect(loggerInfoSpy).not.toHaveBeenCalledWith(expect.stringContaining('MQTT message for device'));
    } finally {
      entity.destroy();
      vi.useRealTimers();
    }
  });

  test('add cluster helpers throw when bridged device is missing', () => {
    const entity = new ZigbeeEntity(platform, { id: 9003, friendly_name: 'No helper endpoint', description: '', members: [], scenes: [] });

    expect(() => (entity as any).addBridgedDeviceBasicInformation()).toThrow('No bridged device');
    expect(() => (entity as any).addPowerSource()).toThrow('No bridged device');

    entity.destroy();
  });

  test('verifyMutableDevice repairs missing required clusters on main and child endpoints', () => {
    const entity = new ZigbeeEntity(platform, { id: 9004, friendly_name: 'Mutable verifier', description: '', members: [], scenes: [] });
    const mainClusters = new Set<number>();
    const childClusters = new Set<number>();
    const childEndpoint = {
      addClusterServers: vi.fn((clusters: number[]) => clusters.forEach((cluster) => childClusters.add(cluster))),
      getDeviceTypes: vi.fn(() => [{ name: 'ChildType', code: 0xc001, requiredServerClusters: [Thermostat.id] }]),
      hasClusterServer: vi.fn((cluster: number) => childClusters.has(cluster)),
    };
    const endpoint = {
      addClusterServers: vi.fn((clusters: number[]) => clusters.forEach((cluster) => mainClusters.add(cluster))),
      getChildEndpoints: vi.fn(() => [childEndpoint]),
      getDeviceTypes: vi.fn(() => [{ name: 'MainType', code: 0xc000, requiredServerClusters: [PowerSource.id] }]),
      hasClusterServer: vi.fn((cluster: number) => mainClusters.has(cluster)),
    };

    expect((entity as any).verifyMutableDevice(null)).toBe(false);
    expect((entity as any).verifyMutableDevice(endpoint as unknown as MatterbridgeEndpoint)).toBe(true);
    expect(endpoint.addClusterServers).toHaveBeenCalledWith([PowerSource.id]);
    expect(childEndpoint.addClusterServers).toHaveBeenCalledWith([Thermostat.id]);

    endpoint.addClusterServers.mockClear();
    childEndpoint.addClusterServers.mockClear();
    expect((entity as any).verifyMutableDevice(endpoint as unknown as MatterbridgeEndpoint)).toBe(true);
    expect(endpoint.addClusterServers).not.toHaveBeenCalled();
    expect(childEndpoint.addClusterServers).not.toHaveBeenCalled();

    entity.destroy();
  });

  test('updateAttributeIfChanged handles guards, lookup, equality, child endpoints, and updates', () => {
    const entity = new ZigbeeEntity(platform, { id: 9005, friendly_name: 'Attribute updater', description: '', members: [], scenes: [] });
    const makeEndpoint = (name: string, clusterPresent = true, attributePresent = true, initialValue: unknown = 0): any => {
      let localValue = initialValue;
      return {
        maybeNumber: 1,
        name,
        number: 1,
        getAttribute: vi.fn(() => localValue),
        hasAttributeServer: vi.fn(() => attributePresent),
        hasClusterServer: vi.fn(() => clusterPresent),
        setAttribute: vi.fn(async (_clusterId: number, _attributeName: string, value: unknown) => {
          localValue = value;
        }),
      };
    };

    const missingCluster = makeEndpoint('MissingCluster', false);
    const missingAttribute = makeEndpoint('MissingAttribute', true, false);
    const mainEndpoint = makeEndpoint('MainEndpoint', true, true, 0);
    const childEndpoint = makeEndpoint('ChildEndpoint', true, true, 0);
    entity.bridgedDevice = { getChildEndpointById: vi.fn(() => childEndpoint) } as unknown as MatterbridgeEndpoint;
    const missingValue = new Map<string, unknown>().get('missing');

    (entity as any).updateAttributeIfChanged(mainEndpoint, '', Thermostat.id, 'systemMode', missingValue);
    expect(mainEndpoint.setAttribute).not.toHaveBeenCalled();

    (entity as any).updateAttributeIfChanged(missingCluster, '', Thermostat.id, 'systemMode', 1);
    expect(missingCluster.setAttribute).not.toHaveBeenCalled();

    (entity as any).updateAttributeIfChanged(missingAttribute, '', Thermostat.id, 'systemMode', 1);
    expect(missingAttribute.setAttribute).not.toHaveBeenCalled();

    (entity as any).updateAttributeIfChanged(mainEndpoint, '', Thermostat.id, 'systemMode', 'missing', ['off', 'heat']);
    expect(mainEndpoint.setAttribute).not.toHaveBeenCalled();

    (entity as any).updateAttributeIfChanged(mainEndpoint, '', Thermostat.id, 'systemMode', 0);
    expect(mainEndpoint.setAttribute).not.toHaveBeenCalled();

    (entity as any).updateAttributeIfChanged(mainEndpoint, '', Thermostat.id, 'systemMode', 'heat', ['off', 'heat']);
    expect(mainEndpoint.setAttribute).toHaveBeenLastCalledWith(Thermostat.id, 'systemMode', 1);

    (entity as any).updateAttributeIfChanged(mainEndpoint, '', Thermostat.id, 'systemMode', 2);
    expect(mainEndpoint.setAttribute).toHaveBeenLastCalledWith(Thermostat.id, 'systemMode', 2);

    const objectEndpoint = makeEndpoint('ObjectEndpoint', true, true, { occupied: true });
    (entity as any).updateAttributeIfChanged(objectEndpoint, '', Thermostat.id, 'occupancy', { occupied: true });
    expect(objectEndpoint.setAttribute).not.toHaveBeenCalled();
    (entity as any).updateAttributeIfChanged(objectEndpoint, '', Thermostat.id, 'occupancy', { occupied: false });
    expect(objectEndpoint.setAttribute).toHaveBeenLastCalledWith(Thermostat.id, 'occupancy', { occupied: false });

    (entity as any).updateAttributeIfChanged(mainEndpoint, 'child_1', Thermostat.id, 'systemMode', 3);
    expect((entity.bridgedDevice as any).getChildEndpointById).toHaveBeenCalledWith('child_1');
    expect(childEndpoint.setAttribute).toHaveBeenLastCalledWith(Thermostat.id, 'systemMode', 3);

    (entity.bridgedDevice as any).getChildEndpointById.mockImplementationOnce(() => {});
    (entity as any).updateAttributeIfChanged(mainEndpoint, 'missing_child', Thermostat.id, 'systemMode', 4);
    expect(mainEndpoint.setAttribute).toHaveBeenLastCalledWith(Thermostat.id, 'systemMode', 4);

    entity.destroy();
  });

  test('MESSAGE update logs State update, skips duplicates after the window, and uses the platform log level', () => {
    const debug = platform.config.debug;
    const registered = platform.z2mDevicesRegistered;
    platform.config.debug = false;
    platform.z2mDevicesRegistered = false;
    const entity = new ZigbeeEntity(platform, { id: 9010, friendly_name: 'State update entity', description: '', members: [], scenes: [] });
    try {
      // No bridged device
      platform.z2m.emit('MESSAGE-State update entity', { state: 'ON' });
      expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('Skipping (no device) State update for accessory State update entity'));

      // Same payload again after the 60 seconds window: not skipped by the first check but by the second one
      vi.useFakeTimers();
      vi.setSystemTime(Date.now() + 61000);
      vi.clearAllMocks();
      platform.z2m.emit('MESSAGE-State update entity', { state: 'ON' });
      expect(loggerDebugSpy).not.toHaveBeenCalledWith(expect.stringContaining('Skipping (no device)'));
      expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('*Incoming MQTT message'));
      vi.useRealTimers();

      // Skipping (state is OFF), (no update) and (no update) keys wording
      entity.bridgedDevice = {} as MatterbridgeEndpoint;
      platform.z2m.emit('MESSAGE-State update entity', { state: 'OFF', brightness: 10 });
      expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('Skipping color attributes update (state is OFF) State update for accessory State update entity'));
      expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining('State update for device'));

      entity.publishCache.noUpdate = true;
      entity.publishCache.noUpdateKeys = undefined;
      platform.z2m.emit('MESSAGE-State update entity', { state: 'ON', power: 5 });
      expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('Skipping (no update) State update for accessory State update entity'));
    } finally {
      vi.useRealTimers();
      platform.config.debug = debug;
      platform.z2mDevicesRegistered = registered;
      entity.destroy();
    }
  });

  test('MESSAGE update skips an unchanged payload within the window for both registration states', () => {
    const registered = platform.z2mDevicesRegistered;
    const entity = new ZigbeeEntity(platform, { id: 9018, friendly_name: 'Duplicate entity', description: '', members: [], scenes: [] });
    try {
      for (const [flag, text] of [
        [true, 'Skipping (not changed) MQTT message for accessory Duplicate entity'],
        [false, 'Skipping (not changed) State update for accessory Duplicate entity'],
      ] as const) {
        platform.z2mDevicesRegistered = flag;
        platform.z2m.emit('MESSAGE-Duplicate entity', { state: 'ON', linkquality: flag ? 1 : 2 });
        vi.clearAllMocks();
        platform.z2m.emit('MESSAGE-Duplicate entity', { state: 'ON', linkquality: flag ? 3 : 4 });
        expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(text));
      }
    } finally {
      platform.z2mDevicesRegistered = registered;
      entity.destroy();
    }
  });

  test('MESSAGE update stops when the bridged device disappears while processing the payload', () => {
    const entity = new ZigbeeEntity(platform, { id: 9011, friendly_name: 'Vanishing device', description: '', members: [], scenes: [] });
    entity.bridgedDevice = {} as MatterbridgeEndpoint;
    const debugSpy = vi.spyOn(entity.log, 'debug').mockImplementation((message: string) => {
      if (message.includes('not found in propertyMap')) entity.bridgedDevice = undefined;
    });
    try {
      platform.z2m.emit('MESSAGE-Vanishing device', { unknown_a: 1, unknown_b: 2 });
      expect(debugSpy.mock.calls.filter(([message]) => message.includes('not found in propertyMap'))).toHaveLength(1);
    } finally {
      debugSpy.mockRestore();
      entity.destroy();
    }
  });

  test('MESSAGE update ignores unknown actions, unknown moving values and invalid colors', () => {
    const entity = new ZigbeeEntity(platform, { id: 9012, friendly_name: 'Edge payloads', description: '', members: [], scenes: [] });
    const updateSpy = vi.spyOn(entity as any, 'updateAttributeIfChanged').mockImplementation(() => {});
    (entity as any).isDevice = true;
    entity.bridgedDevice = { getChildEndpointById: vi.fn() } as unknown as MatterbridgeEndpoint;
    (entity as any).propertyMap.set('action_single', { name: 'action', type: '', endpoint: 'missing_child', action: 'Single' });
    try {
      platform.z2m.emit('MESSAGE-Edge payloads', { action: 'single' });
      expect((entity.bridgedDevice as any).getChildEndpointById).toHaveBeenCalledWith('missing_child');

      platform.z2m.emit('MESSAGE-Edge payloads', { moving: 'SIDEWAYS', motor_state: 'sideways' });
      platform.z2m.emit('MESSAGE-Edge payloads', { color: { hue: 400, saturation: 50 }, color_mode: 'hs' });
      platform.z2m.emit('MESSAGE-Edge payloads', { color: { x: 2, y: 0.5 }, color_mode: 'xy' });
      expect(updateSpy).not.toHaveBeenCalled();
    } finally {
      updateSpy.mockRestore();
      entity.destroy();
    }
  });

  test('MESSAGE update routes child endpoint color_temp, color, and state OFF attributes to the matching child endpoint', () => {
    const entity = new ZigbeeEntity(platform, { id: 9019, friendly_name: 'Child color entity', description: '', members: [], scenes: [] });
    const updateSpy = vi.spyOn(entity as any, 'updateAttributeIfChanged').mockImplementation(() => {});
    (entity as any).isDevice = true;
    entity.bridgedDevice = {} as MatterbridgeEndpoint;
    (entity as any).propertyMap.set('color_temp_white', { name: 'color_temp', type: 'light', endpoint: 'white', value_min: 153, value_max: 454 });
    (entity as any).propertyMap.set('color_rgb', { name: 'color_hs', type: 'light', endpoint: 'rgb' });
    (entity as any).propertyMap.set('color_xy_child', { name: 'color_xy', type: 'light', endpoint: 'xy_child' });
    try {
      platform.z2m.emit('MESSAGE-Child color entity', { color_temp_white: 310, color_mode_white: 'color_temp' });
      expect(updateSpy).toHaveBeenCalledWith(entity.bridgedDevice, 'white', ColorControl.id, 'colorMode', ColorControl.ColorMode.ColorTemperatureMireds);
      expect(updateSpy).toHaveBeenCalledWith(entity.bridgedDevice, 'white', ColorControl.id, 'colorTemperatureMireds', 310);

      updateSpy.mockClear();
      platform.z2m.emit('MESSAGE-Child color entity', { color_temp_white: 600, color_mode_white: 'color_temp' });
      expect(updateSpy).toHaveBeenCalledWith(entity.bridgedDevice, 'white', ColorControl.id, 'colorTemperatureMireds', 454);

      updateSpy.mockClear();
      platform.z2m.emit('MESSAGE-Child color entity', { color_rgb: { hue: 180, saturation: 50 }, color_mode_rgb: 'hs' });
      expect(updateSpy).toHaveBeenCalledWith(entity.bridgedDevice, 'rgb', ColorControl.id, 'colorMode', ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
      expect(updateSpy).toHaveBeenCalledWith(entity.bridgedDevice, 'rgb', ColorControl.id, 'currentHue', 127);
      expect(updateSpy).toHaveBeenCalledWith(entity.bridgedDevice, 'rgb', ColorControl.id, 'currentSaturation', 127);

      updateSpy.mockClear();
      platform.z2m.emit('MESSAGE-Child color entity', { color_xy_child: { x: 0.5, y: 0.4 }, color_mode_xy_child: 'xy' });
      expect(updateSpy).toHaveBeenCalledWith(entity.bridgedDevice, 'xy_child', ColorControl.id, 'colorMode', ColorControl.ColorMode.CurrentHueAndCurrentSaturation);

      updateSpy.mockClear();
      platform.z2m.emit('MESSAGE-Child color entity', {
        state_white: 'OFF',
        color_temp_white: 300,
        color_mode_white: 'color_temp',
        color_temp_rgb: 350,
      });
      // state_white OFF strips white's color attributes, while color_temp_rgb without color_mode_rgb does not update color_temp
      expect(updateSpy).not.toHaveBeenCalledWith(entity.bridgedDevice, 'white', ColorControl.id, 'colorTemperatureMireds', expect.anything());
    } finally {
      updateSpy.mockRestore();
      entity.destroy();
    }
  });

  test('ONLINE message does nothing without a numbered bridged device', () => {
    const entity = new ZigbeeEntity(platform, { id: 9013, friendly_name: 'Online without device', description: '', members: [], scenes: [] });
    try {
      platform.z2m.emit('ONLINE-Online without device');
      expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining('ONLINE message for device'));
    } finally {
      entity.destroy();
    }
  });

  test('addBridgedDeviceBasicInformation falls back on missing versions, definition and entity kind', () => {
    const entity = new ZigbeeEntity(platform, { id: 9014, friendly_name: 'Basic information', description: '', members: [], scenes: [] });
    const createSpy = vi.fn();
    entity.bridgedDevice = { createDefaultBridgedDeviceBasicInformationClusterServer: createSpy } as unknown as MatterbridgeEndpoint;
    const bridgeInfo = platform.z2mBridgeInfo;
    const matterbridgeVersion = platform.matterbridge.matterbridgeVersion;
    platform.z2mBridgeInfo = undefined;
    (platform.matterbridge as any).matterbridgeVersion = '';
    try {
      // A device without definition uses manufacturer and model_id
      (entity as any).isDevice = true;
      (entity as any).device = { friendly_name: 'Plain device', manufacturer: 'Maker', model_id: 'Model' };
      (entity as any).addBridgedDeviceBasicInformation();
      expect(createSpy).toHaveBeenLastCalledWith('Plain device', expect.anything(), 0xfff1, 'Maker', 'Model', 1, 'undefined (commit undefined)', 1, 'unknown');

      // Neither a device nor a group
      createSpy.mockClear();
      (entity as any).isDevice = false;
      (entity as any).isGroup = false;
      expect((entity as any).addBridgedDeviceBasicInformation()).toBe(entity.bridgedDevice);
      expect(createSpy).not.toHaveBeenCalled();
    } finally {
      platform.z2mBridgeInfo = bridgeInfo;
      (platform.matterbridge as any).matterbridgeVersion = matterbridgeVersion;
      entity.destroy();
    }
  });

  test('configure skips the DoorLock events when the bridged device has no number', async () => {
    const entity = new ZigbeeEntity(platform, { id: 9015, friendly_name: 'Lock without number', description: '', members: [], scenes: [] });
    const triggerEvent = vi.fn();
    entity.bridgedDevice = {
      deviceName: 'Lock',
      maybeNumber: undefined,
      hasClusterServer: vi.fn((cluster: number) => cluster === DoorLock.id),
      getAttribute: vi.fn(() => DoorLock.LockState.Locked),
      triggerEvent,
    } as unknown as MatterbridgeEndpoint;
    await entity.configure();
    expect(triggerEvent).not.toHaveBeenCalled();
    entity.destroy();
  });

  test('updateAttributeIfChanged logs the child endpoint name when cluster, attribute or lookup value is missing', () => {
    const entity = new ZigbeeEntity(platform, { id: 9016, friendly_name: 'Child logs', description: '', members: [], scenes: [] });
    const makeEndpoint = (clusterPresent: boolean, attributePresent: boolean): any => ({
      name: 'Child',
      number: 2,
      hasClusterServer: vi.fn(() => clusterPresent),
      hasAttributeServer: vi.fn(() => attributePresent),
      getAttribute: vi.fn(),
      setAttribute: vi.fn(),
    });
    const main = makeEndpoint(true, true);
    const noCluster = makeEndpoint(false, true);
    const noAttribute = makeEndpoint(true, false);
    const noLookup = makeEndpoint(true, true);
    const getChild = vi.fn();
    entity.bridgedDevice = { getChildEndpointById: getChild } as unknown as MatterbridgeEndpoint;

    getChild.mockReturnValueOnce(noCluster);
    (entity as any).updateAttributeIfChanged(main, 'child_1', Thermostat.id, 'systemMode', 1);
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('not found: is z2m converter exposing all features?'));

    getChild.mockReturnValueOnce(noAttribute);
    (entity as any).updateAttributeIfChanged(main, 'child_1', Thermostat.id, 'systemMode', 1);
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('not found'));

    getChild.mockReturnValueOnce(noLookup);
    (entity as any).updateAttributeIfChanged(main, 'child_1', Thermostat.id, 'systemMode', { a: 1 }, ['off', 'heat']);
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining('not found in lookup'));
    expect(noLookup.setAttribute).not.toHaveBeenCalled();

    entity.destroy();
  });

  test('valve state and binary attribute subscriptions handle unexpected input', () => {
    const entity = new ZigbeeEntity(platform, { id: 9017, friendly_name: 'Valve edge cases', description: '', members: [], scenes: [] });
    const valve = { deviceTypes: new Set([waterValve.code]) } as unknown as MatterbridgeEndpoint;
    entity.bridgedDevice = valve;
    expect((entity as any).updateValveState('', 'TOGGLE')).toBe(true);

    // A switch state property mapped to a missing child endpoint is skipped
    (entity as any).propertyMap.set('state_l1', { name: 'state', type: 'switch', endpoint: 'l1' });
    entity.bridgedDevice = { getChildEndpointById: vi.fn() } as unknown as MatterbridgeEndpoint;
    expect(() => (entity as any).subscribeBinaryAttributes()).not.toThrow();

    // The targetState subscription ignores a missing bridged device and unchanged values
    let callback: ((newValue: number | null, oldValue: number | null) => void) | undefined;
    const valveChild = {
      deviceTypes: new Set([waterValve.code]),
      subscribeAttribute: vi.fn((_cluster: unknown, _attribute: string, cb: typeof callback) => {
        callback = cb;
      }),
    };
    entity.bridgedDevice = { getChildEndpointById: vi.fn(() => valveChild) } as unknown as MatterbridgeEndpoint;
    (entity as any).subscribeBinaryAttributes();
    expect(callback).toBeDefined();
    callback?.(1, 1);
    entity.bridgedDevice = undefined;
    callback?.(1, 0);
    expect((entity as any).publishCommand).not.toHaveBeenCalledWith('open', expect.anything(), expect.anything());

    entity.destroy();
  });

  test('shutdown the platform', async () => {
    expect(platform.onShutdown).toBeDefined();
    await platform.onShutdown();
  });
});
