/**
 * @file src/group.ts
 * @description Builds Matter endpoints for Zigbee groups.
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
  colorTemperatureLight,
  type DeviceTypeDefinition,
  dimmableLight,
  extendedColorLight,
  MatterbridgeEndpoint,
  onOffLight,
  onOffLightSwitch,
  onOffPlugInUnit,
  powerSource,
  thermostat,
  windowCovering,
} from 'matterbridge';
import { CYAN, db, dn, gn, LogLevel, rs } from 'matterbridge/logger';
import { Identify, OnOff, Thermostat, WindowCovering } from 'matterbridge/matter/clusters';

import { identifyCommandListener } from './commands.js';
import { binaryDeviceType, createBinaryValve, ZigbeeEntity } from './entity.js';
import type { ZigbeePlatform } from './module.js';
import type { BridgeGroup } from './zigbee2mqttTypes.js';

/**
 * Represents a Zigbee group entity.
 *
 * @class
 * @augments {ZigbeeEntity}
 */
export class ZigbeeGroup extends ZigbeeEntity {
  /**
   * Creates an instance of ZigbeeGroup.
   *
   * @param {ZigbeePlatform} platform - The Zigbee platform instance.
   * @param {BridgeGroup} group - The bridge group instance.
   */
  private constructor(platform: ZigbeePlatform, group: BridgeGroup) {
    super(platform, group);
  }

