# <img src="https://matterbridge.io/assets/matterbridge.svg" alt="Matterbridge Logo" width="64px" height="64px">&nbsp;&nbsp;&nbsp;Matterbridge zigbee2mqtt plugin changelog

[![npm version](https://img.shields.io/npm/v/matterbridge-zigbee2mqtt.svg)](https://www.npmjs.com/package/matterbridge-zigbee2mqtt)
[![npm downloads](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/Luligu/b21088ab9c9f2b119b42c33f0fef218d/raw/npm-matterbridge-zigbee2mqtt.json)](https://www.npmjs.com/package/matterbridge-zigbee2mqtt)
[![Docker Version](https://img.shields.io/docker/v/luligu/matterbridge/latest?label=docker%20version)](https://hub.docker.com/r/luligu/matterbridge)
[![Docker Pulls](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/Luligu/b21088ab9c9f2b119b42c33f0fef218d/raw/docker.json)](https://hub.docker.com/r/luligu/matterbridge)
![Node.js CI](https://github.com/Luligu/matterbridge-zigbee2mqtt/actions/workflows/build.yml/badge.svg)
![CodeQL](https://github.com/Luligu/matterbridge-zigbee2mqtt/actions/workflows/codeql.yml/badge.svg)
[![codecov](https://codecov.io/gh/Luligu/matterbridge-zigbee2mqtt/branch/main/graph/badge.svg)](https://codecov.io/gh/Luligu/matterbridge-zigbee2mqtt)
[![tested with Vitest](https://img.shields.io/badge/tested_with-Vitest-6E9F18.svg?logo=vitest&logoColor=white)](https://vitest.dev)
[![styled with Oxc](https://img.shields.io/badge/styled_with-Oxc-9BE4E0.svg?logo=oxc&logoColor=white)](https://oxc.rs/docs/guide/usage/formatter.html)
[![linted with Oxc](https://img.shields.io/badge/linted_with-Oxc-9BE4E0.svg?logo=oxc&logoColor=white)](https://oxc.rs/docs/guide/usage/linter.html)
[![TypeScript Native](https://img.shields.io/badge/TypeScript_Native-3178C6?logo=typescript&logoColor=white)](https://github.com/microsoft/typescript-go)
[![ESM](https://img.shields.io/badge/ESM-Node.js-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![matterbridge.io](https://img.shields.io/badge/matterbridge.io-online-brightgreen)](https://matterbridge.io)

[![powered by](https://img.shields.io/badge/powered%20by-matterbridge-blue)](https://www.npmjs.com/package/matterbridge)
[![powered by](https://img.shields.io/badge/powered%20by-matter--history-blue)](https://www.npmjs.com/package/matter-history)
[![powered by](https://img.shields.io/badge/powered%20by-node--ansi--logger-blue)](https://www.npmjs.com/package/node-ansi-logger)
[![powered by](https://img.shields.io/badge/powered%20by-node--persist--manager-blue)](https://www.npmjs.com/package/node-persist-manager)

---

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

If you like this project and find it useful, please consider giving it a star on [GitHub](https://github.com/Luligu/matterbridge-zigbee2mqtt) and sponsoring it.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="120"></a>

---

## [3.4.1] - Dev branch

### Changed

- [agents]: Update `.agents/README.md` to v.1.0.9.
- [config]: Update `.github/agents/matterbridge-no-delegate.agent.md` to v.1.0.1.
- [config]: Update `.github/agents/matterbridge-orchestrator.agent.md` to v.1.0.2.
- [agents]: Remove `.github/copilot-instructions.md`.
- [vscode]: Update `.vscode/extensions.json` to v.1.0.6.
- [agents]: Remove `CLAUDE.md`.
- [agents]: Remove `GEMINI.md`.
- [config]: Update `SHARED-AGENTS.md` to v.1.0.3.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.4.0] - 2026-12-23

### Breaking changes

- [matterbridge]: Require Matterbridge v.3.11.8 in the plugin version check.

### Added

- [zigbeeEntity]: Forward Matter Move, Step, and Stop commands, including their WithOnOff variants, to Zigbee2MQTT for devices and groups.
- [zigbeeEntity]: Forward Matter Color Control MoveHue, StepHue, MoveSaturation, StepSaturation, MoveColorTemperature, StepColorTemperature, and StopMoveStep commands to Zigbee2MQTT for devices and groups.
- [zigbeeEntity]: Send the final XY color for Matter MoveColor and StepColor, and the final color temperature as RGB for MoveColorTemperature and StepColorTemperature when the light has no `color_temp`.
- [zigbeeEntity]: Record handled Matter Identify, On/Off, Level Control, and Color Control commands in `matter-commands.txt` when plugin debug logging is enabled.
- [docs]: Add CHIP Tool examples for testing Matter On/Off, Level Control, and Color Control commands.
- [platform]: Add filterByFeature to expose only the devices with one of the listed z2m features, and the groups with such a member. Thanks jguluarte (https://github.com/Luligu/matterbridge-zigbee2mqtt/pull/187).

### Changed

- [zigbeeEntity]: Use shared subscriptions for Matter Identify, On/Off (including Toggle), MoveToLevel, and MoveToLevelWithOnOff on devices and groups.
- [zigbeeEntity]: Subscribe devices and groups to Matter Color Control commands based on the endpoint's attributes.
- [zigbeeEntity]: Extract command batching and feedback suppression into `PublishCache`.
- [test]: Cover Matter command forwarding, child endpoint routing, and publish cache behavior.
- [zigbeeEntity]: Split device, group, and mapping implementations into dedicated modules (`src/device.ts`, `src/group.ts`, `src/mapping.ts`).
- [zigbeeEntity]: Split the Matter command listeners by cluster (`src/identifyCommands.ts`, `src/onOffCommands.ts`, `src/levelControlCommands.ts`, `src/colorControlCommands.ts`), each with its own test file, and keep the shared helpers in `src/commands.ts`.
- [scripts]: Update `scripts/badges.mjs` to v.1.0.2.
- [workflows]: Skip `.github/workflows/badges.yml` instead of failing when the `GIST_ID` variable or the `GIST_TOKEN` secret is not set.
- [package]: Remove `automator.workflow`, so the build, codecov and publish workflows clone the matterbridge `main` branch.
- [package]: Upgrade package.
- [agents]: Update `AGENTS.md` to v.1.0.16.
- [package]: Bump `mqtt` to v.5.18.1.
- [package]: Bump `oxfmt` to v.0.84.0.
- [package]: Bump `oxlint` to v.1.99.0.
- [package]: Bump `@types/node` to v.26.6.12.
- [agents]: Update `.agents/README.md` to v.1.0.8.
- [agents]: Update `.agents/rules/chip-tests.instructions.md`, `.claude/rules/chip-tests/chip-tests.instructions.md` and `.github/instructions/chip-tests/chip-tests.instructions.md` to v.1.0.2.
- [config]: Update `SHARED-AGENTS.md` to v.1.0.2.
- [vscode]: Update `.vscode/settings.json` to v.1.0.23.
- [package]: Bump `oxlint-tsgolint` to v.7.1.2000.
- [package]: Bump `typescript` to v.7.1.2.
- [agents]: Update `.agents/rules/testing.instructions.md`, `.claude/rules/testing/testing.instructions.md` and `.github/instructions/testing/testing.instructions.md` to v.1.0.9.
- [agents]: Update `.claude/settings.json` to v.1.0.13.
- [codex]: Update `.codex/config.toml` to v.1.0.10.
- [styleguide]: Update `STYLEGUIDE.md` to v.1.2.0.
- [config]: Update `src/zigbee2mqtt.ts`.

### Fixed

- [zigbeeGroup]: Remove duplicate plugin debug logs for Matter Identify commands.
- [zigbeeEntity]: Clamp Matter MoveToLevel and MoveToLevelWithOnOff requests to the endpoint's level bounds before forwarding them.
- [zigbeeEntity]: Send the XY color converted by Matterbridge for Matter MoveColor and StepColor when the light was in hue and saturation or color temperature mode.
- [zigbeeEntity]: Send for Matter MoveColor the XY end point set by Matterbridge: each axis with a nonzero rate at its limit (0.9961 or 0), the other one unchanged.
- [light]: Ignore brightness and color reports for two seconds after publishing an OFF state so fade-out values do not overwrite stored Matter attributes.
- [colorControl]: Route color temperature and color commands, incoming reports, and publish cache clearing using the child endpoint suffix instead of root keys. Thanks TorinAsakura (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/190).
- [colorControl]: Clear the endpoint's cached color temperature when converting a temperature command to RGB.
- [permitJoin]: Update `bridge/request/permit_join` to `{ time: 254, device }` / `{ time: 0, device }`, handle Zigbee2MQTT 2.x `bridge/response/permit_join` (`data.time`) and `bridge/info` (`permit_join_end`), and lock unlocked router DoorLocks when `permit_join` expires in `bridge/info`.
- [colorControl]: Stop the active color movement for Matter MoveColor with both rates 0, like StopMoveStep, instead of sending a stale XY color.
- [colorControl]: Keep the current color for Matter MoveColorTemperature Stop on a light without `color_temp`.
- [colorControl]: Send the hue, saturation and color temperature converted by Matterbridge for MoveToHue, MoveToSaturation and the RGB fallback of StepColorTemperature.
- [colorControl]: Clamp Matter MoveToColorTemperature requests to the endpoint's color temperature limits before forwarding them.
- [colorControl]: Scale the stored XY color by 65536 and round it to 4 decimals when turning on a light, like the color commands.
- [light]: Do not forward Matter Move and Step commands while the light is off.
- [light]: Forward every Matter level and color stop also when Matter is off, since MoveWithOnOff Down sets it off while the light is still dimming.
- [thermostat]: Publish each setpoint changed by SetpointRaiseLower once, within its limits, and never as an invalid value on heating only or cooling only thermostats.
- [thermostat]: Restart the no update window at each thermostat write from the controller, for devices and groups.
- [thermostat]: Round the setpoints written by the controller to the `value_step` of the device instead of whole degrees, and publish the exact setpoint for groups (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/145).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.3.3] - 2026-11-29

### Changed

- [package]: Bump `node-ansi-logger` to v.3.3.3.
- [package]: Bump `node-persist-manager` to v.2.1.3.
- [package]: Bump `@types/node` to v.26.6.11.
- [package]: Bump `@vitest/coverage-v8` to v.5.1.2.
- [package]: Bump `oxfmt` to v.0.80.0.
- [package]: Bump `oxlint` to v.1.95.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2009.
- [package]: Bump `vitest` to v.5.1.2.
- [agents]: Update `.agents/rules/chip-tests.instructions.md`, `.claude/rules/chip-tests/chip-tests.instructions.md` and `.github/instructions/chip-tests/chip-tests.instructions.md` to v.1.0.1.
- [config]: Remove `.github/agents/matterbridge.agent.md`.
- [config]: Update `.oxlintrc.json` to v.1.2.1.
- [agents]: Update `AGENTS.md` to v.1.0.12.
- [config]: Update `SHARED-AGENTS.md` to v.1.0.0.
- [scripts]: Update `scripts/downloads.mjs` to v.2.3.0: show the total downloads of the last 18 months and the all time total since the package creation after Min and Max.
- [scripts]: Add `scripts/badges.mjs` v.1.0.0 and the `Update badges` workflow: write the all time npm downloads of the package to the `npm-zigbee2mqtt.json` endpoint badge in a gist every day.
- [scripts]: Update `scripts/prepublish-clean.mjs` to v.2.2.1.
- [config]: Update `src/entity.ts`.
- [config]: Add `.github/agents/matterbridge-no-delegate.agent.md` v.1.0.0.
- [config]: Add `.github/agents/matterbridge-orchestrator.agent.md` v.1.0.1.

### Fixed

- [zigbee2mqtt]: Support friendly names containing `/` (e.g. `kitchen/light`): state and availability messages on nested topics now reach the right device or group instead of being dropped as unknown. Thanks Axothic (https://github.com/Luligu/matterbridge-zigbee2mqtt/pull/180).
- [light]: Skip the brightness and color of a payload with state OFF also during the 2s no update window after a command. A light that fades out (e.g. Philips Hue) reports a mid-fade brightness right after an off, which became the level it was turned back on at. Thanks 0ip (https://github.com/Luligu/matterbridge-zigbee2mqtt/pull/181).
- [light]: Send the stored `currentLevel` unchanged as brightness when turning on a light that was off. It was scaled to 255, so each off/on cycle raised the brightness by one step. Thanks 0ip (https://github.com/Luligu/matterbridge-zigbee2mqtt/pull/181).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.3.2] - 2026-11-14

### Breaking changes

- [matterbridge]: Require Matterbridge v.3.11.2 for valve support.

### Added

- [entities]: Add binary valveList and pumpList switch overrides, with attribute subscriptions for local and controller changes, feedback-driven valve state and timed physical OFF publishing.
- [config]: Remove duplicate modifiers at startup, keeping the first entry and reporting an error snackbar.
- [agents]: Add support for Bionic / LM Studio local agents.

### Changed

- [package]: Bump `@vitest/coverage-v8` to v.5.1.0.
- [package]: Bump `oxfmt` to v.0.78.0.
- [package]: Bump `oxlint` to v.1.93.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2007.
- [package]: Bump `vitest` to v.5.1.0.
- [agents]: Update `.agents/README.md` to v.1.0.6.
- [agents]: Update `.agents/rules/chip-tests.instructions.md`, `.claude/rules/chip-tests/chip-tests.instructions.md` and `.github/instructions/chip-tests/chip-tests.instructions.md` to v.1.0.1.
- [agents]: Update `.agents/rules/matterbridge.instructions.md`, `.claude/rules/matterbridge/matterbridge.instructions.md` and `.github/instructions/matterbridge/matterbridge.instructions.md` to v.1.0.4.
- [agents]: Update `.agents/rules/plugin-frontend.instructions.md`, `.claude/rules/plugin-frontend/plugin-frontend.instructions.md` and `.github/instructions/plugin-frontend/plugin-frontend.instructions.md` to v.1.0.3.
- [agents]: Update `.agents/rules/testing.instructions.md`, `.claude/rules/testing/testing.instructions.md` and `.github/instructions/testing/testing.instructions.md` to v.1.0.8.
- [agents]: Update `.agents/skills/verify-agent-context/SKILL.md`, `.claude/skills/verify-agent-context/SKILL.md` and `.github/skills/verify-agent-context/SKILL.md` to v.1.0.6.
- [agents]: Update `.antigravity/settings.json` to v.1.0.6.
- [agents]: Update `.claude/settings.json` to v.1.0.12.
- [codex]: Update `.codex/config.toml` to v.1.0.8.
- [codex]: Update `.codex/rules/default.rules` to v.1.0.8.
- [workflows]: Update `.github/workflows/build.yml` to v.2.0.8.
- [workflows]: Update `.github/workflows/codecov.yml` to v.2.0.8.
- [workflows]: Update `.github/workflows/codeql.yml` to v.2.0.0.
- [workflows]: Update `.github/workflows/publish.yml` to v.2.0.7.
- [config]: Update `.gitignore` to v.1.0.5.
- [config]: Update `.oxfmtrc.json` to v.1.2.0.
- [config]: Update `.oxlintrc.json` to v.1.2.0.
- [vscode]: Update `.vscode/settings.json` to v.1.0.21.
- [agents]: Update `AGENTS.md` to v.1.0.12.
- [config]: Update `SHARED-AGENTS.md` to v.1.0.0.
- [config]: Update `vitest.config.ts` to v.2.0.9.
- [package]: Bump `node-ansi-logger` to v.3.3.2.
- [package]: Bump `node-persist-manager` to v.2.1.2.
- [vscode]: Update `.vscode/extensions.json` to v.1.0.6.
- [styleguide]: Update `STYLEGUIDE.md` to v.1.1.1.
- [config]: Update `vitest/zigbee2mqtt.test.ts`.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.3.1] - 2026-10-31

### Added

- [test]: Add module tests to reach 100% statement, branch, function and line coverage.
- [test]: Add Zigbee2MQTT tests to reach 100% statement, branch, function and line coverage.
- [agents]: Add `SHARED-AGENTS.md` documenting the shared agent instruction setup.
- [toolchain]: Add `TOOLCHAIN.md` v.1.0.1 documenting the repository toolchain.

### Changed

- [platform]: Uniform the constructor, onStart, onConfigure, onShutdown and onChangeLoggerLevel log messages.
- [module]: Refactor `src/module.ts` and bump it to v.3.2.0: use config directly, clarify timeout names and document platform state.
- [agents]: Update the plugin frontend rules to v.1.0.2: document base paths and trailing slashes for Home Assistant Ingress.
- [agents]: Update `.codex/config.toml` to v.1.0.6: clarify the default workspace permissions and opt-in profiles.
- [scripts]: Update `scripts/downloads.mjs` to v.2.2.0: query an explicit date range for the last 30 days and today, marking unpublished counts as pending.
- [scripts]: Update `scripts/git-sync-dev.mjs` to v.2.1.0: guard against overwriting remote dev commits.
- [scripts]: Update `scripts/prepublish-clean.mjs` to v.2.2.0: remove development fields from `package.json`, preserving indentation and line endings.
- [package]: Bump `oxfmt` to v.0.75.0.
- [package]: Bump `oxlint` to v.1.90.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2005.
- [package]: Bump transitive `ip-address` to v.10.7.4 (mqtt → socks) to fix advisory GHSA-rxp7-6hxx-x8q5.
- [agents]: Update `AGENTS.md` to v.1.0.8: document commit sign-off and sensitive data rules.
- [agents]: Update `.github/commit-message-instructions.md` to v.1.0.1: let Git add the sign-off trailer.
- [vscode]: Update `.vscode/settings.json` to v.1.0.17: enable automatic commit sign-off.
- [docs]: Update `CODE_OF_CONDUCT.md` to v.1.0.0 and `CONTRIBUTING.md` to v.1.0.1.
- [package]: Bump `@types/node` to v.26.6.6.

### Fixed

- [devices]: Catch and log errors when unregistering Zigbee entities.
- [devices]: Fix `cpu_temperature` updates never reaching the TemperatureMeasurement cluster.
- [devices]: Fix other features (e.g. `power`) being ignored for 2 seconds after a command: only the published keys are now skipped. Thanks Rodrigo Batista de Moraes (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/140).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.3.0] - 2026-10-23

### Breaking changes

- [matterbridge]: Require matterbridge v.3.11.0 with matter v.1.6.1.
- [node]: Drop Node.js 20 support, matching matterbridge v.3.11.0. Supported versions are Node.js 22.13, 24 and 26.

### Added

- [devcontainer]: Add [`Dev Container`](.devcontainer/README.md) v.2.2.0 with dual Node and Bun runtime support.
- [agents]: Add a [`shared setup`](.agents/README.md) for all agents: OpenAI Codex, Claude Code, GitHub Copilot and Google Gemini / Antigravity.
- [agents]: Add [`commit message instructions`](.github/commit-message-instructions.md) v.1.0.0 for the VS Code Copilot "Generate Commit Message" button (Conventional Commits).
- [agents]: Add the Copilot `Matterbridge` custom agent (`.github/agents/matterbridge.agent.md`) that works without subagents.

### Changed

- [test]: Migrate tests from `matterbridge/vitest-utils` to the unified `matterbridge/test-utils`.
- [styleguide]: Update [`STYLEGUIDE.md`](STYLEGUIDE.md) to v.1.1.0: align it with the lint and format config and add the Commit Messages and Changelog sections.
- [agents]: Update the shared agent setup: `AGENTS.md`, `CLAUDE.md` and `.github/copilot-instructions.md` to v.1.0.7, `GEMINI.md` to v.1.0.1 and `.agents/README.md` to v.1.0.4.
- [agents]: Update the `testing` rules to v.1.0.7, the `matterbridge` rules to v.1.0.3 and the `verify-agent-context` skill to v.1.0.5.
- [agents]: Update `.claude/settings.json` to v.1.0.9, `.antigravity/settings.json` to v.1.0.6 (allow read-only Git commands) and `.codex/rules/default.rules` to v.1.0.7.
- [vscode]: Update `.vscode/settings.json` to v.1.0.16: configure commit message instructions, exclude templates from Vitest discovery and refine terminal command approvals.
- [vscode]: Add Bundle, Minify, Obfuscate, Pack and Docker install tasks to `.vscode/tasks.json`.
- [gitignore]: Update `.gitignore` to v.1.0.5: ignore `tmp/`, `.DS_Store` and Windows `Zone.Identifier` files.
- [lint]: Update `.oxlintrc.json` and `.oxfmtrc.json` to v.1.2.0: align shared ignore patterns.
- [vitest]: Replace `vite.config.ts` with `vitest.config.ts` v.2.0.9 and update test and coverage exclusions.
- [scripts]: Update `scripts/clean.mjs` and `scripts/deep-clean.mjs` to v.2.0.0: log removed paths, add dry-run support and expose importable entry points.
- [scripts]: Update release, download, Git status, Git sync, prepublish, pruning, workflow cleanup and version helpers to v.2.0.0 with CLI previews and importable entry points.
- [scripts]: Update `scripts/deep-clean.mjs` and `scripts/prepublish-clean.mjs` to v.2.1.0: also remove `tmp/` and `bun.lock`.
- [package]: Remove the `softReset:bun` script.
- [package]: Run `checkDependencies` and `updateDependencies` with `npx npm-check-updates@latest`.
- [package]: Upgrade package.
- [package]: Bump `node-ansi-logger` to v.3.3.1.
- [package]: Bump `node-persist-manager` to v.2.1.1.
- [package]: Bump `moment` to v.2.31.0.
- [package]: Bump `mqtt` to v.5.16.1.
- [package]: Bump `oxfmt` to v.0.74.0.
- [package]: Bump `oxlint` to v.1.89.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2004.
- [package]: Bump `vitest` to v.5.0.5.
- [package]: Bump `@vitest/coverage-v8` to v.5.0.5.
- [package]: Bump `@types/node` to v.26.6.5.
- [package]: Bump transitive `ip-address` to v.10.7.2 (mqtt → socks) to fix Dependabot alerts #40, #41, #42.

### Fixed

- [cover]: Drop the `tilt` field from `operationalStatus` on lift-only covers: Matter 1.6.1 allows it only with the Tilt feature.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.2.1] - 2026-08-29

### Breaking changes

- [matterbridge]: Require matterbridge v.3.10.0 with matter v.1.6.0.

### Added

- [chip]: Add chip-test toolchain agents instruction and chip-test runner.
- [frontend]: Add plugin-frontend agents instructions.
- [devcontainer]: Add `Dev Container` v.2.0.0 with dual Node and Bun runtime support.

### Changed

- [package]: Bump `oxfmt` to v.0.65.0.
- [package]: Bump `oxlint` to v.1.80.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2001.
- [package]: Bump `@types/node` to v.26.4.0.
- [package]: Bump `typescript` to v.7.0.2.
- [package]: Bump `vitest` to v.4.1.11.
- [package]: Update agents configs.
- [vscode]: Bump `settings` to v.1.0.10.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.2.0] - 2026-07-17

### Breaking changes

- [matterbridge]: Require matterbridge v.3.9.0.

### Changed

- [toolchain]: Migrate to the native toolchain (tsgo + oxlint + oxfmt + vitest). Replace ESLint/Prettier/Jest with oxlint/oxfmt and Vitest.
- [vitest]: Move the tests from `src` to `vitest` and migrate them from Jest and `matterbridge/jestutils` to Vitest and `matterbridge/vitest-utils`.
- [vitest]: Update the test assertions for matterbridge v.3.9.x: endpoint names now use the device type name (i.e. `OnOffLightSwitch` instead of `MA-onoffswitch`) and `onOffLightSwitch` includes the `Binding` cluster.
- [package]: Update dependencies.
- [package]: Apply uniform style.
- [package]: Upgrade package.
- [package]: Bump `node-ansi-logger` to v.3.3.0.
- [package]: Bump `node-persist-manager` to v.2.1.0.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.1.0] - 2026-06-07

### Breaking changes

- [matterbridge]: Require matterbridge v.3.8.0 with matter v.1.5.1 and matter.js v.0.17.1.

### Added

- [codecov]: Add merge of Jest and Vitest coverage reports. This allows to run both Jest and Vitest tests in the same package and have a unified coverage report in Codecov.
- [promise]: Add eslint promise rules. Refactor all async code.

### Changed

- [package]: Update dependencies.
- [package]: Bump package to `automator` v.3.1.11.

- [package]: Bump `@eslint/json` to v.2.0.0.
- [package]: Bump `@eslint/markdown` to v.8.0.2.
- [package]: Bump `@types/node` to v.25.9.1.
- [package]: Bump `@vitest/coverage-istanbul` to v.4.1.8.
- [package]: Bump `@vitest/eslint-plugin` to v.1.6.19.
- [package]: Bump `eslint` to v.10.4.1.
- [package]: Bump `eslint-plugin-jsdoc` to v.63.0.1.
- [package]: Bump `eslint-plugin-prettier` to v.5.5.6.
- [package]: Bump `npm-check-updates` to v.22.2.2.
- [package]: Bump `ts-jest` to v.29.4.11.
- [package]: Bump `typescript-eslint` to v.8.60.1.
- [package]: Bump `vitest` to v.4.1.8.

- [oxlint]: Bump `oxlint` config to v.1.0.2.
- [oxfmt]: Bump `oxfmt` config to v.1.0.2.
- [jest]: Bump `jest` config to v.2.0.2.
- [vitest]: Bump `vitest` config to v.2.0.5.
- [eslint]: Bump `eslint` config to v.2.0.5.
- [prettier]: Bump `.prettierignore` config to v.1.0.1.
- [package]: Bump `.devcontainer/devcontainer.json` config to v.1.0.1.
- [package]: Bump `.vscode/settings.json` config to v.1.0.1.
- [package]: Bump `.vscode/extensions.json` config to v.1.0.1.
- [workflow]: Bump `.github\workflows\build.yml` config to v.2.0.4.
- [workflow]: Bump `.github\workflows\codecov.yml` config to v.2.0.4.
- [workflow]: Bump `.github\workflows\publish.yml` config to v.2.0.4.

- [claude]: Move CLAUDE.md in the repo root.
- [claude]: Add .claude/settings.json with permissions configuration.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.11] - 2026-05-15

### Changed

- [package]: Preliminary compatibility update to `matterbridge 3.8.0`, matter 1.5.1 and matter.js 0.17.0.
- [package]: Update dependencies.
- [package]: Bump package to `automator` v.3.1.9.
- [package]: Bump `typescript` to v.6.0.3.
- [package]: Bump `eslint` to v.10.3.0.
- [package]: Bump `typescript-eslint` to v.8.59.3.
- [package]: Bump `prettier` to v.3.8.3.
- [package]: Bump `node-ansi-logger` to v.3.2.1.
- [package]: Bump `node-persist-manager` to v.2.0.2.
- [package]: Bump `jest` to v.30.4.2.
- [package]: Add `.vscode\tasks.json`.
- [package]: Add `.vscode\settings.json`.
- [devcontainer]: Add `Claude Code for VS Code extension` to Dev Container.
- [agent]: Add `.github\copilot-instructions.md` for Copilot.
- [agent]: Add `.claude\CLAUDE.md` for Claude.
- [agent]: Add agent custom instructions (`testing`) for Copilot and Claude.
- [agent]: Add agent custom instructions (`matterbridge`) for Copilot and Claude.
- [devcontainer]: Fix pull of new image.
- [devcontainer]: Update VS Code settings.
- [devcontainer]: Leave matterbridge scripts in the cloned repo.
- [package]: Refactor `scripts`.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.10] - 2026-03-23

### Fixed

- [cover]: Fix command handlers for Matterbridge v.3.7.0. Thanks Henrik (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/161).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.9] - 2026-03-21

### Added

- [config]: Add titles to config.
- [package]: Require matterbridge v.3.7.0.
- [mqtt]: In debug mode, a file bridge-publish-payloads.txt is created in the plugin directory with the first 10000 commands.

### Changed

- [package]: Update dependencies.
- [package]: Bump package to `automator` v.3.1.3.
- [devcontainer]: Update `Dev Container` configuration.
- [devcontainer]: Add postStartCommand to the `Dev Container` configuration.
- [package]: Refactor `build.yml` to use matterbridge dev branch for push and main for pull requests.
- [package]: Add `type checking` script for Jest tests.
- [package]: Update actions versions in workflows.
- [package]: Bump `eslint` to v.10.1.0.
- [package]: Add `CODE_OF_CONDUCT.md`.
- [package]: Bump `typescript-eslint` to v.8.57.1.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.8] - 2026-02-28

### Dev Breaking Changes

- [devContainer]: Add the new [dev container setup](https://matterbridge.io/reflector/MatterbridgeDevContainer.html).
- [devContainer]: Add the new [reflector dev container setup](https://matterbridge.io/reflector/Reflector.html).
- [devContainer]: Add the guide to [pair Matterbridge with Dev Container](https://matterbridge.io/README-DEV.html#how-to-pair-matterbridge-in-dev-containers)
- [package]: Add `CONTRIBUTING.md`.
- [package]: Add `STYLEGUIDE.md`.

### Changed

- [package]: Update dependencies.
- [package]: Bump package to `automator` v.3.1.1.
- [package]: Bump `eslint` to v.10.0.2.
- [package]: Bump `typescript-eslint` to v.8.56.1.
- [package]: Replace `eslint-plugin-import` with `eslint-plugin-simple-import-sort`.
- [package]: Add `@eslint/json`.
- [package]: Add `@eslint/markdown`.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.7] - 2026-02-20

### Added

- [docker]: Add an example of docker_compose.yml. You need to provide your own certificates.
- [mosquitto]: Add an example of mosquitto configuration for ws:// wss:// mqtt:// mqtts:// mqtt+unix://. You need to provide your own certificates.
- [transition]: Add transition to groups. Thanks Robin (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/147).
- [transition]: Support decimal transition. Thanks Robin (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/150).
- [test]: Improve test coverage.
- [cover]: Add motor_state: 'opening', 'closing' and 'stopped'. Thanks Edgard Castro (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/148).

### Changed

- [package]: Update dependencies.
- [package]: Bump package to `automator` v.3.0.8.
- [package]: Bump `node-persist-manager` to v.2.0.1.
- [package]: Bump `eslint` to v.10.0.1.
- [package]: Bump `typescript-eslint` to v.8.56.0.
- [eslint]: Use minimatch in ignores.

### Fixed

- [thermostat]: Fix remote updates detection. Thanks Sppedtech (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/151).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.6] - 2026-02-07

### Changed

- [package]: Updated dependencies.
- [package]: Bumped package to automator v.3.0.6.
- [package]: Bumped node-ansi-logger to v.3.2.0.
- [vite]: Added cache under .cache/vite.
- [workflow]: Migrated to trusted publishing / OIDC. Since you can authorize only one workflow with OIDC, publish.yml now does both the publishing with tag latest (on release) and with tag dev (on schedule or manual trigger).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.5] - 2026-02-04

### Added

- [workflow]: Migrated to trusted publishing / OIDC.

### Changed

- [package]: Updated dependencies.
- [package]: Updated package to automator v. 3.0.4.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.4] - 2026-01-20

### Added

- [matter]: Conformance to Matter 1.4.2 and matterbridge 3.5.x.

### Changed

- [package]: Updated dependencies.
- [package]: Updated package to automator v. 3.0.0.
- [package]: Refactored Dev Container to use Matterbridge mDNS reflector.
- [package]: Requires Matterbridge v.3.5.0.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.3] - 2025-12-12

### Added

- [mqtt]: Added a guide to setup Unix socket on the host.
- [mqtt]: Added a guide to setup Unix socket with docker.
- [mqtt]: Added support for web socket connection: use ws://mqtthost.
- [mqtt]: Added support for secure web socket connection: use wss://mqtthost.

### Changed

- [package]: Updated dependencies.
- [mqtt]: Clarified in the schema that the mqtt port is not used with Unix socket.
- [mqtt]: Use mqtt+unix:///path for Unix socket.
- [mqtt]: Removed options.protocol. Thanks Rob van Oostenrijk (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/133).

### Fixed

- [mqtt]: Fixed wrong log messages with Unix socket. Thanks Rob van Oostenrijk (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/133).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.2] - 2025-12-01

### Added

- [scenes]: Added await for creation.
- [mqtt]: Added config for a fixed clientId. If not provided, a random clientId will be generated. (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/138)
- [mqtt]: Added Unix socket support on Linux: use unix://<SOCKET_PATH> for Unix socket (e.g. unix:///var/run/mqtt.sock). (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/133)
- [zigbee2mqtt]: Added frontend package detection. With the new windfront, link or bookmarks to the specific device page are not possible. (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/136)

### Changed

- [package]: Updated dependencies.
- [package]: Bumped package to automator v.2.1.0.
- [package]: Updated to the current Matterbridge signatures.
- [package]: Requires Matterbridge v.3.4.0.
- [package]: Updated to the Matterbridge Jest module.
- [tvoc]: Removed voc_index from the converter. (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/129)

### Fixed

- [cover]: Fixed wrong update with motor reversed. Zigbee2MQTT cover: 0 = fully closed, 100 = fully open (with invert_cover = false). Use invert_cover configuration on zigbee2mqtt if your cover has inverted position.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.1] - 2025-11-14

### Changed

- [package]: Updated dependencies.
- [package]: Bumped package to automator v.2.0.12.
- [package]: Updated to the current Matterbridge signatures.
- [jest]: Updated jestHelpers to v.1.0.12.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [3.0.0] - 2025-11-08

### Added

- [tvoc]: Added voc_index to the converter. Thanks Funca (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/129).
- [cover]: Added check for reverse_direction === 'back' and reverse_direction === true (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/121 and https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/131).
- [test]: Improved test coverage to 85%.

### Changed

- [package]: Updated dependencies.
- [package]: Bumped platform to v.3.0.0.
- [package]: Bumped entity to v.3.3.0.
- [package]: Bumped zigbee to v.3.0.0.
- [package]: Bumped package to automator v.2.0.11.
- [jest]: Bumped jestHelpers to v.1.0.11.
- [package]: Require matterbridge v.3.3.0.
- [package]: Added default config.
- [package]: Added typed ZigbeePlatformConfig.
- [platform]: Updated to new signature PlatformMatterbridge.
- [workflows]: Improved speed on Node CI.
- [workflows]: Use shallow clones and --no-fund --no-audit for faster builds.
- [devcontainer]: Added the plugin name to the container.
- [devcontainer]: Improved performance of first build with shallow clone.

### Fixed

- [platform]: Fixed specific zbminir2 device case for all devices. Thanks subst4nc3 (https://github.com/Luligu/matterbridge-zigbee2mqtt/issues/126).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.8.1] - 2025-10-02

### Automations and scenes

The package [zigbee2mqtt-automations](https://github.com/Luligu/zigbee2mqtt-automations) has been updated to version 3.0.0 that includes also scenes.

### Changed

- [package]: Updated dependencies.
- [package]: Updated package to Automator v. 2.0.7.
- [workflows]: Ignore any .md in build.yaml.
- [workflows]: Ignore any .md in codeql.yaml.
- [workflows]: Ignore any .md in codecov.yaml.
- [jest]: Updated jestHelpers to v. 1.0.6.

### Fixed

- [platform]: Fixed command handlers execution when the controllers send scenes.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.8.0] - 2025-09-14

### Breaking changes

Some color conversion have been optimized to improve performnces.

It is possible that existing scenes on the controllers now render the color in a different nuance.

If this is the case, update the color attributes in the controller scenes.

### Automations and scenes

The package [zigbee2mqtt-automations](https://github.com/Luligu/zigbee2mqtt-automations) has been updated to version 3.0.0 that includes also scenes.

### Added

- [adaptiveLighting]: Added support for **Apple Home Adaptive Lighting**. See https://github.com/Luligu/matterbridge/discussions/390.
- [platform]: Optimized command handlers execution and perfomance when the controllers send huge light scenes.
- [devcontainer]: Added the plugin name to the container.
- [devcontainer]: Improved performance of first build with shallow clone.
- [workflows]: The publish workflow now triggers automatically the docker build of matterbridge.
- [jest]: Added jest helper module v. 1.0.6.

### Changed

- [package]: Updated dependencies.
- [package]: Updated package to Automator v. 2.0.6.
- [workflows]: Ignore any .md anywhere.
- [workflows]: Improved speed on Node CI.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.7.0] - 2025-07-14

### Added

- [entity]: Added the ability to cache commands for a single light device or group. They will be executed in once. This helps to execute scenes from the controller in large setups.
- [composed]: Added the ability to send commands on child enpoint also for ColorControl cluster.
- [startup]: Changed the timeout for the connection to the mqtt broker to 60 seconds. This resolve the race condition when docker compose (or a host reboot) starts mosquitto, zigbee2mqtt and matterbridge in the same moment.
- [jest]: Added a few more test. Coverage will improve in the next releases.

### Changed

- [package]: Updated dependencies.
- [package]: Updated package to Automator v. 2.0.2.
- [DevContainer]: Added support for the [**Matterbridge Plugin Dev Container**](https://github.com/Luligu/matterbridge/blob/dev/README-DEV.md#matterbridge-plugin-dev-container) with optimized named volumes for `matterbridge` and `node_modules`.
- [GitHub]: Added GitHub issue templates for bug reports and feature requests.
- [ESLint]: Refactored the flat config.
- [ESLint]: Added the plugins `eslint-plugin-promise`, `eslint-plugin-jsdoc`, and `@vitest/eslint-plugin`.
- [Jest]: Refactored the flat config.
- [Vitest]: Added Vitest for TypeScript project testing. It will replace Jest, which does not work correctly with ESM module mocks.
- [JSDoc]: Added missing JSDoc comments, including `@param` and `@returns` tags.
- [CodeQL]: Added CodeQL badge in the readme.
- [Codecov]: Added Codecov badge in the readme.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.6.0] - 2025-06-07

### Added

- [npm]: The dev of matterbridge-zigbee2mqtt is published with tag **dev** on **npm** each day at 00:00 UTC if there is a new commit.
- [mqtt]: Added MQTT SSL/TLS server authentication. Prefix host with mqtts:// and provide the ca certificate for self-signed server certificates.
- [mqtt]: Added MQTT SSL/TLS client authentication. Prefix host with mqtts:// and provide the client certificate and key. Provide also the ca certificate for self-signed client certificates.

### Changed

- [package]: Updated package.
- [package]: Updated dependencies.

### Fixed

- [subscribe]: Removed async from handlers.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.5.0] - 2025-05-26

### Added

- [scenes]: Added scenes support for groups and devices. See the README.md for explanations.
- [waterLeak]: Added waterLeakDetector device type for zigbee property "water_leak". Default to false (i.e. no alarm) since is not possible to get the property.
- [rainSensor]: Added rainSensor device type for zigbee property "rain". Default to false (i.e. no alarm) since is not possible to get the property.
- [smokeSensor]: Added smokeSensor device type for zigbee property "smoke". Default to false (i.e. no alarm) since is not possible to get the property.
- [colorTemp]: Added conversion from color temperature to rgb for the rgb devices that don't support color_temp.
- [battery]: Set batChargeLevel to warning if battery is less than 40% and the device doesn't expose battery_low.
- [battery]: Set batChargeLevel to critical if battery is less than 20% and the device doesn't expose battery_low.
- [retain]: Send retained mqtt states at startup if z2m has retain enabled. See the README.md for explanations.
- [logger]: Added onChangeLoggerLevel() to the platform.

### Changed

- [package]: Updated package.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 3.0.4.
- [config]: As anticipated in the previous release, the parameter postfixHostname has been removed. Use postfix if needed.
- [colorRgb]: Changed the default device type from colorTemperatureLight to extendedColorLight to solve the SmartThings issue with colors.
- [colorTemp]: The min and max mired values for color_temp are now set in the cluster.

### Fixed

- [logger]: Fixed logger not always taking the correct value from the frontend.
- [issue104]: Solved wrong mode AUTO in system_mode for HEAT only devices.
- [issue107]: Solved motor_direction reversed.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.4.7] - 2025-03-19

### Added

- [select]: Added the possibility to whitelist or blacklist with the device serial (i.e. 0x187a3efffe357548) or the group serial (i.e. group-1).

### Changed

- [package]: Updated package.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 2.2.5.
- [config]: Added parameter postfix (3 characters max) to be consistent with the other plugins. This parameter works with the Devices panel in the home page.
- [config]: The old postfixHostname will be removed in the next release. If you were using postfixHostname, please change it with postfix, the controllers will likely remove and recreate all the devices so make a backup of configurations (i.e. room assignements) and automations on the controller!

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.4.6] - 2025-02-20

### Changed

- [package]: Updated package.
- [package]: Updated dependencies.

### Fixed

- [schema]: Fix wrong default in schema (thanks https://github.com/robvanoostenrijk).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.4.5] - 2025-02-05

### Added

- [thermostat]: Added fan_only mode (tested by https://github.com/robvanoostenrijk). No controllers seem to support this mode in UI right now.

### Changed

- [package]: Updated dependencies.

### Fixed

- [thermostat]: Fix thermostat bug (thanks https://github.com/robvanoostenrijk).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.4.4] - 2025-02-02

### Changed

- [plugin]: Requires Matterbridge 2.1.0.
- [package]: Updated package.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.4.3] - 2025-01-20

### Changed

- [plugin]: Requires Matterbridge 1.7.3.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.4.2] - 2025-01-11

### Fixed

- [endpoint]: Fixed blacklist of child endpoints.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.4.1] - 2025-01-11

### Added

- [selectEntity]: Added selectEntity to get the features names from a list in the config editor.
- [configUrl]: Added zigbeeFrontend in the config to prefix configUrl to get a link to the zigbee2mqtt frontend from the Matterbridge frontend Devices page. This allows to open the device configuration from the frontend.

### Changed

- [plugin]: Requires Matterbridge 1.7.2.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.4.0] - 2025-01-08

### Added

- [selectDevice]: Added selectDevice to get the device names from a list in the config editor.

### Changed

- [illuminace_lux]: Follow removal of illuminace_lux https://github.com/Koenkk/zigbee-herdsman-converters/pull/8304
- [plugin]: Requires Matterbridge 1.7.1.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.3.2] - 2024-12-24

### Changed

- [package]: Updated package.
- [package]: Updated dependencies.
- [plugin]: Use platform white and black list.
- [platform]: Use platform endpoint number check.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.3.1] - 2024-12-12

### Added

- [colorControl] Update ColorControl cluster
- [levelControl] Update currentLevel to minLevel

### Changed

- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 1.6.6.

### Fixed

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.3.0] - 2024-12-04

### Added

- [matterbridge]: Verified to work with Matterbridge edge (matter.js new API).
- [covers]: Add position movement updates to the controller.
- [covers]: Fix group cover at controller.
- [zigbeeEntity]: Add create async to ZigbeeDevice and ZigbeeGroup.

### Changed

- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 1.6.5.

### Fixed

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.2] - 2024-11-26

### Added

- [thermostat]: Added min_temperature_limit and max_temperature_limit converter to thermostats.
- [thermostat]: Added min_heat_setpoint_limit and max_heat_setpoint_limit converter to thermostats.
- [thermostat]: Added configuration for heat only and cool only thermostats.
- [matter]: Added tagList to child endpoints.

### Changed

- [mqtt]: Username and password are passed like undefined unless set.
- [readme]: Updated install script.
- [readme]: Updated build script.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 1.6.2.

### Fixed

- [thermostat]: Fixed the case when instead of current_heating_setpoint the property is occupied_heating_setpoint.
- [thermostat]: Fixed the case when instead of current_cooling_setpoint the property is occupied_cooling_setpoint.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.1] - 2024-10-11

### Fixed

- [entity]: Fixed propertyMap.
- [entity]: Fixed energy kWh.
- [entity]: Fixed log.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.0] - 2024-10-10

### Added

- [groups]: Refactor the group to support also covers.

### Changed

- [matterbridge]: Removed EveHistory energy measurement in favor of Matter 1.3 ElectricalPowerMeasurement and ElectricalEnergyMeasurement (supported by Home Assistant from version 2024.10).
- [matterbridge]: Updated to new child endpoints MatterbridgeDevice methods.
- [entity]: Code optimization.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.19] - 2024-10-01

### Changed

- [package]: Upgrade to new workflows.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.17] - 2024-09-21

### Changed

- [matterbridge]: Removed Matterbridge deprecated method to get the child endpoints.
- [package]: Updated dependencies.
- [plugin]: Moved trigger code to matterbridge triggerSwitchEvent.

### Added

- [matterbridge]: Added a check of the current Matterbridge version (required v1.5.5).
- [plugin]: Added configuration of ColorControl cluster features (HS, XY, CT).
- [plugin]: Removed the superset device types.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.16] - 2024-09-04

### Changed

- [package]: Final update to matter.js 0.10.0.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.15] - 2024-09-03

### Changed

- [package]: Updated Thermostat cluster to matter.js 0.10.0.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.14] - 2024-08-29

### Added

- [config]: Added parameter postfixHostname (default true). If you change it, the controllers will remove and recreate all the devices! (https://github.com/L2jLiga)

### Changed

- [package]: Updated dependencies.
- [package]: Updated imports.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.13] - 2024-08-22

### Changed

- [package]: Updated dependencies.

### Fixed

- [package]: Fixed MQTT protocol.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.12] - 2024-08-21

### Changed

- [schema]: Changed schema file to add MQTT protocol.
- [schema]: Changed descriptions in schema for easier setup.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.11] - 2024-08-20

### Changed

- [package]: Updated dependencies.
- [package]: Update mqtt to 5.10.0.

### Fixed

- [package]: Fixed dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.10] - 2024-08-09

### Changed

- [package]: Updated dependencies.
- [package]: Update mqtt to 5.9.1.

### Fixed

- [z2m]: Fixed issue: 'Only supported EndpointInterface implementation is Endpoint'.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.9] - 2024-07-28

