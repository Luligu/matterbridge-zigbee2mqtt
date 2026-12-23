/**
 * @file vitest/mapping.test.ts
 * @description Tests for Zigbee-to-Matter attribute mappings.
 * @author Luca Liguori
 */

import {
  BooleanState,
  CarbonDioxideConcentrationMeasurement,
  CarbonMonoxideConcentrationMeasurement,
  DoorLock,
  ElectricalEnergyMeasurement,
  ElectricalPowerMeasurement,
  FormaldehydeConcentrationMeasurement,
  IlluminanceMeasurement,
  LevelControl,
  OccupancySensing,
  OnOff,
  Pm1ConcentrationMeasurement,
  Pm10ConcentrationMeasurement,
  Pm25ConcentrationMeasurement,
  PowerSource,
  PressureMeasurement,
  RelativeHumidityMeasurement,
  SmokeCoAlarm,
  TemperatureMeasurement,
  Thermostat,
  TotalVolatileOrganicCompoundsConcentrationMeasurement,
} from 'matterbridge/matter/clusters';
import { describe, expect, test } from 'vitest';

import { z2ms } from '../src/mapping.js';

type ConversionSamples = readonly (readonly [input: boolean | number | string, expected: unknown])[];
type ConverterCase = [type: string, property: string, cluster: number, attribute: string, samples: ConversionSamples];

const onOff: ConversionSamples = [
  ['ON', true],
  ['OFF', false],
];
const brightness: ConversionSamples = [
  [0, 1],
  [128, 128],
  [255, 254],
];
const thermostatTemperature: ConversionSamples = [
  [-51, -5000],
  [-12.5, -1250],
  [21.5, 2150],
  [51, 5000],
];
const occupancy: ConversionSamples = [
  [true, { occupied: true }],
  [false, { occupied: false }],
];
const binaryState: ConversionSamples = [
  [true, true],
  [false, false],
];
const invertedBinaryState: ConversionSamples = [
  [true, false],
  [false, true],
];
const temperature: ConversionSamples = [
  [-4.567, -457],
  [21.236, 2124],
];
const percentage: ConversionSamples = [
  [0, 0],
  [44.126, 4413],
];
const roundedMeasurement: ConversionSamples = [
  [12.4, 12],
  [12.6, 13],
];

