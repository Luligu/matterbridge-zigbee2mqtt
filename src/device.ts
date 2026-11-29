/**
 * @file src/device.ts
 * @description Builds Matter endpoints for Zigbee devices.
 * @author Luca Liguori
 * @created 2023-12-29
 * @version 1.0.0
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

import {
  bridgedNode,
  colorDimmerSwitch,
  colorTemperatureLight,
  type DeviceTypeDefinition,
  dimmableLight,
  dimmablePlugInUnit,
  dimmerSwitch,
  doorLock,
  extendedColorLight,
  genericSwitch,
  MatterbridgeEndpoint,
  onOffLight,
  onOffLightSwitch,
  onOffPlugInUnit,
  powerSource,
  pump,
  rainSensor,
  smokeCoAlarm,
  waterLeakDetector,
  waterValve,
} from 'matterbridge';
import { CYAN, db, debugStringify, dn, hk, ign, LogLevel, nf, rs, zb } from 'matterbridge/logger';
import { type AtLeastOne, CommonNumberTag, SwitchesTag } from 'matterbridge/matter';
import {
  BooleanState,
  ColorControl,
  DoorLock,
  Identify,
  LevelControl,
  OnOff,
  PowerSource,
  SmokeCoAlarm,
  Thermostat,
  ValveConfigurationAndControl,
  WindowCovering,
} from 'matterbridge/matter/clusters';
import { ClusterId, type Semtag } from 'matterbridge/matter/types';
import { isValidNumber } from 'matterbridge/utils';

import { identifyCommandListener } from './commands.js';
import { type BehaviorOptions, binaryDeviceType, createBinaryValve, ZigbeeEntity } from './entity.js';
import { z2ms } from './mapping.js';
import type { ZigbeePlatform } from './module.js';
import type { BridgeDevice } from './zigbee2mqttTypes.js';

/**
 * Represents a Zigbee device entity.
 *
 * @class
 * @augments {ZigbeeEntity}
 */
export class ZigbeeDevice extends ZigbeeEntity {
  /**
   * Represents a Zigbee device entity.
   *
   * @param {ZigbeePlatform} platform - The Zigbee platform instance.
   * @param {BridgeDevice} device - The bridge device instance.
   * @class
   * @augments {ZigbeeEntity}
   */
  private constructor(platform: ZigbeePlatform, device: BridgeDevice) {
    super(platform, device);
  }

