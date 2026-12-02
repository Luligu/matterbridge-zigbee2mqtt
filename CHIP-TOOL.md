# CHIP Tool Commands

Use these commands to test Matter On/Off, Level Control, and Color Control on one endpoint.

The examples use node ID `1`, endpoint `3`, and the controller storage in `./temp`.

```shell
CHIP_TOOL="$HOME/GitHub/sandbox/connectedhomeip/out/chip-tool/chip-tool"
NODE_ID=1
ENDPOINT=3
STORAGE="$PWD/temp"
mkdir -p "$STORAGE"
```

## Pair Matterbridge

While the Matterbridge commissioning window is open, replace the placeholder with the manual pairing code shown for the profile. Chip Tool saves the pairing in `./temp`.

```shell
"$CHIP_TOOL" pairing code "$NODE_ID" 'REPLACE_WITH_MANUAL_PAIRING_CODE' --storage-directory "$STORAGE"
```

### Open the commissioning window from the terminal

The Matterbridge frontend sends `/api/matter` over its WebSocket when you click **Start pairing**. The example below connects to the local Zigbee profile on port `8283`. Adjust `MATTERBRIDGE_WS` to match the profile's frontend address if needed.

This example assumes the frontend has no password configured. It sends `POST /api/login` with an empty password before opening the WebSocket. Use `wss://` if the frontend uses HTTPS.

The first WebSocket request reads the node's commissioning status. If `windowStatus` is `0` and there is no advertisement from the last 15 minutes, the second sends `startCommission: true` to open a basic commissioning window. Chip Tool then uses the returned `manualPairingCode`.

```shell
MATTERBRIDGE_WS='ws://[::1]:8283/'
PAIRING_CODE=$(node --input-type=module - "$MATTERBRIDGE_WS" <<'NODE'
const url = new URL(process.argv[2]);
const loginUrl = new URL('./api/login', url);
loginUrl.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';

const login = await fetch(loginUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password: '' }),
  signal: AbortSignal.timeout(5000),
});
if (!login.ok || !(await login.json()).valid) fail('Matterbridge rejected the empty password');

const socket = new WebSocket(url);
const timeout = setTimeout(() => fail('Matterbridge WebSocket request timed out'), 5000);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function request(id, params) {
  socket.send(JSON.stringify({ id, method: '/api/matter', src: 'Frontend', dst: 'Matterbridge', params: { id: 'Matterbridge', ...params } }));
}

socket.addEventListener('open', () => request(1, {}));
socket.addEventListener('error', () => fail('Could not connect to the Matterbridge WebSocket'));
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  if (message.id !== 1 && message.id !== 2) return;
  if (!message.success) fail(message.error ?? 'Matterbridge rejected the request');

  const { advertising, advertiseTime, windowStatus, manualPairingCode } = message.response;
  const recentlyAdvertised = advertising && Date.now() - advertiseTime < 15 * 60 * 1000;
  if (message.id === 1 && windowStatus === 0 && !recentlyAdvertised) {
    request(2, { startCommission: true });
    return;
  }

  if (!manualPairingCode) fail('Matterbridge did not return a manual pairing code');
  clearTimeout(timeout);
  process.stdout.write(manualPairingCode);
  socket.close();
});
NODE
) && "$CHIP_TOOL" pairing code "$NODE_ID" "$PAIRING_CODE" --storage-directory "$STORAGE" --use-only-onnetwork-discovery 1
```

## On and Off

```shell
"$CHIP_TOOL" onoff on "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
"$CHIP_TOOL" onoff off "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

## Move to Level

Set the brightness level and transition time. The level range is `0` to `254`; transition time is in tenths of a second.

```shell
# Move to level 254 in 0 tenths of a second
"$CHIP_TOOL" levelcontrol move-to-level 254 0 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Move to level 125 in 10 tenths of a second
"$CHIP_TOOL" levelcontrol move-to-level 125 10 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Move to level 254 and allow On/Off
"$CHIP_TOOL" levelcontrol move-to-level-with-on-off 254 0 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Move to level 125 and allow On/Off
"$CHIP_TOOL" levelcontrol move-to-level-with-on-off 125 10 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

## Move

Move mode `0` moves up. Move mode `1` moves down. Rate is in brightness steps per second.

