# SCARA simulator — Arduino pick-and-place update

Based on the previous serial-diagnostics ZIP. The existing 3D renderer, kinematics, on-screen controls and automatic pick-and-place demo are retained. No changes to the Arduino sketch, wiring, or 9600-baud JSON protocol are required. Use the existing sketch with `delay(50)` (not the temporary one-second hardware test).

## Run locally on Windows

Extract the ZIP. Open the extracted project folder in VS Code and use Live Server to open `index.html`, or open a terminal in the folder and run `python -m http.server 8000` (if Python is installed), then visit `http://localhost:8000` in Chrome or Edge. Do not open index.html by double-clicking: JavaScript modules and Web Serial need a suitable origin. HTTPS hosting is also supported.

Close Arduino IDE Serial Monitor. Click Connect Nano and select the Arduino port (previously COM5). Leave the joystick centred and all buttons released until the status says Connected (20 neutral packets, approximately one second). Sensitivity defaults to 35%; reduce it for fine positioning.

## Controls

- XY mode (default): joystick X/Y moves the tool in Cartesian space. The existing inverse kinematics converts coordinates to joint angles.
- Press and release joystick SW to toggle XY/Z. Holding SW does not repeatedly toggle. On-screen XY/Z buttons are also available.
- Z mode: move joystick forward to raise, backward to lower (assuming the existing Y-axis polarity); X is ignored. Height limits: 12–100 mm.
- B1 (D2): close gripper and pick a block within 8 mm XY and 6 mm Z of the actual tool. A missed grasp is reported; retry after alignment.
- B2 (D3): open gripper and release. A held block cannot be released above 18 mm via Nano; lower to 12 mm first.
- While holding a block, Nano XY movement requires at least 30 mm actual height. Centre the joystick to stop. A 500 ms serial timeout stops active Nano movement and requires a released packet before rearming.
- The existing screen controls remain available, including Align above, Open/Close gripper, Run pick-and-place and Reset. These retain their original behavior, including their original simplified physics and lack of Nano-specific interlocks.

## First exercise

1. Select block A and click Align above, or navigate manually in XY mode. Wait for the arm to reach the target.
2. Press SW once; lower to 12 mm. Release the joystick and press B1. Confirm Holding block A.
3. Raise to 100 mm, toggle XY and move over the green PLACE pad. At default link lengths its centre is X=135 mm, Y=-118.8 mm.
4. Toggle Z, lower to 12 mm, and press B2. A status message reports whether the block is fully inside the pad (assuming the 24 mm cube footprint and 80 mm pad).
5. Raise the tool. Use Reset to restore all three blocks if needed.

## Validation and limitations

Run `node tests/controller-test.mjs` with Node 22+ to exercise the controller with mocked serial data, button edge handling, timeout, FK/IK, grasp and object gravity. Syntax checks and these tests passed. Browser end-to-end testing was blocked by the execution environment; real COM-port and WebGL operation must be confirmed on your PC. The live GitHub repo could not be fetched, so this is based on the previous serial-diagnostics ZIP. This is a simplified virtual robot, not a full collision/rigid-body physics engine. No servo, LCD or other hardware is needed.
