/**
 * @file src/module.ts
 * @description This file contains the class ZigbeePlatform.
 * @author Luca Liguori
 * @created 2023-12-29
 * @version 3.3.1
 * @license Apache-2.0
 *
 * Copyright 2023, 2024, 2025, 2026, 2027 Luca Liguori.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import path from 'node:path';

import { type BasePlatformConfig, MatterbridgeDynamicPlatform, type MatterbridgeEndpoint, type PlatformMatterbridge } from 'matterbridge';
import { type AnsiLogger, CYAN, db, debugStringify, dn, er, gn, type LogLevel, nf, payloadStringify, wr, zb } from 'matterbridge/logger';
import { BridgedDeviceBasicInformation, DoorLock } from 'matterbridge/matter/clusters';
import { fireAndForget, getErrorMessage, isValidNumber, isValidString, waiter } from 'matterbridge/utils';

import { ZigbeeDevice } from './device.js';
import type { ZigbeeEntity } from './entity.js';
import { ZigbeeGroup } from './group.js';
import type { Payload } from './payloadTypes.js';
import { Zigbee2MQTT } from './zigbee2mqtt.js';
import type { BridgeDevice, BridgeGroup, BridgeInfo } from './zigbee2mqttTypes.js';

type DeviceFeatureBlackList = Record<string, string[]>;

export type ZigbeePlatformConfig = BasePlatformConfig & {
  host: string;
  port: number;
  protocolVersion: 3 | 4 | 5;
  username: string;
  password: string;
  clientId: string;
  ca: string;
  rejectUnauthorized: boolean;
  cert: string;
  key: string;
  topic: string;
  zigbeeFrontend: string;
  whiteList: string[];
  blackList: string[];
  filterByFeature: string[];
  switchList: string[];
  lightList: string[];
  outletList: string[];
  valveList: string[];
  pumpList: string[];
  featureBlackList: string[];
  deviceFeatureBlackList: DeviceFeatureBlackList;
  scenesType: 'light' | 'outlet' | 'switch' | 'mounted_switch';
  scenesPrefix: boolean;
  postfix: string;
};

/**
 * This is the standard interface for Matterbridge plugins.
 * Each plugin should export a default function that follows this signature.
 * Each plugin should return the platform.
 *
 * Initializes the Zigbee2mqtt plugin.
 *
 * @param {PlatformMatterbridge} matterbridge - The Matterbridge instance.
 * @param {AnsiLogger} log - The logger instance.
 * @param {ZigbeePlatformConfig} config - The platform configuration.
 * @returns {ZigbeePlatform} The initialized Zigbee platform.
 */
export default function initializePlugin(matterbridge: PlatformMatterbridge, log: AnsiLogger, config: ZigbeePlatformConfig): ZigbeePlatform {
  return new ZigbeePlatform(matterbridge, log, config);
}

export class ZigbeePlatform extends MatterbridgeDynamicPlatform {
  /** Registered MatterbridgeEndpoint endpoints for bridged Zigbee devices and groups. */
  public bridgedDevices: MatterbridgeEndpoint[] = [];
  /** Registered Zigbee device and group entities managed by this platform. */
  public zigbeeEntities: ZigbeeEntity[] = [];
  /** Maximum wait in milliseconds for Zigbee2MQTT bridge data during startup. Defaults to 90 seconds. */
  private connectTimeoutMs = 90000;
  /** Timeout handle for replaying entity availability and retained state after configuration. */
  private availabilityTimeout: NodeJS.Timeout | undefined;
  /** Delay in milliseconds before replaying entity availability and retained state. Defaults to 10 seconds. */
  private availabilityTimeoutMs = 10000;

  /** Instance of the Zigbee2MQTT client used for communication with the MQTT broker. */
  public z2m: Zigbee2MQTT;

  /** Whether devices and groups may be registered when bridge data arrives. */
  public shouldStart: boolean;
  /** Whether entities may be configured when bridge data arrives. */
  public shouldConfigure: boolean;
  /** Whether the initial Zigbee2MQTT device list has been processed for registration. */
  public z2mDevicesRegistered = false;
  /** Whether the initial Zigbee2MQTT group list has been processed for registration. */
  public z2mGroupsRegistered = false;
  /** Latest Zigbee2MQTT bridge availability, or undefined before any bridge state is received. */
  public z2mBridgeOnline: boolean | undefined;
  /** Latest Zigbee2MQTT bridge information, or undefined before it is received. */
  public z2mBridgeInfo: BridgeInfo | undefined;
  /** Latest Zigbee2MQTT device list, or undefined before it is received. */
  public z2mBridgeDevices: BridgeDevice[] | undefined;
  /** Latest Zigbee2MQTT group list, or undefined before it is received. */
  public z2mBridgeGroups: BridgeGroup[] | undefined;
  /** Latest availability by entity name, cached for replay after configuration. */
  private z2mEntityAvailability = new Map<string, boolean>();
  /** Latest payload by entity name, cached for replay after configuration. */
  private z2mEntityPayload = new Map<string, Payload>();

