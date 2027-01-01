const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path");
const { randomUUID } = require("node:crypto");
const {
  default: Client,
  HouseholdAttribution: H,
} = require("../dist/core/smart-elife/smart-elife-client");
const { ClientResponseCode: C } = require("../dist/core/smart-elife/responses");
const { Utils } = require("../dist/core/utils");
const {
  WALLPAD_VERSION_3_0,
} = require("../dist/core/smart-elife/parsers/version-parsers");
const { DeviceType } = require("../dist/core/interfaces/smart-elife-config");
const quiet = () => {},
  logger = Object.assign(() => {}, {
    info: quiet,
    debug: quiet,
    warn: quiet,
    error: quiet,
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class UserError extends Error {}
function check(ok, msg) {
  if (!ok) throw new UserError(msg);
}
const { inventory, control, Lift } = require("./devices.cjs");
const { Monitor } = require("./monitor.cjs");
const { diagnose } = require("./energy.cjs");
const monitorActions = [
  "usage",
  "air",
  "visitors",
  "photo",
  "pushStart",
  "pushStop",
  "notices",
  "videoStart",
  "frame",
  "videoStop",
];
class Home {
  monitor = new Monitor(logger);
  lift = new Lift();
  devices = [];
  phase = "demo";
  lights = [];
  clear() {
    this.monitor.close();
    this.monitor = new Monitor(logger);
    this.lift.stop();
    this.lift = new Lift();
    this.devices = [];
    this.keys = this.targets = undefined;
    if (this.config) this.config.password = "";
    this.revision = this.client = this.config = this.ids = undefined;
    this.lights = [];
    this.phase = "demo";
  }
  snapshot() {
    return {
      monitor: this.monitor.snapshot(),
      devices: this.devices,
      lift: this.lift.snapshot(),
      phase: this.phase,
      lights: this.lights,
      revision: this.revision,
    };
  }
  async refresh() {
    const result = await this.client.fetchDevices(true);
    const initial = this.phase === "loading";
    check(
      initial ? result.household === H.UNKNOWN : result.household === H.OWN,
      "세대 정보를 확인할 수 없습니다. 다시 조회해 주세요.",
    );
    const devices = result.devices.filter(
      (d) => d.deviceType === DeviceType.LIGHT,
    );
    check(
      result.devices.length,
      "조회된 기기가 없습니다. 앱에서 기기 목록을 확인해 주세요.",
    );
    inventory(this, result, initial, check);
    this.monitor.doorsFrom(this.client, result.devices);
    const details = new Map(
      this.client.lightDetails().map((d) => [d.deviceId, d]),
    );
    const next = devices.map((d) => {
      const l = details.get(d.deviceId);
      check(
        l &&
          typeof d.deviceId === "string" &&
          d.deviceId.trim() &&
          !d.deviceId.includes(","),
        "기기 정보를 확인할 수 없습니다.",
      );
      return {
        room: result.aliases[d.deviceId] || l.room || "기타",
        name: l.name || "조명",
        on: l.status === "on" ? true : l.status === "off" ? false : null,
      };
    });
    const ids = devices.map((d) => d.deviceId);
    check(new Set(ids).size === ids.length, "중복된 조명 정보입니다.");
    if (initial) {
      this.config.devices = result.devices;
      this.ids = ids;
      this.revision = randomUUID();
      this.phase = "review";
    }
    const lookup = new Map(ids.map((id, i) => [id, next[i]]));
    check(
      this.ids.length === ids.length && this.ids.every((id) => lookup.has(id)),
      "조명 목록이 변경되었습니다. 다시 연결해 주세요.",
    );
    this.lights = this.ids.map((id, index) => ({
      ...lookup.get(id),
      id: index,
    }));
  }
  async run(action, b, assertActive = () => {}) {
    if (
      [
        "confirm",
        "switch",
        "refresh",
        "control",
        "lift",
        "watch",
        "events",
        ...monitorActions,
      ].includes(action)
    )
      check(
        b.revision === this.revision,
        "연결이 변경되었습니다. 페이지를 다시 여세요.",
      );
    if (action === "disconnect") {
      this.clear();
    } else if (action === "login" || action === "verify") {
      if (action === "login") {
        check(
          this.phase === "demo" &&
            typeof b.email === "string" &&
            b.email.trim() &&
            typeof b.password === "string" &&
            b.password,
          "로그인 정보를 확인해 주세요.",
        );
        const username = b.email.trim();
        this.config = {
          username,
          password: b.password,
          uuid: Utils.sha256(Utils.generateUUID(username), "daelim"),
          devices: [],
          version: Utils.currentSemanticVersion(),
          wallpadVersion: WALLPAD_VERSION_3_0,
        };
        this.client = Client.createForDashboard(logger, this.config);
      } else {
        check(
          this.phase === "pin" && typeof b.pin === "string" && b.pin.trim(),
          "인증번호를 입력하세요.",
        );
        check(
          (await this.client.authorizeWallpadPasscode(b.pin.trim())) ===
            C.SUCCESS,
          "월패드 인증번호를 확인해 주세요.",
        );
      }
      assertActive();
      let code;
      try {
        code = await this.client.signIn();
      } finally {
        if (code !== C.UNCERTIFIED_WALLPAD) this.config.password = "";
      }
      if (code === C.UNCERTIFIED_WALLPAD) {
        this.phase = "pin";
        return this.snapshot();
      }
      check(
        code === C.SUCCESS,
        code === C.WRONG_RESULT_PASSWORD
          ? "이메일과 비밀번호를 확인해 주세요."
          : "로그인에 실패했습니다. 앱에서 계정과 세대 등록을 확인하세요.",
      );
      this.phase = "loading";
      try {
        await this.refresh();
      } catch (e) {
        await this.run("disconnect");
        throw e;
      }
    } else if (action === "confirm") {
      check(this.phase === "review", "먼저 조명 목록을 확인하세요.");
      await this.refresh();
      await this.client.dashboardModes();
      await this.refresh();
      assertActive();
      this.phase = "live";
    } else if (monitorActions.includes(action)) {
      check(this.phase === "live", "세대 연결을 확인하세요.");
      const m = this.monitor;
      if (action === "notices") return m.snapshot();
      if (action === "frame") {
        check(m.decoder, "영상이 종료되었습니다.");
        m.heartbeat();
        return { frame: m.frame || null };
      }
      if (action === "videoStop") m.stopVideo();
      else if (action === "pushStop") m.stopPush();
      else {
        if (["videoStart", "pushStart"].includes(action))
          check(b.confirm === true, "연결 확인이 필요합니다.");
        await this.refresh();
        assertActive();
        if (action === "usage") return diagnose(this.client);
        if (action === "air") await m.readAir(this.client);
        if (action === "pushStart") await m.enable(this.client);
        if (action === "visitors")
          return { visitors: await m.list(this.client) };
        if (action === "photo")
          return { image: await m.photo(this.client, b.id) };
        if (action === "videoStart")
          await m.start(this.client, this.config.username, check);
      }
    } else if (["control", "lift", "watch", "events"].includes(action)) {
      check(this.phase === "live", "연결을 확인하세요.");
      if (action === "events") return { lift: this.lift.snapshot() };
      if (action === "watch") this.lift.watch(this.client);
      else {
        await this.refresh();
        assertActive();
        if (action === "lift") {
          check(b.confirm === true, "호출 확인이 필요합니다.");
          try {
            this.lift.watch(this.client);
          } catch {}
          await this.lift.call(this.client, check);
        } else {
          check(b.confirm === true, "제어 확인이 필요합니다.");
          check(
            (await control(this, b, check)) === true,
            "제어 결과를 확인하지 못했습니다. 새로고침하세요.",
          );
          await sleep(1300);
          await this.refresh();
        }
      }
    } else if (action === "refresh" || action === "switch") {
      check(this.phase === "live", "연결을 확인해 주세요.");
      if (action === "switch") {
        const { ids, on } = b;
        await this.refresh();
        assertActive();
        check(
          typeof on === "boolean" &&
            Array.isArray(ids) &&
            ids.length > 0 &&
            new Set(ids).size === ids.length &&
            ids.every(
              (i) =>
                Number.isInteger(i) &&
                this.ids[i] &&
                this.lights[i].on !== null,
            ),
          "조명 선택을 확인하세요.",
        );
        check(
          (await this.client.sendDeviceControlAll(
            DeviceType.LIGHT,
            ids.map((i) => this.ids[i]),
            on ? "on" : "off",
          )) === true,
          "제어 요청 실패. 새로고침으로 상태를 확인하세요.",
        );
        await sleep(1300);
      }
      await this.refresh();
    } else check(action === "state", "잘못된 요청입니다.");
    return this.snapshot();
  }
}
const host = "127.0.0.1:4317";
const files = {
  "/": "index.html",
  "/style.css": "style.css",
  "/app.js": "app.js",
  "/monitor.js": "monitor.js",
  "/devices.js": "devices.js",
  "/plan.js": "plan.js",
  "/icons.js": "../../node_modules/lucide/dist/umd/lucide.min.js",
};
const sessions = new Map();
const MINUTE = 60000;
const expiredMessage = "연결 시간이 지났습니다. 다시 연결하세요.";
const cookie = "onhome";
function expired(s) {
  const now = Date.now();
  return now >= s.deadline || now - s.lastAction >= 30 * MINUTE;
}
function destroy(id) {
  sessions.get(id)?.home.clear();
  sessions.delete(id);
}
setInterval(() => {
  for (const [id, s] of sessions) if (!s.busy && expired(s)) destroy(id);
}, 1000).unref();
const server = http.createServer(async (req, res) => {
  const end = (status, data) => {
    res.statusCode = status;
    res.end(JSON.stringify(data));
  };
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.headers.host !== host) return end(403, {});
  if (req.method === "GET" && Object.hasOwn(files, req.url)) {
    const file = files[req.url];
    res.setHeader(
      "Content-Type",
      { html: "text/html", css: "text/css", js: "text/javascript" }[
        file.split(".").pop()
      ] + "; charset=utf-8",
    );
    return res.end(fs.readFileSync(path.join(__dirname, "public", file)));
  }
  res.setHeader("Content-Type", "application/json");
  if (
    req.method !== "POST" ||
    req.headers.origin !== "http://" + host ||
    req.headers["content-type"] !== "application/json" ||
    !req.url.startsWith("/api/")
  )
    return end(403, {});
  // Loopback cookies alone are not isolated by port. Pair with a per-tab nonce.
  const nonce = req.headers["x-onhome-tab"];
  if (typeof nonce !== "string" || !/^[-a-f0-9]{36}$/.test(nonce))
    return end(403, {});
  const action = req.url.slice(5);
  const id = req.headers.cookie?.match(/(?:^|; )onhome=([\w-]+)/)?.[1];
  const setCookie = (value, ttl) =>
    res.setHeader(
      "Set-Cookie",
      cookie +
        "=" +
        value +
        "; Path=/api; HttpOnly; SameSite=Strict; Max-Age=" +
        ttl,
    );
  let session = sessions.get(id);
  if (session && !session.busy && expired(session)) {
    destroy(id);
    session = undefined;
  }
  if (session && session.nonce !== nonce) {
    if (action === "state") return end(200, new Home().snapshot());
    return end(409, {
      error: "다른 탭에서 이미 연결했습니다. 기존 탭에서 연결을 해제하세요.",
    });
  }
  if (session?.busy)
    return end(409, { error: "처리 중입니다. 잠시 후 다시 시도하세요." });

  if (!session) {
    if (action === "disconnect" || action === "state") {
      setCookie("", 0);
      return end(200, new Home().snapshot());
    }
    if (action !== "login") return end(401, { error: expiredMessage });
    if (sessions.size >= 32)
      return end(429, { error: "연결이 너무 많습니다." });
    session = {
      home: new Home(),
      nonce,
      attempts: 0,
      lastAction: Date.now(),
      deadline: Date.now() + 3 * MINUTE,
    };
  } else if (action === "login")
    return end(409, { error: "기존 연결을 해제한 후 시도하세요." });
  const invalidate = () => {
    destroy(id);
    session.home.clear();
    setCookie("", 0);
  };
  session.busy = true;
  try {
    let data = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      data += chunk;
      check(data.length <= 8192, "요청이 너무 큽니다.");
    }
    const body = JSON.parse(data);
    data = "";
    if (expired(session)) {
      invalidate();
      return end(401, { error: expiredMessage });
    }
    if (action === "verify") {
      if (session.home.phase !== "pin")
        return end(409, { error: "인증 요청을 확인하세요." });
      session.attempts++;
    }
    const result = await session.home.run(action, body, () => {
      check(!expired(session), expiredMessage);
    });
    if (expired(session)) {
      invalidate();
      return end(401, { error: expiredMessage });
    }
    if (
      action === "verify" &&
      result.phase === "pin" &&
      session.attempts >= 3
    ) {
      invalidate();
      return end(401, {
        error: "인증 횟수를 초과했습니다. 다시 로그인하세요.",
      });
    }
    if (action === "disconnect") invalidate();
    else {
      // Background polling must not keep an unattended browser signed in.
      if (!["state", "refresh", "events", "frame", "notices"].includes(action))
        session.lastAction = Date.now();
      if (["login", "verify", "confirm"].includes(action)) {
        if (result.phase === "live")
          session.deadline = Date.now() + 8 * 60 * MINUTE;
        else if (result.phase === "review")
          session.deadline = Date.now() + 5 * MINUTE;
        sessions.delete(id);
        const next = randomUUID();
        sessions.set(next, session);
        setCookie(next, Math.ceil((session.deadline - Date.now()) / 1000));
      }
    }
    end(200, result);
  } catch (e) {
    if (expired(session)) {
      invalidate();
      return end(401, { error: expiredMessage });
    }
    if (action === "login") invalidate();
    if (
      action === "verify" &&
      (session.attempts >= 3 || !session.home.config?.password)
    ) {
      invalidate();
      return end(401, {
        error: "인증을 완료하지 못했습니다. 다시 로그인하세요.",
      });
    }
    end(400, {
      error:
        e instanceof UserError
          ? e.message
          : "응답을 확인할 수 없습니다. 연결 상태를 확인하고 다시 조회하세요.",
    });
  } finally {
    session.busy = false;
  }
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
if (require.main === module)
  server.listen(4317, "127.0.0.1", () => console.log("http://" + host));
module.exports = { Home, server };
