const test = require("node:test"),
  assert = require("node:assert/strict");
const { Monitor, sdp } = require("./monitor.cjs");
const { PushType } = require("../dist/core/interfaces/smart-elife-config");
test("monitor limits visitor access to the current household list and does not persist photos", async () => {
  const m = new Monitor();
  const c = {
    sendControlQuery: async (_, name, data) => {
      if (name === "visitor")
        return {
          result: { status: "000" },
          data: {
            list: [
              { door_type: "house", reg_num: "one" },
              { door_type: "lobby", reg_num: "two" },
              { door_type: "invalid", reg_num: "x" },
            ],
          },
        };
      assert.deepEqual(data, { door_type: "house", reg_num: "one" });
      return { result: { status: "000" }, data: { image: "/9j/2Q==" } };
    },
  };
  const list = await m.list(c);
  assert.equal(list.length, 2);
  await assert.rejects(m.photo(c, "not-listed"));
  assert.match(await m.photo(c, list[0].id), /^data:image\/jpeg/);
  assert.ok(!JSON.stringify(m.snapshot()).includes("base64"));
  m.close();
  await assert.rejects(m.photo(c, list[0].id));
});
test("air quality, door state, scoped alerts and cleanup", async () => {
  const m = new Monitor();
  await m.readAir({
    sendHttpJson: async () => ({
      data: { list: [{ temp: "21", humi: 41, pm25: { value: 9 } }] },
    }),
  });
  assert.equal(m.air[0].pm25, 9);
  assert.equal(m.air[0].co2, null);
  m.doorsFrom(
    { dashboardOperation: () => ({ battery: 15, status: "close" }) },
    [{ deviceType: "smartdoor" }],
  );
  assert.equal(m.doors[0].battery, 15);
  let emit;
  await m.enable({
    dashboardNotifications: async (r, cb) => {
      emit = cb;
    },
  });
  for (const k of [
    PushType.VISITOR,
    PushType.CAR,
    PushType.COMMUNAL_DOOR,
    PushType.FRONT_DOOR,
  ])
    emit(k, "test");
  assert.equal(m.notices.length, 4);
  m.stopPush();
  emit(PushType.CAR, "test");
  assert.equal(m.notices.length, 4);
  m.close();
  assert.equal(m.notices.length, 0);
});
test("camera uses loopback for decoding and releases all viewer resources", () => {
  const media = { payloadType: "96", relayPort: 35112 };
  assert.match(sdp(media), /127.0.0.1/);
  assert.throws(() => sdp({ ...media, fmtp: "bad\nline" }));
  const m = new Monitor();
  let count = 0;
  m.view = {
    shutdown() {
      count++;
    },
  };
  m.lease = {
    release() {
      count++;
    },
  };
  m.decoder = {
    kill() {
      count++;
    },
  };
  m.frame = "sample";
  m.stopVideo();
  m.stopVideo();
  assert.equal(count, 3);
  assert.equal(m.frame, null);
});