### Changed

- [package]: Updated dependencies.
- [logger]: Update node-ansi-logger to 2.0.6.
- [storage]: Update node-persist-manager to 1.0.8.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.8] - 2024-07-23

### Changed

- [z2m]: Updated matterbridge imports.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.7] - 2024-07-11

### Fixed

- [z2m]: Fixed trigger when the endpoint is undefined.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.6] - 2024-07-10

### Changed

- [package]: Updated dependencies.
- [imports]: Updated matterbridge imports.

### Fixed

- [z2m]: Fixed the detection of color_temp only lights.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.5] - 2024-07-01

### Changed

- [z2m]: Added transition to ColorControl if the zigbee device supports it and the controller sends it. You can disable this globally adding transition to the featureBlackList or only for the single device adding transition to the deviceFeatureBlackList. (Thanks Stefan Schweiger).

### Fixed

- [zigbee]: Fixed WindowCovering.targetPositionLiftPercent100ths update (Thanks Nitay Ben-Zvi).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.4] - 2024-06-30

### Changed

- [dependencies]: Update dependencies.
- [dependencies]: Update eslint to 9.6.0.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.3] - 2024-06-23

### Added

- [zigbee]: Added new properties: co - CarbonMonoxideConcentrationMeasurement, co2 - CarbonDioxideConcentrationMeasurement, formaldehyd - FormaldehydeConcentrationMeasurement, pm1 - Pm1ConcentrationMeasurement, pm25 - Pm25ConcentrationMeasurement, pm10 - Pm10ConcentrationMeasurement

