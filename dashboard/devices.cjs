const WebSocket = require("ws");
const {
  createElevatorStatusRequest,
  reduceElevatorServerEvent,
} = require("../dist/core/smart-elife/elevator-protocol");
const kinds = [
  "heat",
  "wallsocket",
  "vent",
  "aircon",
  "aircon2",
  "gas",
  "light",
];
const winds = { low: "약", middle: "중", high: "강" };
const number = (v) =>
  v != null && v !== "" && Number.isFinite(+v) ? +v : null;
function describe(client, d, room, id) {
  const type = d.deviceType,
    o = client.dashboardOperation(d);
  const status = type === "heat" ? (o.control ?? o.status) : o.status;
  const on =
    status === "on" || status === "open"
      ? true
      : status === "off" || status === "close"
        ? false
        : null;
  const mode = typeof o.mode === "string" ? o.mode : "";
  const controls = {};
  const choice = (value, options) => ({ value, options });
  const range = (v, min, max) => ({ value: number(v), min, max });
  const ac = ["aircon", "aircon2"].includes(type);
  if (type === "light") {
    const m = /^[^_]+_(\d{1,3})_(\d{1,3})$/.exec(o.value);
    if (m && +m[1] <= 100) controls.tone = range(m[1], 0, 100);
    if (m && +m[2] <= 100) controls.brightness = range(m[2], 1, 100);
  } else if (type === "gas") {
    if (status === "open") controls.close = choice("", { close: "잠금" });
  } else if (on !== null) {
    controls.power = choice(status, on ? { off: "끄기" } : { on: "켜기" });
    if (ac)
      controls.mode = choice(mode, {
        auto: "자동",
        cool: "냉방",
        dehumi: "제습",
        fan: "송풍",
      });
    if (
      on &&
      ((type === "heat" && mode === "heat") ||
        (ac && ["auto", "cool"].includes(mode)))
    )
      controls.temp = range(
        o.desired_temp ?? o.set_temp,
        ac ? 18 : 5,
        ac ? 30 : 40,
      );
    if (type === "vent" && on) {
      const modes = client.getVentModes(d.deviceId) || [];
      if (modes.length)
        controls.mode = choice(
          mode,
          Object.fromEntries(modes.map((m) => [m.value, m.label])),
        );
    }
    if (
      on &&
      ((ac && ["cool", "fan"].includes(mode)) ||
        (type === "vent" && mode && !["auto", "bypass"].includes(mode)))
    )
      controls.wind = choice(
        o.wind_speed,
        ac && mode === "cool" ? { ...winds, auto: "자동" } : winds,
      );
  }
  return {
    type,
    id,
    room,
    name: d.name,
    on,
    current: number(o.current_temp),
    controls,
  };
}
function inventory(home, result, initial, check) {
  const list = result.devices.filter((d) => kinds.includes(d.deviceType));
  const map = new Map(list.map((d) => [d.deviceType + ":" + d.deviceId, d]));
  check(
    map.size === list.length &&
      list.every(
        (d) =>
          typeof d.deviceId === "string" &&
          d.deviceId.trim() &&
          !d.deviceId.includes(","),
      ),
    "기기 식별 정보를 확인하세요.",
  );
  if (initial) home.keys = [...map.keys()];
  check(
    map.size === home.keys.length && home.keys.every((k) => map.has(k)),
    "기기 목록이 변경되었습니다. 다시 연결하세요.",
  );
  home.targets = home.keys.map((k) => map.get(k));
  home.devices = home.targets
    .map((d, i) =>
      describe(
        home.client,
        d,
        result.aliases[d.deviceId] || d.displayName || "기타",
        i,
      ),
    )
    .filter((d) => d.type !== "light" || Object.keys(d.controls).length);
}
async function control(home, b, check) {
  const dev = home.devices.find((d) => d.id === b.device);
  const { field, value } = b;
  check(
    dev && typeof field === "string" && Object.hasOwn(dev.controls, field),
    "해당 기기에서 사용할 수 없는 기능입니다.",
  );
  const spec = dev.controls[field],
    d = home.targets[dev.id],
    client = home.client;
  check(
    spec.options
      ? typeof value === "string" && Object.hasOwn(spec.options, value)
      : Number.isInteger(value) && value >= spec.min && value <= spec.max,
    "설정값을 확인하세요.",
  );
  if (field === "close") return client.sendDeviceControl(d, "close");
  const op = {};
  if (field === "power") {
    op.control = value;
    if (value === "on" && dev.type === "vent") op.off_rsv_time = "0";
    if (value === "on" && dev.type.startsWith("aircon"))
      op.mode = dev.controls.mode.value || "auto";
  } else if (field === "temp") op.set_temp = value;
  else if (field === "mode") {
    if (dev.type !== "vent") op.control = "on";
    op.mode = value;
  } else if (field === "wind") op.wind_speed = value;
  else {
    const parts = client.dashboardOperation(d).value.split("_");
    parts[field === "brightness" ? 2 : 1] = String(value).padStart(3, "0");
    op.value = parts.join("_");
  }
  return client.sendDeviceControlOp(d, op);
}
class Lift {
  constructor(Socket = WebSocket) {
    this.Socket = Socket;
  }
  state = "unknown";
  arrival = 0;
  until = 0;
  snapshot() {
    return {
      state: this.state,
      watching: Boolean(this.socket),
      accepted: this.accepted,
      arrival: this.arrival,
      wait: Math.max(0, Math.ceil((this.until - Date.now()) / 1000)),
    };
  }
  stop() {
    this.socket?.terminate();
    this.socket = null;
    this.state = "unknown";
  }
  watch(client) {
    if (this.socket) {
      if (this.socket.readyState === WebSocket.OPEN)
        this.socket.send(
          JSON.stringify(
            createElevatorStatusRequest(client.getWebSocketCredentials()),
          ),
        );
      return;
    }
    const credentials = client.getWebSocketCredentials();
    const ws = (this.socket = new this.Socket(
      "wss://smartelife.apt.co.kr/ws/data",
      {
        headers: client.dashboardSocketHeaders(),
        rejectUnauthorized: true,
        followRedirects: false,
        handshakeTimeout: 10000,
        perMessageDeflate: false,
        maxPayload: 1048576,
      },
    ));
    ws.on("open", () =>
      ws.send(JSON.stringify(createElevatorStatusRequest(credentials))),
    );
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      if (this.socket === ws) {
        this.socket = null;
        this.state = "unknown";
      }
    });
    ws.on("message", (buf) => {
      if (this.socket !== ws) return;
      let frame;
      try {
        frame = JSON.parse(buf.toString());
      } catch {
        return;
      }
      if (
        !frame?.data ||
        (frame.data.roomkey && frame.data.roomkey !== credentials.roomKey)
      )
        return;
      const event = reduceElevatorServerEvent(
        this.state,
        frame.action,
        frame.data.rerection,
      );
      if (!event.recognized) return;
      this.state = event.state;
      if (event.arrival) {
        this.arrival = Date.now();
        this.until = 0;
      }
    });
  }
  async call(client, check) {
    check(
      this.state !== "progressing" && Date.now() >= this.until,
      "이미 호출 중이거나 재호출 대기 중입니다.",
    );
    this.accepted = false;
    this.until = Date.now() + 30000;
    this.accepted = await client.sendElevatorCallQuery();
    check(
      this.accepted,
      "호출 결과를 확인하지 못했습니다. 월패드를 확인하세요.",
    );
  }
}
module.exports = { inventory, control, Lift, describe };
