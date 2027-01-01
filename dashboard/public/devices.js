const types = {
  heat: ["난방", "flame"],
  aircon: ["에어컨", "snowflake"],
  aircon2: ["에어컨", "snowflake"],
  vent: ["환기", "fan"],
  gas: ["가스 밸브", "shield-check"],
  wallsocket: ["콘센트", "plug"],
  light: ["조명 설정", "sun"],
};
const fieldNames = {
  power: "전원",
  mode: "모드",
  wind: "풍량",
  temp: "설정 온도",
  tone: "색온도",
  brightness: "밝기",
  close: "가스 잠금",
};
const range = (value, min, max) => ({ value, min, max });
const choice = (value, options) => ({ value, options });
const speeds = { low: "약", middle: "중", high: "강" };
const sampleDevices = [
  ["heat", "거실", true, { temp: range(23, 5, 40) }, 22],
  [
    "aircon",
    "안방",
    true,
    {
      temp: range(25, 18, 30),
      mode: choice("cool", {
        cool: "냉방",
        auto: "자동",
        dehumi: "제습",
        fan: "송풍",
      }),
      wind: choice("middle", { ...speeds, auto: "자동" }),
    },
    26,
  ],
  [
    "vent",
    "거실",
    true,
    {
      mode: choice("manual", {
        manual: "일반환기",
        auto: "자동",
        bypass: "바이패스",
        cleaning: "공기청정",
      }),
      wind: choice("low", speeds),
    },
  ],
  ["wallsocket", "서재", true, {}],
  ["gas", "주방", true, {}],
  [
    "light",
    "거실",
    true,
    { brightness: range(80, 1, 100), tone: range(50, 0, 100) },
  ],
].map(([type, room, on, controls, current], id) => ({
  type,
  room,
  on,
  controls,
  current,
  id,
  name: types[type][0],
}));
let sampleLift = { state: "idle", wait: 0 },
  watching = false,
  lastArrival = 0;