### Changed

- [bridge/info]: Log error when advanced.output is set to 'attribute'.

### Fixed

- [bridge/info]: Fixed the issue when advanced.output is set 'attribute_and_json'. (Thanks copystring).
- [bridge/info]: Fixed the issue when include_device_information is set to true. (Thanks copystring).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.2] - 2024-06-21

### Added

- [dependencies]: Update dependencies.
- [start]: Refactor start sequence.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.1] - 2024-06-20

### Added

- [dependencies]: Update dependencies (mqtt to 5.7.2).
- [schema]: Added info log when the plugin starts to register devices and groups. Added empty bridge/config and bridge/definitions handlers.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.0] - 2024-06-19

### Added

- [dependencies]: Update dependencies.
- [schema]: Added schema to the root directory of the plugin.
- [z2m]: Added soil_moisture property as humidity sensor.
- [z2m]: Added transition if the zigbee device supports it and the controller sends it. You can disable this globally adding transition to the featureBlackList or only for the single device adding transition to the deviceFeatureBlackList. (Thanks Stefan Schweiger).

### Changed

- [matter]: Removed PowerSourceConfiguration cluster that is deprecated in Matter 1.3.

### Fixed

- [schema]: Username and password are no more required fields (Thanks Stefan Schweiger).
- [LevelControl]: Fixed the commandHandler for LevelControl in child endpoint (Thanks jpadie).
- [availability]: Fixed the issue that caused the availability event sent before the start to be ignored.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.17] - 2024-06-16

