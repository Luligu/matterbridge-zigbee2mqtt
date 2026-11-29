/**
 * @file vitest/commands.test.ts
 * @description Tests for Matter command logging.
 * @author Luca Liguori
 */

import fs from 'node:fs';
import path from 'node:path';

import type { CommandHandlerData } from 'matterbridge';
import { AnsiLogger, LogLevel } from 'matterbridge/logger';
import { setupTest } from 'matterbridge/test-utils/vitest';
import { describe, expect, test, vi } from 'vitest';

import { saveCommands } from '../src/commands.js';
import type { ZigbeePlatform } from '../src/module.js';

await setupTest('Commands', false);

describe('saveCommands', () => {
  test('should append a command only when debug logging is enabled', () => {
    const platform = { name: 'matterbridge-zigbee2mqtt', matterbridge: { matterbridgePluginDirectory: 'plugins' } } as unknown as ZigbeePlatform;
    const data = { endpoint: { deviceName: 'Living room dimmer' }, request: { level: 42 } } as unknown as CommandHandlerData;
    const appendFile = vi.spyOn(fs, 'appendFileSync').mockImplementation(() => {});

    try {
      saveCommands(platform, new AnsiLogger({ logName: 'Commands', logLevel: LogLevel.INFO }), 'moveToLevel', data);
      expect(appendFile).not.toHaveBeenCalled();

      saveCommands(platform, new AnsiLogger({ logName: 'Commands', logLevel: LogLevel.DEBUG }), 'moveToLevel', data);
      expect(appendFile).toHaveBeenCalledExactlyOnceWith(
        path.join('plugins', 'matterbridge-zigbee2mqtt', 'matter-commands.txt'),
        expect.stringMatching(/^.+ - Living room dimmer moveToLevel \{"level":42\}\n$/),
      );
    } finally {
      appendFile.mockRestore();
    }
  });
});
