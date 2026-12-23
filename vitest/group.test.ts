/**
 * @file vitest/group.test.ts
 * @description Tests for ZigbeeGroup.
 * @author Luca Liguori
 */

const NAME = 'Group';
const MATTER_PORT = 6002;
const MATTER_CREATE_ONLY = true;

import { invokeBehaviorCommand, invokeSubscribeHandler, MatterbridgeEndpoint, onOffLight, onOffLightSwitch, onOffPlugInUnit, pump, waterValve } from 'matterbridge';
import { db, debugStringify, hk, ign, LogLevel, rs } from 'matterbridge/logger';
import { ColorControl, OnOff, Thermostat, ValveConfigurationAndControl, WindowCovering } from 'matterbridge/matter/clusters';
import {
  addDevice,
  aggregator,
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
import { kelvinToRGB, miredToKelvin } from 'matterbridge/utils';

import { ZigbeeGroup } from '../src/group.js';
import type { ZigbeePlatform } from '../src/module.js';
import type { Payload } from '../src/payloadTypes.js';
import type { BridgeGroup } from '../src/zigbee2mqttTypes.js';
import { createEntityTestPlatform, mockEntityMqtt } from './entityTestSetup.js';

const { publishCommandSpy } = mockEntityMqtt();

await setupTest(NAME, false);

describe('Test ZigbeeGroup', () => {
  let platform: ZigbeePlatform;
  const executeTrue = { executeIfOff: true };

  const waitOptions = { interval: 5, timeout: 2000 };

  beforeAll(async () => {
    await createTestEnvironment();
    await createServerNode(MATTER_PORT);
    if (!MATTER_CREATE_ONLY) await startServerNode();
    platform = createEntityTestPlatform(getMatterbridge());
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await setDebug(false);
  });

  afterAll(async () => {
    await platform.onShutdown();
    if (MATTER_CREATE_ONLY) await flushServerNode();
    else await stopServerNode();
    await destroyTestEnvironment();
    vi.restoreAllMocks();
  });

  test('create a switch group', async () => {
    const friendlyName = 'Switches';
    const z2mGroup = platform.z2mBridgeGroups?.find((group) => group.friendly_name === friendlyName);
    expect(z2mGroup).toBeDefined();
    if (!z2mGroup) throw new Error('Z2M Group not found');
    // await setDebug(true);
    const entity = await ZigbeeGroup.create(platform, z2mGroup);
    entity.publishCache.cachePublishTimeoutTime = 1;
    // await setDebug(false);
    expect(entity).toBeDefined();
    expect(entity.entityName).toBe(friendlyName);
    const device = entity.bridgedDevice;
    expect(device).toBeDefined();
    expect(device).toBeInstanceOf(MatterbridgeEndpoint);
    if (!device) throw new Error('MatterbridgeEndpoint is undefined');
    // oxfmt-ignore
    expect(device.getAllClusterServerNames()).toEqual(["descriptor", "index", "matterbridge", "bridgedDeviceBasicInformation", "powerSource", "identify", "groups", "scenesManagement", "onOff", "fixedLabel"]);
    expect(device.getChildEndpoints()).toHaveLength(0);

    vi.clearAllMocks();
    expect(await addDevice(aggregator, device)).toBe(true);
    expect(device.getAttribute('OnOff', 'onOff')).toBe(false);
    expect(device.getAttribute('BridgedDeviceBasicInformation', 'reachable')).toBe(true);

    // Test commands from the controller

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'Identify', 'identify', { identifyTime: 3 });
    const commandTarget = `group ${ign}${friendlyName}${rs}${db} endpoint ${entity.eidn}${device.maybeId}${db}:${entity.eidn}${device.maybeNumber}${db}`;
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Command ${hk}identify${db}.${hk}identify${db} (3s) executed for ${commandTarget}`);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'OnOff', 'on');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Command ${hk}onOff${db}.${hk}on${db} executed for ${commandTarget}`);
    await vi.waitFor(() => expect(publishCommandSpy).toHaveBeenCalledWith('on', friendlyName, { state: 'ON' }), waitOptions);
    expect(device.getAttribute('OnOff', 'onOff')).toBe(true);

    publishCommandSpy.mockClear();
    await invokeBehaviorCommand(device, 'OnOff', 'on');
    await vi.waitFor(() => expect(publishCommandSpy).toHaveBeenCalledExactlyOnceWith('on', friendlyName, { state: 'ON' }), waitOptions);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'OnOff', 'off');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Command ${hk}onOff${db}.${hk}off${db} executed for ${commandTarget}`);
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('OnOff', 'onOff')).toBe(false);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(publishCommandSpy).toHaveBeenCalledWith('off', friendlyName, { state: 'OFF' });
    publishCommandSpy.mockClear();
    await invokeBehaviorCommand(device, 'OnOff', 'off');
    await vi.waitFor(() => expect(publishCommandSpy).toHaveBeenCalledExactlyOnceWith('off', friendlyName, { state: 'OFF' }), waitOptions);

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'OnOff', 'toggle');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Command ${hk}onOff${db}.${hk}on${db} executed for ${commandTarget}`);
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('OnOff', 'onOff')).toBe(true);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(publishCommandSpy).toHaveBeenCalledWith('on', friendlyName, { state: 'ON' });
    publishCommandSpy.mockClear();
    await invokeBehaviorCommand(device, 'OnOff', 'toggle');
    await vi.waitFor(() => expect(publishCommandSpy).toHaveBeenCalledExactlyOnceWith('off', friendlyName, { state: 'OFF' }), waitOptions);

    // Test scenes command
    vi.clearAllMocks();
    const sceneEndpoint = aggregator.parts.get('SwitchesOff:outlet');
    expect(sceneEndpoint).toBeDefined();
    if (!sceneEndpoint) throw new Error('Scene endpoint not found');
    await invokeBehaviorCommand(sceneEndpoint as MatterbridgeEndpoint, 'OnOff', 'on');
    expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`Triggered scene "Switches Off" id 0 from group ${z2mGroup.friendly_name}`));
    expect(publishCommandSpy).toHaveBeenCalledWith('scene_recall', friendlyName, { scene_recall: 0 });

    // Test updates from Z2M
    let payload: Payload;
    clearTimeout(entity.publishCache.cachePublishTimeout);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;

    vi.clearAllMocks();
    payload = { state: 'OFF' };
    platform.z2m.emit(`MESSAGE-${z2mGroup.friendly_name}`, payload);
    await vi.waitFor(() => {
      expect(device.getAttribute('OnOff', 'onOff')).toBe(false);
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        `${db}MQTT message for device ${(entity as any).ien}${z2mGroup.friendly_name}${rs}${db} payload: ${debugStringify(payload)}`,
      );
    }, waitOptions);

    vi.clearAllMocks();
    payload = { state: 'ON' };
    platform.z2m.emit(`MESSAGE-${z2mGroup.friendly_name}`, payload);
    await vi.waitFor(() => {
      expect(device.getAttribute('OnOff', 'onOff')).toBe(true);
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        `${db}MQTT message for device ${(entity as any).ien}${z2mGroup.friendly_name}${rs}${db} payload: ${debugStringify(payload)}`,
      );
    }, waitOptions);

    vi.clearAllMocks();
    platform.z2m.emit(`OFFLINE-${z2mGroup.friendly_name}`);
    await vi.waitFor(() => {
      expect(device.getAttribute('BridgedDeviceBasicInformation', 'reachable')).toBe(false);
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.WARN, `OFFLINE message for device ${(entity as any).ien}${z2mGroup.friendly_name}${rs}`);
    }, waitOptions);

    vi.clearAllMocks();
    platform.z2m.emit(`ONLINE-${z2mGroup.friendly_name}`);
    await vi.waitFor(() => {
      expect(device.getAttribute('BridgedDeviceBasicInformation', 'reachable')).toBe(true);
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `ONLINE message for device ${(entity as any).ien}${z2mGroup.friendly_name}${rs}`);
    }, waitOptions);

    entity.destroy();
  });

  test('create a light group', async () => {
    const friendlyName = 'Lights';
    const z2mGroup = platform.z2mBridgeGroups?.find((group) => group.friendly_name === friendlyName);
    expect(z2mGroup).toBeDefined();
    if (!z2mGroup) throw new Error('Z2M Group not found');
    const entity = await ZigbeeGroup.create(platform, z2mGroup);
    entity.publishCache.cachePublishTimeoutTime = 1;
    expect(entity).toBeDefined();
    expect(entity.entityName).toBe(friendlyName);
    const device = entity.bridgedDevice;
    expect(device).toBeDefined();
    expect(device).toBeInstanceOf(MatterbridgeEndpoint);
    if (!device) throw new Error('MatterbridgeEndpoint is undefined');
    // oxfmt-ignore
    expect(device.getAllClusterServerNames()).toEqual(["descriptor", "index", "matterbridge", "bridgedDeviceBasicInformation", "powerSource", "identify", "groups", "scenesManagement", "onOff", "levelControl", "colorControl", "fixedLabel"]);
    expect(device.getChildEndpoints()).toHaveLength(0);

    vi.clearAllMocks();
    expect(await addDevice(aggregator, device)).toBe(true);
    expect(device.getAttribute('OnOff', 'onOff')).toBe(false);
    expect(device.getAttribute('LevelControl', 'currentLevel')).toBe(254);
    expect(device.getAttribute('ColorControl', 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
    expect(device.getAttribute('BridgedDeviceBasicInformation', 'reachable')).toBe(true);

    // Test commands from the controller

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'Identify', 'identify', { identifyTime: 3 });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      `Command ${hk}identify${db}.${hk}identify${db} (3s) executed for group ${ign}${friendlyName}${rs}${db} endpoint ${entity.eidn}${device.maybeId}${db}:${entity.eidn}${device.maybeNumber}${db}`,
    );

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'OnOff', 'on');
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('OnOff', 'onOff')).toBe(true);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(publishCommandSpy).toHaveBeenCalledWith('on', friendlyName, { state: 'ON', brightness: 254, color: { h: 0, s: 0 } });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'OnOff', 'off');
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('OnOff', 'onOff')).toBe(false);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(publishCommandSpy).toHaveBeenCalledWith('off', friendlyName, { state: 'OFF' });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'OnOff', 'toggle');
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('OnOff', 'onOff')).toBe(true);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(publishCommandSpy).toHaveBeenCalledWith('on', friendlyName, { state: 'ON', brightness: 254, color: { h: 0, s: 0 } });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'LevelControl', 'moveToLevel', { level: 128, transitionTime: 5, optionsMask: 1, optionsOverride: 1 });
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('OnOff', 'onOff')).toBe(true);
      expect(device.getAttribute('LevelControl', 'currentLevel')).toBe(128);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      expect.stringContaining(`Command ${hk}levelControl${db}.${hk}moveToLevel${db} called for group ${ign}${friendlyName}${rs}${db}`),
    );
    expect(publishCommandSpy).toHaveBeenCalledWith('moveToLevel', friendlyName, { brightness: 128, transition: 0.5 });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'LevelControl', 'moveToLevelWithOnOff', { level: 200, transitionTime: 10, optionsMask: 1, optionsOverride: 1 });
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('OnOff', 'onOff')).toBe(true);
      expect(device.getAttribute('LevelControl', 'currentLevel')).toBe(200);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      expect.stringContaining(`Command ${hk}levelControl${db}.${hk}moveToLevelWithOnOff${db} called for group ${ign}${friendlyName}${rs}${db}`),
    );
    expect(publishCommandSpy).toHaveBeenCalledWith('moveToLevelWithOnOff', friendlyName, { brightness: 200, transition: 1 });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'LevelControl', 'moveToLevelWithOnOff', { level: 1, transitionTime: 10, optionsMask: 1, optionsOverride: 1 });
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('OnOff', 'onOff')).toBe(false);
      expect(device.getAttribute('LevelControl', 'currentLevel')).toBe(1);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      expect.stringContaining(`Command ${hk}levelControl${db}.${hk}moveToLevelWithOnOff${db} called for group ${ign}${friendlyName}${rs}${db}`),
    );
    expect(publishCommandSpy).toHaveBeenCalledWith('moveToLevelWithOnOff', friendlyName, { state: 'OFF', transition: 1 });
    await invokeBehaviorCommand(device, 'LevelControl', 'moveToLevelWithOnOff', { level: 1, transitionTime: 10, optionsMask: 1, optionsOverride: 1 });

    await invokeBehaviorCommand(device, 'LevelControl', 'moveToLevelWithOnOff', { level: 100, transitionTime: null, optionsMask: 1, optionsOverride: 1 });
    expect(device.getAttribute('OnOff', 'onOff')).toBe(true);
    expect(device.getAttribute('LevelControl', 'currentLevel')).toBe(100);

    await invokeBehaviorCommand(device, 'LevelControl', 'moveToLevelWithOnOff', { level: 1, transitionTime: 10, optionsMask: 1, optionsOverride: 1 });
    expect(device.getAttribute('OnOff', 'onOff')).toBe(false);
    expect(device.getAttribute('LevelControl', 'currentLevel')).toBe(1);

    const colorOptions = { transitionTime: 10, optionsMask: executeTrue, optionsOverride: executeTrue };
    await invokeBehaviorCommand(device, 'ColorControl', 'moveToColorTemperature', { colorTemperatureMireds: 250, ...colorOptions });
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Command ${hk}colorControl${db}.${hk}moveToColorTemperature${db} ignored`));
    await invokeBehaviorCommand(device, 'ColorControl', 'moveToColor', { colorX: 25000, colorY: 25000, ...colorOptions });
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Command ${hk}colorControl${db}.${hk}moveToColor${db} ignored`));
    await invokeBehaviorCommand(device, 'ColorControl', 'moveToHue', { hue: 125, direction: ColorControl.Direction.Up, ...colorOptions });
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Command ${hk}colorControl${db}.${hk}moveToHue${db} ignored`));
    await invokeBehaviorCommand(device, 'ColorControl', 'moveToSaturation', { saturation: 100, ...colorOptions });
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Command ${hk}colorControl${db}.${hk}moveToSaturation${db} ignored`));
    await invokeBehaviorCommand(device, 'ColorControl', 'moveToHueAndSaturation', { hue: 125, saturation: 100, ...colorOptions });
    expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`Command ${hk}colorControl${db}.${hk}moveToHueAndSaturation${db} ignored`));

    // Test updates from Z2M
    let payload: Payload;
    clearTimeout(entity.publishCache.cachePublishTimeout);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;

    vi.clearAllMocks();
    payload = { state: 'OFF' };
    platform.z2m.emit(`MESSAGE-${z2mGroup.friendly_name}`, payload);
    await vi.waitFor(() => {
      expect(device.getAttribute('OnOff', 'onOff')).toBe(false);
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        `${db}MQTT message for device ${(entity as any).ien}${z2mGroup.friendly_name}${rs}${db} payload: ${debugStringify(payload)}`,
      );
    }, waitOptions);

    vi.clearAllMocks();
    payload = { state: 'ON' };
    platform.z2m.emit(`MESSAGE-${z2mGroup.friendly_name}`, payload);
    await vi.waitFor(() => {
      expect(device.getAttribute('OnOff', 'onOff')).toBe(true);
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        `${db}MQTT message for device ${(entity as any).ien}${z2mGroup.friendly_name}${rs}${db} payload: ${debugStringify(payload)}`,
      );
    }, waitOptions);

    publishCommandSpy.mockClear();
    await invokeBehaviorCommand(device, 'ColorControl', 'moveToHueAndSaturation', { hue: 127, saturation: 127, ...colorOptions });
    await vi.waitFor(() => {
      expect(publishCommandSpy).toHaveBeenCalledExactlyOnceWith('moveToHueAndSaturation', friendlyName, { color: { h: 180, s: 50 }, transition: 1 });
    }, waitOptions);

    vi.clearAllMocks();
    platform.z2m.emit(`OFFLINE-${z2mGroup.friendly_name}`);
    await vi.waitFor(() => {
      expect(device.getAttribute('BridgedDeviceBasicInformation', 'reachable')).toBe(false);
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.WARN, `OFFLINE message for device ${(entity as any).ien}${z2mGroup.friendly_name}${rs}`);
    }, waitOptions);

    vi.clearAllMocks();
    platform.z2m.emit(`ONLINE-${z2mGroup.friendly_name}`);
    await vi.waitFor(() => {
      expect(device.getAttribute('BridgedDeviceBasicInformation', 'reachable')).toBe(true);
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `ONLINE message for device ${(entity as any).ien}${z2mGroup.friendly_name}${rs}`);
    }, waitOptions);

    entity.destroy();
  });

  test('create a cover group', async () => {
    const friendlyName = 'Covers';
    const z2mGroup = platform.z2mBridgeGroups?.find((group) => group.friendly_name === friendlyName);
    expect(z2mGroup).toBeDefined();
    if (!z2mGroup) throw new Error('Z2M Group not found');
    const entity = await ZigbeeGroup.create(platform, z2mGroup);
    entity.publishCache.cachePublishTimeoutTime = 1;
    expect(entity).toBeDefined();
    expect(entity.entityName).toBe(friendlyName);
    const device = entity.bridgedDevice;
    expect(device).toBeDefined();
    expect(device).toBeInstanceOf(MatterbridgeEndpoint);
    if (!device) throw new Error('MatterbridgeEndpoint is undefined');
    // oxfmt-ignore
    expect(device.getAllClusterServerNames()).toEqual(["descriptor", "index", "matterbridge", "bridgedDeviceBasicInformation", "powerSource", "identify", "windowCovering", "fixedLabel"]);
    expect(device.getChildEndpoints()).toHaveLength(0);

    vi.clearAllMocks();
    expect(await addDevice(aggregator, device)).toBe(true);
    expect(device.getAttribute('BridgedDeviceBasicInformation', 'reachable')).toBe(true);

    // Test commands from the controller

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'WindowCovering', 'upOrOpen');
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('WindowCovering', 'currentPositionLiftPercent100ths')).toBe(0);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`Command upOrOpen called for ${(entity as any).ien}${z2mGroup.friendly_name}${rs}${db}`));
    expect(publishCommandSpy).toHaveBeenCalledWith('upOrOpen', friendlyName, { state: 'OPEN' });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'WindowCovering', 'downOrClose');
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('WindowCovering', 'currentPositionLiftPercent100ths')).toBe(10000);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`Command downOrClose called for ${(entity as any).ien}${z2mGroup.friendly_name}${rs}${db}`));
    expect(publishCommandSpy).toHaveBeenCalledWith('downOrClose', friendlyName, { state: 'CLOSE' });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'WindowCovering', 'stopMotion');
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('WindowCovering', 'currentPositionLiftPercent100ths')).toBe(10000);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`Command stopMotion called for ${(entity as any).ien}${z2mGroup.friendly_name}${rs}${db}`));
    expect(publishCommandSpy).toHaveBeenCalledWith('stopMotion', friendlyName, { state: 'STOP' });

    vi.clearAllMocks();
    await invokeBehaviorCommand(device, 'WindowCovering', 'goToLiftPercentage', { liftPercent100thsValue: 5000 });
    await vi.waitFor(() => {
      expect(entity.publishCache.cachePublishTimeout).toBeUndefined();
      expect(device.getAttribute('WindowCovering', 'currentPositionLiftPercent100ths')).toBe(5000);
    }, waitOptions);
    clearTimeout(entity.publishCache.noUpdateTimeout);
    entity.publishCache.noUpdate = false;
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      expect.stringContaining(`Command goToLiftPercentage called for ${(entity as any).ien}${z2mGroup.friendly_name}${rs}${db}`),
    );
    expect(publishCommandSpy).toHaveBeenCalledWith('goToLiftPercentage', friendlyName, { position: 50 });

    entity.destroy();
  });

  test('create a thermostat group', async () => {
    const friendlyName = 'Thermostats';
    const z2mGroup = platform.z2mBridgeGroups?.find((group) => group.friendly_name === friendlyName);
    expect(z2mGroup).toBeDefined();
    if (!z2mGroup) throw new Error('Z2M Group not found');
    const postfix = platform.config.postfix;
    platform.config.postfix = '';
    const entity = await ZigbeeGroup.create(platform, z2mGroup).finally(() => {
      platform.config.postfix = postfix;
    });
    expect(entity.serial).toBe(`group-${z2mGroup.id}`);
    entity.publishCache.cachePublishTimeoutTime = 1;
    expect(entity).toBeDefined();
    expect(entity.entityName).toBe(friendlyName);
    const device = entity.bridgedDevice;
    expect(device).toBeDefined();
    expect(device).toBeInstanceOf(MatterbridgeEndpoint);
    if (!device) throw new Error('MatterbridgeEndpoint is undefined');
    // oxfmt-ignore
    expect(device.getAllClusterServerNames()).toEqual(["descriptor", "index", "matterbridge", "bridgedDeviceBasicInformation", "powerSource", "identify", "thermostat", "fixedLabel"]);
    expect(device.getChildEndpoints()).toHaveLength(0);

    vi.clearAllMocks();
    expect(await addDevice(aggregator, device)).toBe(true);
    expect(device.getAttribute('BridgedDeviceBasicInformation', 'reachable')).toBe(true);
    const endpointLogLevel = device.log.logLevel;
    device.log.logLevel = LogLevel.INFO;
    try {
      await invokeBehaviorCommand(device, 'Identify', 'identify', { identifyTime: 3 });
    } finally {
      device.log.logLevel = endpointLogLevel;
    }
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      `Command ${hk}identify${db}.${hk}identify${db} (3s) executed for group ${ign}${friendlyName}${rs}${db} endpoint ${entity.eidn}${device.maybeId}${db}:${entity.eidn}${device.maybeNumber}${db}`,
    );

    // Test writes from the controller
    vi.clearAllMocks();
    (entity as any).thermostatTimeoutTime = 1;
    await device.setAttribute('Thermostat', 'systemMode', Thermostat.SystemMode.Off);
    await device.setAttribute('Thermostat', 'systemMode', Thermostat.SystemMode.Cool);
    await device.setAttribute('Thermostat', 'systemMode', Thermostat.SystemMode.Heat);
    await device.setAttribute('Thermostat', 'occupiedHeatingSetpoint', 2200);
    await device.setAttribute('Thermostat', 'occupiedCoolingSetpoint', 2200);
    expect(publishCommandSpy).toHaveBeenCalledTimes(0);

    // @ts-expect-error accessing private property for test
    entity.thermostatTimeoutTime = 1;
    await invokeSubscribeHandler(device, 'Thermostat', 'systemMode', Thermostat.SystemMode.Off, Thermostat.SystemMode.Heat);
    await invokeSubscribeHandler(device, 'Thermostat', 'systemMode', Thermostat.SystemMode.Heat, Thermostat.SystemMode.Cool);
    await invokeSubscribeHandler(device, 'Thermostat', 'systemMode', Thermostat.SystemMode.Cool, Thermostat.SystemMode.Off);
    await invokeSubscribeHandler(device, 'Thermostat', 'occupiedHeatingSetpoint', 2000, 2200);
    await invokeSubscribeHandler(device, 'Thermostat', 'occupiedCoolingSetpoint', 2000, 2200);
    await vi.waitFor(() => expect(entity.publishCache.noUpdate).toBe(false), waitOptions); // Wait for the thermostat noUpdate reset timeouts

    publishCommandSpy.mockClear();
    await invokeSubscribeHandler(device, 'Thermostat', 'systemMode', Thermostat.SystemMode.Auto, Thermostat.SystemMode.Heat);
    expect(publishCommandSpy).not.toHaveBeenCalled();

    // A group has no value_step: it publishes the exact setpoints
    for (const [attribute, prefix, payloads] of [
      ['occupiedHeatingSetpoint', 'Heating', [{ current_heating_setpoint: 21.5 }, { occupied_heating_setpoint: 21.5 }]],
      ['occupiedCoolingSetpoint', 'Cooling', [{ current_heating_setpoint: 21.5 }, { occupied_cooling_setpoint: 21.5 }]],
    ] as const) {
      publishCommandSpy.mockClear();
      await invokeSubscribeHandler(device, 'Thermostat', attribute, 2150, 2200);
      expect(publishCommandSpy).toHaveBeenCalledTimes(2);
      expect(publishCommandSpy).toHaveBeenCalledWith(`Current${prefix}Setpoint`, friendlyName, payloads[0]);
      expect(publishCommandSpy).toHaveBeenCalledWith(`Occupied${prefix}Setpoint`, friendlyName, payloads[1]);
    }

    // Each write restarts the no update window
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    try {
      for (const [attribute, value, oldValue] of [
        ['systemMode', Thermostat.SystemMode.Heat, Thermostat.SystemMode.Off],
        ['occupiedHeatingSetpoint', 2000, 2200],
        ['occupiedCoolingSetpoint', 2000, 2200],
      ] as const) {
        const previousTimeout = (entity as any).thermostatTimeout;
        await invokeSubscribeHandler(device, 'Thermostat', attribute, value, oldValue);
        expect(previousTimeout).toBeDefined();
        expect(clearTimeoutSpy).toHaveBeenCalledWith(previousTimeout);
        expect((entity as any).thermostatTimeout).not.toBe(previousTimeout);
        await vi.waitFor(() => expect(entity.publishCache.noUpdate).toBe(false), waitOptions);
      }
    } finally {
      clearTimeoutSpy.mockRestore();
    }

    entity.destroy();
  });

  test('create an empty group', async () => {
    const friendlyName = 'At home';
    const z2mGroup = platform.z2mBridgeGroups?.find((group) => group.friendly_name === friendlyName);
    expect(z2mGroup).toBeDefined();
    if (!z2mGroup) throw new Error('Z2M Group not found');
    const entity = await ZigbeeGroup.create(platform, z2mGroup);
    entity.publishCache.cachePublishTimeoutTime = 1;
    expect(entity).toBeDefined();
    expect(entity.entityName).toBe(friendlyName);
    const device = entity.bridgedDevice;
    expect(device).toBeDefined();
    expect(device).toBeInstanceOf(MatterbridgeEndpoint);
    if (!device) throw new Error('MatterbridgeEndpoint is undefined');
    // oxfmt-ignore
    expect(device.getAllClusterServerNames()).toEqual(["descriptor", "index", "matterbridge", "onOff", "bridgedDeviceBasicInformation", "powerSource", "identify", "binding", "fixedLabel"]);
    expect(device.getChildEndpoints()).toHaveLength(0);

    vi.clearAllMocks();
    expect(await addDevice(aggregator, device)).toBe(true);
    expect(device.getAttribute('BridgedDeviceBasicInformation', 'reachable')).toBe(true);

    entity.destroy();
  });

  test.each([
    { id: 9201, name: 'Group with prefixed scenes', globalFeatures: [], groupFeatures: [], registeredScenes: ['Group with prefixed scenes Movie'] },
    { id: 9202, name: 'Group with scenes blocked globally', globalFeatures: ['scenes'], groupFeatures: [], registeredScenes: [] },
    { id: 9203, name: 'Group with scenes blocked locally', globalFeatures: [], groupFeatures: ['scenes'], registeredScenes: [] },
  ])('should apply scene settings for $name', async ({ id, name, globalFeatures, groupFeatures, registeredScenes }) => {
    const config = platform.config;
    const { deviceFeatureBlackList, featureBlackList, scenesPrefix } = config;
    const registerScene = vi.spyOn(platform, 'registerVirtualDevice').mockResolvedValue(true);
    config.featureBlackList = globalFeatures;
    config.deviceFeatureBlackList = { [name]: groupFeatures };
    config.scenesPrefix = true;

    const group: BridgeGroup = { id, friendly_name: name, description: '', members: [], scenes: [{ id: 1, name: 'Movie' }] };
    let entity: ZigbeeGroup | undefined;
    try {
      entity = await ZigbeeGroup.create(platform, group);
      expect(entity.bridgedDevice).toBeDefined();
      expect(registerScene.mock.calls.map(([sceneName]) => sceneName)).toEqual(registeredScenes);
    } finally {
      config.deviceFeatureBlackList = deviceFeatureBlackList;
      config.featureBlackList = featureBlackList;
      config.scenesPrefix = scenesPrefix;
      registerScene.mockRestore();
      entity?.destroy();
    }
  });

  test('should expose only on/off lighting controls when group members only expose state', async () => {
    const devices = platform.z2mBridgeDevices;
    const source = devices?.find((device) => device.friendly_name === 'Moes RGBCCT light bulb');
    if (!devices || !source) throw new Error('Z2M light fixture not found');
    const member = {
      ...source,
      ieee_address: '0x00000000000000c2',
      friendly_name: 'On/off light member',
      definition: {
        ...source.definition,
        exposes: [{ type: 'light', access: 7, property: 'light', features: [{ name: 'state', type: 'binary', label: 'State', property: 'state', access: 7 }] }],
        options: [],
      },
    };
    const group: BridgeGroup = {
      id: 9204,
      friendly_name: 'On/off light group',
      description: '',
      members: [{ ieee_address: member.ieee_address, endpoint: 1 }],
      scenes: [],
    };

    platform.z2mBridgeDevices = [...devices, member];
    const entity = await ZigbeeGroup.create(platform, group).finally(() => {
      platform.z2mBridgeDevices = devices;
    });
    try {
      const endpoint = entity.bridgedDevice;
      if (!endpoint) throw new Error('MatterbridgeEndpoint is undefined');
      expect(endpoint.deviceTypes.has(onOffLight.code)).toBe(true);
      expect(endpoint.hasClusterServer('OnOff')).toBe(true);
      expect(endpoint.hasClusterServer('LevelControl')).toBe(false);
      expect(endpoint.hasClusterServer('ColorControl')).toBe(false);

      expect(await addDevice(aggregator, endpoint)).toBe(true);
      await invokeBehaviorCommand(endpoint, 'OnOff', 'on');
      await vi.waitFor(() => expect(publishCommandSpy).toHaveBeenCalledWith('on', group.friendly_name, { state: 'ON' }), waitOptions);
    } finally {
      entity.destroy();
    }
  });

  test('should forward color temperature as RGB when a color light group has no Zigbee color temperature property', async () => {
    const devices = platform.z2mBridgeDevices;
    const source = devices?.find((device) => device.friendly_name === 'Moes RGBCCT light bulb');
    if (!devices || !source?.definition) throw new Error('Z2M light fixture not found');
    const member = {
      ...source,
      ieee_address: '0x00000000000000c3',
      definition: {
        ...source.definition,
        exposes: source.definition.exposes.map((expose) =>
          expose.features ? { ...expose, features: expose.features.filter((feature) => feature.name !== 'color_temp') } : expose,
        ),
      },
    };
    const group: BridgeGroup = {
      id: 9210,
      friendly_name: 'RGB light group',
      description: '',
      members: [{ ieee_address: member.ieee_address, endpoint: 1 }],
      scenes: [],
    };

    platform.z2mBridgeDevices = [...devices, member];
    const entity = await ZigbeeGroup.create(platform, group).finally(() => {
      platform.z2mBridgeDevices = devices;
    });
    try {
      const endpoint = entity.bridgedDevice;
      if (!endpoint) throw new Error('MatterbridgeEndpoint is undefined');
      entity.publishCache.cachePublishTimeoutTime = 1;
      expect(await addDevice(aggregator, endpoint)).toBe(true);
      await endpoint.setAttribute(OnOff, 'onOff', true);

      const colorTemperatureMireds = 250;
      await invokeBehaviorCommand(endpoint, 'ColorControl', 'moveToColorTemperature', { colorTemperatureMireds, transitionTime: 0, optionsMask: {}, optionsOverride: {} });
      const rgb = kelvinToRGB(miredToKelvin(colorTemperatureMireds));
      await vi.waitFor(() => expect(publishCommandSpy).toHaveBeenCalledExactlyOnceWith('moveToColorTemperature', group.friendly_name, { color: rgb }), waitOptions);
    } finally {
      entity.destroy();
    }
  });

  test('should configure a CT-only ColorControl server for color temperature light groups', async () => {
    const devices = platform.z2mBridgeDevices;
    const source = devices?.find((device) => device.friendly_name === 'Moes RGBCCT light bulb');
    if (!devices || !source?.definition) throw new Error('Z2M light fixture not found');
    const member = {
      ...source,
      ieee_address: '0x00000000000000c4',
      definition: {
        ...source.definition,
        exposes: source.definition.exposes.map((expose) => (expose.features ? { ...expose, features: expose.features.filter((feature) => feature.property !== 'color') } : expose)),
      },
    };
    const group: BridgeGroup = {
      id: 9211,
      friendly_name: 'CT light group',
      description: '',
      members: [{ ieee_address: member.ieee_address, endpoint: 1 }],
      scenes: [],
    };

    platform.z2mBridgeDevices = [...devices, member];
    const entity = await ZigbeeGroup.create(platform, group).finally(() => {
      platform.z2mBridgeDevices = devices;
    });
    try {
      const endpoint = entity.bridgedDevice;
      if (!endpoint) throw new Error('MatterbridgeEndpoint is undefined');
      expect(endpoint.hasClusterServer(ColorControl)).toBe(true);
      expect(endpoint.hasAttributeServer(ColorControl, 'colorTemperatureMireds')).toBe(true);
      expect(endpoint.hasAttributeServer(ColorControl, 'currentX')).toBe(false);
      expect(endpoint.hasAttributeServer(ColorControl, 'currentHue')).toBe(false);

      entity.publishCache.cachePublishTimeoutTime = 1;
      expect(await addDevice(aggregator, endpoint)).toBe(true);
      await endpoint.setAttribute(OnOff, 'onOff', true);

      const colorTemperatureMireds = 300;
      await invokeBehaviorCommand(endpoint, 'ColorControl', 'moveToColorTemperature', {
        colorTemperatureMireds,
        transitionTime: 0,
        optionsMask: {},
        optionsOverride: {},
      });
      await vi.waitFor(
        () => expect(publishCommandSpy).toHaveBeenCalledExactlyOnceWith('moveToColorTemperature', group.friendly_name, { color_temp: colorTemperatureMireds }),
        waitOptions,
      );
    } finally {
      entity.destroy();
    }
  });

  test('should skip group configuration when endpoint verification fails', async () => {
    const groupPrototype = ZigbeeGroup.prototype as unknown as { verifyMutableDevice(endpoint: MatterbridgeEndpoint): boolean };
    const verifyEndpoint = vi.spyOn(groupPrototype, 'verifyMutableDevice').mockReturnValueOnce(false);
    const group: BridgeGroup = { id: 9205, friendly_name: 'Group with failed verification', description: '', members: [], scenes: [] };
    let entity: ZigbeeGroup | undefined;
    try {
      entity = await ZigbeeGroup.create(platform, group);
      expect(verifyEndpoint).toHaveBeenCalledExactlyOnceWith(entity.bridgedDevice);
      expect(entity.bridgedDevice?.hasClusterServer('OnOff')).toBe(true);
      expect(entity.bridgedDevice?.hasClusterServer('FixedLabel')).toBe(false);
    } finally {
      verifyEndpoint.mockRestore();
      entity?.destroy();
    }
  });

  test.each(['valveList', 'pumpList'] as const)('should forward switch group commands with %s', async (list) => {
    const source = platform.z2mBridgeDevices?.find((device) => device.friendly_name === 'Aqara switch T1');
    if (!source) throw new Error('Z2M Device not found');
    const group: BridgeGroup = {
      id: list === 'valveList' ? 9013 : 9014,
      friendly_name: `Group ${list}`,
      description: '',
      scenes: [],
      members: [{ ieee_address: source.ieee_address, endpoint: 1 }],
    };
    platform.config[list] = [group.friendly_name];
    const entity = await ZigbeeGroup.create(platform, group);
    platform.config[list] = [];
    // @ts-expect-error - inspect the original Zigbee mapping stored by the entity
    expect(entity.propertyMap.get('state')?.type).toBe('switch');
    const device = entity.bridgedDevice;
    if (!device) throw new Error('MatterbridgeEndpoint is undefined');
    try {
      expect(device.deviceTypes.has(list === 'valveList' ? waterValve.code : pump.code)).toBe(true);
      expect(await addDevice(aggregator, device)).toBe(true);
      const cluster = list === 'valveList' ? 'ValveConfigurationAndControl' : 'OnOff';
      if (list === 'valveList') await invokeBehaviorCommand(device, cluster, 'open', {});
      else await invokeSubscribeHandler(device, cluster, 'onOff', true, false);
      const publishCommand = list === 'valveList' ? 'open' : 'onOff';
      await vi.waitFor(() => expect(publishCommandSpy).toHaveBeenLastCalledWith(publishCommand, group.friendly_name, { state: 'ON' }), waitOptions);
      platform.z2m.emit(`MESSAGE-${group.friendly_name}`, { state: 'ON' });
      const attribute = list === 'valveList' ? 'currentState' : 'onOff';
      const expected = list === 'valveList' ? ValveConfigurationAndControl.ValveState.Open : true;
      await vi.waitFor(() => expect(device.getAttribute(cluster, attribute)).toBe(expected), waitOptions);
    } finally {
      entity.destroy();
    }
  });

  test.each([
    ['valveList', 'empty'],
    ['pumpList', 'empty'],
    ['valveList', 'unknown'],
    ['pumpList', 'unknown'],
    ['valveList', 'light'],
    ['pumpList', 'light'],
    ['valveList', 'climate'],
    ['pumpList', 'climate'],
  ] as const)('should apply %s to a group with %s members without checking eligibility', async (list, memberType) => {
    const source = platform.z2mBridgeDevices?.find((device) => device.definition?.exposes.some((expose) => expose.type === memberType));
    const group: BridgeGroup = {
      id: 9100,
      friendly_name: `Unrestricted ${list} ${memberType}`,
      description: '',
      scenes: [],
      members: memberType === 'empty' ? [] : [{ ieee_address: source?.ieee_address ?? '0x000000000000ffff', endpoint: 1 }],
    };
    platform.config[list] = [group.friendly_name];
    const entity = await ZigbeeGroup.create(platform, group);
    platform.config[list] = [];
    const device = entity.bridgedDevice;
    if (!device) throw new Error('MatterbridgeEndpoint is undefined');
    try {
      expect(device.deviceTypes.has(list === 'valveList' ? waterValve.code : pump.code)).toBe(true);
      expect(device.hasClusterServer('LevelControl')).toBe(false);
      expect(device.hasClusterServer('Thermostat')).toBe(false);
      expect(await addDevice(aggregator, device)).toBe(true);
      const cluster = list === 'valveList' ? 'ValveConfigurationAndControl' : 'OnOff';
      if (list === 'valveList') await invokeBehaviorCommand(device, cluster, 'open', {});
      else await invokeSubscribeHandler(device, cluster, 'onOff', true, false);
      await vi.waitFor(() => expect(publishCommandSpy).toHaveBeenLastCalledWith(list === 'valveList' ? 'open' : 'onOff', group.friendly_name, { state: 'ON' }), waitOptions);
    } finally {
      entity.destroy();
    }
  });

  test('create groups with switchList, lightList and outletList overrides', async () => {
    const switches = platform.z2mBridgeGroups?.find((group) => group.friendly_name === 'Switches');
    if (!switches) throw new Error('Z2M Group not found');
    const z2mGroup = { ...switches, scenes: [] }; // The group scenes are already registered as virtual devices
    for (const [list, deviceType] of [
      ['switchList', onOffLightSwitch],
      ['lightList', onOffLight],
      ['outletList', onOffPlugInUnit],
    ] as const) {
      platform.config[list] = [z2mGroup.friendly_name];
      const entity = await ZigbeeGroup.create(platform, z2mGroup);
      platform.config[list] = [];
      expect(entity.bridgedDevice?.deviceTypes.has(deviceType.code)).toBe(true);
      entity.destroy();
    }
  });

  test('create a group with an unknown member', async () => {
    const entity = await ZigbeeGroup.create(platform, {
      id: 9002,
      friendly_name: 'Unknown members',
      description: '',
      members: [{ ieee_address: '0xffffffffffffffff', endpoint: 1 }],
      scenes: [],
    });
    expect(entity.bridgedDevice).toBeUndefined();
    entity.destroy();
  });
});