### Fixed

- [LevelControl]: Fixed the issue that caused LevelControl missing in child endpoint (Thanks jpadie).

### Added

- [dependencies]: Update dependencies

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.16] - 2024-06-06

### Added

- [dependencies]: Update dependencies
- [matterbridge]: Added bridgeOnline to the start checks.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.15] - 2024-06-01

### Added

- [dependencies]: Update dependencies
- [matterbridge]: Adapted the code to the new start mode of Matterbridge.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.14] - 2024-05-09

### Added

- [mqtt]: Added Keekalive to MQTT.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.13] - 2024-05-02

### Added

- [groups]: Added ColorControl.

### Fixed

- [payload]: Fixed the case when z2m sends empty action in the payload.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.12] - 2024-04-30

### Added

- [action]: Added support for devices with more then 3 events/actions. All SwitchCluster actions are mapped in groups of 3 on sub endpoints. The mapping schema is shown in log.
- [mqtt]: Added handles for group_add, group_remove, group_rename, group_add_member and group_remove_member

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.11] - 2024-04-26

### Added

- [mqtt]: Added handles for device_joined, device_announce, device_leave, device_remove, device_interview, device_rename.
- [exposes]: Added deviceFeatureBlackList to the config to exclude a feature on a device level (See the config section for guidelines on how to use it).
- [mqtt]: Incoming messages are filtered by featureBlackList and deviceFeatureBlackList (if only blacklisted features change, the message is not processed). If present, the features included in featureBlackList and deviceFeatureBlackList are also removed from the payload.
- [routers] Added the SMLIGHT routers (with router firmware) to the router list. They are exposed like DoorLock so it is possible, like for the Coordinator and the Texas instruments router, to ask Siri to turn on/off permit join.

