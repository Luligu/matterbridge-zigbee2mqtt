/**
 * @file vitest/entityTestSetup.ts
 * @description Shared setup for the Zigbee entity, group, and device test suites.
 * @author Luca Liguori
 */

/* oxlint-disable no-console */

import path from 'node:path';

import type { PlatformMatterbridge } from 'matterbridge';
import { debugStringify } from 'matterbridge/logger';
import { addMatterbridge, log } from 'matterbridge/test-utils/vitest';
import { expect, type MockInstance, vi } from 'vitest';

import { ZigbeeEntity } from '../src/entity.js';
import { ZigbeePlatform, type ZigbeePlatformConfig } from '../src/module.js';
import type { Payload } from '../src/payloadTypes.js';
import { Zigbee2MQTT } from '../src/zigbee2mqtt.js';
import type { BridgeDevice, BridgeGroup, BridgeInfo } from '../src/zigbee2mqttTypes.js';

/**
 * Mock MQTT methods and capture commands sent by Zigbee entities
 *
 * @returns {object} Spies for entity commands and MQTT startup.
 */
export function mockEntityMqtt(): {
  publishCommandSpy: MockInstance<(command: string, entityName: string, payload: Payload) => void>;
  z2mStartSpy: MockInstance<Zigbee2MQTT['start']>;
} {
  vi.spyOn(ZigbeePlatform.prototype, 'publish').mockImplementation((topic, subTopic, message) => {
    console.log(`Mocked publish called with topic: ${topic}, subTopic: ${subTopic}, message: ${message}`);
  });

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- expose the protected method to the test spy
  const entityPrototype = ZigbeeEntity.prototype as unknown as { publishCommand(command: string, entityName: string, payload: Payload): void };
  const publishCommandSpy = vi.spyOn(entityPrototype, 'publishCommand').mockImplementation((command, entityName, payload) => {
    console.log(`Mocked ZigbeeEntity publish called: command: ${command}, entityName: ${entityName}, payload: ${debugStringify(payload)}`);
  });

  const z2mStartSpy = vi.spyOn(Zigbee2MQTT.prototype, 'start').mockImplementation(() => {
    console.log('Mocked start');
  });
  vi.spyOn(Zigbee2MQTT.prototype, 'stop').mockImplementation(() => {
    console.log('Mocked stop');
  });
  vi.spyOn(Zigbee2MQTT.prototype, 'subscribe').mockImplementation((topic) => {
    console.log('Mocked subscribe', topic);
  });
  vi.spyOn(Zigbee2MQTT.prototype, 'publish').mockImplementation((topic, message, queue) => {
    console.log(`Mocked publish: ${topic} - ${message} queue ${queue}`);
  });

  return { publishCommandSpy, z2mStartSpy };
}

/**
 * Create a platform with fresh configuration and Zigbee bridge fixtures
 *
 * @param {PlatformMatterbridge} matterbridge - Matterbridge environment for this suite.
 * @returns {ZigbeePlatform} Platform initialized with the test bridge data.
 */
export function createEntityTestPlatform(matterbridge: PlatformMatterbridge): ZigbeePlatform {
  const mockConfig: ZigbeePlatformConfig = {
    name: 'matterbridge-zigbee2mqtt',
    type: 'DynamicPlatform',
    version: '1.0.0',
    host: 'mqtt://localhost',
    port: 1883,
    protocolVersion: 5,
    username: '',
    password: '',
    clientId: '',
    ca: '',
    rejectUnauthorized: true,
    cert: '',
    key: '',
    topic: 'zigbee2mqtt',
    zigbeeFrontend: 'http://localhost:8080',
    blackList: [],
    whiteList: [],
    switchList: [],
    lightList: [],
    outletList: [],
    valveList: [],
    pumpList: [],
    featureBlackList: ['device_temperature', 'update', 'update_available', 'power_outage_count', 'indicator_mode', 'do_not_disturb', 'color_temp_startup'],
    deviceFeatureBlackList: {},
    scenesType: 'outlet',
    scenesPrefix: false,
    postfix: 'JEST',
    debug: true,
    unregisterOnShutdown: false,
  };

  const platform = new ZigbeePlatform(matterbridge, log, mockConfig);
  addMatterbridge(platform);

  const info = platform.z2m.readConfig(path.join('src', 'mock', 'bridge-info.json'));
  expect(info).toBeDefined();
  const devices = platform.z2m.readConfig(path.join('src', 'mock', 'bridge-devices.json'));
  expect(devices).toBeDefined();
  const groups = platform.z2m.readConfig(path.join('src', 'mock', 'bridge-groups.json'));
  expect(groups).toBeDefined();

  platform.z2mBridgeOnline = true;
  /* oxlint-disable typescript/no-unsafe-type-assertion -- these fixtures contain captured Zigbee2MQTT bridge payloads */
  platform.z2mBridgeInfo = info as BridgeInfo;
  platform.z2mBridgeDevices = devices as BridgeDevice[];
  platform.z2mBridgeGroups = groups as BridgeGroup[];
  /* oxlint-enable typescript/no-unsafe-type-assertion */
  platform.z2mDevicesRegistered = true;

  return platform;
}