  /**
   * Creates a new ZigbeeDevice instance.
   *
   * @param {ZigbeePlatform} platform - The Zigbee platform instance.
   * @param {BridgeDevice} device - The bridge device instance.
   * @returns {Promise<ZigbeeDevice>} A promise that resolves to the created ZigbeeDevice instance.
   *
   * @remarks
   * This method initializes a new ZigbeeDevice instance, sets up its properties, and configures the device
   * based on the device definition and options. It also adds command handlers for the device.
   */
  // oxlint-disable-next-line complexity max-lines-per-function
  static async create(platform: ZigbeePlatform, device: BridgeDevice): Promise<ZigbeeDevice> {
    const zigbeeDevice = new ZigbeeDevice(platform, device);

    zigbeeDevice.serial = device.ieee_address;
    if (zigbeeDevice.platform.config.postfix !== '') {
      zigbeeDevice.serial = `${zigbeeDevice.serial}-${zigbeeDevice.platform.config.postfix}`.slice(0, 32);
    }

    // Set Coordinator and dedicated routers
    if (
      device.friendly_name === 'Coordinator' ||
      (device.model_id === 'ti.router' && device.manufacturer === 'TexasInstruments') ||
      (device.model_id.startsWith('SLZB-') && device.manufacturer === 'SMLIGHT')
    ) {
      zigbeeDevice.isRouter = true;

      // zigbeeDevice.log.debug(`***Device ${zigbeeDevice.en}${device.friendly_name}${db} adds select device ${device.ieee_address} (${device.friendly_name})`);
      platform.setSelectDevice(device.ieee_address, device.friendly_name, 'wifi');

      zigbeeDevice.bridgedDevice = new MatterbridgeEndpoint([doorLock, bridgedNode, powerSource], { id: device.friendly_name }, zigbeeDevice.log.logLevel === LogLevel.DEBUG);
      zigbeeDevice.addBridgedDeviceBasicInformation();
      zigbeeDevice.addPowerSource();
      zigbeeDevice.bridgedDevice.addRequiredClusters();
      await zigbeeDevice.bridgedDevice.addFixedLabel('type', 'lock');
      zigbeeDevice.verifyMutableDevice(zigbeeDevice.bridgedDevice);

      zigbeeDevice.bridgedDevice.subscribeCommand(Identify, 'identify', identifyCommandListener);

      zigbeeDevice.bridgedDevice.addCommandHandler('identify', (data) => {
        zigbeeDevice.log.debug(`Command identify called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} request identifyTime:${data.request.identifyTime} `);
        // logEndpoint(zigbeeDevice.bridgedDevice);
      });
      zigbeeDevice.bridgedDevice.addCommandHandler('lockDoor', () => {
        zigbeeDevice.log.debug(`Command permit_join false called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db}`);
        // await zigbeeDevice.bridgedDevice?.setAttribute(DoorLock.id, 'lockState', DoorLock.LockState.Locked, zigbeeDevice.log);
        zigbeeDevice.publishCommand('permit_join false', 'bridge/request/permit_join', { value: false });
      });
      zigbeeDevice.bridgedDevice.addCommandHandler('unlockDoor', () => {
        zigbeeDevice.log.debug(`Command permit_join true called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db}`);
        // await zigbeeDevice.bridgedDevice?.setAttribute(DoorLock.id, 'lockState', DoorLock.LockState.Unlocked, zigbeeDevice.log);
        zigbeeDevice.publishCommand('permit_join true', 'bridge/request/permit_join', { value: true });
      });

      return zigbeeDevice;
    }

    if (!platform.config.featureBlackList?.includes('scenes') && !platform.config.deviceFeatureBlackList[device.friendly_name]?.includes('scenes')) {
      for (const [key, endpoint] of Object.entries(device.endpoints)) {
        for (const scene of Object.values(endpoint.scenes)) {
          zigbeeDevice.log.debug(`***Device ${dn}${device.friendly_name}${rs}${db} endpoint ${CYAN}${key}${db} scene ${CYAN}${scene.name}${db} id ${CYAN}${scene.id}${db}`);
          platform.setSelectDeviceEntity(device.ieee_address, 'scenes', 'Scenes', 'component');
          // oxlint-disable-next-line typescript/require-await
          await platform.registerVirtualDevice(`${platform.config.scenesPrefix ? device.friendly_name + ' ' : ''}${scene.name}`, platform.config.scenesType, async () => {
            zigbeeDevice.log.info(`Triggered scene "${scene.name}" id ${scene.id} from device ${device.friendly_name}`);
            zigbeeDevice.publishCommand('scene_recall', device.friendly_name, { scene_recall: scene.id });
          });
        }
      }
    }

    // Get types and properties
    const types: string[] = [];
    const endpoints: string[] = [];
    const names: string[] = [];
    const properties: string[] = [];
    const categories: string[] = [];
    const descriptions: string[] = [];
    const labels: string[] = [];
    const units: string[] = [];
    const value_mins: number[] = [];
    const value_maxs: number[] = [];
    const values: string[] = [];
    device.definition?.exposes.forEach((expose) => {
      if (expose.features) {
        // Specific features with type
        expose.features?.forEach((feature) => {
          if (expose.type === 'lock' && feature.name === 'state' && feature.property === 'child_lock') feature.name = 'child_lock';
          types.push(expose.type);
          // oxlint-disable-next-line typescript/prefer-nullish-coalescing
          endpoints.push(expose.endpoint || '');
          names.push(feature.name);
          properties.push(feature.property);
          categories.push(feature.category ?? '');
          descriptions.push(feature.description ?? '');
          labels.push(feature.label ?? '');
          units.push(feature.unit ?? '');
          value_mins.push(feature.value_min ?? Number.NaN);
          value_maxs.push(feature.value_max ?? Number.NaN);
          values.push(feature.values ? feature.values.join('|') : '');
        });
      } else {
        // Generic features without type

        // Change voltage to battery_voltage for battery powered devices
        if (device.power_source === 'Battery' && expose.name === 'voltage') expose.name = 'battery_voltage';
        if (device.power_source === 'Battery' && expose.property === 'voltage') expose.property = 'battery_voltage';

        types.push('');
        // oxlint-disable-next-line typescript/prefer-nullish-coalescing
        endpoints.push(expose.endpoint || '');
        // oxlint-disable-next-line typescript/prefer-nullish-coalescing
        names.push(expose.name || '');
        properties.push(expose.property);
        categories.push(expose.category ?? '');
        descriptions.push(expose.description ?? '');
        labels.push(expose.label ?? '');
        units.push(expose.unit ?? '');
        value_mins.push(expose.value_min ?? Number.NaN);
        value_maxs.push(expose.value_max ?? Number.NaN);
        values.push(expose.values ? expose.values.join('|') : '');
        if (expose.name === 'action' && expose.values) {
          zigbeeDevice.actions.push(...expose.values);
        }
      }
    });
    device.definition?.options.forEach((option) => {
      types.push('');
      // oxlint-disable-next-line typescript/prefer-nullish-coalescing
      endpoints.push(option.endpoint || '');
      // oxlint-disable-next-line typescript/prefer-nullish-coalescing
      names.push(option.name || '');
      properties.push(option.property);
      categories.push(option.category ?? '');
      descriptions.push(option.description ?? '');
      labels.push(option.label ?? '');
      units.push(option.unit ?? '');
      value_mins.push(option.value_min ?? Number.NaN);
      value_maxs.push(option.value_max ?? Number.NaN);
      values.push(option.values ? option.values.join('|') : '');
    });
    const binaryModifier = zigbeeDevice.getBinaryModifier();
    if (platform.config.switchList.includes(device.friendly_name)) {
      types.forEach((type, index) => {
        types[index] = type === 'light' ? 'switch' : type;
      });
    }
    if (platform.config.lightList.includes(device.friendly_name)) {
      types.forEach((type, index) => {
        types[index] = type === 'switch' ? 'light' : type;
      });
    }
    if (platform.config.outletList.includes(device.friendly_name)) {
      types.forEach((type, index) => {
        types[index] = type === 'switch' || type === 'light' ? 'outlet' : type;
      });
    }

    // Set the device entity select
    platform.setSelectEntity('last_seen', 'Last seen', 'hub');
    for (const [index, property] of properties.entries()) {
      // zigbeeDevice.log.debug(`***Device ${zigbeeDevice.en}${device.friendly_name}${db} adds select device ${device.ieee_address} (${device.friendly_name})`);
      platform.setSelectDevice(device.ieee_address, device.friendly_name, 'wifi');

      // zigbeeDevice.log.debug(`***Device ${zigbeeDevice.en}${device.friendly_name}${db} adds select entity ${property} (${descriptions[index]})`);
      if (endpoints[index] === '') platform.setSelectEntity(property, descriptions[index], 'hub');
      platform.setSelectDeviceEntity(device.ieee_address, property, descriptions[index], 'hub');
    }

    // Set the global and device based feature blacklist
    if (platform.config.featureBlackList) zigbeeDevice.ignoreFeatures = [...zigbeeDevice.ignoreFeatures, ...platform.config.featureBlackList];
    if (platform.config.deviceFeatureBlackList[device.friendly_name])
      zigbeeDevice.ignoreFeatures = [...zigbeeDevice.ignoreFeatures, ...platform.config.deviceFeatureBlackList[device.friendly_name]];

    /*
    zigbeeDevice.log.debug(`Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} - types[${types.length}]: ${debugStringify(types)}`);
    zigbeeDevice.log.debug(`Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} - endpoints[${endpoints.length}]: ${debugStringify(endpoints)}`);
    zigbeeDevice.log.debug(`Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} - names[${names.length}]: ${debugStringify(names)}`);
    zigbeeDevice.log.debug(`Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} - properties[${properties.length}]: ${debugStringify(properties)}`);
    zigbeeDevice.log.debug(`Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} - categories[${categories.length}]: ${debugStringify(categories)}`);
    zigbeeDevice.log.debug(`Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} - descriptions[${descriptions.length}]: ${debugStringify(descriptions)}`);
    zigbeeDevice.log.debug(`Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} - labels[${labels.length}]: ${debugStringify(labels)}`);
    zigbeeDevice.log.debug(`Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} - units[${units.length}]: ${debugStringify(units)}`);
    */

    for (const [index, name] of names.entries()) {
      if (platform.config.featureBlackList.includes(name) || platform.config.featureBlackList.includes(properties[index])) {
        zigbeeDevice.log.debug(`Device ${zigbeeDevice.en}${device.friendly_name}${db} feature ${name} property ${properties[index]} is globally blacklisted`);
        continue;
      }
      if (
        platform.config.deviceFeatureBlackList[device.friendly_name]?.includes(name) ||
        platform.config.deviceFeatureBlackList[device.friendly_name]?.includes(properties[index])
      ) {
        zigbeeDevice.log.debug(`Device ${zigbeeDevice.en}${device.friendly_name}${db} feature ${name} property ${properties[index]} is blacklisted`);
        continue;
      }
      if (name === 'transition') {
        zigbeeDevice.log.debug(`*Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} transition is supported`);
        zigbeeDevice.transition = true;
      }
      const type = types[index];
      const endpoint = endpoints[index];
      const property = properties[index];
      const unit = units[index];
      const category = categories[index];
      const description = descriptions[index];
      const label = labels[index];
      const value_min = value_mins[index];
      const value_max = value_maxs[index];
      const value = values[index];
      // Keep the original Zigbee type; the modifier changes only its Matter exposure.
      if (binaryModifier && type === 'switch' && name !== 'state') continue;
      let z2m = z2ms.find((z2m) => z2m.type === type && z2m.name === name);
      if (z2m && binaryModifier && type === 'switch') {
        z2m = {
          ...z2m,
          deviceType: binaryDeviceType(binaryModifier),
          cluster: binaryModifier === 'valve' ? ValveConfigurationAndControl.id : OnOff.id,
          attribute: binaryModifier === 'valve' ? 'currentState' : 'onOff',
        };
      }
      if (z2m) {
        zigbeeDevice.log.debug(
          `Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} endpoint: ${zb}${endpoint}${db} type: ${zb}${type}${db} property: ${zb}${name}${db} => deviceType: ${z2m.deviceType?.name} cluster: ${z2m.cluster} attribute: ${z2m.attribute}`,
        );
        zigbeeDevice.propertyMap.set(property, { name, type, endpoint, category, description, label, unit, value_min, value_max, values: value });
        if (endpoint === '') {
          /* oxfmt-ignore */
          if (zigbeeDevice.mutableDevice.has(endpoint)) {
            zigbeeDevice.mutableDevice.get(endpoint)?.deviceTypes.push(z2m.deviceType);
            zigbeeDevice.mutableDevice.get(endpoint)?.clusterServersIds.push(...z2m.deviceType.requiredServerClusters);
            zigbeeDevice.mutableDevice.get(endpoint)?.clusterServersIds.push(ClusterId(z2m.cluster));
          } else { zigbeeDevice.mutableDevice.set(endpoint, { tagList: [], deviceTypes: [z2m.deviceType], clusterServersIds: [...z2m.deviceType.requiredServerClusters, ClusterId(z2m.cluster)], clusterServersOptions: [], clusterClientsIds: [], clusterClientsOptions: [] });
          }
        } else {
          const tagList: Semtag[] = [];
          if (endpoint === 'l1') tagList.push({ mfgCode: null, namespaceId: CommonNumberTag.One.namespaceId, tag: CommonNumberTag.One.tag, label: 'endpoint ' + endpoint });
          if (endpoint === 'l2') tagList.push({ mfgCode: null, namespaceId: CommonNumberTag.Two.namespaceId, tag: CommonNumberTag.Two.tag, label: 'endpoint ' + endpoint });
          if (endpoint === 'l3') tagList.push({ mfgCode: null, namespaceId: CommonNumberTag.Three.namespaceId, tag: CommonNumberTag.Three.tag, label: 'endpoint ' + endpoint });
          if (endpoint === 'l4') tagList.push({ mfgCode: null, namespaceId: CommonNumberTag.Four.namespaceId, tag: CommonNumberTag.Four.tag, label: 'endpoint ' + endpoint });
          if (endpoint === 'l5') tagList.push({ mfgCode: null, namespaceId: CommonNumberTag.Five.namespaceId, tag: CommonNumberTag.Five.tag, label: 'endpoint ' + endpoint });
          if (endpoint === 'l6') tagList.push({ mfgCode: null, namespaceId: CommonNumberTag.Six.namespaceId, tag: CommonNumberTag.Six.tag, label: 'endpoint ' + endpoint });
          tagList.push({ mfgCode: null, namespaceId: SwitchesTag.Custom.namespaceId, tag: SwitchesTag.Custom.tag, label: 'endpoint ' + endpoint });
          /* oxfmt-ignore */
          if (zigbeeDevice.mutableDevice.has(endpoint)) {
            zigbeeDevice.mutableDevice.get(endpoint)?.deviceTypes.push(z2m.deviceType);
            zigbeeDevice.mutableDevice.get(endpoint)?.clusterServersIds.push(...z2m.deviceType.requiredServerClusters, ClusterId(z2m.cluster));
          } else { zigbeeDevice.mutableDevice.set(endpoint, { tagList, deviceTypes: [z2m.deviceType], clusterServersIds: [...z2m.deviceType.requiredServerClusters, ClusterId(z2m.cluster)], clusterServersOptions: [], clusterClientsIds: [], clusterClientsOptions: [] });
          }
          if (zigbeeDevice.composedType === '') zigbeeDevice.composedType = type;
          zigbeeDevice.hasEndpoints = true;
        }
      } else {
        // zigbeeDevice.log.debug(`Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} endpoint: ${zb}${endpoint}${db} type: ${zb}${type}${db} property: ${zb}${name}${db} => no mapping found`);
      }

      // Map actions to switches
      if (name === 'action' && zigbeeDevice.actions.length) {
        zigbeeDevice.log.info(`Device ${zigbeeDevice.ien}${device.friendly_name}${rs}${nf} has actions mapped to these switches on sub endpoints:`);
        zigbeeDevice.log.info('   controller events      <=> zigbee2mqtt actions');
        zigbeeDevice.bridgedDevice ??= new MatterbridgeEndpoint([bridgedNode], { id: device.friendly_name }, zigbeeDevice.log.logLevel === LogLevel.DEBUG);
        zigbeeDevice.hasEndpoints = true;
        // Mapping actions
        const switchMap = ['Single Press', 'Double Press', 'Long Press  '];
        const triggerMap = ['Single', 'Double', 'Long'];
        let count = 1;
        if (zigbeeDevice.actions.length <= 3) {
          const actionsMap: string[] = [];
          for (let a = 0; a < zigbeeDevice.actions.length; a++) {
            actionsMap.push(zigbeeDevice.actions[a]);
            zigbeeDevice.propertyMap.set('action_' + actionsMap[a], { name, type: '', endpoint: 'switch_' + count, action: triggerMap[a] });
            zigbeeDevice.log.info(`-- Button ${count}: ${hk}${switchMap[a]}${nf} <=> ${zb}${actionsMap[a]}${nf}`);
          }
          const tagList: Semtag[] = [];
          tagList.push({ mfgCode: null, namespaceId: SwitchesTag.Custom.namespaceId, tag: SwitchesTag.Custom.tag, label: 'switch_' + count });
          zigbeeDevice.mutableDevice.set('switch_' + count, {
            tagList,
            deviceTypes: [genericSwitch],
            clusterServersIds: [...genericSwitch.requiredServerClusters],
            clusterServersOptions: [],
            clusterClientsIds: [],
            clusterClientsOptions: [],
          });
        } else {
          for (let i = 0; i < zigbeeDevice.actions.length; i += 3) {
            const actionsMap: string[] = [];
            for (let a = i; a < i + 3 && a < zigbeeDevice.actions.length; a++) {
              actionsMap.push(zigbeeDevice.actions[a]);
              zigbeeDevice.propertyMap.set('action_' + actionsMap[a - i], { name, type: '', endpoint: 'switch_' + count, action: triggerMap[a - i] });
              zigbeeDevice.log.info(`-- Button ${count}: ${hk}${switchMap[a - i]}${nf} <=> ${zb}${actionsMap[a - i]}${nf}`);
            }
            const tagList: Semtag[] = [];
            tagList.push({ mfgCode: null, namespaceId: SwitchesTag.Custom.namespaceId, tag: SwitchesTag.Custom.tag, label: 'switch_' + count });
            zigbeeDevice.mutableDevice.set('switch_' + count, {
              tagList,
              deviceTypes: [genericSwitch],
              clusterServersIds: [...genericSwitch.requiredServerClusters],
              clusterServersOptions: [],
              clusterClientsIds: [],
              clusterClientsOptions: [],
            });
            count++;
          }
        }
        if (zigbeeDevice.composedType === '') zigbeeDevice.composedType = 'button';
      }
    }

    // Add battery properties
    if (device.power_source === 'Battery') {
      zigbeeDevice.propertyMap.set('battery', { name: 'battery', type: '', endpoint: '' });
      zigbeeDevice.propertyMap.set('battery_low', { name: 'battery_low', type: '', endpoint: '' });
      zigbeeDevice.propertyMap.set('battery_voltage', { name: 'battery_voltage', type: '', endpoint: '' });
    }

    // Handle when the device has only child endpoints
    if (!zigbeeDevice.mutableDevice.has(''))
      zigbeeDevice.mutableDevice.set('', {
        tagList: [],
        deviceTypes: [bridgedNode, powerSource],
        clusterServersIds: [],
        clusterServersOptions: [],
        clusterClientsIds: [],
        clusterClientsOptions: [],
      });
    const mainEndpoint = zigbeeDevice.mutableDevice.get('');
    if (!mainEndpoint) return zigbeeDevice;

    // Remove duplicates and superset device Types on all endpoints
    for (const device of zigbeeDevice.mutableDevice.values()) {
      const deviceTypesMap = new Map<number, DeviceTypeDefinition>();
      device.deviceTypes.forEach((deviceType) => {
        deviceTypesMap.set(deviceType.code, deviceType);
      });
      if (deviceTypesMap.has(onOffLightSwitch.code) && deviceTypesMap.has(dimmerSwitch.code)) deviceTypesMap.delete(onOffLightSwitch.code);
      if (deviceTypesMap.has(dimmerSwitch.code) && deviceTypesMap.has(colorDimmerSwitch.code)) deviceTypesMap.delete(dimmerSwitch.code);
      if (deviceTypesMap.has(onOffPlugInUnit.code) && deviceTypesMap.has(dimmablePlugInUnit.code)) deviceTypesMap.delete(onOffPlugInUnit.code);
      if (deviceTypesMap.has(onOffLight.code) && deviceTypesMap.has(dimmableLight.code)) deviceTypesMap.delete(onOffLight.code);
      if (deviceTypesMap.has(dimmableLight.code) && deviceTypesMap.has(colorTemperatureLight.code)) deviceTypesMap.delete(dimmableLight.code);
      if (deviceTypesMap.has(dimmableLight.code) && deviceTypesMap.has(extendedColorLight.code)) deviceTypesMap.delete(dimmableLight.code);
      if (deviceTypesMap.has(colorTemperatureLight.code) && deviceTypesMap.has(extendedColorLight.code)) deviceTypesMap.delete(colorTemperatureLight.code);
      deviceTypesMap.delete(bridgedNode.code);
      deviceTypesMap.delete(powerSource.code);
      device.deviceTypes = Array.from(deviceTypesMap.values()); /* .sort((a, b) => b.code - a.code);*/
    }

    // Create the mutable device for the main endpoint
    zigbeeDevice.bridgedDevice = new MatterbridgeEndpoint(
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      [...(mainEndpoint.deviceTypes as AtLeastOne<DeviceTypeDefinition>), bridgedNode, powerSource],
      { id: device.friendly_name },
      zigbeeDevice.log.logLevel === LogLevel.DEBUG,
    );

    // Add BridgedDeviceBasicInformation cluster directly to the main endpoint
    zigbeeDevice.addBridgedDeviceBasicInformation();

    // Add PowerSource cluster
    zigbeeDevice.addPowerSource();
    // Defensive: PowerSource is added by addPowerSource() and the z2ms battery entries have no name, so they never add it
    /* v8 ignore next 3 */
    if (mainEndpoint.clusterServersIds.includes(PowerSource.id)) {
      mainEndpoint.clusterServersIds.splice(mainEndpoint.clusterServersIds.indexOf(PowerSource.id), 1);
    }

    // Filter out duplicate clusters and clusters objects
    for (const [endpoint, device] of zigbeeDevice.mutableDevice) {
      // Filter out duplicate server clusters and server clusters objects. Remove the cluster server id when a cluster server object is present.
      const deviceClusterServersIdMap = new Map<ClusterId, ClusterId>();
      device.clusterServersIds.forEach((clusterServer) => {
        deviceClusterServersIdMap.set(clusterServer, clusterServer);
      });
      const deviceClusterServersObjMap = new Map<ClusterId, BehaviorOptions>();
      // Unimplemented: clusterServersOptions is never populated
      /* v8 ignore start */
      device.clusterServersOptions.forEach((clusterServer) => {
        deviceClusterServersIdMap.delete(clusterServer.clusterId);
        deviceClusterServersObjMap.set(clusterServer.clusterId, clusterServer);
      });
      /* v8 ignore stop */
      device.clusterServersIds = Array.from(deviceClusterServersIdMap.values());
      device.clusterServersOptions = Array.from(deviceClusterServersObjMap.values());

      // Filter out duplicate client clusters and client clusters objects. Remove the cluster client id when a cluster client object is present.
      const deviceClusterClientsIdMap = new Map<ClusterId, ClusterId>();
      // Unimplemented: clusterClientsIds is never populated
      /* v8 ignore start */
      device.clusterClientsIds.forEach((clusterClient) => {
        deviceClusterClientsIdMap.set(clusterClient, clusterClient);
      });
      /* v8 ignore stop */
      const deviceClusterClientsObjMap = new Map<ClusterId, BehaviorOptions>();
      // Unimplemented: clusterClientsOptions is never populated
      /* v8 ignore start */
      device.clusterClientsOptions.forEach((clusterClient) => {
        deviceClusterClientsIdMap.delete(clusterClient.clusterId);
        deviceClusterClientsObjMap.set(clusterClient.clusterId, clusterClient);
      });
      /* v8 ignore stop */
      device.clusterClientsIds = Array.from(deviceClusterClientsIdMap.values());
      device.clusterClientsOptions = Array.from(deviceClusterClientsObjMap.values());

      zigbeeDevice.log.debug(
        `Device ${zigbeeDevice.ien}${zigbeeDevice.device?.friendly_name}${rs}${db} endpoint: ${ign}${endpoint === '' ? 'main' : endpoint}${rs}${db} => ` +
          `${nf}tagList: ${debugStringify(device.tagList)} deviceTypes: ${debugStringify(device.deviceTypes)} clusterServersIds: ${debugStringify(device.clusterServersIds)}`,
      );
    }

    // Configure BooleanStateCluster for water leak detector and rain sensor
    if (
      (mainEndpoint.deviceTypes.find((dt) => dt.code === waterLeakDetector.code) || mainEndpoint.deviceTypes.find((dt) => dt.code === rainSensor.code)) &&
      mainEndpoint.clusterServersIds.includes(BooleanState.id)
    ) {
      zigbeeDevice.log.debug(`Configuring device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} BooleanStateCluster cluster with`);
      zigbeeDevice.bridgedDevice.createDefaultBooleanStateClusterServer(false);
      mainEndpoint.clusterServersIds.splice(mainEndpoint.clusterServersIds.indexOf(BooleanState.id), 1);
    }

    // Configure SmokeCoAlarmCluster for smoke only sensors
    if (mainEndpoint.deviceTypes.find((dt) => dt.code === smokeCoAlarm.code) && mainEndpoint.clusterServersIds.includes(SmokeCoAlarm.id)) {
      zigbeeDevice.log.debug(`Configuring device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} SmokeCoAlarmCluster cluster with`);
      zigbeeDevice.bridgedDevice.createSmokeOnlySmokeCOAlarmClusterServer(SmokeCoAlarm.AlarmState.Normal);
      mainEndpoint.clusterServersIds.splice(mainEndpoint.clusterServersIds.indexOf(SmokeCoAlarm.id), 1);
    }

    // Configure ColorControlCluster
    if (mainEndpoint.clusterServersIds.includes(ColorControl.id)) {
      if (!names.includes('color_hs') && !names.includes('color_xy')) {
        zigbeeDevice.log.debug(
          `Configuring device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} ColorControlCluster cluster with CT: ${names.includes('color_temp')} min: ${zigbeeDevice.propertyMap.get('color_temp')?.value_min} max: ${zigbeeDevice.propertyMap.get('color_temp')?.value_max}`,
        );
        zigbeeDevice.bridgedDevice.createCtColorControlClusterServer();
      } else {
        zigbeeDevice.log.debug(
          `Configuring device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} ColorControlCluster cluster with HS: ${names.includes('color_hs')} XY: ${names.includes('color_xy')} CT: ${names.includes('color_temp')} min: ${zigbeeDevice.propertyMap.get('color_temp')?.value_min} max: ${zigbeeDevice.propertyMap.get('color_temp')?.value_max}`,
        );
        zigbeeDevice.bridgedDevice.createDefaultColorControlClusterServer();
      }
      mainEndpoint.clusterServersIds.splice(mainEndpoint.clusterServersIds.indexOf(ColorControl.id), 1);
    }

    // Configure ThermostatCluster: Auto or Heating only or Cooling only. Set also min and max if available
    if (mainEndpoint.clusterServersIds.includes(Thermostat.id)) {
      const system_mode = zigbeeDevice.propertyMap.get('system_mode');
      const system_mode_values = system_mode?.values;
      const heat = zigbeeDevice.propertyMap.get('occupied_heating_setpoint') ?? zigbeeDevice.propertyMap.get('unoccupied_heating_setpoint');
      const cool = zigbeeDevice.propertyMap.get('occupied_cooling_setpoint') ?? zigbeeDevice.propertyMap.get('unoccupied_cooling_setpoint');
      const minHeating = heat?.value_min !== undefined && !Number.isNaN(heat.value_min) ? heat.value_min : 0;
      const maxHeating = heat?.value_max !== undefined && !Number.isNaN(heat.value_max) ? heat.value_max : 50;
      const minCooling = cool?.value_min !== undefined && !Number.isNaN(cool.value_min) ? cool.value_min : 0;
      const maxCooling = cool?.value_max !== undefined && !Number.isNaN(cool.value_max) ? cool.value_max : 50;
      zigbeeDevice.log.debug(
        `Configuring device ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} Thermostat cluster with heating ${CYAN}${heat ? 'supported' : '(un)occupied not supported'}${db} cooling ${CYAN}${cool ? 'supported' : '(un)occupied not supported'}${db} ` +
          `system_mode ${CYAN}${system_mode_values ?? 'not supported'}${db} ` +
          `minHeating ${CYAN}${minHeating}${db} maxHeating ${CYAN}${maxHeating}${db} minCooling ${CYAN}${minCooling}${db} maxCooling ${CYAN}${maxCooling}${db}`,
      );
      if ((heat && !cool) || (!system_mode_values?.includes('auto') && system_mode_values?.includes('heat'))) {
        zigbeeDevice.propertyMap.delete('running_state'); // Remove running_state if only heating is supported cause it's not supported by the cluster without AutoMode
        zigbeeDevice.bridgedDevice.createDefaultHeatingThermostatClusterServer(undefined, undefined, minHeating, maxHeating);
        mainEndpoint.clusterServersIds.splice(mainEndpoint.clusterServersIds.indexOf(Thermostat.id), 1);
        const sMode = zigbeeDevice.propertyMap.get('system_mode');
        if (sMode) sMode.values = 'off|heat'; // Set system_mode to off|heat if only heating is supported cause it's not supported by the cluster without AutoMode
      } else if ((!heat && cool) || (!system_mode_values?.includes('auto') && system_mode_values?.includes('cool'))) {
        zigbeeDevice.propertyMap.delete('running_state'); // Remove running_state if only cooling is supported cause it's not supported by the cluster without AutoMode
        zigbeeDevice.bridgedDevice.createDefaultCoolingThermostatClusterServer(undefined, undefined, minCooling, maxCooling);
        mainEndpoint.clusterServersIds.splice(mainEndpoint.clusterServersIds.indexOf(Thermostat.id), 1);
        const sMode = zigbeeDevice.propertyMap.get('system_mode');
        if (sMode) sMode.values = 'off|cool'; // Set system_mode to off|cool if only cooling is supported cause it's not supported by the cluster without AutoMode
      } else {
        zigbeeDevice.bridgedDevice.createDefaultThermostatClusterServer(undefined, undefined, undefined, undefined, minHeating, maxHeating, minCooling, maxCooling);
        mainEndpoint.clusterServersIds.splice(mainEndpoint.clusterServersIds.indexOf(Thermostat.id), 1);
      }
    }

    // Create a binary valve with auto-close, then remove its cluster id so addClusterServers() does not replace it with the default Level-enabled valve.
    if (mainEndpoint.deviceTypes.some((type) => type.code === waterValve.code)) {
      createBinaryValve(zigbeeDevice.bridgedDevice);
      mainEndpoint.clusterServersIds = mainEndpoint.clusterServersIds.filter((id) => id !== ValveConfigurationAndControl.id);
    }

    // Add the cluster ids to the main endpoint
    zigbeeDevice.bridgedDevice.addClusterServers(mainEndpoint.clusterServersIds);
    zigbeeDevice.bridgedDevice.addRequiredClusters();

    // Add the Fixed Label cluster to the main endpoint
    if (zigbeeDevice.composedType !== '') await zigbeeDevice.bridgedDevice.addFixedLabel('composed', zigbeeDevice.composedType);

    // Create the child endpoints
    for (const [endpoint, device] of zigbeeDevice.mutableDevice) {
      if (endpoint === '') continue;
      if (device.deviceTypes.some((type) => type.code === waterValve.code)) {
        const child = zigbeeDevice.bridgedDevice.addChildDeviceType(
          endpoint,
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          device.deviceTypes as AtLeastOne<DeviceTypeDefinition>,
          { tagList: device.tagList },
          zigbeeDevice.log.logLevel === LogLevel.DEBUG,
        );
        createBinaryValve(child);
        child.addClusterServers(device.clusterServersIds.filter((id) => id !== ValveConfigurationAndControl.id));
        child.addRequiredClusters();
        continue;
      }
      zigbeeDevice.bridgedDevice?.addChildDeviceTypeWithClusterServer(
        endpoint,
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        device.deviceTypes as AtLeastOne<DeviceTypeDefinition>,
        device.clusterServersIds,
        { tagList: device.tagList },
        zigbeeDevice.log.logLevel === LogLevel.DEBUG,
      );
    }

    // Verify the device
    if (!zigbeeDevice.verifyMutableDevice(zigbeeDevice.bridgedDevice)) return zigbeeDevice;

    // Clear the mutable device from memory
    zigbeeDevice.mutableDevice.clear();

    // Log properties
    zigbeeDevice.logPropertyMap();

    zigbeeDevice.subscribeBinaryAttributes();

    // Add command handlers

    if (zigbeeDevice.bridgedDevice.hasClusterServer(Identify.id)) {
      zigbeeDevice.bridgedDevice.subscribeCommand(Identify, 'identify', identifyCommandListener);
      zigbeeDevice.bridgedDevice.addCommandHandler('identify', ({ request: { identifyTime } }) => {
        zigbeeDevice.log.debug(`Command identify called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} identifyTime:${identifyTime}`);
        // logEndpoint(zigbeeDevice.bridgedDevice!);
      });
    }

    if (zigbeeDevice.bridgedDevice.hasClusterServer(OnOff.id) && !zigbeeDevice.bridgedDevice.deviceTypes.has(pump.code)) {
      zigbeeDevice.bridgedDevice.addCommandHandler('on', zigbeeDevice.onCommandHandler.bind(zigbeeDevice));
      zigbeeDevice.bridgedDevice.addCommandHandler('off', zigbeeDevice.offCommandHandler.bind(zigbeeDevice));
      zigbeeDevice.bridgedDevice.addCommandHandler('toggle', zigbeeDevice.toggleCommandHandler.bind(zigbeeDevice));
    }
    for (const child of zigbeeDevice.bridgedDevice.getChildEndpoints()) {
      if (child.hasClusterServer(OnOff.id) && !child.deviceTypes.has(pump.code)) {
        child.addCommandHandler('on', zigbeeDevice.onCommandHandler.bind(zigbeeDevice));
        child.addCommandHandler('off', zigbeeDevice.offCommandHandler.bind(zigbeeDevice));
        child.addCommandHandler('toggle', zigbeeDevice.toggleCommandHandler.bind(zigbeeDevice));
      }
    }

    if (zigbeeDevice.bridgedDevice.hasClusterServer(LevelControl.id)) {
      zigbeeDevice.bridgedDevice.addCommandHandler('moveToLevel', zigbeeDevice.moveToLevelCommandHandler.bind(zigbeeDevice));
      zigbeeDevice.bridgedDevice.addCommandHandler('moveToLevelWithOnOff', zigbeeDevice.moveToLevelWithOnOffCommandHandler.bind(zigbeeDevice));
    }
    for (const child of zigbeeDevice.bridgedDevice.getChildEndpoints()) {
      if (child.hasClusterServer(LevelControl.id)) {
        child.addCommandHandler('moveToLevel', zigbeeDevice.moveToLevelCommandHandler.bind(zigbeeDevice));
        child.addCommandHandler('moveToLevelWithOnOff', zigbeeDevice.moveToLevelWithOnOffCommandHandler.bind(zigbeeDevice));
      }
    }

    if (zigbeeDevice.bridgedDevice.hasClusterServer(ColorControl.id) && zigbeeDevice.bridgedDevice.hasAttributeServer(ColorControl.id, 'colorTemperatureMireds')) {
      zigbeeDevice.bridgedDevice.addCommandHandler('moveToColorTemperature', zigbeeDevice.moveToColorTemperatureCommandHandler.bind(zigbeeDevice));
    }
    for (const child of zigbeeDevice.bridgedDevice.getChildEndpoints()) {
      if (child.hasClusterServer(ColorControl.id) && child.hasAttributeServer(ColorControl.id, 'colorTemperatureMireds')) {
        child.addCommandHandler('moveToColorTemperature', zigbeeDevice.moveToColorTemperatureCommandHandler.bind(zigbeeDevice));
      }
    }

    if (zigbeeDevice.bridgedDevice.hasClusterServer(ColorControl.id) && zigbeeDevice.bridgedDevice.hasAttributeServer(ColorControl.id, 'currentX')) {
      zigbeeDevice.bridgedDevice.addCommandHandler('moveToColor', zigbeeDevice.moveToColorCommandHandler.bind(zigbeeDevice));
    }
    for (const child of zigbeeDevice.bridgedDevice.getChildEndpoints()) {
      if (child.hasClusterServer(ColorControl.id) && child.hasAttributeServer(ColorControl.id, 'currentX')) {
        child.addCommandHandler('moveToColor', zigbeeDevice.moveToColorCommandHandler.bind(zigbeeDevice));
      }
    }

    if (zigbeeDevice.bridgedDevice.hasClusterServer(ColorControl.id) && zigbeeDevice.bridgedDevice.hasAttributeServer(ColorControl.id, 'currentHue')) {
      zigbeeDevice.bridgedDevice.addCommandHandler('moveToHue', zigbeeDevice.moveToHueCommandHandler.bind(zigbeeDevice));
      zigbeeDevice.bridgedDevice.addCommandHandler('moveToSaturation', zigbeeDevice.moveToSaturationCommandHandler.bind(zigbeeDevice));
      zigbeeDevice.bridgedDevice.addCommandHandler('moveToHueAndSaturation', zigbeeDevice.moveToHueAndSaturationCommandHandler.bind(zigbeeDevice));
    }
    for (const child of zigbeeDevice.bridgedDevice.getChildEndpoints()) {
      if (child.hasClusterServer(ColorControl.id) && child.hasAttributeServer(ColorControl.id, 'currentHue')) {
        child.addCommandHandler('moveToHue', zigbeeDevice.moveToHueCommandHandler.bind(zigbeeDevice));
        child.addCommandHandler('moveToSaturation', zigbeeDevice.moveToSaturationCommandHandler.bind(zigbeeDevice));
        child.addCommandHandler('moveToHueAndSaturation', zigbeeDevice.moveToHueAndSaturationCommandHandler.bind(zigbeeDevice));
      }
    }

    if (zigbeeDevice.bridgedDevice.hasClusterServer(WindowCovering.id)) {
      // WindowCovering
      // Zigbee2MQTT cover: 0 = fully closed, 100 = fully open (with invert_cover = false)
      // Matter WindowCovering: 0 = fully opened, 10000 = fully closed

      zigbeeDevice.bridgedDevice.addCommandHandler('upOrOpen', ({ attributes }) => {
        zigbeeDevice.log.debug(`Command upOrOpen called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db}`);
        attributes.currentPositionLiftPercent100ths = 0;
        attributes.operationalStatus = {
          global: WindowCovering.MovementStatus.Stopped,
          lift: WindowCovering.MovementStatus.Stopped,
        };
        /*
        if (zigbeeDevice.propertyMap.has('position'))
          await zigbeeDevice.bridgedDevice?.setAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths', 0, zigbeeDevice.log);
        else await zigbeeDevice.bridgedDevice?.setWindowCoveringTargetAndCurrentPosition(0);
        */
        zigbeeDevice.publishCommand('upOrOpen', device.friendly_name, { state: 'OPEN' });
      });
      zigbeeDevice.bridgedDevice.addCommandHandler('downOrClose', ({ attributes }) => {
        zigbeeDevice.log.debug(`Command downOrClose called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db}`);
        attributes.currentPositionLiftPercent100ths = 10000;
        attributes.operationalStatus = {
          global: WindowCovering.MovementStatus.Stopped,
          lift: WindowCovering.MovementStatus.Stopped,
        };
        /*
        if (zigbeeDevice.propertyMap.has('position'))
          await zigbeeDevice.bridgedDevice?.setAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths', 10000, zigbeeDevice.log);
        else await zigbeeDevice.bridgedDevice?.setWindowCoveringTargetAndCurrentPosition(10000);
        */
        zigbeeDevice.publishCommand('downOrClose', device.friendly_name, { state: 'CLOSE' });
      });
      zigbeeDevice.bridgedDevice.addCommandHandler('stopMotion', ({ attributes }) => {
        zigbeeDevice.log.debug(`Command stopMotion called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db}`);
        attributes.operationalStatus = {
          global: WindowCovering.MovementStatus.Stopped,
          lift: WindowCovering.MovementStatus.Stopped,
        };
        zigbeeDevice.publishCommand('stopMotion', device.friendly_name, { state: 'STOP' });
      });
      zigbeeDevice.bridgedDevice.addCommandHandler('goToLiftPercentage', ({ request: { liftPercent100thsValue }, attributes }) => {
        zigbeeDevice.log.debug(
          `Command goToLiftPercentage called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} request liftPercent100thsValue: ${liftPercent100thsValue}`,
        );
        attributes.currentPositionLiftPercent100ths = liftPercent100thsValue;
        attributes.operationalStatus = {
          global: WindowCovering.MovementStatus.Stopped,
          lift: WindowCovering.MovementStatus.Stopped,
        };
        /*
        if (zigbeeDevice.propertyMap.has('position'))
          await zigbeeDevice.bridgedDevice?.setAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths', liftPercent100thsValue, zigbeeDevice.log);
        else await zigbeeDevice.bridgedDevice?.setWindowCoveringTargetAndCurrentPosition(liftPercent100thsValue);
        */
        zigbeeDevice.publishCommand('goToLiftPercentage', device.friendly_name, { position: (10000 - liftPercent100thsValue) / 100 });
      });
    }

    if (zigbeeDevice.bridgedDevice.hasClusterServer(DoorLock.id)) {
      zigbeeDevice.bridgedDevice.addCommandHandler('lockDoor', () => {
        zigbeeDevice.log.debug(`Command lockDoor called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db}`);
        zigbeeDevice.publishCommand('lockDoor', device.friendly_name, { state: 'LOCK' });
      });
      zigbeeDevice.bridgedDevice.addCommandHandler('unlockDoor', () => {
        zigbeeDevice.log.debug(`Command unlockDoor called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db}`);
        zigbeeDevice.publishCommand('unlockDoor', device.friendly_name, { state: 'UNLOCK' });
      });
    }

    if (zigbeeDevice.bridgedDevice.hasClusterServer(Thermostat.id)) {
      zigbeeDevice.bridgedDevice.addCommandHandler('setpointRaiseLower', ({ request }) => {
        zigbeeDevice.log.debug(`Command setpointRaiseLower called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} request:`, request);
        if (request.mode === Thermostat.SetpointRaiseLowerMode.Heat || request.mode === Thermostat.SetpointRaiseLowerMode.Both) {
          const t = zigbeeDevice.bridgedDevice?.getAttribute(Thermostat.id, 'occupiedHeatingSetpoint', zigbeeDevice.log);
          const setpoint = Math.round(t / 100 + request.amount / 10);
          if (zigbeeDevice.propertyMap.has('current_heating_setpoint')) {
            zigbeeDevice.publishCommand('CurrentHeatingSetpoint', device.friendly_name, { current_heating_setpoint: setpoint });
          } else if (zigbeeDevice.propertyMap.has('occupied_heating_setpoint')) {
            zigbeeDevice.publishCommand('OccupiedHeatingSetpoint', device.friendly_name, { occupied_heating_setpoint: setpoint });
          }
        }
        if (request.mode === Thermostat.SetpointRaiseLowerMode.Cool || request.mode === Thermostat.SetpointRaiseLowerMode.Both) {
          const t = zigbeeDevice.bridgedDevice?.getAttribute(Thermostat.id, 'occupiedCoolingSetpoint', zigbeeDevice.log);
          const setpoint = Math.round(t / 100 + request.amount / 10);
          if (zigbeeDevice.propertyMap.has('current_heating_setpoint')) {
            zigbeeDevice.publishCommand('CurrentCoolingSetpoint', device.friendly_name, { current_heating_setpoint: setpoint });
          } else if (zigbeeDevice.propertyMap.has('occupied_cooling_setpoint')) {
            zigbeeDevice.publishCommand('OccupiedCoolingSetpoint', device.friendly_name, { occupied_cooling_setpoint: setpoint });
          }
        }
      });
      void zigbeeDevice.bridgedDevice.subscribeAttribute(
        Thermostat.id,
        'systemMode',
        (newValue, oldValue, context) => {
          if (newValue === oldValue || context.fabric === undefined) return;
          if (isValidNumber(newValue, Thermostat.SystemMode.Off, Thermostat.SystemMode.FanOnly) && zigbeeDevice.thermostatSystemModeLookup[newValue] !== '') {
            const system_mode = zigbeeDevice.thermostatSystemModeLookup[newValue];
            zigbeeDevice.log.debug(`Subscribe systemMode called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} with ${newValue} => ${system_mode}`);
            zigbeeDevice.publishCommand('SystemMode', device.friendly_name, { system_mode });
            zigbeeDevice.noUpdate = true;
            zigbeeDevice.thermostatTimeout = setTimeout(() => {
              zigbeeDevice.noUpdate = false;
            }, zigbeeDevice.thermostatTimeoutTime).unref();
          }
        },
        zigbeeDevice.log,
      );
      if (zigbeeDevice.bridgedDevice.hasAttributeServer(Thermostat.id, 'occupiedHeatingSetpoint'))
        void zigbeeDevice.bridgedDevice.subscribeAttribute(
          Thermostat.id,
          'occupiedHeatingSetpoint',
          (newValue, oldValue, context) => {
            if (newValue === oldValue || context.fabric === undefined) return;
            zigbeeDevice.log.debug(`Subscribe occupiedHeatingSetpoint called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} with:`, newValue);
            if (zigbeeDevice.propertyMap.has('current_heating_setpoint'))
              zigbeeDevice.publishCommand('OccupiedHeatingSetpoint', device.friendly_name, { current_heating_setpoint: Math.round(newValue / 100) });
            else if (zigbeeDevice.propertyMap.has('occupied_heating_setpoint'))
              zigbeeDevice.publishCommand('OccupiedHeatingSetpoint', device.friendly_name, { occupied_heating_setpoint: Math.round(newValue / 100) });
            zigbeeDevice.noUpdate = true;
            zigbeeDevice.thermostatTimeout = setTimeout(() => {
              zigbeeDevice.noUpdate = false;
            }, zigbeeDevice.thermostatTimeoutTime).unref();
          },
          zigbeeDevice.log,
        );
      if (zigbeeDevice.bridgedDevice.hasAttributeServer(Thermostat.id, 'occupiedCoolingSetpoint'))
        void zigbeeDevice.bridgedDevice.subscribeAttribute(
          Thermostat.id,
          'occupiedCoolingSetpoint',
          (newValue, oldValue, context) => {
            if (newValue === oldValue || context.fabric === undefined) return;
            zigbeeDevice.log.debug(`Subscribe occupiedCoolingSetpoint called for ${zigbeeDevice.ien}${device.friendly_name}${rs}${db} with:`, newValue);
            if (zigbeeDevice.propertyMap.has('current_heating_setpoint'))
              zigbeeDevice.publishCommand('OccupiedCoolingSetpoint', device.friendly_name, { current_heating_setpoint: Math.round(newValue / 100) });
            else if (zigbeeDevice.propertyMap.has('occupied_cooling_setpoint'))
              zigbeeDevice.publishCommand('OccupiedCoolingSetpoint', device.friendly_name, { occupied_cooling_setpoint: Math.round(newValue / 100) });
            zigbeeDevice.noUpdate = true;
            zigbeeDevice.thermostatTimeout = setTimeout(() => {
              zigbeeDevice.noUpdate = false;
            }, zigbeeDevice.thermostatTimeoutTime).unref();
          },
          zigbeeDevice.log,
        );
    }
    return zigbeeDevice;
  }
}