```shell
# Move up at rate 3
"$CHIP_TOOL" levelcontrol move 0 3 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Move down at rate 3
"$CHIP_TOOL" levelcontrol move 1 3 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Move up at rate 3 and allow On/Off
"$CHIP_TOOL" levelcontrol move-with-on-off 0 3 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Move down at rate 3 and allow On/Off
"$CHIP_TOOL" levelcontrol move-with-on-off 1 3 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

## Step

Step mode `0` steps up. Step mode `1` steps down. Transition time is in tenths of a second.

```shell
# Step up by 125 levels with no transition
"$CHIP_TOOL" levelcontrol step 0 125 0 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Step down by 125 levels with no transition
"$CHIP_TOOL" levelcontrol step 1 125 0 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Step up by 125 levels and allow On/Off
"$CHIP_TOOL" levelcontrol step-with-on-off 0 125 0 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Step down by 125 levels and allow On/Off
"$CHIP_TOOL" levelcontrol step-with-on-off 1 125 0 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

## Stop

```shell
# Stop a plain Move
"$CHIP_TOOL" levelcontrol stop 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Stop a MoveWithOnOff
"$CHIP_TOOL" levelcontrol stop-with-on-off 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

## Color Control

Turn the light on first. Use an endpoint that supports color temperature, XY, and hue/saturation for the full sequence. Each example uses a one-second transition and leaves `OptionsMask` and `OptionsOverride` at `0`. Run the commands one at a time and let the light settle before moving on.

```shell
"$CHIP_TOOL" onoff on "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
"$CHIP_TOOL" colorcontrol read accepted-command-list "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

### Move to Color Temperature

Set the color temperature to 300 mireds. Use a value within the endpoint's advertised physical range.

```shell
"$CHIP_TOOL" colorcontrol move-to-color-temperature 300 10 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

### Move to Color

Set the Matter X and Y coordinates to `32000` and `30000`. The plugin divides these values by `65536` for Zigbee2MQTT.

```shell
"$CHIP_TOOL" colorcontrol move-to-color 32000 30000 10 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

### Move to Hue and Saturation

Set both hue and saturation, which use the Matter range `0` to `254`. This gives the two single-attribute commands a starting color.

```shell
"$CHIP_TOOL" colorcontrol move-to-hue-and-saturation 127 160 10 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

### Move to Hue

Set the hue to `191`. Direction `0` requests the shortest path. The plugin uses the current saturation.

```shell
"$CHIP_TOOL" colorcontrol move-to-hue 191 0 10 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

### Move to Saturation

Set the saturation to `90`. The plugin uses the current hue.

```shell
"$CHIP_TOOL" colorcontrol move-to-saturation 90 10 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

### Move Hue, Saturation, and Color Temperature

Move mode `0` stops, `1` moves up, and `3` moves down. Rate is in units per second: hue and saturation use the Matter range `0` to `254`, and color temperature uses mireds. The two values after the color temperature rate are the minimum and maximum mireds, where `0` means the physical limit.

```shell
# Move the hue up at rate 20
"$CHIP_TOOL" colorcontrol move-hue 1 20 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Move the saturation down at rate 20
"$CHIP_TOOL" colorcontrol move-saturation 3 20 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Move the color temperature up at rate 30 between 200 and 400 mireds
"$CHIP_TOOL" colorcontrol move-color-temperature 1 30 200 400 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

### Step Hue, Saturation, and Color Temperature

Step mode `1` steps up and `3` steps down. Transition time is in tenths of a second. Zigbee2MQTT does not take the color temperature limits of a step.

```shell
# Step the hue up by 40 in one second
"$CHIP_TOOL" colorcontrol step-hue 1 40 10 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Step the saturation down by 40 in one second
"$CHIP_TOOL" colorcontrol step-saturation 3 40 10 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Step the color temperature up by 50 mireds in one second
"$CHIP_TOOL" colorcontrol step-color-temperature 1 50 10 0 0 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

### Move and Step Color

Zigbee2MQTT cannot move or step the XY color, so the plugin sends the final XY color instead. Step X and Step Y are signed changes in Matter XY units. A light without `color_temp` gets the final color temperature of a move or step the same way, converted to RGB.

```shell
# Step X up by 1000 and Y down by 1000 in one second
"$CHIP_TOOL" colorcontrol step-color 1000 -1000 10 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"

# Move X and Y up at rate 100
"$CHIP_TOOL" colorcontrol move-color 100 100 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```

### Stop Move Step

Stop the active movement. The plugin stops the color temperature movement in color temperature mode, and the hue and saturation movements otherwise.

```shell
"$CHIP_TOOL" colorcontrol stop-move-step 0 0 "$NODE_ID" "$ENDPOINT" --storage-directory "$STORAGE"
```
