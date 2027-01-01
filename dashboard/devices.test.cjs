const test = require("node:test"),
  assert = require("node:assert/strict");
const { inventory, control, Lift } = require("./devices.cjs");
const { EventEmitter } = require("node:events");
const check = (x, m) => assert.ok(x, m);
test("only household devices and valid commands reach the control adapter", async () => {
  const ops = {
    gas: { status: "open" },
    light: { status: "on", value: "L_999_060" },
    aircon: { status: "on", mode: "cool" },
    aircon2: { status: "on", mode: "fan" },
    heat: { control: "on", mode: "heat" },
    vent: { status: "on", mode: "manual" },
    wallsocket: { status: "off" },
  };
  const devices = Object.keys(ops).map((deviceType) => ({
    deviceType,
    deviceId: deviceType,
    name: deviceType,
  }));
  const home = {
    client: {
      dashboardOperation: (d) => ops[d.deviceType],
      getVentModes: () => [{ value: "manual", label: "일반환기" }],
      sendDeviceControlOp: (_, op) => op,
      sendDeviceControl: (_, value) => value,
    },
  };
  inventory(home, { devices, aliases: {} }, true, check);
  const set = (t, field, value) =>
    control(
      home,
      { device: devices.findIndex((d) => d.deviceType === t), field, value },
      check,
    );
  assert.equal(await set("gas", "close", "close"), "close");
  await assert.rejects(set("gas", "close", "open"));
  assert.deepEqual(await set("light", "brightness", 77), {
    value: "L_999_077",
  });
  await assert.rejects(set("light", "tone", 50));
  assert.deepEqual(await set("aircon", "mode", "cool"), {
    control: "on",
    mode: "cool",
  });
  assert.deepEqual(await set("aircon2", "wind", "high"), {
    wind_speed: "high",
  });
  await assert.rejects(set("aircon2", "temp", 23));
  assert.deepEqual(await set("heat", "temp", 23), { set_temp: 23 });
  await assert.rejects(set("heat", "temp", 42));
  assert.deepEqual(await set("vent", "mode", "manual"), { mode: "manual" });
  await assert.rejects(set("vent", "mode", "other"));
  assert.deepEqual(await set("wallsocket", "power", "on"), { control: "on" });
  assert.throws(() =>
    inventory(home, { devices: devices.slice(1), aliases: {} }, false, check),
  );
});
test("lift call has a cooldown, distinguishes progress from actual arrival and ignores other rooms", async () => {
  class MockSocket extends EventEmitter {
    terminate() {
      this.emit("close");
    }
    send() {}
  }
  let calls = 0;
  const client = {
    getWebSocketCredentials: () => ({ roomKey: "own" }),
    dashboardSocketHeaders: () => ({}),
    sendElevatorCallQuery: async () => {
      calls++;
      return true;
    },
  };
  const lift = new Lift(MockSocket);
  lift.watch(client);
  const event = (action, rerection, roomkey = "own") =>
    lift.socket.emit(
      "message",
      JSON.stringify({ action, data: { rerection, roomkey } }),
    );
  await lift.call(client, check);
  await assert.rejects(lift.call(client, check));
  assert.equal(calls, 1);
  event("elevator_call_request", "progressing");
  assert.equal(lift.state, "progressing");
  event("elevate_call", "down", "different");
  event("elevator_call_request", "unprogressing");
  assert.equal(lift.arrival, 0);
  event("elevate_call", "down");
  assert.ok(lift.arrival > 0);
  lift.stop();
  assert.equal(lift.socket, null);
});