  /**
   * Creates a new ZigbeeGroup instance.
   *
   * @param {ZigbeePlatform} platform - The Zigbee platform instance.
   * @param {BridgeGroup} group - The bridge group instance.
   * @returns {Promise<ZigbeeGroup>} A promise that resolves to the created ZigbeeGroup instance.
   *
   * @remarks
   * This method initializes a new ZigbeeGroup instance, sets up its properties, and configures the device
   * based on the group members. It also adds command handlers for the group.
   */
  static async create(platform: ZigbeePlatform, group: BridgeGroup): Promise<ZigbeeGroup> {
    const zigbeeGroup = new ZigbeeGroup(platform, group);

    if (zigbeeGroup.platform.config.postfix === '') {
      zigbeeGroup.serial = `group-${group.id}`.slice(0, 32);
    } else {
      zigbeeGroup.serial = `group-${group.id}-${zigbeeGroup.platform.config.postfix}`.slice(0, 32);
    }

    // Set the device entity select
    platform.setSelectDevice(`group-${group.id}`, group.friendly_name, 'wifi');

    const binaryModifier = zigbeeGroup.getBinaryModifier();

    let useState = false;
    let useBrightness = false;
    let useTransition = false;
    let useColor = false;
    let useColorTemperature = false;
    let minColorTemperature = 140;
    let maxColorTemperature = 500;
    let isSwitch = false;
    let isLight = false;
    let isCover = false;
    let isThermostat = false;
    if (group.members.length === 0) {
      // Create a virtual device for the empty group to use in automations
      zigbeeGroup.log.debug(`Group: ${gn}${group.friendly_name}${rs}${db} is a ${CYAN}virtual${db} group`);
      const deviceType = binaryModifier ? binaryDeviceType(binaryModifier) : onOffLightSwitch;
      zigbeeGroup.bridgedDevice = new MatterbridgeEndpoint([deviceType, bridgedNode, powerSource], { id: group.friendly_name }, zigbeeGroup.log.logLevel === LogLevel.DEBUG);
      if (!binaryModifier) zigbeeGroup.bridgedDevice.createDefaultOnOffClusterServer();
      else if (binaryModifier === 'valve') createBinaryValve(zigbeeGroup.bridgedDevice);
      isSwitch = true;
      zigbeeGroup.propertyMap.set('state', { name: 'state', type: 'switch', endpoint: '' });
    } else {
      // Create a switch or light or outlet device for the group
      group.members.forEach((member) => {
        const device = zigbeeGroup.platform.z2mBridgeDevices?.find((device) => device.ieee_address === member.ieee_address);
        if (!device) return;
        zigbeeGroup.log.debug(`Group ${gn}${group.friendly_name}${db}: member device ${dn}${device.friendly_name}${db}`);
        device.definition?.exposes.forEach((expose) => {
          if (expose.features) {
            // Specific features with type
            expose.features?.forEach((feature) => {
              if (expose.type === 'lock' && feature.name === 'state' && feature.property === 'child_lock') {
                expose.type = 'child_lock';
                feature.name = 'child_lock';
              }
              zigbeeGroup.log.debug(
                `- specific type ${CYAN}${expose.type}${db}${feature.endpoint ? ' endpoint ' + CYAN + feature.endpoint + db : ''}${db} feature name ${CYAN}${feature.name}${db} property ${CYAN}${feature.property}${db} min ${CYAN}${feature.value_min}${db} max ${CYAN}${feature.value_max}${db}`,
              );
              if (expose.type === 'switch' || expose.type === 'light') {
                if (expose.type === 'switch') isSwitch = true;
                if (expose.type === 'light') isLight = true;
                useState ||= feature.name === 'state';
                useBrightness ||= feature.name === 'brightness';
                useColor ||= feature.property === 'color';
                useColorTemperature ||= feature.name === 'color_temp';
                if (feature.value_min) minColorTemperature = Math.min(minColorTemperature, feature.value_min);
                if (feature.value_max) maxColorTemperature = Math.max(maxColorTemperature, feature.value_max);
              } else if (expose.type === 'cover') {
                isCover = true;
              } else if (expose.type === 'climate') {
                isThermostat = true;
              }
            });
          } else {
            // Generic features without type
            zigbeeGroup.log.debug(`- generic type ${CYAN}${expose.type}${db} expose name ${CYAN}${expose.name}${db} property ${CYAN}${expose.property}${db}`);
          }
        });
        device.definition?.options.forEach((option) => {
          useTransition ||= option.name === 'transition';
        });
      });
      zigbeeGroup.log.debug(
        `Group ${gn}${group.friendly_name}${rs}${db} switch: ${CYAN}${isSwitch}${db} light: ${CYAN}${isLight}${db} cover: ${CYAN}${isCover}${db} thermostat: ${CYAN}${isThermostat}${db}`,
      );
      zigbeeGroup.log.debug(
        `Group ${gn}${group.friendly_name}${rs}${db} state: ${CYAN}${useState}${db} brightness: ${CYAN}${useBrightness}${db} color: ${CYAN}${useColor}${db} color_temp: ${CYAN}${useColorTemperature}${db} min: ${CYAN}${minColorTemperature}${db} max: ${CYAN}${maxColorTemperature}${db}`,
      );
      let deviceType: DeviceTypeDefinition | undefined;
      if (useState) {
        deviceType = onOffLight;
        if (platform.config.switchList.includes(group.friendly_name)) deviceType = onOffLightSwitch;
        else if (platform.config.lightList.includes(group.friendly_name)) deviceType = onOffLight;
        else if (platform.config.outletList.includes(group.friendly_name)) deviceType = onOffPlugInUnit;
        zigbeeGroup.propertyMap.set('state', { name: 'state', type: isLight ? 'light' : 'switch', endpoint: '' });
      }
      if (useBrightness) {
        deviceType = dimmableLight;
        zigbeeGroup.propertyMap.set('brightness', { name: 'brightness', type: 'light', endpoint: '' });
      }
      if (useTransition) {
        zigbeeGroup.transition = true;
      }
      if (useColorTemperature) {
        deviceType = colorTemperatureLight;
        zigbeeGroup.propertyMap.set('color_temp', { name: 'color_temp', type: 'light', endpoint: '' });
      }
      if (useColor) {
        deviceType = extendedColorLight;
        zigbeeGroup.propertyMap.set('color', { name: 'color', type: 'light', endpoint: '' });
      }
      if (isCover) {
        deviceType = windowCovering;
        zigbeeGroup.propertyMap.set('state', { name: 'state', type: 'cover', endpoint: '' });
        zigbeeGroup.propertyMap.set('position', { name: 'position', type: 'cover', endpoint: '' });
        zigbeeGroup.propertyMap.set('moving', { name: 'moving', type: 'cover', endpoint: '' });
      }
      if (isThermostat) {
        deviceType = thermostat;
        zigbeeGroup.propertyMap.set('local_temperature', { name: 'local_temperature', type: 'climate', endpoint: '' });
        zigbeeGroup.propertyMap.set('current_heating_setpoint', { name: 'current_heating_setpoint', type: 'climate', endpoint: '' });
        zigbeeGroup.propertyMap.set('current_cooling_setpoint', { name: 'current_cooling_setpoint', type: 'climate', endpoint: '' });
        zigbeeGroup.propertyMap.set('running_state', { name: 'running_state', type: 'climate', endpoint: '' });
        zigbeeGroup.propertyMap.set('system_mode', { name: 'system_mode', type: 'climate', endpoint: '' });
      }
      if (binaryModifier) {
        deviceType = binaryDeviceType(binaryModifier);
        zigbeeGroup.propertyMap.clear();
        zigbeeGroup.propertyMap.set('state', { name: 'state', type: 'switch', endpoint: '' });
        isSwitch = true;
        isLight = false;
        isCover = false;
        isThermostat = false;
        useBrightness = false;
        useColor = false;
        useColorTemperature = false;
      }
      if (!deviceType) return zigbeeGroup;
      zigbeeGroup.bridgedDevice = new MatterbridgeEndpoint([deviceType, bridgedNode, powerSource], { id: group.friendly_name }, zigbeeGroup.log.logLevel === LogLevel.DEBUG);
      if (deviceType.code === onOffLightSwitch.code) zigbeeGroup.bridgedDevice.createDefaultOnOffClusterServer();
      else if (binaryModifier === 'valve') createBinaryValve(zigbeeGroup.bridgedDevice);
    }

    if (!platform.config.featureBlackList?.includes('scenes') && !platform.config.deviceFeatureBlackList[group.friendly_name]?.includes('scenes')) {
      for (const scene of group.scenes) {
        zigbeeGroup.log.debug(`***Group ${gn}${group.friendly_name}${rs}${db} scene ${CYAN}${scene.name}${db} id ${CYAN}${scene.id}${db}`);
        platform.setSelectDeviceEntity(`group-${group.id}`, 'scenes', 'Scenes', 'component');
        // oxlint-disable-next-line typescript/require-await
        await platform.registerVirtualDevice(`${platform.config.scenesPrefix ? group.friendly_name + ' ' : ''}${scene.name}`, platform.config.scenesType, async () => {
          zigbeeGroup.log.info(`Triggered scene "${scene.name}" id ${scene.id} from group ${group.friendly_name}`);
          zigbeeGroup.publishCommand('scene_recall', group.friendly_name, { scene_recall: scene.id });
        });
      }
    }

    zigbeeGroup.addBridgedDeviceBasicInformation();
    zigbeeGroup.addPowerSource();
    zigbeeGroup.bridgedDevice.addRequiredClusters();
    zigbeeGroup.subscribeBinaryAttributes();

    // Verify the device
    if (!zigbeeGroup.bridgedDevice || !zigbeeGroup.verifyMutableDevice(zigbeeGroup.bridgedDevice)) return zigbeeGroup;

    // Clear the mutable device from memory
    zigbeeGroup.mutableDevice.clear();

    // Log properties
    zigbeeGroup.logPropertyMap();

    // Add subscribe command handlers
    zigbeeGroup.bridgedDevice.subscribeCommand(Identify, 'identify', identifyCommandListener);

    // Add command handlers
    if (isSwitch || isLight) {
      if (isSwitch && !isLight) await zigbeeGroup.bridgedDevice.addFixedLabel('type', 'switch');
      if (isLight) await zigbeeGroup.bridgedDevice.addFixedLabel('type', 'light');
      zigbeeGroup.bridgedDevice.addCommandHandler('identify', ({ request: { identifyTime } }) => {
        zigbeeGroup.log.debug(`Command identify called for ${zigbeeGroup.ien}${group.friendly_name}${rs}${db} identifyTime:${identifyTime}`);
        // logEndpoint(zigbeeGroup.bridgedDevice!);
      });
      if (zigbeeGroup.bridgedDevice.hasClusterServer(OnOff.id) && !binaryModifier) {
        zigbeeGroup.bridgedDevice.addCommandHandler('on', zigbeeGroup.onCommandHandler.bind(zigbeeGroup));
        zigbeeGroup.bridgedDevice.addCommandHandler('off', zigbeeGroup.offCommandHandler.bind(zigbeeGroup));
        zigbeeGroup.bridgedDevice.addCommandHandler('toggle', zigbeeGroup.toggleCommandHandler.bind(zigbeeGroup));
      }
    }
    if (isLight) {
      if (useBrightness) {
        zigbeeGroup.bridgedDevice.addCommandHandler('moveToLevel', zigbeeGroup.moveToLevelCommandHandler.bind(zigbeeGroup));
        zigbeeGroup.bridgedDevice.addCommandHandler('moveToLevelWithOnOff', zigbeeGroup.moveToLevelWithOnOffCommandHandler.bind(zigbeeGroup));
      }
      if (useColorTemperature) {
        zigbeeGroup.bridgedDevice.addCommandHandler('moveToColorTemperature', zigbeeGroup.moveToColorTemperatureCommandHandler.bind(zigbeeGroup));
      }
      if (useColor) {
        zigbeeGroup.bridgedDevice.addCommandHandler('moveToHue', zigbeeGroup.moveToHueCommandHandler.bind(zigbeeGroup));
        zigbeeGroup.bridgedDevice.addCommandHandler('moveToSaturation', zigbeeGroup.moveToSaturationCommandHandler.bind(zigbeeGroup));
        zigbeeGroup.bridgedDevice.addCommandHandler('moveToHueAndSaturation', zigbeeGroup.moveToHueAndSaturationCommandHandler.bind(zigbeeGroup));
        zigbeeGroup.bridgedDevice.addCommandHandler('moveToColor', zigbeeGroup.moveToColorCommandHandler.bind(zigbeeGroup));
      }
    }
    if (isCover) {
      await zigbeeGroup.bridgedDevice.addFixedLabel('type', 'cover');
      zigbeeGroup.bridgedDevice.addCommandHandler('upOrOpen', ({ attributes }) => {
        zigbeeGroup.log.debug(`Command upOrOpen called for ${zigbeeGroup.ien}${group.friendly_name}${rs}${db}`);
        attributes.currentPositionLiftPercent100ths = 0;
        attributes.operationalStatus = {
          global: WindowCovering.MovementStatus.Stopped,
          lift: WindowCovering.MovementStatus.Stopped,
        };
        zigbeeGroup.publishCommand('upOrOpen', group.friendly_name, { state: 'OPEN' });
      });
      zigbeeGroup.bridgedDevice.addCommandHandler('downOrClose', ({ attributes }) => {
        zigbeeGroup.log.debug(`Command downOrClose called for ${zigbeeGroup.ien}${group.friendly_name}${rs}${db}`);
        attributes.currentPositionLiftPercent100ths = 10000;
        attributes.operationalStatus = {
          global: WindowCovering.MovementStatus.Stopped,
          lift: WindowCovering.MovementStatus.Stopped,
        };
        zigbeeGroup.publishCommand('downOrClose', group.friendly_name, { state: 'CLOSE' });
      });
      zigbeeGroup.bridgedDevice.addCommandHandler('stopMotion', ({ attributes }) => {
        zigbeeGroup.log.debug(`Command stopMotion called for ${zigbeeGroup.ien}${group.friendly_name}${rs}${db}`);
        attributes.operationalStatus = {
          global: WindowCovering.MovementStatus.Stopped,
          lift: WindowCovering.MovementStatus.Stopped,
        };
        zigbeeGroup.publishCommand('stopMotion', group.friendly_name, { state: 'STOP' });
      });
      zigbeeGroup.bridgedDevice.addCommandHandler('goToLiftPercentage', ({ request: { liftPercent100thsValue }, attributes }) => {
        zigbeeGroup.log.debug(`Command goToLiftPercentage called for ${zigbeeGroup.ien}${group.friendly_name}${rs}${db} liftPercent100thsValue: ${liftPercent100thsValue}`);
        attributes.currentPositionLiftPercent100ths = liftPercent100thsValue;
        attributes.operationalStatus = {
          global: WindowCovering.MovementStatus.Stopped,
          lift: WindowCovering.MovementStatus.Stopped,
        };
        zigbeeGroup.publishCommand('goToLiftPercentage', group.friendly_name, { position: 100 - liftPercent100thsValue / 100 });
      });
    }
    if (isThermostat) {
      await zigbeeGroup.bridgedDevice.addFixedLabel('type', 'climate');
      void zigbeeGroup.bridgedDevice.subscribeAttribute(
        Thermostat.id,
        'systemMode',
        (newValue, oldValue, context) => {
          zigbeeGroup.bridgedDevice?.log.info(`Thermostat systemMode changed from ${oldValue} to ${newValue}`);
          if (oldValue !== newValue && context.fabric !== undefined) {
            // Thermostat.SystemMode.Heat && newValue === Thermostat.SystemMode.Off
            zigbeeGroup.bridgedDevice?.log.info(`Setting thermostat systemMode to ${newValue}`);
            if (newValue === Thermostat.SystemMode.Off) {
              zigbeeGroup.publishCommand('SystemMode', group.friendly_name, { system_mode: 'off' });
            } else if (newValue === Thermostat.SystemMode.Heat) {
              zigbeeGroup.publishCommand('SystemMode', group.friendly_name, { system_mode: 'heat' });
            } else if (newValue === Thermostat.SystemMode.Cool) {
              zigbeeGroup.publishCommand('SystemMode', group.friendly_name, { system_mode: 'cool' });
            }
            zigbeeGroup.noUpdate = true;
            zigbeeGroup.thermostatTimeout = setTimeout(() => {
              zigbeeGroup.noUpdate = false;
            }, zigbeeGroup.thermostatTimeoutTime).unref();
          }
        },
        zigbeeGroup.log,
      );
      void zigbeeGroup.bridgedDevice.subscribeAttribute(
        Thermostat.id,
        'occupiedHeatingSetpoint',
        (newValue, oldValue, context) => {
          if (oldValue !== newValue && context.fabric !== undefined) {
            zigbeeGroup.bridgedDevice?.log.info(`Thermostat occupiedHeatingSetpoint changed from ${oldValue / 100} to ${newValue / 100}`);
            zigbeeGroup.bridgedDevice?.log.info(`Setting thermostat occupiedHeatingSetpoint to ${newValue / 100}`);
            zigbeeGroup.publishCommand('CurrentHeatingSetpoint', group.friendly_name, { current_heating_setpoint: Math.round(newValue / 100) });
            zigbeeGroup.publishCommand('OccupiedHeatingSetpoint', group.friendly_name, { occupied_heating_setpoint: Math.round(newValue / 100) });
            zigbeeGroup.noUpdate = true;
            zigbeeGroup.thermostatTimeout = setTimeout(() => {
              zigbeeGroup.noUpdate = false;
            }, zigbeeGroup.thermostatTimeoutTime).unref();
          }
        },
        zigbeeGroup.log,
      );
      void zigbeeGroup.bridgedDevice.subscribeAttribute(
        Thermostat.id,
        'occupiedCoolingSetpoint',
        (newValue, oldValue, context) => {
          if (oldValue !== newValue && context.fabric !== undefined) {
            zigbeeGroup.bridgedDevice?.log.info(`Thermostat occupiedCoolingSetpoint changed from ${oldValue / 100} to ${newValue / 100}`);
            zigbeeGroup.bridgedDevice?.log.info(`Setting thermostat occupiedCoolingSetpoint to ${newValue / 100}`);
            zigbeeGroup.publishCommand('CurrentCoolingSetpoint', group.friendly_name, { current_heating_setpoint: Math.round(newValue / 100) });
            zigbeeGroup.publishCommand('OccupiedCoolingSetpoint', group.friendly_name, { occupied_cooling_setpoint: Math.round(newValue / 100) });
            zigbeeGroup.noUpdate = true;
            zigbeeGroup.thermostatTimeout = setTimeout(() => {
              zigbeeGroup.noUpdate = false;
            }, zigbeeGroup.thermostatTimeoutTime).unref();
          }
        },
        zigbeeGroup.log,
      );
    }
    return zigbeeGroup;
  }
}
