/**
 * @file vitest/zigbee2mqtt.test.ts
 * @description This file contains the tests for the Zigbee2MQTT class.
 * @author Luca Liguori
 */

const NAME = 'Zigbee';

import fs from 'node:fs';
import path from 'node:path';

import { LogLevel } from 'matterbridge/logger';
import { HOMEDIR, resetTest, setDebug, setupTest } from 'matterbridge/test-utils/vitest';
import { wait } from 'matterbridge/utils';

import type { Zigbee2MQTT as Zigbee2MQTTType } from '../src/zigbee2mqtt.js';

// Create a client mock
const mockClient = {
  // Event emitter methods
  on: vi.fn<(...args: any[]) => void>(),
  removeAllListeners: vi.fn<(...args: any[]) => void>(),
  // MQTT client methods
  endAsync: vi.fn<(force?: boolean) => Promise<void>>().mockResolvedValue(),
  subscribeAsync: vi.fn<(...args: any[]) => Promise<void>>().mockResolvedValue(),
  publishAsync: vi.fn<(...args: any[]) => Promise<void>>().mockResolvedValue(),
};

// ESM-safe module mock
const connectAsync = vi.fn<(brokerUrl: string, opts: any, allowRetries?: boolean) => Promise<typeof mockClient>>().mockResolvedValue(mockClient);
vi.doMock('mqtt', () => ({
  // Named export
  connectAsync,
}));

// Import the module after the mock
const { Zigbee2MQTT } = await import('../src/zigbee2mqtt.js');

// Setup the test environment
await setupTest(NAME, false);

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(async () => {
  await setDebug(false);
});

afterAll(() => {
  vi.restoreAllMocks();
  resetTest();
});