  constructor(
    matterbridge: PlatformMatterbridge,
    log: AnsiLogger,
    override config: ZigbeePlatformConfig,
  ) {
    super(matterbridge, log, config);

    // Verify that Matterbridge is the correct version
    if (typeof this.verifyMatterbridgeVersion !== 'function' || !this.verifyMatterbridgeVersion('3.11.7')) {
      throw new Error(
        `This plugin requires Matterbridge version >= "3.11.7". Please update Matterbridge from ${this.matterbridge.matterbridgeVersion} to the latest version in the frontend.`,
      );
    }

    // this.log.debug(`Config:')}${rs}`, config);
    this.shouldStart = false;
    this.shouldConfigure = false;

    // Default values and validation for old setups that didn't take the default configuration into account
    config.host = config.host && typeof config.host === 'string' ? config.host : 'mqtt://localhost';
    config.host =
      !config.host.startsWith('mqtt://') &&
      !config.host.startsWith('mqtts://') &&
      !config.host.startsWith('ws://') &&
      !config.host.startsWith('wss://') &&
      !config.host.startsWith('mqtt+unix://')
        ? 'mqtt://' + config.host
        : config.host;
    config.port ||= 1883;
    config.topic ||= 'zigbee2mqtt';
    config.username ||= '';
    config.password ||= '';
    if (!isValidNumber(config.protocolVersion, 3, 5)) config.protocolVersion = 5;
    config.switchList ??= [];
    config.lightList ??= [];
    config.outletList ??= [];
    config.valveList ??= [];
    config.pumpList ??= [];

    const modifierLists = ['switchList', 'lightList', 'outletList', 'valveList', 'pumpList'] as const;
    const modifiers = new Map<string, 'switchList' | 'lightList' | 'outletList' | 'valveList' | 'pumpList'>();
    let modifiersChanged = false;
    for (const list of modifierLists) {
      config[list] = config[list].filter((name) => {
        const firstList = modifiers.get(name);
        if (firstList === undefined) {
          modifiers.set(name, list);
          return true;
        }
        const message = `Duplicate modifier for "${name}" in ${list}; keeping the first entry in ${firstList}`;
        this.log.error(message);
        this.wssSendSnackbarMessage(message, 10, 'error');
        modifiersChanged = true;
        return false;
      });
    }
    config.filterByFeature ??= [];
    config.featureBlackList ??= [];
    config.deviceFeatureBlackList ??= {};
    config.postfix ??= '';
    config.postfix = config.postfix.trim().slice(0, 3);
    config.scenesType ??= 'outlet';
    config.scenesPrefix ??= true;
    config.debug ??= false;
    config.unregisterOnShutdown ??= false;
    if (modifiersChanged) this.saveConfig(config);

    this.log.info(`Initializing platform ${this.config.name}...`);

    this.z2m = new Zigbee2MQTT(
      config.host,
      config.port,
      config.topic,
      config.username || undefined,
      config.password || undefined,
      config.clientId,
      config.protocolVersion,
      config.ca,
      config.rejectUnauthorized,
      config.cert,
      config.key,
      config.debug,
    );
    this.z2m.setLogDebug(config.debug);
    this.z2m.setDataPath(path.join(matterbridge.matterbridgePluginDirectory, 'matterbridge-zigbee2mqtt'));

    if (isValidString(config.host) && isValidNumber(config.port, 1, 65535)) {
      this.log.info(`Connecting to MQTT broker: ${this.z2m.getUrl()}`);
      this.z2m.start();
    } else {
      this.log.error(`Invalid MQTT broker host: ${config.host} or port: ${config.port}`);
    }

    this.z2m.on('mqtt_connect', () => {
      this.log.info(`MQTT broker at ${this.z2m.getUrl()} connected`);
      this.z2m.subscribe(this.z2m.mqttTopic + '/#');
    });

    this.z2m.on('mqtt_subscribed', () => {
      this.log.info(`MQTT broker at ${this.z2m.getUrl()} subscribed to: ${this.z2m.mqttTopic + '/#'}`);
    });

    this.z2m.on('close', () => {
      this.log.warn(`MQTT broker at ${this.z2m.getUrl()} closed the connection`);
    });

    this.z2m.on('end', () => {
      this.log.warn(`MQTT broker at ${this.z2m.getUrl()} ended the connection`);
    });

    this.z2m.on('mqtt_error', (error: unknown) => {
      this.log.error(`MQTT broker at ${this.z2m.getUrl()} error:`, error);
    });

    this.z2m.on('online', () => {
      this.log.info('zigbee2MQTT is online');
      this.z2mBridgeOnline = true;
      // TODO check single availability
      fireAndForget(this.updateAvailability(true), this.log, `Failed to update availability on zigbee2MQTT online event`);
    });

    this.z2m.on('offline', () => {
      this.log.warn('zigbee2MQTT is offline');
      this.z2mBridgeOnline = false;
      // TODO check single availability
      fireAndForget(this.updateAvailability(false), this.log, `Failed to update availability on zigbee2MQTT offline event`);
    });

    this.z2m.on('bridge-info', (bridgeInfo: BridgeInfo) => {
      /* v8 ignore next */
      if (bridgeInfo === null || bridgeInfo === undefined) return;
      const previousPermitJoin = this.z2mBridgeInfo?.permit_join;
      this.z2mBridgeInfo = bridgeInfo;
      this.log.info(
        `zigbee2MQTT version ${this.z2mBridgeInfo.version} zh version ${this.z2mBridgeInfo.zigbee_herdsman.version} zhc version ${this.z2mBridgeInfo.zigbee_herdsman_converters.version}`,
      );
      if (this.z2mBridgeInfo.config.advanced.output === 'attribute')
        this.log.error(`zigbee2MQTT advanced.output must be 'json' or 'attribute_and_json'. Now is ${this.z2mBridgeInfo.config.advanced.output}`);
      if (this.z2mBridgeInfo.config.advanced.legacy_api) this.log.info(`zigbee2MQTT advanced.legacy_api is ${this.z2mBridgeInfo.config.advanced.legacy_api}`);
      if (this.z2mBridgeInfo.config.advanced.legacy_availability_payload)
        this.log.info(`zigbee2MQTT advanced.legacy_availability_payload is ${this.z2mBridgeInfo.config.advanced.legacy_availability_payload}`);
      if (this.z2mBridgeInfo.config.frontend?.package) this.log.info(`zigbee2MQTT frontend.package is ${this.z2mBridgeInfo.config.frontend?.package}`);
      if (previousPermitJoin === true && !bridgeInfo.permit_join) {
        for (const entity of this.zigbeeEntities) {
          if (entity.isRouter && entity.bridgedDevice?.getAttribute(DoorLock, 'lockState') === DoorLock.LockState.Unlocked) {
            this.z2m.emit('permit_join', entity.bridgedDevice.deviceName, 0, false);
          }
        }
      }
    });

    this.z2m.on('bridge-devices', (devices: BridgeDevice[]) => {
      fireAndForget(
        (async (): Promise<void> => {
          /* v8 ignore next */
          if (devices === null || devices === undefined) return;
          this.log.info(`zigbee2MQTT sent ${devices.length} devices ${this.z2mDevicesRegistered ? 'already registered' : ''}`);
          /* v8 ignore next if */
          /*
          if (config.injectDevices && typeof config.injectDevices === 'string') {
            this.log.warn(`***Injecting virtual devices from ${path.join(matterbridge.matterbridgeDirectory, config.injectDevices)}`);
            const data = this.z2m.readConfig(path.join(matterbridge.matterbridgeDirectory, config.injectDevices)) as BridgeDevice[] | null;
            if (data) {
              this.log.warn(`***Injecting ${data.length} devices from ${config.injectDevices}`);
              this.z2mBridgeDevices = [devices, data].flat();
            }
          } else */
          this.z2mBridgeDevices = devices;

          if (this.shouldStart) {
            if (!this.z2mDevicesRegistered && this.z2mBridgeDevices) {
              for (const device of this.z2mBridgeDevices) {
                await this.registerZigbeeDevice(device);
              }
              this.z2mDevicesRegistered = true;
            }
          }

          if (this.shouldConfigure) {
            this.log.info(`Configuring ${this.zigbeeEntities.length} zigbee entities.`);
            for (const bridgedEntity of this.zigbeeEntities) {
              if (bridgedEntity.isDevice && bridgedEntity.device) this.requestDeviceUpdate(bridgedEntity.device);
              await bridgedEntity.configure();
            }
          }
        })(),
        this.log,
        'Failed to process bridge-devices event',
      );
    });

    this.z2m.on('bridge-groups', (groups: BridgeGroup[]) => {
      fireAndForget(
        (async (): Promise<void> => {
          /* v8 ignore next */
          if (groups === null || groups === undefined) return;
          this.log.info(`zigbee2MQTT sent ${groups.length} groups ${this.z2mGroupsRegistered ? 'already registered' : ''}`);
          this.z2mBridgeGroups = groups;

          if (this.shouldStart) {
            if (!this.z2mGroupsRegistered && this.z2mBridgeGroups) {
              for (const group of this.z2mBridgeGroups) {
                await this.registerZigbeeGroup(group);
              }
              this.z2mGroupsRegistered = true;
            }
          }

          if (this.shouldConfigure) {
            this.log.info(`Configuring ${this.zigbeeEntities.length} zigbee entities.`);
            for (const bridgedEntity of this.zigbeeEntities) {
              if (bridgedEntity.isGroup && bridgedEntity.group) this.requestGroupUpdate(bridgedEntity.group);
              await bridgedEntity.configure();
            }
          }
        })(),
        this.log,
        'Failed to process bridge-groups event',
      );
    });

    this.z2m.on('availability', (device: string, available: boolean) => {
      this.z2mEntityAvailability.set(device, available);
      if (available) this.log.info(`zigbee2MQTT entity ${device} is online`);
      else this.log.warn(`zigbee2MQTT entity ${device} is offline`);
    });

    this.z2m.on('message', (device: string, payload: Payload) => {
      // this.log.debug(`zigbee2MQTT entity ${CYAN}${device}${db} sent a message: ${debugStringify(payload)}`);
      this.z2mEntityPayload.set(device, payload);
    });

    this.z2m.on('permit_join', (device: string, time: number, status: boolean) => {
      fireAndForget(
        (async (): Promise<void> => {
          this.log.info(`zigbee2MQTT sent permit_join device: ${device} time: ${time} status: ${status}`);
          for (const zigbeeEntity of this.zigbeeEntities) {
            if (zigbeeEntity.isRouter && (device === undefined || device === zigbeeEntity.bridgedDevice?.deviceName)) {
              // Coordinator or dedicated routers
              this.log.info(`*- ${zigbeeEntity.bridgedDevice?.deviceName} ${zigbeeEntity.bridgedDevice?.number} (${zigbeeEntity.bridgedDevice?.name})`);
              if (zigbeeEntity.device && status) {
                await zigbeeEntity.bridgedDevice?.setAttribute(DoorLock, 'lockState', DoorLock.LockState.Unlocked, this.log);
                await zigbeeEntity.bridgedDevice?.triggerEvent(
                  DoorLock,
                  'lockOperation',
                  { lockOperationType: DoorLock.LockOperationType.Unlock, operationSource: DoorLock.OperationSource.Manual, userIndex: null, fabricIndex: null, sourceNode: null },
                  this.log,
                );
                this.log.info(`Device ${zigbeeEntity.entityName} unlocked`);
              }
              if (zigbeeEntity.device && !status) {
                await zigbeeEntity.bridgedDevice?.setAttribute(DoorLock, 'lockState', DoorLock.LockState.Locked, this.log);
                await zigbeeEntity.bridgedDevice?.triggerEvent(
                  DoorLock,
                  'lockOperation',
                  { lockOperationType: DoorLock.LockOperationType.Lock, operationSource: DoorLock.OperationSource.Manual, userIndex: null, fabricIndex: null, sourceNode: null },
                  this.log,
                );
                this.log.info(`Device ${zigbeeEntity.entityName} locked`);
              }
            }
          }
        })(),
        this.log,
        'Failed to process permit_join event',
      );
    });

    this.z2m.on('device_joined', (friendly_name: string, ieee_address: string) => {
      this.log.info(`zigbee2MQTT sent device_joined device: ${friendly_name} ieee_address: ${ieee_address}`);
      // Here nothing to do, we wait eventually device_interview
    });

    this.z2m.on('device_announce', (friendly_name: string, ieee_address: string) => {
      this.log.info(`zigbee2MQTT sent device_announce device: ${friendly_name} ieee_address: ${ieee_address}`);
      // Here nothing to do, we wait device_interview
    });

    this.z2m.on('device_leave', (friendly_name: string, ieee_address: string) => {
      fireAndForget(
        (async (): Promise<void> => {
          this.log.info(`zigbee2MQTT sent device_leave device: ${friendly_name} ieee_address: ${ieee_address}`);
          await this.unregisterZigbeeEntity(friendly_name);
        })(),
        this.log,
        `Failed to unregister device ${friendly_name} on device_leave event`,
      );
    });

    this.z2m.on('device_remove', (friendly_name: string, status: string, block: boolean, force: boolean) => {
      fireAndForget(
        (async (): Promise<void> => {
          this.log.info(`zigbee2MQTT sent device_remove device: ${friendly_name} status: ${status} block: ${block} force: ${force}`);
          if (status === 'ok') await this.unregisterZigbeeEntity(friendly_name);
        })(),
        this.log,
        `Failed to unregister device ${friendly_name} on device_remove event`,
      );
    });

    this.z2m.on('device_interview', (friendly_name: string, ieee_address: string, status: string, supported: boolean) => {
      fireAndForget(
        (async (): Promise<void> => {
          this.log.info(`zigbee2MQTT sent device_interview device: ${friendly_name} ieee_address: ${ieee_address} status: ${status} supported: ${supported}`);
          if (status === 'successful' && supported) {
            if (!this.validateDevice(friendly_name)) return;
            this.log.info(`Registering device: ${friendly_name}`);
            const bridgedDevice = this.z2mBridgeDevices?.find((device) => device.friendly_name === friendly_name);
            if (bridgedDevice) await this.registerZigbeeDevice(bridgedDevice);
          }
        })(),
        this.log,
        `Failed to register device ${friendly_name} on device_interview event`,
      );
    });

    this.z2m.on('device_rename', (ieee_address: string, from: string, to: string) => {
      fireAndForget(
        (async (): Promise<void> => {
          this.log.info(`zigbee2MQTT sent device_rename ieee_address: ${ieee_address} from: ${from} to: ${to}`);
          await this.unregisterZigbeeEntity(from);
          const bridgedDevice = this.z2mBridgeDevices?.find((device) => device.ieee_address === ieee_address);
          if (bridgedDevice) await this.registerZigbeeDevice(bridgedDevice);
        })(),
        this.log,
        `Failed to rename device from ${from} to ${to} on device_rename event`,
      );
    });

    this.z2m.on('device_options', (ieee_address: string, status: string, from: object, to: object) => {
      this.log.info(`zigbee2MQTT sent device_options ieee_address: ${ieee_address} status ${status} from: ${debugStringify(from)} to: ${debugStringify(to)}`);
    });

    this.z2m.on('group_add', (friendly_name: string, id: number, status: string) => {
      fireAndForget(
        (async (): Promise<void> => {
          this.log.info(`zigbee2MQTT sent group_add friendly_name: ${friendly_name} id ${id} status ${status}`);
          if (!this.validateDevice(friendly_name)) return;
          this.log.info(`Registering group: ${friendly_name}`);
          const bridgedGroup = this.z2mBridgeGroups?.find((group) => group.friendly_name === friendly_name);
          if (bridgedGroup) await this.registerZigbeeGroup(bridgedGroup);
        })(),
        this.log,
        `Failed to register group ${friendly_name} on group_add event`,
      );
    });

    this.z2m.on('group_remove', (friendly_name: string, status: string) => {
      fireAndForget(
        (async (): Promise<void> => {
          this.log.info(`zigbee2MQTT sent group_remove friendly_name: ${friendly_name} status ${status}`);
          if (status === 'ok') await this.unregisterZigbeeEntity(friendly_name);
        })(),
        this.log,
        `Failed to unregister group ${friendly_name} on group_remove event`,
      );
    });

    this.z2m.on('group_rename', (from: string, to: string, status: string) => {
      fireAndForget(
        (async (): Promise<void> => {
          this.log.info(`zigbee2MQTT sent group_rename from: ${from} to ${to} status ${status}`);
          if (status === 'ok') {
            await this.unregisterZigbeeEntity(from);
            const bridgedGroup = this.z2mBridgeGroups?.find((group) => group.friendly_name === to);
            if (bridgedGroup) await this.registerZigbeeGroup(bridgedGroup);
          }
        })(),
        this.log,
        `Failed to rename group from ${from} to ${to} on group_rename event`,
      );
    });

    this.z2m.on('group_add_member', (group_friendly_name: string, device_ieee_address: string, status: string) => {
      fireAndForget(
        (async (): Promise<void> => {
          this.log.info(`zigbee2MQTT sent group_add_member group ${group_friendly_name} add device ieee_address ${device_ieee_address} status ${status}`);
          if (status === 'ok') {
            await this.unregisterZigbeeEntity(group_friendly_name);
            const bridgedGroup = this.z2mBridgeGroups?.find((group) => group.friendly_name === group_friendly_name);
            if (bridgedGroup) await this.registerZigbeeGroup(bridgedGroup);
          }
        })(),
        this.log,
        `Failed to add member to group ${group_friendly_name} on group_add_member event`,
      );
    });

    this.z2m.on('group_remove_member', (group_friendly_name: string, device_friendly_name: string, status: string) => {
      fireAndForget(
        (async (): Promise<void> => {
          this.log.info(`zigbee2MQTT sent group_remove_member group ${group_friendly_name} remove device friendly_name ${device_friendly_name} status ${status}`);
          if (status === 'ok') {
            await this.unregisterZigbeeEntity(group_friendly_name);
            const bridgedGroup = this.z2mBridgeGroups?.find((group) => group.friendly_name === group_friendly_name);
            if (bridgedGroup) await this.registerZigbeeGroup(bridgedGroup);
          }
        })(),
        this.log,
        `Failed to remove member from group ${group_friendly_name} on group_remove_member event`,
      );
    });

    this.log.debug('Created zigbee2mqtt dynamic platform');

    this.log.info(`Platform ${this.config.name} initialized successfully`);
  }

