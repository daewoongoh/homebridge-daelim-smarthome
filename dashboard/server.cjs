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
class Home {
  phase = "demo";
  lights = [];
  snapshot() {
    return { phase: this.phase, lights: this.lights, revision: this.revision };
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
      devices.length,
      "조회된 조명이 없습니다. 앱에서 조명 목록을 확인해 주세요.",
    );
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
  async run(action, b) {
    if (["confirm", "switch", "refresh"].includes(action))
      check(
        b.revision === this.revision,
        "연결이 변경되었습니다. 페이지를 다시 여세요.",
      );
    if (action === "disconnect") {
      this.revision = this.client = this.config = this.ids = undefined;
      this.lights = [];
      this.phase = "demo";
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
        this.client = Client.createForUI(logger, this.config);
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
      const code = await this.client.signIn();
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
      this.config.password = "";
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
      this.phase = "live";
    } else if (action === "refresh" || action === "switch") {
      check(this.phase === "live", "연결을 확인해 주세요.");
      if (action === "switch") {
        const { ids, on } = b;
        await this.refresh();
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
  "/plan.js": "plan.js",
  "/icons.js": "../../node_modules/lucide/dist/umd/lucide.min.js",
};
const sessions = new Map();
setInterval(() => {
  for (const [id, s] of sessions)
    if (Date.now() - s.time > 1800000 && !s.busy) sessions.delete(id);
}, 60000).unref();
const server = http.createServer(async (req, res) => {
  const end = (status, data) => {
    res.statusCode = status;
    res.end(JSON.stringify(data));
  };
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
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
  let id = req.headers.cookie?.match(/(?:^|; )onhome=([\w-]+)/)?.[1];
  const action = req.url.slice(5);
  if (!sessions.has(id)) {
    if (action !== "state" && action !== "login" && action !== "disconnect")
      return end(401, { error: "연결 시간이 지났습니다. 다시 연결하세요." });
    id = randomUUID();
    sessions.set(id, { home: new Home() });
    res.setHeader(
      "Set-Cookie",
      "onhome=" + id + "; Path=/api; HttpOnly; SameSite=Strict",
    );
  }
  const session = sessions.get(id);
  if (session.busy)
    return end(409, { error: "처리 중입니다. 잠시 후 다시 시도하세요." });
  session.busy = true;
  session.time = Date.now();
  try {
    let data = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      data += chunk;
      check(data.length <= 8192, "요청이 너무 큽니다.");
    }
    end(200, await session.home.run(action, JSON.parse(data)));
  } catch (e) {
    if (action === "login" && session.home.phase !== "live")
      session.home = new Home();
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
if (require.main === module)
  server.listen(4317, "127.0.0.1", () => console.log("http://" + host));
module.exports = { Home, server };