describe('TestZigbee2MQTT', () => {
  let z2m: Zigbee2MQTTType;

  test('Zigbee2MQTT Initialization', async () => {
    z2m = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt', 'user', 'password', undefined, 5, undefined, true, undefined, undefined, true);
    expect(z2m).toBeInstanceOf(Zigbee2MQTT);
    expect(z2m.mqttHost).toBe('mqtt://localhost');
    expect(z2m.mqttPort).toBe(1883);
    expect(z2m.mqttUsername).toBe('user');
    expect(z2m.mqttPassword).toBe('password');
    // @ts-expect-error accessing private member for testing purposes
    expect(z2m.options.clientId).toMatch(/^matterbridge_[a-f0-9]{16}$/);
    expect(z2m.getUrl()).toBe('mqtt://localhost:1883');
  });

  test('Log debug', () => {
    z2m.setLogDebug(true);
    z2m.setLogLevel(LogLevel.DEBUG);
    // @ts-expect-error accessing private member for testing purposes
    expect(z2m.log.logLevel).toBe(LogLevel.DEBUG);
    z2m.setLogDebug(false);
    // @ts-expect-error accessing private member for testing purposes
    expect(z2m.log.logLevel).toBe(LogLevel.INFO);
  });

  test('Data path', async () => {
    z2m.setDataPath(HOMEDIR);
    // @ts-expect-error accessing private member for testing purposes
    expect(z2m.mqttDataPath).toBe(HOMEDIR);
  });

  test('setDataPath removes stale debug files', () => {
    const dataPath = path.join(HOMEDIR, 'z2m-data-path-cleanup');
    fs.mkdirSync(dataPath, { recursive: true });
    const staleFiles = ['bridge-payloads.txt', 'bridge-publish-payloads.txt', 'matter-commands.txt'];
    for (const file of staleFiles) {
      fs.writeFileSync(path.join(dataPath, file), 'stale');
    }

    const z = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    z.setDataPath(dataPath);

    for (const file of staleFiles) {
      expect(fs.existsSync(path.join(dataPath, file))).toBe(false);
    }
  });

  test('setDataPath handles EEXIST when target is a file', () => {
    const safePath = path.join(HOMEDIR, 'z2m-data-path-safe');
    const filePath = path.join(HOMEDIR, 'z2m-data-path-file');
    fs.mkdirSync(safePath, { recursive: true });
    fs.writeFileSync(filePath, 'not a directory');
    const z = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    // @ts-expect-error private access for test
    z.mqttDataPath = safePath;

    z.setDataPath(filePath);

    // @ts-expect-error private access for test
    expect(z.mqttDataPath).toBe(safePath);
  });

  test('writeBufferJSON writes JSON, handles write errors, and handles parser throws', async () => {
    const dataPath = path.join(HOMEDIR, 'z2m-buffer-json');
    fs.mkdirSync(dataPath, { recursive: true });
    const z = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    // @ts-expect-error private access for test
    z.mqttDataPath = dataPath;

    // @ts-expect-error private method access for test
    z.writeBufferJSON('ok', Buffer.from(JSON.stringify({ ok: true })));
    await vi.waitFor(() => expect(JSON.parse(fs.readFileSync(path.join(dataPath, 'ok.json'), 'utf-8'))).toEqual({ ok: true }));

    const fileDataPath = path.join(HOMEDIR, 'z2m-buffer-json-file');
    fs.writeFileSync(fileDataPath, 'not a directory');
    // @ts-expect-error private access for test
    z.mqttDataPath = fileDataPath;
    // @ts-expect-error private method access for test
    z.writeBufferJSON('write-error', Buffer.from(JSON.stringify({ ok: false })));
    await wait(50);
    expect(z).toBeDefined();

    // @ts-expect-error private method override for test
    z.tryJsonParse = vi.fn(() => {
      throw new Error('parse-fail');
    });
    // @ts-expect-error private method access for test
    z.writeBufferJSON('parse-error', Buffer.from('{}'));
    expect(z).toBeDefined();
  });

  test('writeFile writes data successfully', async () => {
    const dataPath = path.join(HOMEDIR, 'z2m-write-file');
    fs.mkdirSync(dataPath, { recursive: true });
    const z = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    // @ts-expect-error private access for test
    z.mqttDataPath = dataPath;

    // @ts-expect-error private method access for test
    z.writeFile('plain.txt', 'plain data');
    await wait(50);

    expect(fs.readFileSync(path.join(dataPath, 'plain.txt'), 'utf-8')).toBe('plain data');
  });

  test('Zigbee2MQTT start', async () => {
    z2m.start();
    await wait(250);
    expect(connectAsync).toHaveBeenCalledWith('mqtt://localhost:1883', {
      clean: true,
      clientId: expect.stringMatching(/^matterbridge_[a-f0-9]{16}$/),
      username: 'user',
      password: 'password',
      reconnectPeriod: 5000,
      keepalive: 60,
      connectTimeout: 60000,
      protocolVersion: 5,
    });
    expect(mockClient.on).toHaveBeenCalledTimes(10);
  });

  test('Zigbee2MQTT stop', async () => {
    z2m.stop();
    await wait(250);
    expect(mockClient.endAsync).toHaveBeenCalled();
    expect(mockClient.removeAllListeners).toHaveBeenCalled();
  });

  test('subscribe and publish fail when not connected', async () => {
    const z2m2 = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    const subCalls = mockClient.subscribeAsync.mock.calls.length;
    const pubCalls = mockClient.publishAsync.mock.calls.length;
    z2m2.subscribe('zigbee2mqtt/#');
    z2m2.publish('zigbee2mqtt/test', '{}');
    expect(mockClient.subscribeAsync.mock.calls.length).toBe(subCalls);
    expect(mockClient.publishAsync.mock.calls.length).toBe(pubCalls);
  });

  test('publish with queue drains messages', async () => {
    // Start a fresh instance
    const z2mQ = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    // @ts-expect-error private access for test
    z2mQ.mqttDataPath = HOMEDIR;
    z2mQ.start();
    await wait(10);
    mockClient.publishAsync.mockClear();
    z2mQ.publish('zigbee2mqtt/dev1/set', JSON.stringify({ state: 'ON' }), true);
    z2mQ.publish('zigbee2mqtt/dev1/set', JSON.stringify({ brightness: 123 }), true);
    await wait(200);
    expect(mockClient.publishAsync.mock.calls.length).toBeGreaterThanOrEqual(1);
    z2mQ.stop();
  });

  test('messageHandler: bridge/state online/offline toggles flag', async () => {
    // @ts-expect-error private access for test
    expect(z2m.z2mIsOnline).toBe(false);
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/state', Buffer.from(JSON.stringify({ state: 'online' })));
    // @ts-expect-error private access for test
    expect(z2m.z2mIsOnline).toBe(true);
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/state', Buffer.from('offline'));
    // @ts-expect-error private access for test
    expect(z2m.z2mIsOnline).toBe(false);
  });

  test('messageHandler: bridge/info, devices, groups emit events', async () => {
    const infoSpy = vi.fn();
    const devSpy = vi.fn();
    const grpSpy = vi.fn();
    z2m.on('bridge-info', infoSpy);
    z2m.on('bridge-devices', devSpy);
    z2m.on('bridge-groups', grpSpy);

    const info = {
      permit_join: true,
      permit_join_end: 60,
      version: '1.2.3',
      config: { availability: true, advanced: { output: 'json', legacy_api: false, legacy_availability_payload: false } },
    };
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/info', Buffer.from(JSON.stringify(info)));
    // @ts-expect-error private access for test
    expect(z2m.z2mPermitJoin).toBe(true);
    // @ts-expect-error private access for test
    expect(z2m.z2mVersion).toBe('1.2.3');

    const devices = [{ ieee_address: '0xabc', friendly_name: 'Lamp1', definition: {}, endpoints: {}, power_source: 'Mains (single phase)' }];
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/devices', Buffer.from(JSON.stringify(devices)));
    expect(devSpy).toHaveBeenCalled();
    expect(z2m.z2mDevices.length).toBe(1);

    const groups = [{ id: 1, friendly_name: 'Group1', members: [], scenes: [] }];
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/groups', Buffer.from(JSON.stringify(groups)));
    expect(grpSpy).toHaveBeenCalled();
    expect(z2m.z2mGroups.length).toBe(1);
    // allow async file writes to complete
    await wait(150);
  });

  test('device message emits mqtt MESSAGE-<friendly_name> and availability ONLINE-<friendly_name> OFFLINE-<friendly_name>', async () => {
    const messageSpy = vi.fn();
    const onlineSpy = vi.fn();
    const offlineSpy = vi.fn();
    z2m.on('MESSAGE-Lamp1', messageSpy);
    z2m.on('ONLINE-Lamp1', onlineSpy);
    z2m.on('OFFLINE-Lamp1', offlineSpy);
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Lamp1', Buffer.from(JSON.stringify({ state: 'ON' })));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Lamp1/availability', Buffer.from('online'));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Lamp1/availability', Buffer.from('offline'));
    expect(messageSpy).toHaveBeenCalledWith(expect.objectContaining({ state: 'ON' }));
    expect(onlineSpy).toHaveBeenCalled();
    expect(offlineSpy).toHaveBeenCalled();
  });

  test('group message emits mqtt MESSAGE-<friendly_name>', async () => {
    const grpMessageSpy = vi.fn();
    z2m.on('MESSAGE-Group1', grpMessageSpy);
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Group1', Buffer.from(JSON.stringify({ state: 'ON' })));
    expect(grpMessageSpy).toHaveBeenCalledWith(expect.objectContaining({ state: 'ON' }));
  });

  test('bridge responses emit expected events', async () => {
    const pjSpy = vi.fn();
    const rnSpy = vi.fn();
    const rmSpy = vi.fn();
    const optSpy = vi.fn();
    const gAddSpy = vi.fn();
    const gRemSpy = vi.fn();
    const gRenSpy = vi.fn();
    const gAddMS = vi.fn();
    const gRemMS = vi.fn();
    z2m.on('permit_join', pjSpy);
    z2m.on('device_rename', rnSpy);
    z2m.on('device_remove', rmSpy);
    z2m.on('device_options', optSpy);
    z2m.on('group_add', gAddSpy);
    z2m.on('group_remove', gRemSpy);
    z2m.on('group_rename', gRenSpy);
    z2m.on('group_add_member', gAddMS);
    z2m.on('group_remove_member', gRemMS);

    // Prepare devices for rename
    z2m.z2mDevices = [{ ieee_address: '0xabc', friendly_name: 'LampX' } as any];

    // Permit join
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/permit_join', Buffer.from(JSON.stringify({ status: 'ok', data: { time: 30 } })));
    // Device rename
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/device/rename', Buffer.from(JSON.stringify({ status: 'ok', data: { from: '0xabc', to: 'LampX' } })));
    // Device remove
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/device/remove', Buffer.from(JSON.stringify({ status: 'ok', data: { id: 'Lamp1', block: false, force: false } })));
    // Device options
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/device/options', Buffer.from(JSON.stringify({ status: 'ok', data: { id: '0xabc', from: {}, to: {} } })));
    // Group operations
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/group/add', Buffer.from(JSON.stringify({ status: 'ok', data: { friendly_name: 'G', id: 7 } })));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/group/remove', Buffer.from(JSON.stringify({ status: 'ok', data: { id: 'G', force: false } })));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/group/rename', Buffer.from(JSON.stringify({ status: 'ok', data: { from: 'G', to: 'G2' } })));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/group/members/add', Buffer.from(JSON.stringify({ status: 'ok', data: { group: 'G2', device: '0xabc/1' } })));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/group/members/remove', Buffer.from(JSON.stringify({ status: 'ok', data: { group: 'G2', device: 'Lamp1' } })));

    expect(pjSpy).toHaveBeenCalled();
    expect(rnSpy).toHaveBeenCalled();
    expect(rmSpy).toHaveBeenCalled();
    expect(optSpy).toHaveBeenCalled();
    expect(gAddSpy).toHaveBeenCalled();
    expect(gRemSpy).toHaveBeenCalled();
    expect(gRenSpy).toHaveBeenCalled();
    expect(gAddMS).toHaveBeenCalled();
    expect(gRemMS).toHaveBeenCalled();
  });

  test('readConfig/writeConfig and emitPayload', () => {
    const file = path.join(HOMEDIR, 'roundtrip.json');
    const obj = { a: 1, b: 'two' };
    const ok = z2m.writeConfig(file, obj);
    expect(ok).toBe(true);
    const rd = z2m.readConfig(file);
    expect(rd).toEqual(obj);
    const spy = vi.fn();
    z2m.on('MESSAGE-EntityX', spy);
    z2m.emitPayload('EntityX', { state: 'ON' });
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ state: 'ON' }));
  });

  test('constructor warnings for mqtt:// with ca/cert/key and unsupported protocol', () => {
    // mqtt:// with ca/cert/key should log warnings (no FS access attempted)
    const zWarn = new Zigbee2MQTT('mqtt://host', 1883, 'zigbee2mqtt', undefined, undefined, undefined, 5, 'ca.pem', undefined, 'cert.pem', 'key.pem');
    expect(zWarn).toBeInstanceOf(Zigbee2MQTT);
    // unsupported protocol branch
    const zUnsup = new Zigbee2MQTT('ws://host', 1883, 'zigbee2mqtt');
    expect(zUnsup).toBeInstanceOf(Zigbee2MQTT);
  });

  test('constructor TLS and protocol options', () => {
    const zTls = new Zigbee2MQTT('mqtts://host', 8883, 'zigbee2mqtt', undefined, undefined, undefined, 5);
    // @ts-expect-error private access for test
    expect(zTls.options.protocol).toBe(undefined);
    // @ts-expect-error private access for test
    expect(zTls.options.rejectUnauthorized).toBe(undefined);

    const zPlain = new Zigbee2MQTT('mqtt://host', 1883, 'zigbee2mqtt', undefined, undefined, 'myId', 4);
    // @ts-expect-error private access for test
    expect(zPlain.options.protocolVersion).toBe(4);
    // @ts-expect-error private access for test
    expect(zPlain.options.clientId).toBe('myId');
  });

  test('bridge extensions and request topics are handled', async () => {
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/extensions', Buffer.from(JSON.stringify([{ name: 'ext1', version: '1.0.0' }])));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/request/custom', Buffer.from(JSON.stringify({ foo: 'bar' })));
    expect(z2m).toBeDefined();
  });

  test('bridge/devices invalid JSON triggers parse error paths', async () => {
    // Use an isolated instance to avoid polluting shared state
    const zTmp = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    zTmp.setDataPath(HOMEDIR);
    zTmp.setLogDebug(true);
    // @ts-expect-error private method access for test
    zTmp.messageHandler('zigbee2mqtt/bridge/devices', Buffer.from('not-json'));
    await wait(50);
    expect(zTmp).toBeDefined();
  });

  test('bridge logging/config/definitions fallthrough branches', async () => {
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/logging', Buffer.from(JSON.stringify({ level: 'info', message: 'hello' })));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/config', Buffer.from(JSON.stringify({})));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/definitions', Buffer.from(JSON.stringify({})));
    // generic /bridge branch
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/misc', Buffer.from(JSON.stringify({})));
    expect(z2m).toBeDefined();
  });

  test('Coordinator availability handled', async () => {
    const on = vi.fn();
    const off = vi.fn();
    z2m.on('ONLINE-Coordinator', on);
    z2m.on('OFFLINE-Coordinator', off);
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Coordinator/availability', Buffer.from('online'));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Coordinator/availability', Buffer.from('offline'));
    // Coordinator availability only logs, it does not emit ONLINE/OFFLINE events
    expect(on).not.toHaveBeenCalled();
    expect(off).not.toHaveBeenCalled();
  });

  test('device get/set branches no-ops', async () => {
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Lamp1/get', Buffer.from(JSON.stringify({})));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Lamp1/set', Buffer.from(JSON.stringify({ state: 'ON' })));
    expect(z2m).toBeDefined();
  });

  test('group availability handled', async () => {
    const on = vi.fn();
    const off = vi.fn();
    z2m.on('ONLINE-Group1', on);
    z2m.on('OFFLINE-Group1', off);
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Group1/availability', Buffer.from('online'));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Group1/availability', Buffer.from('offline'));
    expect(on).toHaveBeenCalled();
    expect(off).toHaveBeenCalled();
  });

  test('friendly names with / resolve to the longest known device or group name', async () => {
    const devices = z2m.z2mDevices;
    const groups = z2m.z2mGroups;
    try {
      const nestedDevices = [
        { ieee_address: '0x1', friendly_name: 'kitchen' },
        { ieee_address: '0x2', friendly_name: 'kitchen/light' },
      ];
      // @ts-expect-error private method access for test
      z2m.messageHandler('zigbee2mqtt/bridge/devices', Buffer.from(JSON.stringify(nestedDevices)));
      // @ts-expect-error private method access for test
      z2m.messageHandler('zigbee2mqtt/bridge/groups', Buffer.from(JSON.stringify([{ id: 1, friendly_name: 'floor/kitchen/lights' }])));
      const kitchen = vi.fn();
      const kitchenOnline = vi.fn();
      const light = vi.fn();
      const lightOnline = vi.fn();
      const group = vi.fn();
      const groupOnline = vi.fn();
      z2m.on('MESSAGE-kitchen', kitchen);
      z2m.on('ONLINE-kitchen', kitchenOnline);
      z2m.on('MESSAGE-kitchen/light', light);
      z2m.on('ONLINE-kitchen/light', lightOnline);
      z2m.on('MESSAGE-floor/kitchen/lights', group);
      z2m.on('ONLINE-floor/kitchen/lights', groupOnline);
      // @ts-expect-error private method access for test
      z2m.messageHandler('zigbee2mqtt/kitchen', Buffer.from(JSON.stringify({ state: 'ON' })));
      // @ts-expect-error private method access for test
      z2m.messageHandler('zigbee2mqtt/kitchen/availability', Buffer.from('online'));
      // @ts-expect-error private method access for test
      z2m.messageHandler('zigbee2mqtt/kitchen/light', Buffer.from(JSON.stringify({ state: 'OFF' })));
      // @ts-expect-error private method access for test
      z2m.messageHandler('zigbee2mqtt/kitchen/light/availability', Buffer.from('online'));
      // @ts-expect-error private method access for test
      z2m.messageHandler('zigbee2mqtt/kitchen/light/set', Buffer.from(JSON.stringify({ state: 'ON' })));
      // @ts-expect-error private method access for test
      z2m.messageHandler('zigbee2mqtt/floor/kitchen/lights', Buffer.from(JSON.stringify({ state: 'ON' })));
      // @ts-expect-error private method access for test
      z2m.messageHandler('zigbee2mqtt/floor/kitchen/lights/availability', Buffer.from('online'));
      expect(kitchen).toHaveBeenCalledTimes(1);
      expect(kitchen).toHaveBeenCalledWith(expect.objectContaining({ state: 'ON' }));
      expect(kitchenOnline).toHaveBeenCalledTimes(1);
      expect(light).toHaveBeenCalledTimes(1);
      expect(light).toHaveBeenCalledWith(expect.objectContaining({ state: 'OFF' }));
      expect(lightOnline).toHaveBeenCalledTimes(1);
      expect(group).toHaveBeenCalledTimes(1);
      expect(groupOnline).toHaveBeenCalledTimes(1);
    } finally {
      z2m.z2mDevices = devices;
      z2m.z2mGroups = groups;
    }
  });

  test('networkmap responses: graphviz/plantuml/raw branches', async () => {
    // graphviz
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/networkmap', Buffer.from(JSON.stringify({ data: { type: 'graphviz', value: 'graph {}' } })));
    // plantuml
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/networkmap', Buffer.from(JSON.stringify({ data: { type: 'plantuml', value: '@startuml\n@enduml' } })));
    // raw
    const now = Date.now();
    const raw = {
      data: {
        type: 'raw',
        value: {
          nodes: [
            { ieeeAddr: '0x1', friendlyName: 'A', networkAddress: 1, type: 'Router', lqi: 255, depth: 1, lastSeen: now },
            { ieeeAddr: '0x2', friendlyName: 'B', networkAddress: 2, type: 'EndDevice', lqi: 100, depth: 0, lastSeen: now - 1000 },
          ],
          links: [],
        },
      },
    };
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/networkmap', Buffer.from(JSON.stringify(raw)));
    // allow async file writes to complete if any
    await wait(150);
    expect(z2m).toBeDefined();
  });

  test('networkmap writeFile error path when data path is a file', async () => {
    const z2mWF = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt', undefined, undefined, undefined, 5, undefined, undefined, undefined, undefined, true);
    // reuse an existing file path as the dataPath to force ENOENT on writing nested file
    const filePath = path.join(HOMEDIR, 'roundtrip.json');
    // @ts-expect-error test access to private
    z2mWF.mqttDataPath = filePath;
    // graphviz and plantuml will attempt writeFile and hit the catch path
    // @ts-expect-error private method access for test
    z2mWF.messageHandler('zigbee2mqtt/bridge/response/networkmap', Buffer.from(JSON.stringify({ data: { type: 'graphviz', value: 'graph{}' } })));
    // @ts-expect-error private method access for test
    z2mWF.messageHandler('zigbee2mqtt/bridge/response/networkmap', Buffer.from(JSON.stringify({ data: { type: 'plantuml', value: '@startuml\n@enduml' } })));
    await wait(100);
    expect(z2mWF).toBeDefined();
  });

  test('networkmap raw link details cover lqi/depth/relationship/friendlyName', async () => {
    const now = Date.now();
    const raw = {
      data: {
        type: 'raw',
        value: {
          nodes: [
            { ieeeAddr: '0xC', friendlyName: 'C', networkAddress: 0, type: 'Coordinator', lastSeen: now },
            { ieeeAddr: '0x1', friendlyName: 'A', networkAddress: 1, type: 'Router', lastSeen: now - 10000 },
            { ieeeAddr: '0x2', friendlyName: 'B', networkAddress: 2, type: 'EndDevice', lastSeen: now - 20000 },
          ],
          links: [
            { source: { ieeeAddr: '0xC', networkAddress: 0 }, target: { ieeeAddr: '0x1', networkAddress: 1 }, lqi: 30, depth: 255, relationship: 0 },
            { source: { ieeeAddr: '0x1', networkAddress: 1 }, target: { ieeeAddr: '0x2', networkAddress: 2 }, lqi: 210, depth: 0, relationship: 1 },
            { source: { ieeeAddr: '0x2', networkAddress: 2 }, target: { ieeeAddr: '0xC', networkAddress: 0 }, lqi: 100, depth: 10, relationship: 2 },
          ],
        },
      },
    };
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/networkmap', Buffer.from(JSON.stringify(raw)));
    await wait(150);
    expect(z2m).toBeDefined();
  });

  test('networkmap raw with sourceIeeeAddr/targetIeeeAddr filters', async () => {
    const now = Date.now();
    const raw = {
      data: {
        type: 'raw',
        value: {
          nodes: [
            { ieeeAddr: '0xAA', friendlyName: 'NodeAA', networkAddress: 170, type: 'Router', lastSeen: now },
            { ieeeAddr: '0xBB', friendlyName: 'NodeBB', networkAddress: 187, type: 'EndDevice', lastSeen: now - 5000 },
            { ieeeAddr: '0xCC', friendlyName: 'NodeCC', networkAddress: 204, type: 'Coordinator', lastSeen: now - 10000 },
          ],
          links: [
            {
              sourceIeeeAddr: '0xAA',
              targetIeeeAddr: '0xBB',
              source: { ieeeAddr: '0xAA', networkAddress: 170 },
              target: { ieeeAddr: '0xBB', networkAddress: 187 },
              lqi: 150,
              depth: 0,
              relationship: 1,
            },
            {
              sourceIeeeAddr: '0xBB',
              targetIeeeAddr: '0xCC',
              source: { ieeeAddr: '0xBB', networkAddress: 187 },
              target: { ieeeAddr: '0xCC', networkAddress: 204 },
              lqi: 20,
              depth: 255,
              relationship: 0,
            },
          ],
        },
      },
    };
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/networkmap', Buffer.from(JSON.stringify(raw)));
    await wait(150);
    expect(z2m).toBeDefined();
  });

  test('bridge event variants are handled', async () => {
    // device_leave
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/event', Buffer.from(JSON.stringify({ type: 'device_leave', data: { ieee_address: '0x3' } })));
    // device_joined
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/event', Buffer.from(JSON.stringify({ type: 'device_joined', data: { ieee_address: '0x4', friendly_name: 'Joined' } })));
    // device_announce
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/event', Buffer.from(JSON.stringify({ type: 'device_announce', data: { ieee_address: '0x5', friendly_name: 'Ann' } })));
    // device_interview (start/complete)
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/event', Buffer.from(JSON.stringify({ type: 'device_interview', data: { status: 'started', device: { ieee_address: '0x6' } } })));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/event', Buffer.from(JSON.stringify({ type: 'device_interview', data: { status: 'successful', device: { ieee_address: '0x6' } } })));
    expect(z2m).toBeDefined();
  });

  test('start emits mqtt_error when connect fails', async () => {
    const z2mErr = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    const errSpy = vi.fn();
    z2mErr.on('mqtt_error', errSpy);
    connectAsync.mockRejectedValueOnce(new Error('connect-fail'));
    z2mErr.start();
    await wait(100);
    expect(errSpy).toHaveBeenCalled();
  });

  test('subscribe handles error path when client is connected', async () => {
    const z2mSub = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    z2mSub.start();
    await wait(10);
    mockClient.subscribeAsync.mockRejectedValueOnce(new Error('sub-fail'));
    z2mSub.subscribe('zigbee2mqtt/#');
    await wait(50);
    expect(mockClient.subscribeAsync).toHaveBeenCalled();
    z2mSub.stop();
  });

  test('publish handles error path when client is connected', async () => {
    const z2mPub = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    z2mPub.start();
    await wait(10);
    mockClient.publishAsync.mockRejectedValueOnce(new Error('pub-fail'));
    z2mPub.publish('zigbee2mqtt/test', JSON.stringify({ a: 1 }));
    await wait(50);
    expect(mockClient.publishAsync).toHaveBeenCalled();
    z2mPub.stop();
  });

  test('stop without start logs already stopped', async () => {
    const z2mNs = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    z2mNs.stop();
    expect(z2mNs).toBeDefined();
  });

  test('bridge/info advanced warnings and errors are logged', async () => {
    const info = {
      permit_join: false,
      permit_join_end: 0,
      version: '9.9.9',
      config: { availability: true, advanced: { output: 'attribute', legacy_api: true, legacy_availability_payload: true } },
    };
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/info', Buffer.from(JSON.stringify(info)));
    // allow async file write to complete
    await wait(150);
    expect(z2m).toBeDefined();
  });

  test('bridge/response unknown path is handled', async () => {
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/unknown', Buffer.from(JSON.stringify({ foo: 'bar' })));
    expect(z2m).toBeDefined();
  });

  test('device/group other service branches (attribute type) are no-ops', async () => {
    // device other service
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Lamp1/attribute', Buffer.from(JSON.stringify({ any: 'value' })));
    // group other service
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Group1/attribute', Buffer.from(JSON.stringify({ any: 'value' })));
    expect(z2m).toBeDefined();
  });

  test('readConfig for missing file returns null and writeConfig on directory is caught', () => {
    const missing = z2m.readConfig(path.join(HOMEDIR, 'does-not-exist.json'));
    expect(missing).toBeNull();
    const wrote = z2m.writeConfig(HOMEDIR, { x: 1 });
    expect(wrote).toBe(false);
  });

  test('bridge/event with undefined type is handled', async () => {
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/event', Buffer.from(JSON.stringify({}))); // triggers undefined case
    expect(z2m).toBeDefined();
  });

  test('subscribe success emits mqtt_subscribed', async () => {
    const z = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    z.start();
    await wait(150);
    const subSpy = vi.fn();
    z.on('mqtt_subscribed', subSpy);
    z.subscribe('zigbee2mqtt/#');
    await wait(100);
    expect(subSpy).toHaveBeenCalled();
    z.stop();
    await wait(150);
  });

  test('publish queue drains and interval stops after empty', async () => {
    const z = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    // @ts-expect-error private access for test
    z.mqttDataPath = HOMEDIR;
    z.start();
    await wait(100);
    mockClient.publishAsync.mockClear();
    z.publish('zigbee2mqtt/dev2/set', JSON.stringify({ a: 1 }), true);
    z.publish('zigbee2mqtt/dev2/set', JSON.stringify({ b: 2 }), true);
    await wait(300);
    expect(mockClient.publishAsync.mock.calls.length).toBeGreaterThanOrEqual(2);
    // wait extra tick to allow stopInterval() to run
    await wait(120);
    // @ts-expect-error private access for test
    expect(z.mqttPublishQueueTimeout).toBeUndefined();
    z.stop();
    await wait(150);
  });

  test('unknown entity message is logged to file when in DEBUG', async () => {
    const z = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    z.setDataPath(HOMEDIR);
    z.setLogLevel(LogLevel.DEBUG);
    // @ts-expect-error private method access for test
    z.messageHandler('zigbee2mqtt/UnknownEntity', Buffer.from('{"x":1}'));
    await wait(150);
    const logFile = path.join(HOMEDIR, 'bridge-payloads.txt');
    const exists = fs.existsSync(logFile);
    expect(exists).toBe(true);
    const content = fs.readFileSync(logFile, 'utf-8');
    expect(content.length).toBeGreaterThan(0);
  });

  test('TLS with missing CA/cert/key paths triggers error handling', () => {
    const zTlsErr = new Zigbee2MQTT('mqtts://host', 8883, 'zigbee2mqtt', undefined, undefined, undefined, 5, 'notafile', true, 'notcert', 'notkey');
    expect(zTlsErr).toBeInstanceOf(Zigbee2MQTT);
    // @ts-expect-error private access for test
    expect(zTlsErr.options.protocol).toBe(undefined);
  });

  test('constructor mqtt+unix:// branch is handled with and without ca/cert/key', () => {
    const zUnix = new Zigbee2MQTT('mqtt+unix://localhost', 0, 'zigbee2mqtt', undefined, undefined, undefined, 5, 'ca.pem', undefined, 'cert.pem', 'key.pem');
    expect(zUnix).toBeInstanceOf(Zigbee2MQTT);
    expect(zUnix.getUrl()).toBe('mqtt+unix://localhost');
    const zUnixPlain = new Zigbee2MQTT('mqtt+unix://localhost', 0, 'zigbee2mqtt');
    expect(zUnixPlain).toBeInstanceOf(Zigbee2MQTT);
    expect(zUnixPlain.getUrl()).toBe('mqtt+unix://localhost');
  });

  test('constructor TLS with readable ca/cert/key files reads file buffers', () => {
    const caPath = path.join(HOMEDIR, 'test-ca.pem');
    const certPath = path.join(HOMEDIR, 'test-cert.pem');
    const keyPath = path.join(HOMEDIR, 'test-key.pem');
    fs.writeFileSync(caPath, 'CA');
    fs.writeFileSync(certPath, 'CERT');
    fs.writeFileSync(keyPath, 'KEY');
    const zTls2 = new Zigbee2MQTT('mqtts://host', 8883, 'zigbee2mqtt', undefined, undefined, undefined, 5, caPath, true, certPath, keyPath);
    // @ts-expect-error private access for test
    expect(zTls2.options.ca).toBeDefined();
    // @ts-expect-error private access for test
    expect(zTls2.options.cert).toBeDefined();
    // @ts-expect-error private access for test
    expect(zTls2.options.key).toBeDefined();
  });

  test('setDataPath catches error when mkdir fails', () => {
    const existingFile = path.join(HOMEDIR, 'roundtrip.json');
    const badPath = path.join(existingFile, 'subdir');
    const zErr = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    zErr.setDataPath(badPath); // mkdirSync fails: roundtrip.json is a file, not a dir
    expect(zErr).toBeDefined();
  });

  test('MQTT client event handlers are fired correctly', async () => {
    const z2mEv = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    const connectSpy = vi.fn();
    const reconnectSpy = vi.fn();
    const closeSpy = vi.fn();
    const endSpy = vi.fn();
    const offlineSpy = vi.fn();
    const errorSpy = vi.fn();
    const msgSpy = vi.fn();
    z2mEv.on('mqtt_connect', connectSpy);
    z2mEv.on('mqtt_reconnect', reconnectSpy);
    z2mEv.on('mqtt_close', closeSpy);
    z2mEv.on('mqtt_end', endSpy);
    z2mEv.on('mqtt_offline', offlineSpy);
    z2mEv.on('mqtt_error', errorSpy);
    z2mEv.on('MESSAGE-TestDevice', msgSpy);
    // @ts-expect-error private access for test
    z2mEv.z2mDevices = [{ ieee_address: '0xTD', friendly_name: 'TestDevice' }];

    mockClient.on.mockClear();
    z2mEv.start();
    await wait(50);

    const getHandler = (event: string): ((...args: any[]) => void) => mockClient.on.mock.calls.find(([e]) => e === event)?.[1] as (...args: any[]) => void;

    getHandler('connect')?.({});
    expect(connectSpy).toHaveBeenCalled();

    getHandler('reconnect')?.();
    expect(reconnectSpy).toHaveBeenCalled();

    getHandler('disconnect')?.({});
    getHandler('packetsend')?.({ cmd: 'pingreq' });
    getHandler('packetreceive')?.({ cmd: 'pingresp' });

    getHandler('close')?.();
    expect(closeSpy).toHaveBeenCalled();

    getHandler('end')?.();
    expect(endSpy).toHaveBeenCalled();

    getHandler('offline')?.();
    expect(offlineSpy).toHaveBeenCalled();

    getHandler('error')?.(new Error('test-err'));
    expect(errorSpy).toHaveBeenCalled();

    getHandler('message')?.('zigbee2mqtt/TestDevice', Buffer.from(JSON.stringify({ state: 'ON' })), {});
    expect(msgSpy).toHaveBeenCalled();

    z2mEv.stop();
    await wait(50);
  });

  test('keepalive interval publishes heartbeat', async () => {
    const zKA = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    // @ts-expect-error private access for test
    zKA.options.keepalive = 0.001; // 1 ms interval
    mockClient.publishAsync.mockClear();
    zKA.start();
    await wait(100);
    expect(mockClient.publishAsync).toHaveBeenCalledWith(expect.stringContaining('heartbeat'), 'alive', { qos: 2 });
    zKA.stop();
    await wait(50);
  });

  test('stop error path is handled when endAsync rejects', async () => {
    const zStopErr = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    zStopErr.start();
    await wait(10);
    mockClient.endAsync.mockRejectedValueOnce(new Error('end-fail'));
    zStopErr.stop();
    await wait(50);
    expect(zStopErr).toBeDefined();
  });

  test('queue publish error path is handled when publishAsync rejects', async () => {
    const zQErr = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    // @ts-expect-error private access for test
    zQErr.mqttDataPath = HOMEDIR;
    zQErr.start();
    await wait(10);
    mockClient.publishAsync.mockRejectedValueOnce(new Error('queue-pub-fail'));
    zQErr.publish('zigbee2mqtt/dev/set', JSON.stringify({ state: 'ON' }), true);
    await wait(200);
    expect(zQErr).toBeDefined();
    zQErr.stop();
    await wait(50);
  });

  test('direct publish success logs payload file in DEBUG mode', async () => {
    const zDbg = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    zDbg.setLogLevel(LogLevel.DEBUG);
    zDbg.setDataPath(HOMEDIR);
    zDbg.start();
    await wait(10);
    mockClient.publishAsync.mockClear();
    zDbg.publish('zigbee2mqtt/test', JSON.stringify({ debug: true }));
    await wait(100);
    expect(mockClient.publishAsync).toHaveBeenCalled();
    zDbg.stop();
    await wait(50);
  });

  test('Coordinator availability with JSON payload logs online and offline', () => {
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Coordinator/availability', Buffer.from(JSON.stringify({ state: 'online' })));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/Coordinator/availability', Buffer.from(JSON.stringify({ state: 'offline' })));
    expect(z2m).toBeDefined();
  });

  test('empty payload is ignored for known device and group', () => {
    // Restore a known device and group so handleDeviceMessage / handleGroupMessage are reached
    z2m.z2mDevices = [{ ieee_address: '0xEP', friendly_name: 'EPDevice' } as any];
    z2m.z2mGroups = [{ id: 99, friendly_name: 'EPGroup', members: [], scenes: [] } as any];
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/EPDevice', Buffer.from(''));
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/EPGroup', Buffer.from(''));
    expect(z2m).toBeDefined();
  });

  test('unsupported MQTT protocol logs a warning', () => {
    const zUnsup = new Zigbee2MQTT('tcp://host', 1883, 'zigbee2mqtt');
    expect(zUnsup).toBeInstanceOf(Zigbee2MQTT);
  });

  test('keepalive error is caught when publishAsync rejects during heartbeat', async () => {
    const zKAErr = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    // @ts-expect-error private access for test
    zKAErr.options.keepalive = 0.001; // 1 ms interval
    zKAErr.start();
    await wait(10); // let connect settle
    // Reject the next publishAsync call so the keepalive .catch() fires
    mockClient.publishAsync.mockRejectedValueOnce(new Error('heartbeat-fail'));
    await wait(100); // allow interval to fire and rejection to propagate
    expect(zKAErr).toBeDefined();
    zKAErr.stop();
    await wait(50);
  });

  test('networkmap raw covers lqi>200, relationship-sibling, unknown ieeeAddr, and old timestamps', async () => {
    const now = Date.now();
    const raw = {
      data: {
        type: 'raw',
        value: {
          nodes: [
            { ieeeAddr: '0xA1', friendlyName: 'NodeA', networkAddress: 1, type: 'Router', lastSeen: now - 25 * 3600 * 1000 },
            { ieeeAddr: '0xA2', friendlyName: 'NodeB', networkAddress: 2, type: 'EndDevice', lastSeen: now - 2 * 3600 * 1000 },
            { ieeeAddr: '0xA3', friendlyName: 'NodeC', networkAddress: 3, type: 'Coordinator', lastSeen: now - 3 * 60 * 1000 },
          ],
          links: [
            {
              sourceIeeeAddr: '0xA1',
              targetIeeeAddr: '0xA2',
              source: { ieeeAddr: '0xA1', networkAddress: 1 },
              target: { ieeeAddr: '0xA2', networkAddress: 2 },
              lqi: 250,
              depth: 1,
              relationship: 2,
            },
            {
              sourceIeeeAddr: '0xA2',
              targetIeeeAddr: '0xFF',
              source: { ieeeAddr: '0xA2', networkAddress: 2 },
              target: { ieeeAddr: '0xFF', networkAddress: 255 },
              lqi: 100,
              depth: 0,
              relationship: 0,
            },
          ],
        },
      },
    };
    // @ts-expect-error private method access for test
    z2m.messageHandler('zigbee2mqtt/bridge/response/networkmap', Buffer.from(JSON.stringify(raw)));
    await wait(150);
    expect(z2m).toBeDefined();
  });
});