  override async onStart(reason?: string): Promise<void> {
    this.log.info(`Starting platform ${this.config.name} with reason: ${reason ?? 'no reason provided'}...`);

    // Check if the platform is already initialized
    await this.ready;

    // Clear select device and entity since we have a bridge here and they will be recreated from the bridge
    await this.clearSelect();
    this.setSelectEntity('scenes', 'Scenes', 'component');

    await waiter(
      'zigbee2mqtt',
      () => this.z2mBridgeDevices !== undefined && this.z2mBridgeGroups !== undefined && (this.z2mBridgeOnline !== undefined || this.z2mBridgeInfo !== undefined),
      false,
      this.connectTimeoutMs,
      1000,
      true,
    );

    if (this.z2mBridgeOnline === undefined)
      this.log.error('The plugin did not receive zigbee2mqtt bridge state. Check if zigbee2mqtt is running and connected to the MQTT broker.');

    if (this.z2mBridgeInfo === undefined) this.log.error('The plugin did not receive zigbee2mqtt bridge info. Check if zigbee2mqtt is running and connected to the MQTT broker.');

    if (this.z2mBridgeDevices === undefined && this.z2mBridgeGroups === undefined)
      this.log.error('The plugin did not receive zigbee2mqtt bridge devices/groups. Check if zigbee2mqtt is running and connected to the MQTT broker.');

    if (this.z2mBridgeOnline === undefined || this.z2mBridgeInfo === undefined || (this.z2mBridgeDevices === undefined && this.z2mBridgeGroups === undefined)) {
      throw new Error('The plugin did not receive zigbee2mqtt bridge state or info or devices/groups. Check if zigbee2mqtt is running and connected to the MQTT broker.');
    }

    if (!this.z2mDevicesRegistered && this.z2mBridgeDevices) {
      const { filterByFeature } = this.config;
      this.log.info(`Registering ${this.z2mBridgeDevices.length} devices`);
      if (filterByFeature.length > 0) this.log.notice(`Filtering by feature: ${CYAN}${filterByFeature.join(', ')}${nf}`);
      for (const device of this.z2mBridgeDevices) {
        await this.registerZigbeeDevice(device);
      }
      for (const feature of this.getUnmatchedFeatures(this.z2mBridgeDevices)) {
        this.log.warn(`Feature "${feature}" set in filterByFeature not found on any device. Check the feature name.`);
      }
      this.z2mDevicesRegistered = true;
    }

    if (!this.z2mGroupsRegistered && this.z2mBridgeGroups) {
      this.log.info(`Registering ${this.z2mBridgeGroups.length} groups`);
      for (const group of this.z2mBridgeGroups) {
        await this.registerZigbeeGroup(group);
      }
      this.z2mGroupsRegistered = true;
    }

    this.log.info(`Platform ${this.config.name} started successfully`);
  }

