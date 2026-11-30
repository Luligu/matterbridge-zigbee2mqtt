# CHIP Tool Commands

Use these commands to test the Matter Level Control commands for one endpoint.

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