## [2.0.10] - 2024-04-22

### Added

- [z2m]: Added a check for not changed mqtt messages.
- [extension]: Finalized implementation of zigbee2MQTT internal extension v. 1.0.0.

### Changed

- [z2m]: Changed vendorName and productName with the values from device definition if present.

## [2.0.9] - 2024-04-19

### Added

- [extension]: Implementation of zigbee2MQTT internal extension.

## [2.0.8] - 2024-04-16

### Added

- [extension]: Started implementation of zigbee2MQTT internal extension.
- [presence]: Added feature presence (https://github.com/nitaybz).
- [FlowMeasurement]: Added FlowMeasurement cluster.

## [2.0.7] - 2024-04-11

### Added

- [config.featureBlackList] z2m features with name in the list will be ignored (e.g. device_temperature) (https://github.com/nitaybz).
- [config.switchList] Device with friendly name in the list will be exposed like switch.
- [config.lightList] Device with friendly name in the list will be exposed like light.
- [config.outletList] Devices with friendly name in the list will be exposed like outlet.

### Fixed

- [payload]: Fixed the case when z2m sends null or undefined in the payload (https://github.com/khaidakin).

## [2.0.6] - 2024-04-09

### Added

- [electrical] Added support for voltage current power energy (right now they show up only in Home Assistant)
- [multiendpoint]: Added the support for electrical measurements and temperature (thanks https://github.com/khaidakin).

### Changed

- [discovery]: Refactored the zigbee2mqtt discovery: now multi endpoints devices (mostly DIY devices) are supported.

## [2.0.5] - 2024-04-01

### Added

- [Coordinator and routers]: Coordinator and TexasInstruments pure routers are exposed like DoorLock. They change state when permitJoin is changed and turn on or off the permitJoin when they are opened or closed from the controller.
- [thermostat]: Added the Thermostat cluster (thanks https://github.com/khaidakin).
- [multiendpoint]: Added the support for OnOff cluster with child enpoints (thanks https://github.com/khaidakin).