  override async onConfigure(): Promise<void> {
    await super.onConfigure();
    this.log.info(`Configuring platform ${this.config.name}...`);
    this.log.info(`Configuring ${this.zigbeeEntities.length} zigbee entities.`);
    for (const bridgedEntity of this.zigbeeEntities) {
      await bridgedEntity.configure();
      if (bridgedEntity.isRouter && bridgedEntity.bridgedDevice) {
        this.log.info(`Configuring router ${bridgedEntity.bridgedDevice.deviceName}.`);
        if (this.z2mBridgeInfo?.permit_join) {
          await bridgedEntity.bridgedDevice.setAttribute(DoorLock, 'lockState', DoorLock.LockState.Unlocked, this.log);
          // v8 ignore else
          if (bridgedEntity.bridgedDevice.maybeNumber)
            await bridgedEntity.bridgedDevice.triggerEvent(
              DoorLock,
              'lockOperation',
              { lockOperationType: DoorLock.LockOperationType.Unlock, operationSource: DoorLock.OperationSource.Manual, userIndex: null, fabricIndex: null, sourceNode: null },
              this.log,
            );
        } else {
          await bridgedEntity.bridgedDevice.setAttribute(DoorLock, 'lockState', DoorLock.LockState.Locked, this.log);
          // v8 ignore else
          if (bridgedEntity.bridgedDevice.maybeNumber)
            await bridgedEntity.bridgedDevice.triggerEvent(
              DoorLock,
              'lockOperation',
              { lockOperationType: DoorLock.LockOperationType.Lock, operationSource: DoorLock.OperationSource.Manual, userIndex: null, fabricIndex: null, sourceNode: null },
              this.log,
            );
        }
      }
      // Request update for devices and groups for properties that are gettable
      if (bridgedEntity.isDevice && bridgedEntity.device) this.requestDeviceUpdate(bridgedEntity.device);
      if (bridgedEntity.isGroup && bridgedEntity.group) this.requestGroupUpdate(bridgedEntity.group);
    }

    this.availabilityTimeout = setTimeout(() => {
      // Send availability if z2m has availability enabled
      this.log.info(`Setting availability for ${this.z2mEntityAvailability.size} entities`);
      for (const [entity, available] of this.z2mEntityAvailability) {
        if (available) this.z2m.emit('ONLINE-' + entity);
        else this.z2m.emit('OFFLINE-' + entity);
      }
      // Send retained state if z2m has retain enabled
      this.log.info(`Setting retained values for ${this.z2mEntityPayload.size} entities`);
      for (const [entity, payload] of this.z2mEntityPayload) {
        this.z2m.emit('MESSAGE-' + entity, payload);
      }
    }, this.availabilityTimeoutMs).unref();

    const { filterByFeature } = this.config;
    if (filterByFeature.length > 0) this.wssSendSnackbarMessage(`Zigbee2MQTT: filtering by feature "${filterByFeature.join(', ')}"`, 60, 'success');
    for (const feature of this.getUnmatchedFeatures(this.z2mBridgeDevices ?? [])) {
      this.wssSendSnackbarMessage(`Zigbee2MQTT: feature "${feature}" set in filterByFeature not found on any device. Check the feature name.`, 0, 'warning');
    }

    this.log.info(`Platform ${this.config.name} configured successfully`);
  }