// oxfmt-ignore
const converterCases: ConverterCase[] = [
  ['switch', 'state', OnOff.id, 'onOff', onOff],
  ['switch', 'brightness', LevelControl.id, 'currentLevel', brightness],
  ['outlet', 'state', OnOff.id, 'onOff', onOff],
  ['outlet', 'brightness', LevelControl.id, 'currentLevel', brightness],
  ['light', 'state', OnOff.id, 'onOff', onOff],
  ['light', 'brightness', LevelControl.id, 'currentLevel', brightness],
  ['lock', 'state', DoorLock.id, 'lockState', [['LOCK', DoorLock.LockState.Locked], ['UNLOCK', DoorLock.LockState.Unlocked]]],
  ['climate', 'local_temperature', Thermostat.id, 'localTemperature', thermostatTemperature],
  ['climate', 'occupied_heating_setpoint', Thermostat.id, 'occupiedHeatingSetpoint', thermostatTemperature],
  ['climate', 'occupied_cooling_setpoint', Thermostat.id, 'occupiedCoolingSetpoint', thermostatTemperature],
  ['climate', 'unoccupied_heating_setpoint', Thermostat.id, 'occupiedHeatingSetpoint', thermostatTemperature],
  ['climate', 'unoccupied_cooling_setpoint', Thermostat.id, 'occupiedCoolingSetpoint', thermostatTemperature],
  ['', 'min_temperature_limit', Thermostat.id, 'minHeatSetpointLimit', thermostatTemperature],
  ['', 'max_temperature_limit', Thermostat.id, 'maxHeatSetpointLimit', thermostatTemperature],
  ['', 'min_heat_setpoint_limit', Thermostat.id, 'minHeatSetpointLimit', thermostatTemperature],
  ['', 'max_heat_setpoint_limit', Thermostat.id, 'maxHeatSetpointLimit', thermostatTemperature],
  ['', 'presence', OccupancySensing.id, 'occupancy', occupancy],
  ['', 'occupancy', OccupancySensing.id, 'occupancy', occupancy],
  ['', 'illuminance', IlluminanceMeasurement.id, 'measuredValue', [[0, 0], [2, 3010], [100, 20_000], [10_000_000, 65_534]]],
  ['', 'contact', BooleanState.id, 'stateValue', binaryState],
  ['', 'water_leak', BooleanState.id, 'stateValue', binaryState],
  ['', 'rain', BooleanState.id, 'stateValue', binaryState],
  ['', 'vibration', BooleanState.id, 'stateValue', invertedBinaryState],
  ['', 'smoke', SmokeCoAlarm.id, 'smokeState', [[true, SmokeCoAlarm.AlarmState.Critical], [false, SmokeCoAlarm.AlarmState.Normal]]],
  ['', 'carbon_monoxide', BooleanState.id, 'stateValue', invertedBinaryState],
  ['', 'temperature', TemperatureMeasurement.id, 'measuredValue', temperature],
  ['', 'humidity', RelativeHumidityMeasurement.id, 'measuredValue', percentage],
  ['', 'soil_moisture', RelativeHumidityMeasurement.id, 'measuredValue', percentage],
  ['', 'pressure', PressureMeasurement.id, 'measuredValue', [[0, 0], [1013.25, 1013.25]]],
  ['', 'voc', TotalVolatileOrganicCompoundsConcentrationMeasurement.id, 'measuredValue', [[42, 42], [70_000, 65_535]]],
  ['', 'co', CarbonMonoxideConcentrationMeasurement.id, 'measuredValue', roundedMeasurement],
  ['', 'co2', CarbonDioxideConcentrationMeasurement.id, 'measuredValue', roundedMeasurement],
  ['', 'formaldehyd', FormaldehydeConcentrationMeasurement.id, 'measuredValue', roundedMeasurement],
  ['', 'pm1', Pm1ConcentrationMeasurement.id, 'measuredValue', roundedMeasurement],
  ['', 'pm25', Pm25ConcentrationMeasurement.id, 'measuredValue', roundedMeasurement],
  ['', 'pm10', Pm10ConcentrationMeasurement.id, 'measuredValue', roundedMeasurement],
  ['', 'cpu_temperature', TemperatureMeasurement.id, 'measuredValue', temperature],
  ['', 'device_temperature', TemperatureMeasurement.id, 'measuredValue', temperature],
  ['', 'battery', PowerSource.id, 'batPercentRemaining', [[0, 0], [83.25, 167], [100, 200]]],
  ['', 'battery_low', PowerSource.id, 'batChargeLevel', [[true, PowerSource.BatChargeLevel.Critical], [false, PowerSource.BatChargeLevel.Ok], [1, PowerSource.BatChargeLevel.Ok]]],
  ['', 'battery_voltage', PowerSource.id, 'batVoltage', [[0, 0], [2950, 2950]]],
  ['', 'energy', ElectricalEnergyMeasurement.id, 'cumulativeEnergyImported', [[0, { energy: 0 }], [1.2345678, { energy: 1_234_568 }]]],
  ['', 'power', ElectricalPowerMeasurement.id, 'activePower', [[-1.2346, -1235], [123.4567, 123_457]]],
  ['', 'voltage', ElectricalPowerMeasurement.id, 'voltage', [[0, 0], [230.1236, 230_124]]],
  ['', 'current', ElectricalPowerMeasurement.id, 'activeCurrent', [[0, 0], [0.23456, 235]]],
];

describe('Zigbee-to-Matter mappings', () => {
  test('should have a test case for every mapping with a converter', () => {
    const tested = converterCases.map(([type, property]) => `${type}:${property}`);
    const available = z2ms.filter((entry) => entry.converter !== undefined).map(({ type, property }) => `${type}:${property}`);

    expect(tested.toSorted()).toEqual(available.toSorted());
  });

  test.each(converterCases)('should convert %j expose property %s to Matter', (type, property, cluster, attribute, samples) => {
    const mapping = z2ms.find((entry) => entry.type === type && entry.property === property);

    expect(mapping).toMatchObject({ cluster, attribute });
    for (const [input, expected] of samples) {
      expect(mapping?.converter?.(input), `input ${input}`).toEqual(expected);
    }
  });
});
