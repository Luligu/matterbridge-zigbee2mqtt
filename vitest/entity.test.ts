/**
 * @file vitest/entity.test.ts
 * @description Tests for ZigbeeEntity.
 * @author Luca Liguori
 */

const NAME = 'Entity';
const MATTER_PORT = 6001;
const MATTER_CREATE_ONLY = true;

import type { MatterbridgeEndpoint, PlatformMatterbridge } from 'matterbridge';
import { CYAN, db, debugStringify, LogLevel } from 'matterbridge/logger';
import { PowerSource, Thermostat } from 'matterbridge/matter/clusters';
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

  test('shutdown the platform', async () => {
    expect(platform.onShutdown).toBeDefined();
    await platform.onShutdown();
  });
});