  // oxlint-disable-next-line typescript/require-await
  override async onChangeLoggerLevel(logLevel: LogLevel): Promise<void> {
    this.log.info(`Changing logger level of platform ${this.config.name} to ${logLevel}...`);
    this.log.logLevel = logLevel;
    this.z2m.setLogLevel(logLevel);
    for (const bridgedDevice of this.bridgedDevices) {
      bridgedDevice.log.logLevel = logLevel;
    }
    for (const entity of this.zigbeeEntities) {
      entity.log.logLevel = logLevel;
    }
    this.log.info(`Platform ${this.config.name} logger level changed successfully to ${logLevel}`);
  }

  override async onShutdown(reason?: string): Promise<void> {
    await super.onShutdown(reason);
    this.log.info(`Shutting down platform ${this.config.name} with reason: ${reason ?? 'no reason provided'}...`);
    this.z2m.removeAllListeners();
    this.z2m.stop();
    this.log.debug('Shutting down zigbee2mqtt platform: ' + reason);
    for (const entity of this.zigbeeEntities) {
      entity.destroy();
    }
    if (this.availabilityTimeout) clearInterval(this.availabilityTimeout);
    this.availabilityTimeout = undefined;
    if (this.config.unregisterOnShutdown) await this.unregisterAllDevices();
    this.bridgedDevices = [];
    this.zigbeeEntities = [];
    this.z2mBridgeDevices = undefined;
    this.z2mBridgeGroups = undefined;
    this.z2mBridgeInfo = undefined;
    this.z2mEntityAvailability.clear();
    this.z2mEntityPayload.clear();
    this.log.info(`Platform ${this.config.name} shut down successfully`);
  }

