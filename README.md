# Preset Changer for KEMPER

Capture a Rig address on a KEMPER PROFILER and recall it from its assigned track in Universal Audio LUNA. The Add On supports manual recall, automatic recall and recording lock. It requires LUNA 3.1.2 or newer and a compatible MIDI connection.

**Keep the PROFILER in the same Browser or Performance mode for capture and recall.** If you switch modes, return to the mode used for the track's assignment and click **Refresh** before recalling. The Add On keeps the mode with each assignment. Switch modes on the PROFILER itself.

Preset Changer for KEMPER is an independent project. KEMPER GmbH does not endorse or sponsor it, and has no affiliation with it. KEMPER and PROFILER are trademarks of their respective owners and are used only to identify compatible devices.

## Install

1. Download the `.lunaaddon` from the latest GitHub release and open it with LUNA. In **Add Ons → Windows**, open **Preset Changer for KEMPER**.
2. Connect the PROFILER via USB MIDI if your model and firmware expose a MIDI port, or via a compatible MIDI interface. Capture requires both a MIDI output to the PROFILER and a MIDI return from it.
3. In **MIDI connection**, choose the input, output and receiving MIDI channel. Set the PROFILER mode as a fallback if the unit does not reply to a mode query. Select the level manually for a PROFILER Player. Save the settings.
4. Select a track in LUNA. Load the Rig on the PROFILER, enter its MIDI address and click **Capture preset**. The Add On asks the PROFILER for the active Rig name and saves it with the address.
5. Click **Recall now** to verify the result before enabling **Auto Recall**. **Recording Lock** blocks recall during a take and is enabled by default.

## MIDI addresses

| PROFILER mode | Track assignment |
| --- | --- |
| Stage, Head or Rack in Performance | Performance 1–125, slot 1–5 |
| Stage, Head or Rack in Browser | Program Change 1–128 assigned on the PROFILER |
| Player Level I or II | Bank 1–10, slot 1–5 |
| Player Level III | Bank 1–125, slot 1–5 |

To capture an address from MIDI, clear the address field, click **Capture preset**, then select the Rig on the PROFILER. Turn on **UI to MIDI** if your model offers it. Performance and Player Level III also require a Bank Select LSB message (CC32). Use **First CC32 value** to match the device's bank numbering. Check the input and channel in **Diagnostics** if capture receives no messages.

The Add On saves the MIDI address and, when available, the Rig name in the LUNA session. The Rig's sound and settings stay on the PROFILER. Capture and recall are tested with a simulated LUNA engine. MIDI behavior depends on your model and firmware.

[Guide en français](docs/FR.md) · [License](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.md)