function devices() {
  if (isLive()) return state.devices;
  return sampleDevices.map((d) => {
    const controls = { ...d.controls },
      mode = controls.mode?.value;
    if (d.type === "gas") {
      if (d.on) controls.close = choice("", { close: "잠금" });
    } else if (d.type !== "light")
      controls.power = choice(
        d.on ? "on" : "off",
        d.on ? { off: "끄기" } : { on: "켜기" },
      );
    if (!d.on || ["fan", "dehumi"].includes(mode)) delete controls.temp;
    if (!d.on || ["auto", "bypass", "dehumi"].includes(mode))
      delete controls.wind;
    if (!d.on && d.type === "vent") delete controls.mode;
    if (mode === "fan") controls.wind = choice(controls.wind?.value, speeds);
    return { ...d, on: d.type === "light" ? demo[0].on : d.on, controls };
  });
}
function liftCard() {
  const l = isLive() ? state.lift : sampleLift;
  const progress = l.state === "progressing",
    blocked = progress || l.wait > 0;
  const status = progress
    ? "호출 진행 중"
    : l.wait
      ? l.accepted
        ? "호출 접수 · 재호출 대기"
        : "결과 미확인 · 재호출 대기"
      : l.arrival && Date.now() - l.arrival < 60000
        ? "도착했습니다"
        : l.state === "idle"
          ? "대기 중"
          : "상태 미확인";
  return (
    '<span class="ico">' +
    icon("arrow-up-down") +
    "</span><div><h2>엘리베이터</h2><small>" +
    status +
    '</small></div><div class="liftbuttons">' +
    (isLive() ? '<button data-lift="watch">상태 조회</button>' : "") +
    '<button data-lift="call" ' +
    (blocked ? "disabled" : "") +
    ">" +
    icon("arrow-down") +
    "하행 호출</button></div>"
  );
}
function panel(d) {
  const [kind, glyph] = types[d.type],
    name = d.name === kind ? kind : kind + " · " + d.name;
  const status =
    d.on == null
      ? "미확인"
      : d.type === "gas"
        ? d.on
          ? "열림"
          : "잠김"
        : d.on
          ? "켜짐"
          : "꺼짐";
  const controls = Object.entries(d.controls)
    .sort(([k], [j]) => Number(j === "power") - Number(k === "power"))
    .map(([key, f]) => {
      const v =
        key === "power" || key === "close"
          ? Object.values(f.options)[0]
          : f.options
            ? f.options[f.value] || "선택"
            : f.value == null
              ? "선택"
              : f.value + (key === "temp" ? "°C" : "%");
      return (
        '<button data-device="' +
        d.id +
        '" data-field="' +
        key +
        '">' +
        fieldNames[key] +
        "<strong>" +
        esc(v) +
        "</strong>" +
        icon("chevron-right") +
        "</button>"
      );
    })
    .join("");
  return (
    '<article class="appliance ' +
    (d.on ? "on" : "") +
    '"><div class="head"><span class="ico">' +
    icon(glyph) +
    "</span><div><h2>" +
    esc(d.room) +
    "</h2><small>" +
    esc(name) +
    '</small></div><span class="status">' +
    (d.current != null ? esc(d.current) + "°C · " : "") +
    status +
    "</span></div>" +
    controls +
    "</article>"
  );
}
function recordAction(label) {
  historyList.unshift({ label, time: time() });
  historyList.length = Math.min(100, historyList.length);
  notify(label);
}
function applianceDialog(id, field) {
  const d = devices().find((x) => x.id === id),
    f = d.controls[field];
  const label = d.room + " " + d.name + " · " + fieldNames[field];
  let content;
  if (f.options) {
    const values = Object.keys(f.options);
    content =
      values.length === 1
        ? "<p>" + esc(f.options[values[0]]) + " 동작을 실행할까요?</p>"
        : '<select aria-label="설정값" name="value">' +
          values
            .map(
              (v, i) =>
                '<option value="' +
                i +
                '" ' +
                (v === f.value ? "selected" : "") +
                ">" +
                esc(f.options[v]) +
                "</option>",
            )
            .join("") +
          "</select>";
  } else
    content =
      "<label>" +
      fieldNames[field] +
      " (" +
      f.min +
      "–" +
      f.max +
      (field === "temp" ? "°C" : "%") +
      ')<input type="number" name="value" required min="' +
      f.min +
      '" max="' +
      f.max +
      '" value="' +
      (f.value ?? "") +
      '"></label>';
  if (field === "close")
    content +=
      "<small>잠근 가스 밸브는 이 화면에서 다시 열 수 없습니다.</small>";
  if (field === "power" && d.type === "wallsocket" && d.on)
    content += "<small>연결된 기기의 전원이 차단됩니다.</small>";
  modal(esc(label), content, "적용", async (data) => {
    const value = f.options
      ? Object.keys(f.options)[Number(data.value || 0)]
      : Number(data.value);
    if (isLive()) {
      state = await request("control", {
        device: id,
        field,
        value,
        confirm: true,
      });
      updated = time();
    } else {
      const x = sampleDevices[id];
      if (field === "power" || field === "close") x.on = value === "on";
      else {
        x.controls[field].value = value;
        if (x.type === "aircon" && field === "mode") x.on = true;
      }
    }
    closeModal();
    render();
    recordAction(
      label + " " + (f.options ? f.options[value] : value) + " 요청",
    );
  });
}
async function liftAction(call) {
  const live = isLive();
  if (live) {
    state = await request(call ? "lift" : "watch", { confirm: call });
    watching = true;
  } else if (call) {
    sampleLift = { state: "progressing", wait: 0 };
    setTimeout(() => {
      sampleLift = { state: "idle", arrival: Date.now(), wait: 0 };
      if (!isLive()) {
        recordAction("데모 엘리베이터 도착");
        render();
      }
    }, 4500);
  }
  closeModal();
  render();
  if (call) recordAction(live ? "하행 호출 접수" : "데모 하행 호출");
}
function handleDevices(b) {
  if (b.dataset.device !== undefined)
    applianceDialog(Number(b.dataset.device), b.dataset.field);
  if (b.dataset.lift === "watch") run(() => liftAction(false));
  if (b.dataset.lift === "call")
    modal(
      "엘리베이터 하행 호출",
      isLive()
        ? "<p>실제 세대 층으로 엘리베이터를 호출할까요? 접수 후 취소할 수 없습니다.</p>"
        : "<p>데모 호출을 체험할까요? 실제 엘리베이터는 움직이지 않습니다.</p>",
      "호출하기",
      () => liftAction(true),
    );
}
setInterval(() => {
  if (
    !isLive() ||
    videoOpen ||
    !(watching || state.lift.watching || state.lift.wait) ||
    busy ||
    document.hidden
  )
    return;
  run(async () => {
    const { lift } = await request("events");
    state.lift = lift;
    if (lift.arrival > lastArrival) {
      lastArrival = lift.arrival;
      recordAction("엘리베이터 도착");
    }
    if ($("lift")) {
      $("lift").innerHTML = liftCard();
      drawIcons();
    }
  });
}, 3000);