  public publish(topic: string, subTopic: string, message: string): void {
    this.log.info(`MQTT publish topic: ${CYAN}${this.z2m.mqttTopic + '/' + topic + (subTopic === '' ? '' : '/' + subTopic)}${nf} payload: ${CYAN}${message}${nf}`);
    this.z2m.publish(this.z2m.mqttTopic + '/' + topic + (subTopic === '' ? '' : '/' + subTopic), message);
  }

  private requestDeviceUpdate(device: BridgeDevice): void {
    this.log.debug(`Requesting update for ${device.friendly_name} model_id: ${device.model_id} manufacturer: ${device.manufacturer}`);
    const payload: Payload = {};
    if (device.power_source === 'Battery' || !device.definition?.exposes) return;
    for (const feature of device.definition.exposes) {
      if (feature.features) {
        for (const subFeature of feature.features) {
          // oxlint-disable-next-line no-bitwise
          if (subFeature.access & 0b100) {
            payload[subFeature.property] = '';
          }
        }
      }
      // oxlint-disable-next-line no-bitwise
      if (feature.access & 0b100) {
        payload[feature.property] = '';
      }
    }
    if (payload && Object.keys(payload).length > 0) {
      const topic = this.z2m.mqttTopic + '/' + device.friendly_name + '/get';
      this.z2m.publish(topic, payloadStringify(payload), false);
    }
  }

