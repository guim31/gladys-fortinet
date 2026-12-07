// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+). Read only:
//
//   - `get_present_devices`: reads the FortiGate now and returns how many of
//     the followed devices are present, and their names in Gladys — "nobody
//     home, arm the alarm", or "who is home" in a notification.
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  async get_present_devices(hub) {
    return hub.presentDevices();
  },
};
