const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { randomUUID } = require("node:crypto");
const fetch = require("node-fetch");

// Replace the transport before loading the compiled client in this isolated test process.
// No remote connection or actual account is used.
const base = "https://smartelife.apt.co.kr";
const routes = new Map([
  ["/monitoring/energy.do", "GET"],
  ["/monitoring/charge.do", "GET"],
  ["/monitoring/getAirList.ajax", "POST"],
  ["/common/updatePushToken.ajax", "POST"],
  ["/mypage/pushList.ajax", "POST"],
  ["/mypage/pushSetting.ajax", "POST"],
  ["/common/nativeToken.ajax", "POST"],
  ["/login.ajax", "POST"],
  ["/login/callWallpadAuth.ajax", "POST"],
  ["/login/checkWallpadAuth.ajax", "POST"],
  ["/main/home.do", "GET"],
  ["/device/control/all.ajax", "POST"],
  ["/device/control.ajax", "POST"],
  ["/common/data.ajax", "POST"],
  ["/controls/vent.do", "POST"],
]);
let authorized = false,
  calls = [],
  logs = [],
  power = "off",
  rejected = false;
const credentials = {
  email: "fixture@example.invalid",
  password: "dummy-secret",
};
const mock = async (url, opts) => {
  const path = new URL(url).pathname;
  calls.push(path);
  assert.equal(url, base + path);
  assert.equal(opts.method, routes.get(path));
  assert.equal(opts.redirect, "error");
  assert.equal(opts.agent.options.rejectUnauthorized, true);
  const json = (data) => new fetch.Response(JSON.stringify(data));
  switch (path) {
    case "/monitoring/energy.do":
      return new fetch.Response(
        "<h2>전기 사용량</h2><b>2,345.6</b> kWh<script>dummy-private</script>",
      );
    case "/monitoring/charge.do":
      return new fetch.Response(
        '<p>관리비</p><input type="hidden" value="dummy-private">',
      );
    case "/monitoring/getAirList.ajax":
      return json({ data: { list: [{ temp: 22, humi: 53 }] } });
    case "/mypage/pushList.ajax":
      return json({
        result: { status: "000" },
        data: { list: [{ item: "push_car", is_use: "n" }] },
      });
    case "/common/updatePushToken.ajax":
    case "/mypage/pushSetting.ajax":
      return json({ result: { status: "000" } });
    case "/common/nativeToken.ajax":
      return json({ value: "dummy-csrf" });
    case "/login.ajax":
      return json(
        authorized
          ? {
              errCode: "",
              userInfo: { alias: "dummy-person" },
              daelim_elife: "dummy-token",
            }
          : {
              errCode: "UNCERTIFIED_WALLPAD",
              userkey: "dummy-user",
              roomkey: "dummy-room",
            },
      );
    case "/login/callWallpadAuth.ajax":
      return json({ result: true });
    case "/login/checkWallpadAuth.ajax":
      authorized = JSON.parse(opts.body).input_wallpad_key === "123456";
      return json({
        result: authorized,
        errCode: authorized ? "" : "305",
        errMsg: "dummy-feedback",
      });
    case "/main/home.do":
      return new fetch.Response(
        'var creds={roomKey:"dummy-room",userKey:"dummy-user",accessToken:"dummy-token"};var _deviceListByType = ' +
          JSON.stringify([
            {
              type: "vent",
              devices: [
                {
                  uid: "fixturevent",
                  device_name: "vent",
                  location_name: "room",
                  operation: {
                    status: "on",
                    mode: "manual",
                    wind_speed: "low",
                  },
                },
              ],
            },
            {
              type: "light",
              devices: [
                {
                  uid: "fixture",
                  device_name: "lamp",
                  location_name: "room",
                  operation: { status: power },
                },
              ],
            },
          ]) +
          ";",
      );
    case "/controls/vent.do":
      return new fetch.Response(
        'fixturevent <button class="mode_btn" data-val="manual"><span>환기</span></button>',
      );
    case "/device/control.ajax":
      assert.equal(JSON.parse(opts.body).operation.wind_speed, "high");
      return json({ result: true });
    case "/common/data.ajax":
      return json({ result: { status: "000" } });
    case "/device/control/all.ajax":
      if (rejected) return new fetch.Response("dummy-error", { status: 401 });
      power = JSON.parse(opts.body).control;
      return json({ result: true });
    default:
      throw Error("Unexpected URL");
  }
};
require.cache[require.resolve("node-fetch")].exports = Object.assign(
  mock,
  fetch,
);
const { server, Home } = require("./server.cjs");
const Client = require("../dist/core/smart-elife/smart-elife-client").default;
const { DeviceType } = require("../dist/core/interfaces/smart-elife-config");