  private requestGroupUpdate(group: BridgeGroup): void {
    this.log.debug(`Requesting update for ${group.friendly_name}`);
    const payload: Payload = {};
    payload['state'] = '';
    // v8 ignore else
    if (payload && Object.keys(payload).length > 0) {
      const topic = this.z2m.mqttTopic + '/' + group.friendly_name + '/get';
      this.z2m.publish(topic, payloadStringify(payload), false);
    }
  }

  private async registerZigbeeDevice(device: BridgeDevice): Promise<ZigbeeDevice | undefined> {
    if (!this.satisfiesFeatureFilter(this.getDeviceFeatures(device))) {
      this.log.info(`Device ${CYAN}${device.friendly_name}${nf} has no feature in filterByFeature "${CYAN}${this.config.filterByFeature.join(', ')}${nf}". Skipping...`);
      return undefined;
    }
    this.setSelectDevice(device.ieee_address, device.friendly_name, undefined, 'wifi');
    if (!this.validateDevice([device.friendly_name, device.ieee_address], true)) {
      return undefined;
    }
    this.log.debug(`Registering device ${dn}${device.friendly_name}${db} ID: ${zb}${device.ieee_address}${db}`);
    let matterDevice: ZigbeeDevice | undefined;
    try {
      matterDevice = await ZigbeeDevice.create(this, device);
      if (matterDevice.bridgedDevice) {
        matterDevice.bridgedDevice.configUrl = `${this.config.zigbeeFrontend}/#/device/${this.z2mBridgeInfo?.config.frontend?.package === 'zigbee2mqtt-frontend' ? '' : '0/'}${device.ieee_address}/info`;
        await this.registerDevice(matterDevice.bridgedDevice);
        this.bridgedDevices.push(matterDevice.bridgedDevice);
        this.zigbeeEntities.push(matterDevice);
        this.log.debug(`Registered device ${dn}${device.friendly_name}${db} ID: ${zb}${device.ieee_address}${db}`);
      } else this.log.warn(`Device ${dn}${device.friendly_name}${wr} ID: ${device.ieee_address} not registered`);
    } catch (error) {
      this.log.error(`Error registering device ${dn}${device.friendly_name}${er} ID: ${device.ieee_address}: ${getErrorMessage(error)}`);
    }
    return matterDevice;
  }

