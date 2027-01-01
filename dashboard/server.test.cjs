const test = require("node:test");
const assert = require("node:assert/strict");
const { Home } = require("./server.cjs");
const {
  default: Client,
} = require("../dist/core/smart-elife/smart-elife-client");
const { ClientResponseCode: C } = require("../dist/core/smart-elife/responses");

test("wallpad confirmation, household check, filtered controls and readback", async (t) => {
  const h = new Home();
  let authorized = false,
    foreign = false,
    power = "off",
    commands = 0;
  t.mock.method(Client.prototype, "signIn", async () =>
    authorized ? C.SUCCESS : C.UNCERTIFIED_WALLPAD,
  );
  t.mock.method(Client.prototype, "authorizeWallpadPasscode", async (pin) => {
    authorized = pin === "1234";
    return authorized ? C.SUCCESS : C.AUTHORIZATION_MISMATCH;
  });
  t.mock.method(Client.prototype, "fetchRenderedPage", async function (force) {
    assert.equal(force, true);
    const deviceList = [
      {
        type: "light",
        devices: [
          {
            uid: "lamp",
            device_name: "조명",
            location_name: "거실",
            operation: { status: power },
          },
        ],
      },
      { type: "gas", devices: [{ uid: "valve", device_name: "기타" }] },
    ];
    return {
      deviceList,
      household: foreign ? "foreign" : this.attributeDeviceList(deviceList),
    };
  });
  t.mock.method(
    Client.prototype,
    "sendDeviceControlAll",
    async (type, ids, control) => {
      assert.equal(type, "light");
      assert.deepEqual(ids, ["lamp"]);
      commands++;
      power = control;
      return true;
    },
  );
  const login = await h.run("login", {
    email: "sample@example.invalid",
    password: "dummy",
  });
  assert.equal(login.phase, "pin");
  await assert.rejects(h.run("verify", { pin: "00" }));
  const review = await h.run("verify", { pin: "1234" });
  assert.equal(review.phase, "review");
  assert.equal(review.lights.length, 1);
  assert.equal(review.lights[0].on, false);
  const b = { revision: review.revision, ids: [0], on: true };
  await assert.rejects(h.run("switch", b));
  await h.run("confirm", b);
  await assert.rejects(h.run("switch", { ...b, ids: [1] }));
  await assert.rejects(h.run("switch", { ...b, revision: "old" }));
  foreign = true;
  await assert.rejects(h.run("switch", b));
  assert.equal(commands, 0);
  foreign = false;
  assert.equal((await h.run("switch", b)).lights[0].on, true);
  assert.equal(commands, 1);
  await h.run("disconnect");
  assert.equal(h.client, undefined);
  await assert.rejects(h.run("switch", b));
});
test("incorrect credentials never open controls", async (t) => {
  t.mock.method(
    Client.prototype,
    "signIn",
    async () => C.WRONG_RESULT_PASSWORD,
  );
  const home = new Home();
  await assert.rejects(
    home.run("login", { email: "sample@example.invalid", password: "dummy" }),
  );
  assert.equal(home.phase, "demo");
});
