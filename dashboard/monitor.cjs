const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { Utils } = require("../dist/core/utils");
const {
  PushType,
  ControlQueryCategory,
} = require("../dist/core/interfaces/smart-elife-config");
const Push = require("@eneris/push-receiver").default;
const Live = require("../dist/core/smart-elife-onepass/live-view").default;
const types = {
  [PushType.CAR]: "차량 입출차",
  [PushType.VISITOR]: "방문자",
  [PushType.FRONT_DOOR]: "세대현관",
  [PushType.COMMUNAL_DOOR]: "공동현관",
};
const numeric = (x) =>
  x != null && String(x).trim() && Number.isFinite(+x) ? +x : null;
function image(buf) {
  const mime =
    buf[0] === 255 && buf[1] === 216
      ? "jpeg"
      : buf.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        ? "png"
        : null;
  if (!mime || buf.length > 4 * 1024 * 1024) throw Error("Invalid image");
  return "data:image/" + mime + ";base64," + buf.toString("base64");
}
function sdp({ relayPort: port, payloadType, fmtp }) {
  const pt = Number(payloadType);
  if (
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    !Number.isInteger(pt) ||
    pt < 0 ||
    pt > 127 ||
    /[\r\n]/.test(fmtp || "")
  )
    throw Error("Invalid media");
  const lines = [
    "v=0",
    "o=- 0 0 IN IP4 127.0.0.1",
    "s=OnHome",
    "c=IN IP4 127.0.0.1",
    "t=0 0",
    "m=video " + port + " RTP/AVP " + pt,
    "a=rtpmap:" + pt + " H264/90000",
  ];
  if (fmtp) lines.push("a=fmtp:" + pt + " " + fmtp);
  return lines.join("\r\n") + "\r\n";
}
class Monitor {
  notices = [];
  air = [];
  doors = [];
  visitors = new Map();
  constructor(logger) {
    this.logger = logger;
  }
  snapshot() {
    return {
      notices: this.notices,
      air: this.air,
      doors: this.doors,
      push: !!this.receiver,
      active: !!this.decoder,
      airTime: this.airTime,
    };
  }
  doorsFrom(client, list) {
    this.doors = list
      .filter((d) => d.deviceType === "smartdoor")
      .map((d) => {
        const op = client.dashboardOperation(d);
        const battery = numeric(op.battery);
        return {
          status: ["close", "open"].includes(op.status) ? op.status : null,
          battery:
            battery !== null && battery >= 0 && battery <= 100 ? battery : null,
        };
      });
  }
  async readAir(client) {
    const r = await client.sendHttpJson("/monitoring/getAirList.ajax", {
      location: "all",
    });
    if (!Array.isArray(r?.data?.list)) throw Error("Unavailable");
    this.air = r.data.list.map((x, i) => ({
      name: String(x.location_name || x.location || "센서 " + (i + 1)),
      temp: numeric(x.temp),
      humi: numeric(x.humi),
      ...Object.fromEntries(
        ["pm10", "pm25", "co2", "vocs"].map((k) => [k, numeric(x[k]?.value)]),
      ),
    }));
    this.airTime = Date.now();
  }
  async list(client) {
    const r = await client.sendControlQuery(
      ControlQueryCategory.BOARD,
      "visitor",
      { page: 1, count: 12, include_image: "N" },
      "query_request",
    );
    if (r?.result?.status !== "000" || !Array.isArray(r.data?.list))
      throw Error("Unavailable");
    this.visitors.clear();
    return r.data.list
      .slice(0, 12)
      .filter((v) => ["house", "lobby"].includes(v.door_type) && v.reg_num)
      .map((v) => {
        const id = randomUUID();
        this.visitors.set(id, { reg_num: v.reg_num, door_type: v.door_type });
        return {
          id,
          door: v.door_type === "house" ? "세대현관" : "공동현관",
          date: String(v.reg_num).slice(0, 32),
        };
      });
  }
  async photo(client, id) {
    const params = this.visitors.get(id);
    if (!params) throw Error("Refresh list");
    const r = await client.sendControlQuery(
      ControlQueryCategory.BOARD,
      "visitor_detail",
      params,
      "query_request",
    );
    if (r?.result?.status !== "000" || typeof r.data?.image !== "string")
      throw Error("Unavailable");
    return image(Buffer.from(r.data.image, "base64"));
  }
  stopPush() {
    const r = this.receiver;
    this.receiver = null;
    r?.whenReady.catch(() => {}); // destroy rejects readiness if registration has not completed
    r?.destroy();
  }
  async enable(client) {
    if (this.receiver) return;
    const receiver = (this.receiver = new Push({
      debug: false,
      persistentIds: [],
      firebase: {
        apiKey: Utils.SMART_ELIFE_FCM_API_KEY,
        appId: Utils.SMART_ELIFE_FCM_APP_ID,
        projectId: Utils.SMART_ELIFE_FCM_PROJECT_ID,
        messagingSenderId: Utils.SMART_ELIFE_FCM_SENDER_ID,
      },
    }));
    try {
      await client.dashboardNotifications(receiver, (kind, text) => {
        if (receiver !== this.receiver || !types[kind]) return;
        this.notices.unshift({
          id: randomUUID(),
          kind: types[kind],
          text,
          time: Date.now(),
        });
        this.notices.length = Math.min(50, this.notices.length);
      });
    } catch (e) {
      this.stopPush();
      throw e;
    }
  }
  stopVideo() {
    clearTimeout(this.limit);
    clearTimeout(this.idle);
    const proc = this.decoder;
    this.decoder = null;
    this.frame = null;
    proc?.kill("SIGKILL");
    this.lease?.release();
    this.lease = null;
    this.view?.shutdown();
    this.view = null;
  }
  close() {
    this.stopVideo();
    this.stopPush();
    this.visitors.clear();
    this.notices = [];
  }
  heartbeat() {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stopVideo(), 8000).unref();
  }
  async start(client, username, check) {
    this.stopVideo();
    const user = client.getUserInfo();
    const row = require("../complexes/smart-elife/complexes.json").find(
      (x) => x.complexCode && x.complexCode === user?.complexCode,
    );
    check(
      row?.complexKey && user?.apartment?.building && user.apartment.unit,
      "이 세대의 One Pass 단지 등록 정보를 확인할 수 없습니다.",
    );
    const view = (this.view = new Live(
      this.logger,
      { enabled: true, lingerSeconds: 0 },
      () => ({
        complexKey: row.complexKey,
        building: user.apartment.building,
        unit: user.apartment.unit,
        username,
      }),
    ));
    try {
      const lease = (this.lease = await view.acquire());
      const description = sdp(lease.media);
      const proc = (this.decoder = spawn(
        "ffmpeg",
        [
          "-loglevel",
          "error",
          "-protocol_whitelist",
          "pipe,udp,rtp",
          "-fflags",
          "nobuffer",
          "-analyzeduration",
          "300000",
          "-probesize",
          "32000",
          "-f",
          "sdp",
          "-i",
          "pipe:0",
          "-an",
          "-vf",
          "fps=5,scale=640:-2",
          "-f",
          "image2pipe",
          "-vcodec",
          "mjpeg",
          "pipe:1",
        ],
        { stdio: ["pipe", "pipe", "ignore"] },
      ));
      const stop = () => {
        if (proc === this.decoder) this.stopVideo();
      };
      proc.on("error", stop);
      proc.on("exit", stop);
      proc.stdin.on("error", stop);
      let buf = Buffer.alloc(0);
      proc.stdout.on("data", (chunk) => {
        if (this.decoder !== proc) return;
        buf = Buffer.concat([buf, chunk]);
        if (buf.length > 4194304) return stop();
        let end;
        while ((end = buf.indexOf(Buffer.from([255, 217]))) >= 0) {
          const frame = buf.subarray(0, end + 2);
          buf = buf.subarray(end + 2);
          if (frame[0] === 255 && frame[1] === 216) this.frame = image(frame);
        }
      });
      proc.stdin.end(description);
      lease.activate();
      this.limit = setTimeout(stop, 60000).unref();
      this.heartbeat();
    } catch {
      this.stopVideo();
      check(
        false,
        "One Pass 실시간 연결에 실패했습니다. 단지 지원 여부와 인터폰 사용 상태를 확인하세요.",
      );
    }
  }
}
module.exports = { Monitor, sdp };
