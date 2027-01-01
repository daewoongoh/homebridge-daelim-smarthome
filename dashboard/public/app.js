const $ = (id) => document.getElementById(id);
const icon = (name) => '<i data-lucide="' + name + '"></i>';
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const drawIcons = () => lucide.createIcons();
const demo = ["거실", "주방", "안방", "서재", "현관"].map((room, id) => ({
  room,
  name: "메인 조명",
  id,
  on: [true, true, false, false, true][id],
}));
let state = { phase: "demo" },
  page = "home",
  historyList = [],
  filter = "전체",
  busy = false,
  updated = "",
  timer;
const dialog = document.querySelector("dialog");
const isLive = () => state.phase === "live";
const items = () => (isLive() ? state.lights : demo);
const time = () => new Date().toTimeString().slice(0, 8);
const notify = (s) => {
  clearTimeout(timer);
  $("toast").textContent = s;
  $("toast").className = "show";
  timer = setTimeout(() => ($("toast").className = ""), 3200);
};
const roomIcon = (name) =>
  /거실/.test(name)
    ? "sofa"
    : /주방/.test(name)
      ? "cooking-pot"
      : /안방|침실/.test(name)
        ? "bed-double"
        : /서재/.test(name)
          ? "book-open"
          : /현관/.test(name)
            ? "door-closed"
            : "lamp";