test.beforeEach(() => {
  authorized = false;
  calls = [];
  logs = [];
  power = "off";
  rejected = false;
});
test("dashboard accepts only exact routes and never logs payloads", async (t) => {
  const orig = Client.createForDashboard;
  t.mock.method(Client, "createForDashboard", (_, config) => {
    const log = (...args) => logs.push(args);
    return orig(
      Object.assign(log, { info: log, debug: log, warn: log, error: log }),
      config,
    );
  });
  const h = new Home();
  assert.equal((await h.run("login", credentials)).phase, "pin");
  assert.equal(calls.includes("/main/home.do"), false);
  await assert.rejects(h.run("verify", { pin: "999999" }));
  const review = await h.run("verify", { pin: "123456" });
  assert.equal(review.phase, "review");
  assert.equal(h.config.password, "");
  const b = { revision: review.revision, ids: [0], on: true };
  await assert.rejects(h.run("usage", b));
  await h.run("confirm", b);
  const usage = await h.run("usage", b);
  assert.deepEqual(usage.pages[0].units, ["kWh"]);
  assert.equal(usage.pages[1].status, "항목명만 확인");
  assert.doesNotMatch(JSON.stringify(usage), /dummy-private|2,345/);
  const view = await h.run("switch", b);
  assert.equal(view.lights[0].on, true);
  const vent = view.devices.find((d) => d.type === "vent");
  await h.run("control", {
    revision: b.revision,
    device: vent.id,
    field: "wind",
    value: "high",
    confirm: true,
  });
  t.mock.method(h.lift, "watch", () => {});
  await assert.rejects(h.run("lift", b));
  const response = await h.run("lift", { ...b, confirm: true });
  assert.ok(response.lift.wait > 0);
  await assert.rejects(h.run("videoStart", b));
  await assert.rejects(h.run("pushStart", b));
  const air = await h.run("air", b);
  assert.equal(air.monitor.air[0].temp, 22);
  let receiver, received;
  await h.client.dashboardNotifications(
    {
      connect: async () => {},
      onNotification: (fn) => (receiver = fn),
      fcmToken: "dummy-push",
    },
    (kind) => (received = kind),
  );
  receiver({ message: { data: { data4: "58" } } });
  assert.equal(received, "5-46");
  assert.deepEqual(new Set(calls), new Set(routes.keys()));
  const n = calls.length;
  for (const url of [
    "https://example.invalid/login.ajax",
    base + "/unknown",
    base + "/login.ajax?query=1",
    "http://smartelife.apt.co.kr/login.ajax",
    base + ":8443/login.ajax",
  ]) {
    await assert.rejects(
      h.client.fetchWithJSessionId(url, { method: "POST" }),
      /not permitted/,
    );
  }
  await assert.rejects(
    h.client.fetchWithJSessionId(base + "/login.ajax", { method: "GET" }),
    /not permitted/,
  );
  await assert.rejects(h.client.resolveComplex(), /unavailable/);
  assert.equal(calls.length, n);
  rejected = true;
  await assert.rejects(
    h.client.sendDeviceControlAll(DeviceType.LIGHT, ["fixture"], "off"),
  );
  assert.equal(calls.length, n + 1);
  assert.doesNotMatch(
    JSON.stringify([view, logs]),
    /dummy-|123456|999999|fixture@|input_password|input_username|daelim_elife/,
  );
});

test("session rotation, tab and origin checks, PIN limits and idle expiry", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const host = "127.0.0.1:4317",
    nonce = randomUUID();
  let cookie = "";
  function post(action, body = {}, extra = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: server.address().port,
          method: "POST",
          path: "/api/" + action,
          headers: {
            Host: host,
            Origin: "http://" + host,
            "Content-Type": "application/json",
            "X-Onhome-Tab": nonce,
            Cookie: cookie,
            ...extra,
          },
        },
        (res) => {
          let s = "";
          res.on("data", (c) => (s += c));
          res.on("end", () => {
            const set = res.headers["set-cookie"]?.[0];
            if (set) cookie = set.split(";")[0];
            resolve({ status: res.statusCode, body: JSON.parse(s), set });
          });
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify(body));
    });
  }
  assert.equal(
    (await post("login", credentials, { Origin: "https://example.invalid" }))
      .status,
    403,
  );
  assert.equal(
    (await post("login", credentials, { Host: "wrong.invalid" })).status,
    403,
  );
  assert.equal(calls.length, 0);
  const start = await post("login", credentials);
  assert.match(start.set, /HttpOnly; SameSite=Strict; Max-Age=180/);
  assert.equal(
    (await post("verify", { pin: "123456" }, { "X-Onhome-Tab": randomUUID() }))
      .status,
    409,
  );
  now += 181000;
  assert.equal((await post("verify", { pin: "123456" })).status, 401);
  assert.equal(authorized, false);
  await post("login", credentials);
  for (const status of [400, 400, 401])
    assert.equal((await post("verify", { pin: "000000" })).status, status);
  assert.equal((await post("verify", { pin: "123456" })).status, 401);
  await post("login", credentials);
  const before = cookie;
  const { body } = await post("verify", { pin: "123456" });
  assert.notEqual(before, cookie);
  const reviewCookie = cookie;
  const params = { revision: body.revision };
  const live = await post("confirm", params);
  assert.equal(live.body.phase, "live");
  assert.notEqual(reviewCookie, cookie);
  assert.equal(
    (await post("refresh", params, { Cookie: reviewCookie })).status,
    401,
  );
  now += 29 * 60000;
  assert.equal((await post("refresh", params)).status, 200);
  now += 60000;
  assert.equal((await post("refresh", params)).status, 401);
  const pending = await post("login", credentials);
  assert.equal(pending.body.phase, "review");
  params.revision = pending.body.revision;
  now += 5 * 60000;
  assert.equal((await post("confirm", params)).status, 401);
  await post("login", credentials);
  const logout = await post("disconnect");
  assert.match(logout.set, /Max-Age=0/);
  assert.equal(logout.body.phase, "demo");
});