  public async registerZigbeeGroup(group: BridgeGroup): Promise<ZigbeeGroup | undefined> {
    if (!this.satisfiesFeatureFilter(this.getGroupFeatures(group))) {
      this.log.info(
        `Group ${CYAN}${group.friendly_name}${nf} has no member with a feature in filterByFeature "${CYAN}${this.config.filterByFeature.join(', ')}${nf}". Skipping...`,
      );
      return undefined;
    }
    this.setSelectDevice(`group-${group.id}`, group.friendly_name, undefined, 'wifi');
    if (!this.validateDevice([group.friendly_name, `group-${group.id}`], true)) {
      return undefined;
    }
    this.log.debug(`Registering group ${gn}${group.friendly_name}${db} ID: ${zb}${group.id}${db}`);
    let matterGroup: ZigbeeGroup | undefined;
    try {
      matterGroup = await ZigbeeGroup.create(this, group);
      if (matterGroup.bridgedDevice) {
        matterGroup.bridgedDevice.configUrl = `${this.config.zigbeeFrontend}/#/group/${this.z2mBridgeInfo?.config.frontend?.package === 'zigbee2mqtt-frontend' ? '' : '0/'}${group.id}`;
        await this.registerDevice(matterGroup.bridgedDevice);
        this.bridgedDevices.push(matterGroup.bridgedDevice);
        this.zigbeeEntities.push(matterGroup);
        this.log.debug(`Registered group ${gn}${group.friendly_name}${db} ID: ${zb}${group.id}${db}`);
      } else this.log.warn(`Group ${gn}${group.friendly_name}${wr} ID: ${group.id} not registered`);
    } catch (error) {
      this.log.error(`Error registering group ${gn}${group.friendly_name}${er} ID: ${group.id}: ${getErrorMessage(error)}`);
    }
    return matterGroup;
  }

  private satisfiesFeatureFilter(features: string[]): boolean {
    const { filterByFeature } = this.config;
    if (filterByFeature.length === 0) return true;
    return features.some((feature) => filterByFeature.includes(feature));
  }

  private getGroupFeatures(group: BridgeGroup): string[] {
    const members = this.z2mBridgeDevices?.filter((device) => group.members.some((member) => member.ieee_address === device.ieee_address)) ?? [];
    return members.flatMap((device) => this.getDeviceFeatures(device));
  }

  private getDeviceFeatures(device: BridgeDevice): string[] {
    const features: string[] = [];
    for (const expose of device.definition?.exposes ?? []) {
      for (const { name, property } of [expose, ...(expose.features ?? [])]) {
        if (name) features.push(name);
        if (property) features.push(property);
      }
    }
    return features;
  }

  private getUnmatchedFeatures(devices: BridgeDevice[]): string[] {
    return this.config.filterByFeature.filter((feature) => !devices.some((device) => this.getDeviceFeatures(device).includes(feature)));
  }

  private async unregisterZigbeeEntity(friendly_name: string): Promise<void> {
    const entity = this.zigbeeEntities.find((entity) => entity.entityName === friendly_name);
    if (!entity?.bridgedDevice) {
      this.log.warn(`Entity with friendly name ${friendly_name} not found`);
      return;
    }
    try {
      this.log.info(`Removing device: ${friendly_name}`);
      await this.unregisterDevice(entity.bridgedDevice);
      entity.destroy();
      this.zigbeeEntities = this.zigbeeEntities.filter((entity) => entity.entityName !== friendly_name);
      this.bridgedDevices = this.bridgedDevices.filter((device) => device.deviceName !== friendly_name);
    } catch (error) {
      this.log.error(`Error removing device ${friendly_name}: ${getErrorMessage(error)}`);
    }
  }

  private async updateAvailability(available: boolean): Promise<void> {
    if (this.bridgedDevices.length === 0) return;
    this.log.info(`Setting availability for ${this.bridgedDevices.length} devices to ${available}`);
    for (const bridgedDevice of this.bridgedDevices) {
      await bridgedDevice.setAttribute(BridgedDeviceBasicInformation, 'reachable', available, this.log);
      if (bridgedDevice.maybeNumber) await bridgedDevice.triggerEvent(BridgedDeviceBasicInformation, 'reachableChanged', { reachableNewValue: available }, this.log);
    }
  }
}