function lightRow(l) {
  const status = l.on === null ? "상태 미확인" : l.on ? "켜짐" : "꺼짐";
  return (
    '<button class="row ' +
    (l.on ? "on" : "") +
    '" data-id="' +
    l.id +
    '" role="switch" aria-checked="' +
    !!l.on +
    '" ' +
    (l.on === null ? "disabled" : "") +
    '><span class="ico">' +
    icon(roomIcon(l.room)) +
    '</span><span class="label">' +
    esc(l.room) +
    "<small>" +
    esc(l.name) +
    '</small></span><span class="status">' +
    status +
    '</span><span class="toggle"></span></button>'
  );
}
function render() {
  const all = items(),
    lit = all.filter((l) => l.on).length;
  $("date").textContent = new Date().toLocaleDateString("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "long",
  });
  $("title").innerHTML =
    page === "home"
      ? '우리 집 <span class="count">' +
        icon("lightbulb") +
        lit +
        " / " +
        all.length +
        " 켜짐</span>"
      : page === "lights"
        ? "전체 조명"
        : page === "devices"
          ? "기기 제어"
          : page === "monitor"
            ? "생활 · 알림"
            : "활동 기록";
  $("badge").innerHTML = "<b></b>" + (isLive() ? "연결됨" : "데모 모드");
  $("badge").className = isLive() ? "connected" : "";
  $("account").innerHTML =
    icon(isLive() ? "unplug" : "plug") +
    (isLive() ? "연결 해제" : "내 집 연결");
  $("sync").textContent = isLive() ? updated + " 조회" : "";
  $("refresh").hidden = !isLive();
  $("off").hidden =
    page === "devices" || page === "history" || page === "monitor";
  $("off").disabled = !lit;
  $("foot").textContent = isLive()
    ? "30초마다 상태 조회"
    : "가상 기기로 체험 중";
  document
    .querySelectorAll("nav button")
    .forEach((b) => b.classList.toggle("active", b.dataset.page === page));
  const list = '<div class="rows">' + all.map(lightRow).join("") + "</div>";
  const top =
    '<div class="head"><h2>공간별 조명</h2><button data-page="lights">전체 보기 ' +
    icon("chevron-right") +
    "</button></div>";
  const controls =
    '<div class="presets"><button data-mode="all">' +
    icon("sun") +
    '전체 켜기</button><button data-mode="select">' +
    icon("list-checks") +
    '선택 제어</button><button data-page="history">' +
    icon("history") +
    "최근 기록</button></div>";
  let body = "";
  if (page === "home") {
    const summary =
      '<article class="summary"><div class="head"><h2>조명 현황</h2>' +
      icon("lightbulb") +
      '</div><div class="dial" style="--ratio:' +
      (lit / Math.max(1, all.length)) * 360 +
      'deg"><div><strong>' +
      lit +
      "</strong> / " +
      all.length +
      "<small>켜진 조명</small></div></div><p>꺼짐 " +
      all.filter((l) => l.on === false).length +
      "  ·  미확인 " +
      all.filter((l) => l.on === null).length +
      "</p></article>";
    const floor =
      '<article class="floor"><div class="head"><h2>우리 집 평면도</h2><span class="tag">예시 구조</span></div>' +
      (!isLive() ? plan(all) : "") +
      '<div class="legend"><b></b>켜짐 <b></b>꺼짐</div></article>';
    body =
      '<div class="grid">' +
      (isLive() ? summary : floor) +
      '<article class="devices">' +
      top +
      list +
      "</article></div>" +
      controls;
    body =
      '<article class="lift" id="lift">' +
      liftCard() +
      "</article>" +
      body
        .replace('data-page="history"', 'data-page="devices"')
        .replace("최근 기록", "기기 제어");
  } else if (page === "devices") {
    body =
      '<article class="lift" id="lift">' +
      liftCard() +
      '</article><div class="appliances">' +
      (devices().map(panel).join("") ||
        "<p>추가로 제어할 기기가 없습니다.</p>") +
      "</div>";
  } else if (page === "monitor") {
    body = monitorPage();
  } else if (page === "lights") {
    body =
      '<div class="filters">' +
      ["전체", "켜짐", "꺼짐", "미확인"]
        .map(
          (s) =>
            '<button class="' +
            (s === filter ? "active" : "") +
            '" data-filter="' +
            s +
            '">' +
            s +
            "</button>",
        )
        .join("") +
      '</div><article class="catalog">' +
      (all
        .filter(
          (l) =>
            filter === "전체" ||
            l.on === { 켜짐: true, 꺼짐: false, 미확인: null }[filter],
        )
        .map(lightRow)
        .join("") || "<p>해당 조명이 없습니다.</p>") +
      "</article>" +
      controls;
  } else {
    body =
      '<article class="history">' +
      (historyList
        .map(
          (h) =>
            "<div>" +
            icon("lightbulb") +
            esc(h.label) +
            "<time>" +
            h.time +
            "</time></div>",
        )
        .join("") ||
        "<p>이 화면에서 조작한 기기 기록이 여기에 표시됩니다.</p>") +
      "</article>";
  }
  $("content").innerHTML = body;
  drawIcons();
}
// Independent of the HttpOnly cookie. Never put account credentials in browser storage.
const tabNonce = sessionStorage.getItem("onhome-tab") || crypto.randomUUID();
sessionStorage.setItem("onhome-tab", tabNonce);
async function request(action, data = {}) {
  const r = await fetch("/api/" + action, {
    method: "POST",
    mode: "same-origin",
    redirect: "error",
    headers: { "Content-Type": "application/json", "X-Onhome-Tab": tabNonce },
    body: JSON.stringify({ ...data, revision: state.revision }),
  });
  const obj = await r.json();
  if (r.status === 401) {
    resetMonitor();
    state = { phase: "demo" };
    historyList = [];
    closeModal();
    render();
  }
  if (!r.ok) throw Error(obj.error || "연결을 확인해 주세요.");
  return obj;
}
async function run(fn) {
  if (busy) return;
  busy = true;
  document.body.classList.add("busy");
  $("alert").textContent = "";
  $("submit").disabled = true;
  try {
    await fn();
  } catch (e) {
    const msg =
      e.message === "Failed to fetch"
        ? "로컬 서버 연결을 확인하세요."
        : e.message;
    if (dialog.open) $("error").textContent = msg;
    else $("alert").textContent = msg;
  } finally {
    busy = false;
    document.body.classList.remove("busy");
    $("submit").disabled = false;
  }
}
function modal(title, content, ok, submit) {
  $("dialogbody").innerHTML =
    "<h2>" + title + "</h2>" + content + '<p id="error" role="alert"></p>';
  $("submit").textContent = ok;
  $("form").onsubmit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    e.target
      .querySelectorAll('input[type="password"],input[name="pin"]')
      .forEach((input) => (input.value = ""));
    run(() => submit(data));
  };
  if (!dialog.open) dialog.showModal();
  dialog.querySelector("input")?.focus();
}
function closeModal() {
  dialog.close();
  $("dialogbody").replaceChildren();
}
async function session(action, data) {
  const before = isLive();
  state = await request(action, data);
  if (state.phase === "pin")
    return modal(
      "월패드 인증",
      '<p>로그인 시작 후 3분 안에 월패드 인증번호를 입력하세요. 3회 실패하면 다시 로그인해야 합니다.</p><input name="pin" aria-label="인증번호" placeholder="인증번호" autocomplete="one-time-code" required>',
      "인증하기",
      (d) => session("verify", d),
    );
  if (state.phase === "review")
    return modal(
      "우리 집 기기 확인",
      '<p>등록한 세대의 기기 목록과 일치할 때만 제어를 시작하세요.</p><div class="review">' +
        [...state.lights, ...state.devices.filter((d) => d.type !== "light")]
          .map((l) => "<div>" + esc(l.room) + " · " + esc(l.name) + "</div>")
          .join("") +
        "</div>",
      "제어 시작",
      () => session("confirm"),
    );
  closeModal();
  if (before !== isLive()) {
    resetMonitor();
    watching = false;
    lastArrival = 0;
    historyList = [];
    page = "home";
    filter = "전체";
  }
  updated = time();
  render();
}
$("account").onclick = () =>
  isLive()
    ? modal(
        "연결 해제",
        "<p>이 브라우저의 대시보드 연결과 화면 기록을 지웁니다.</p>",
        "연결 해제",
        () => session("disconnect"),
      )
    : modal(
        "내 집 연결",
        '<p>Smart eLife 세대원 계정으로 로그인하세요. 같은 계정으로 사용 중인 앱이 로그아웃될 수 있습니다.</p><label>이메일<input type="email" name="email" autocomplete="username" required></label><label>비밀번호<input type="password" name="password" autocomplete="current-password" required></label><small>맥북의 로컬 서버에서 처리하며 비밀번호를 파일에 저장하지 않습니다.</small>',
        "로그인",
        (d) => session("login", d),
      );
