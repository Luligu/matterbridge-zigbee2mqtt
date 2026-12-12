/**
 * @file vitest/commandsTestSetup.ts
 * @description Shared fixture for the Matter command listener test suites.
 * @author Luca Liguori
 */

/* oxlint-disable typescript/no-unsafe-type-assertion */

import type { MatterbridgeEndpoint } from 'matterbridge';
import { AnsiLogger, LogLevel, or } from 'matterbridge/logger';
import { type Mock, vi } from 'vitest';

import type { ZigbeeEntity } from '../src/entity.js';
import type { ZigbeePlatform } from '../src/module.js';
import type { PublishCache } from '../src/publishCache.js';

/** The name of the entity that owns the endpoint. */
export const entityName = 'Living room light';

/** The options of a command listener run. */
export interface CommandOptions {
  /** Whether the command targets the child endpoint `left`. */
  child?: boolean;
  /** The attribute values of the endpoint, for every cluster. */
  attributes?: Record<string, number | boolean | null>;
  /** The pending attribute values of the command transaction, read through the agent of the command context. They default to the attributes. */
  pending?: Record<string, number | boolean | null>;
  /** The attributes the endpoint has a server for. */
  attributeServers?: readonly string[];
  /** The Zigbee2MQTT properties of the entity. */
  properties?: readonly string[];
  /** Whether the publish cache forwards the transition. */
  transition?: boolean;
  /** Initial entries in the publish cache payload. */
  initialCachePayload?: Record<string, unknown>;
}

/** The outcome of a command listener run. */
export interface CommandResult {
  /** The publish cache calls in order, each starting with the method name. */
  calls: unknown[][];
  /** The cached payload after the command. */
  cachePayload: Record<string, unknown>;
  /** The debug logger of the entity. */
  debug: Mock<AnsiLogger['debug']>;
  /** The endpoint that received the command. */
  endpoint: MatterbridgeEndpoint;
}

/** The mocked entity and endpoint of a command listener run. */
interface CommandFixture extends CommandResult {
  /** The entity that owns the endpoint. */
  entity: ZigbeeEntity;
  /** The spy on the command subscriptions of the endpoint. */
  subscribeCommand: Mock<(cluster: unknown, command: string, listener: (data: unknown) => void) => void>;
}

/**
 * Create a mocked entity and endpoint that record the publish cache calls
 *
 * @param {CommandOptions} options - The state of the entity and endpoint.
 * @returns {CommandFixture} The mocks to run a listener on and to assert on.
 */
function createFixture(options: CommandOptions): CommandFixture {
  const calls = vi.fn();
  const debug = vi.fn<AnsiLogger['debug']>();
  const subscribeCommand = vi.fn<CommandFixture['subscribeCommand']>();
  const cachePayload: Record<string, unknown> = { ...options.initialCachePayload };
  const platform = {
    name: 'matterbridge-zigbee2mqtt',
    log: new AnsiLogger({ logName: 'Commands', logLevel: LogLevel.INFO }),
    matterbridge: { matterbridgePluginDirectory: 'plugins' },
  } as unknown as ZigbeePlatform;
  const entity = {
    platform,
    entityName,
    isGroup: false,
    device: { friendly_name: entityName },
    eidn: or,
    log: { debug },
    hasProperty: (property: string) => options.properties?.includes(property) ?? false,
    publishCache: {
      cachePayload,
      transition: options.transition ?? false,
      flushAndSend: () => calls('flushAndSend'),
      setAttributes: (...args: Parameters<PublishCache['setAttributes']>) => calls('setAttributes', ...args),
      publish: (...args: Parameters<PublishCache['publish']>) => calls('publish', ...args),
    },
  } as unknown as ZigbeeEntity;
  const endpoint = {
    deviceName: options.child ? `${entityName} left` : entityName,
    id: 'left',
    maybeId: 'left',
    maybeNumber: 3,
    log: { debug: vi.fn<AnsiLogger['debug']>() },
    getAttribute: (_cluster: unknown, attribute: string) => options.attributes?.[attribute],
    agentFor: (): { get: () => { state: Record<string, number | boolean | null> } } => ({ get: () => ({ state: options.pending ?? options.attributes ?? {} }) }),
    hasAttributeServer: (_cluster: unknown, attribute: string) => options.attributeServers?.includes(attribute) ?? false,
    subscribeCommand,
  } as unknown as MatterbridgeEndpoint;
  return { calls: calls.mock.calls, cachePayload, debug, endpoint, entity, subscribeCommand };
}

/**
 * Run a command listener on a mocked entity and endpoint
 *
 * @param {Function} listener - The command listener.
 * @param {string} cluster - The behavior id of the cluster.
 * @param {string} command - The Matter command name.
 * @param {unknown} request - The Matter request.
 * @param {CommandOptions} options - The state of the entity and endpoint.
 * @returns {CommandResult} The publish cache calls and the mocks to assert on.
 */
export function runCommand(listener: (entity: ZigbeeEntity, data: never) => void, cluster: string, command: string, request: unknown, options: CommandOptions = {}): CommandResult {
  const fixture = createFixture(options);
  listener(fixture.entity, { cluster, command, endpoint: fixture.endpoint, request } as never);
  return fixture;
}

/**
 * Subscribe a mocked endpoint and execute every subscribed command with the same request
 *
 * @param {Function} subscribe - The subscribe function.
 * @param {string} cluster - The behavior id of the cluster.
 * @param {unknown} request - The Matter request passed to every listener.
 * @param {CommandOptions} options - The state of the entity and endpoint.
 * @returns {{ subscribed: unknown[][]; published: unknown[] }} The cluster and command of each subscription, and the command name of each publish.
 */
export function runSubscribedCommands(
  subscribe: (entity: ZigbeeEntity, endpoint: MatterbridgeEndpoint) => void,
  cluster: string,
  request: unknown,
  options: CommandOptions = {},
): { subscribed: unknown[][]; published: unknown[] } {
  const fixture = createFixture(options);
  subscribe(fixture.entity, fixture.endpoint);
  for (const [, command, listener] of fixture.subscribeCommand.mock.calls) {
    listener({ cluster, command, endpoint: fixture.endpoint, request });
  }
  return {
    subscribed: fixture.subscribeCommand.mock.calls.map(([subscribedCluster, command]) => [subscribedCluster, command]),
    published: fixture.calls.filter((call) => call[0] === 'publish').map((call) => call[1]),
  };
}
