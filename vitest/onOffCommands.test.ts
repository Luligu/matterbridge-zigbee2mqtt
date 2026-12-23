/**
 * @file vitest/onOffCommands.test.ts
 * @description Tests for the Matter On/Off command listeners.
 * @author Luca Liguori
 */

import { OnOff } from 'matterbridge/matter/clusters';
import { setupTest } from 'matterbridge/test-utils/vitest';
import { describe, expect, test } from 'vitest';

import { offCommand, onCommand, subscribeOnOffCommands } from '../src/onOffCommands.js';
import { runCommand, runSubscribedCommands } from './commandsTestSetup.js';

await setupTest('OnOffCommands', false);

describe('On/Off command listeners', () => {
  test.each([
    ['main', false],
    ['child', true],
  ] as const)('should queue ON with the stored attributes when On is executed on the %s endpoint', (_kind, child) => {
    const { calls, endpoint } = runCommand(onCommand, 'onOff', 'on', {}, { child });

    expect(calls).toEqual([
      ['setAttributes', endpoint, child ? '_left' : undefined],
      ['publish', 'on', { [child ? 'state_left' : 'state']: 'ON' }],
    ]);
  });

  test.each([
    ['main', false],
    ['child', true],
  ] as const)('should queue OFF when Off is executed on the %s endpoint', (_kind, child) => {
    const { calls } = runCommand(offCommand, 'onOff', 'off', undefined, { child });

    expect(calls).toEqual([['publish', 'off', { [child ? 'state_left' : 'state']: 'OFF' }]]);
  });
});

describe('On/Off command subscriptions', () => {
  test('should route On and Off to their listeners when the endpoint is subscribed', () => {
    const { subscribed, published } = runSubscribedCommands(subscribeOnOffCommands, 'onOff', {});

    expect(subscribed).toEqual([
      [OnOff, 'on'],
      [OnOff, 'off'],
    ]);
    expect(published).toEqual(['on', 'off']);
  });
});