function cancel() {
  if (videoOpen) {
    stopViewer();
    return;
  }
  if (busy) return;
  if (["pin", "review"].includes(state.phase)) run(() => session("disconnect"));
  else closeModal();
}
$("cancel").onclick = cancel;
dialog.oncancel = (e) => {
  e.preventDefault();
  cancel();
};
async function change(ids, on, label) {
  if (isLive()) {
    state = await request("switch", { ids, on });
    updated = time();
  } else ids.forEach((i) => (demo[i].on = on));
  const done = ids.every((i) => items()[i].on === on);
  const description =
    label + " · " + (on ? "켜기" : "끄기") + (done ? "" : " (상태 확인 필요)");
  historyList.unshift({ label: description, time: time() });
  historyList.length = Math.min(historyList.length, 100);
  closeModal();
  render();
  notify(
    done ? description : "상태가 아직 일치하지 않습니다. 새로고침해 주세요.",
  );
}
function group(mode) {
  const select = mode === "select",
    on = mode === "all";
  const target = items().filter(
    (l) => l.on !== null && (select || l.on !== on),
  );
  if (!target.length) return notify("변경할 수 있는 조명이 없습니다.");
  const title = select ? "선택 제어" : on ? "전체 켜기" : "전체 끄기";
  modal(
    title,
    (select
      ? '<div class="review">' +
        target
          .map(
            (l) =>
              '<label><input type="checkbox" value="' +
              l.id +
              '">' +
              esc(l.room + " " + l.name) +
              "</label>",
          )
          .join("") +
        '</div><select name="power" aria-label="전원"><option value="on">켜기</option><option value="off">끄기</option></select>'
      : "<p>조명 " +
        target.length +
        "개를 " +
        (on ? "켤까요?" : "끌까요?") +
        "</p>") +
      (isLive()
        ? "<small>단계형 조명은 같은 방의 다른 조명도 함께 바뀔 수 있습니다.</small>"
        : ""),
    "적용",
    (d) => {
      const ids = select
        ? [...dialog.querySelectorAll("input:checked")].map((i) =>
            Number(i.value),
          )
        : target.map((l) => l.id);
      if (!ids.length) throw Error("조명을 선택하세요.");
      return change(
        ids,
        select ? d.power === "on" : on,
        (select ? "선택" : "전체") + " 조명 " + ids.length + "개",
      );
    },
  );
}
$("off").onclick = () => group("off");
$("refresh").onclick = () => run(() => session("refresh"));
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || busy || dialog.open) return;
  const { page: p, id, mode, filter: f } = b.dataset;
  if (p) {
    page = p;
    filter = "전체";
    render();
  }
  if (f) {
    filter = f;
    render();
  }
  handleDevices(b);
  handleMonitor(b);
  if (mode) group(mode);
  if (id !== undefined) {
    const l = items()[+id];
    run(() => change([+id], !l.on, l.room + " " + l.name));
  }
});
run(() => session("state"));
setInterval(() => {
  if (isLive() && !busy && !document.hidden && !dialog.open)
    run(() => session("refresh"));
}, 30000);