describe('Zigbee2MQTT message edge cases', () => {
  let client: Zigbee2MQTTType;

  beforeEach(() => {
    client = new Zigbee2MQTT('mqtt://localhost', 1883, 'zigbee2mqtt');
    client.z2mDevices = [{ ieee_address: '0xabc', friendly_name: 'Device' }] as typeof client.z2mDevices;
    client.z2mGroups = [{ id: 1, friendly_name: 'Group', description: '', members: [], scenes: [] }];
  });

  /**
   * Dispatches an MQTT message through the client routing logic.
   *
   * @param {string} topic - Topic suffix below the MQTT base topic.
   * @param {object} payload - JSON payload to dispatch.
   */
  function dispatch(topic: string, payload: object): void {
    // @ts-expect-error accessing private method for testing
    client.messageHandler('zigbee2mqtt/' + topic, Buffer.from(JSON.stringify(payload)));
  }

  test.each(['bridge/state', 'Device/availability', 'Group/availability'])('should ignore unknown availability on %s', (topic) => {
    const emit = vi.spyOn(client, 'emit');

    dispatch(topic, { state: 'unknown' });

    expect(emit).not.toHaveBeenCalled();
    // @ts-expect-error accessing private state for testing
    expect(client.z2mIsOnline).toBe(false);
  });

  test.each(['Device/get', 'Device/set', 'Device/attribute', 'Group/get', 'Group/set', 'Group/attribute', 'Coordinator', '/Device'])(
    'should ignore non-state messages on %s',
    (topic) => {
      const emit = vi.spyOn(client, 'emit');

      dispatch(topic, { state: 'ON' });

      expect(emit).not.toHaveBeenCalled();
    },
  );

  test('should emit permit_join for a specific device', () => {
    const permitJoin = vi.fn();
    client.on('permit_join', permitJoin);

    dispatch('bridge/response/permit_join', { data: { device: 'Coordinator', time: 60 }, status: 'ok' });

    expect(permitJoin).toHaveBeenCalledExactlyOnceWith('Coordinator', 60, true);
  });

  test('should emit permit_join for Zigbee2MQTT 2.x responses without data.value and ignore error responses', () => {
    const permitJoin = vi.fn();
    client.on('permit_join', permitJoin);

    dispatch('bridge/response/permit_join', { data: { time: 254 }, status: 'ok' });
    expect(permitJoin).toHaveBeenLastCalledWith(undefined, 254, true);

    dispatch('bridge/response/permit_join', { data: { time: 0 }, status: 'ok' });
    expect(permitJoin).toHaveBeenLastCalledWith(undefined, 0, false);

    dispatch('bridge/response/permit_join', { data: { device: 'Coordinator', time: 254 }, status: 'ok' });
    expect(permitJoin).toHaveBeenLastCalledWith('Coordinator', 254, true);

    permitJoin.mockClear();
    dispatch('bridge/response/permit_join', { data: {}, error: 'Invalid payload', status: 'error' });
    dispatch('bridge/response/permit_join', { status: 'error' });
    expect(permitJoin).not.toHaveBeenCalled();
  });

  test('should read permit_join_end and default to 0 when permit_join_end is absent in bridge/info', () => {
    const baseInfo = {
      version: '2.0.0',
      zigbee_herdsman: { version: '3.0.0' },
      zigbee_herdsman_converters: { version: '21.0.0' },
      permit_join: true,
      config: { advanced: { output: 'json', legacy_api: false, legacy_availability_payload: false } },
    };

    dispatch('bridge/info', { ...baseInfo, permit_join_end: 1700000254 });
    // @ts-expect-error private property access for test
    expect(client.z2mPermitJoinEnd).toBe(1700000254);

    dispatch('bridge/info', { ...baseInfo, permit_join: false });
    // @ts-expect-error private property access for test
    expect(client.z2mPermitJoinEnd).toBe(0);
  });

  test('should ignore unknown bridge events', () => {
    const emit = vi.spyOn(client, 'emit');

    dispatch('bridge/event', { type: 'unknown', data: {} });

    expect(emit).not.toHaveBeenCalled();
  });

  test('should sort multiple network links and display unknown node types by address', () => {
    // @ts-expect-error accessing private logger for testing
    const debug = vi.spyOn(client.log, 'debug');
    const link = {
      sourceIeeeAddr: '0x1',
      targetIeeeAddr: '0x2',
      source: { ieeeAddr: '0x1', networkAddress: 1 },
      target: { ieeeAddr: '0x2', networkAddress: 2 },
      depth: 1,
      relationship: 0,
    };

    dispatch('bridge/response/networkmap', {
      data: {
        type: 'raw',
        value: {
          nodes: [
            { ieeeAddr: '0x1', friendlyName: 'Router', networkAddress: 1, type: 'Router', lastSeen: Date.now() },
            { ieeeAddr: '0x2', friendlyName: 'Unknown', networkAddress: 2, type: 'Unknown', lastSeen: Date.now() },
          ],
          links: [
            { ...link, lqi: 100 },
            { ...link, lqi: 20 },
          ],
        },
      },
    });

    const links = debug.mock.calls.map(([message]) => message).filter((message) => message.includes('link ['));
    expect(links).toHaveLength(4);
    expect(links[0]).toContain(' 20');
    expect(links[1]).toContain('100');
    expect(links[2]).toContain(' 20');
    expect(links[3]).toContain('100');
    expect(links[0]).toContain('0x2');
    expect(links[1]).toContain('0x2');
  });
});
