/**
 * @file vitest/identifyCommands.test.ts
 * @description Tests for the Matter Identify command listeners.
 * @author Luca Liguori
 */

import { setupTest } from 'matterbridge/test-utils/vitest';
import { describe, expect, test } from 'vitest';

import { identifyCommand } from '../src/identifyCommands.js';
import { runCommand } from './commandsTestSetup.js';

await setupTest('IdentifyCommands', false);

describe('Identify command listeners', () => {
  test('should log the duration and publish nothing when Identify is executed', () => {
    const { calls, debug } = runCommand(identifyCommand, 'identify', 'identify', { identifyTime: 5 });

    expect(calls).toEqual([]);
    expect(debug).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('(5s) executed for device'));
  });
});
