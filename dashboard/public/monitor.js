let visitorList = null,
  videoOpen = false,
  latestNotice = "",
  videoTimer,
  frameBusy = false;
const sampleMonitor = {
  push: false,
  air: [
    {
      name: "거실",
      temp: 23,
      humi: 45,
      pm10: 21,
      pm25: 9,
      co2: 658,
      vocs: 103,
    },
  ],
  doors: [{ status: "close", battery: 81 }],
  notices: [
    {
      kind: "차량 입출차",
      text: "등록 차량이 입차했습니다.",
      time: Date.now() - 720000,
    },
    {
      kind: "공동현관",
      text: "공동현관 출입이 감지되었습니다.",
      time: Date.now() - 960000,
    },
  ],
};
let usage = null;
function resetMonitor() {
  usage = null;
  visitorList = null;
  videoOpen = false;
  latestNotice = "";
  clearTimeout(videoTimer);
}
function monitorPage() {
  const m = isLive() ? state.monitor : sampleMonitor;
  const button = (action, text) =>
    '<button data-monitor="' + action + '">' + text + "</button>";
  const head = (i, title) => "<h2>" + icon(i) + title + "</h2>";
  const entries = m.notices
    .map(
      (n) =>
        "<section><strong>" +
        esc(n.kind) +
        "</strong><time>" +
        new Date(n.time).toLocaleTimeString("ko-KR") +
        "</time><small>" +
        esc(n.text) +
        "</small></section>",
    )
    .join("");
  const labels = {
    temp: "온도 °C",
    humi: "습도 %",
    pm10: "미세먼지",
    pm25: "초미세먼지",
    co2: "CO₂",
    vocs: "VOCs",
  };
  const air = m.air
    .map(
      (a) =>
        "<section><strong>" +
        esc(a.name) +
        '</strong><div class="readings">' +
        Object.entries(labels)
          .map(
            ([key, label]) =>
              "<div><small>" +
              label +
              "</small>" +
              esc(a[key] ?? "—") +
              "</div>",
          )
          .join("") +
        "</div></section>",
    )
    .join("");
  const door = m.doors
    .map(
      (d) =>
        "<section>세대현관 · " +
        ({ open: "열림", close: "닫힘" }[d.status] || "상태 미확인") +
        "<small>도어록 배터리 " +
        (d.battery === null ? "미확인" : d.battery + "%") +
        "</small></section>",
    )
    .join("");
  const visits = visitorList
    ?.map((v, i) =>
      button("photo" + i, esc(v.door + " · " + v.date) + " " + icon("image")),
    )
    .join("");
  return (
    '<div class="monitor"><article class="usage">' +
    head("zap", "에너지 · 관리비") +
    "<p>서버가 보내는 화면에서 항목명과 숫자에 붙은 단위를 확인합니다.</p>" +
    button("usage", "제공 항목 확인") +
    (usage
      ? "<small>" +
        new Date(usage.time).toLocaleTimeString("ko-KR") +
        " 조회</small>" +
        usage.pages
          .map(
            (r, i) =>
              "<section><strong>" +
              (i ? "관리비" : "에너지 사용량") +
              " · " +
              esc(r.status) +
              "</strong><small>" +
              esc([...(r.labels || []), ...(r.units || [])].join(" · ")) +
              "</small></section>",
          )
          .join("") +
        "<small>앱에서 추가로 불러오는 값은 보이지 않을 수 있습니다. 수치가 있어도 실제 세대 검침값인지는 별도 확인이 필요합니다.</small>"
      : "") +
    "</article><article>" +
    head("video", "방문자 · 인터폰") +
    "<p>공동현관과 세대현관의 방문 사진을 확인합니다.</p>" +
    button("visitors", "방문 목록 조회") +
    button("live", "세대현관 실시간 보기") +
    (visits ?? "") +
    (visitorList && !visitorList.length
      ? "<p>최근 방문 기록이 없습니다.</p>"
      : "") +
    "</article><article>" +
    head("door-closed", "현관 상태") +
    (door || "<p>등록된 스마트 도어 정보가 없습니다.</p>") +
    button("door", "상태 새로고침") +
    "</article><article>" +
    head("wind", "실내 공기질") +
    (air ||
      "<p>" +
        (m.airTime
          ? "등록된 공기질 센서가 없습니다."
          : "온도, 습도와 공기질을 확인합니다.") +
        "</p>") +
    button("air", "공기질 조회") +
    (m.airTime
      ? "<small>최근 조회 " +
        new Date(m.airTime).toLocaleTimeString("ko-KR") +
        "</small>"
      : "") +
    "</article><article>" +
    head("bell", "출입 · 차량 알림") +
    "<p>대시보드에서 세대현관, 공동현관, 방문자와 차량 알림을 받습니다.</p>" +
    button("push", m.push ? "알림 수신 중지" : "알림 수신 시작") +
    (entries || "<small>수신한 알림이 없습니다.</small>") +
    "</article></div>"
  );
}
async function stopViewer() {
  const wasLive = videoOpen && isLive();
  videoOpen = false;
  clearTimeout(videoTimer);
  closeModal();
  if (wasLive) {
    const finish = async () => {
      while (frameBusy) await new Promise((resolve) => setTimeout(resolve, 50));
      state = await request("videoStop");
      render();
    };
    if (busy) await finish();
    else await run(finish);
  }
}
async function readFrame() {
  if (!videoOpen || frameBusy) return;
  frameBusy = true;
  try {
    const { frame } = await request("frame");
    if (!videoOpen) return;
    if (frame) {
      $("monitorImage").src = frame;
      $("viewerText").textContent = "세대현관 · 실시간";
    }
    videoTimer = setTimeout(readFrame, 200);
  } catch {
    if (videoOpen) {
      videoOpen = false;
      closeModal();
      notify("영상이 종료되었습니다.");
    }
  } finally {
    frameBusy = false;
  }
}
function awaitHiddenClose() {
  setTimeout(stopViewer, 50);
}
function showMedia(title, src, live = false) {
  videoOpen = live;
  modal(
    title,
    '<p id="viewerText">' +
      (src
        ? "방문 사진"
        : isLive()
          ? "영상을 기다리고 있습니다."
          : "데모에서는 실제 카메라를 연결하지 않습니다.") +
      '</p><img id="monitorImage" alt="현관 영상">',
    "닫기",
    () => (live ? stopViewer() : closeModal()),
  );
  if (src) $("monitorImage").src = src;
  if (live && isLive()) {
    if (document.hidden) awaitHiddenClose();
    else readFrame();
  }
}
function handleMonitor(b) {
  const action = b.dataset.monitor;
  if (!action) return;
  const real = isLive();
  if (action === "usage")
    return run(async () => {
      if (!real) return notify("내 집 연결 후 확인할 수 있습니다.");
      usage = null;
      render();
      usage = await request("usage");
      render();
    });
  if (action === "air" || action === "door")
    run(async () => {
      if (real) state = await request(action === "air" ? "air" : "refresh");
      else sampleMonitor.airTime = Date.now();
      render();
    });
  if (action === "visitors")
    run(async () => {
      visitorList = real
        ? (await request("visitors")).visitors
        : [{ door: "공동현관", date: "데모 방문 기록" }];
      render();
    });
  if (action.startsWith("photo"))
    run(async () => {
      const v = visitorList[Number(action.slice(5))];
      const src = real ? (await request("photo", { id: v.id })).image : null;
      showMedia(esc(v.door), src);
    });
  if (action === "live")
    modal(
      "세대현관 실시간 보기",
      "<p>" +
        (real
          ? "One Pass 서버에 계정 ID와 동·호수를 전달해 실제 인터폰 회선을 연결합니다. 최대 60초 동안 휴대폰 One Pass 모니터링을 함께 사용할 수 없습니다."
          : "데모 모드에서는 회선을 연결하지 않습니다.") +
        "</p>",
      "연결",
      async () => {
        if (real) state = await request("videoStart", { confirm: true });
        showMedia("세대현관", null, true);
      },
    );
  if (action === "push") {
    const stop = (real ? state.monitor : sampleMonitor).push;
    modal(
      stop ? "알림 수신 중지" : "알림 수신 시작",
      "<p>" +
        (stop
          ? "이 세션에서 알림 수신을 중지합니다. 계정의 앱 알림 설정은 유지됩니다."
          : real
            ? "Google Firebase에 임시 수신기를 등록하고 Smart eLife 계정의 차량·출입·도어록 알림을 켭니다. 휴대폰 알림 수신에 영향을 줄 수 있습니다."
            : "데모 알림만 사용합니다.") +
        "</p>",
      "확인",
      async () => {
        if (real)
          state = await request(stop ? "pushStop" : "pushStart", {
            confirm: true,
          });
        else sampleMonitor.push = !stop;
        closeModal();
        render();
      },
    );
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden && videoOpen) stopViewer();
});
setInterval(() => {
  if (
    !isLive() ||
    !state.monitor?.push ||
    busy ||
    dialog.open ||
    document.hidden
  )
    return;
  run(async () => {
    const m = await request("notices");
    state.monitor = m;
    if (m.notices[0] && latestNotice !== m.notices[0].id) {
      latestNotice = m.notices[0].id;
      notify(m.notices[0].kind + " 알림");
      if (page === "monitor") render();
    }
  });
}, 5000);
