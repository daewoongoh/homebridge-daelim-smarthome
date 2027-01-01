const { parse } = require("parse5");
const skip = new Set([
  "script",
  "style",
  "template",
  "noscript",
  "head",
  "svg",
  "nav",
  "footer",
  "header",
  "input",
  "select",
  "textarea",
  "button",
]);
// Never execute remote scripts or retain page HTML. Only return known labels and units.
function inspectPage({ status, html }) {
  if (status === 401 || status === 403)
    return { status: "권한 또는 로그인 확인 필요" };
  if (status !== 200) return { status: "조회 실패 (HTTP " + status + ")" };
  const nodes = [parse(html)],
    parts = [];
  while (nodes.length) {
    const node = nodes.pop();
    if (node.attrs?.some((a) => a.name === "type" && a.value === "password"))
      return { status: "로그인 필요" };
    if (
      skip.has(node.tagName) ||
      node.attrs?.some(
        (a) =>
          a.name === "hidden" ||
          (a.name === "aria-hidden" && a.value === "true") ||
          (a.name === "style" &&
            /display\s*:\s*none|visibility\s*:\s*hidden/i.test(a.value)),
      )
    )
      continue;
    if (node.nodeName === "#text") parts.push(node.value);
    for (let i = (node.childNodes?.length || 0) - 1; i >= 0; i--)
      nodes.push(node.childNodes[i]);
  }
  const text = parts.join(" ").replace(/\s+/g, " ").trim();
  if (/^(requireLoginForAjax|accountError2)$|로그인(이| 후) 필요/.test(text))
    return { status: "로그인 필요" };
  const labels = [
    "전기",
    "전력",
    "수도",
    "수도광열",
    "가스",
    "난방",
    "온수",
    "급수",
    "관리비",
    "에너지",
    "사용량",
    "검침",
    "청구",
    "일별",
    "월별",
    "연도별",
    "전월",
    "전년",
  ].filter((k) => text.includes(k));
  const values = new Set();
  for (const match of text.matchAll(
    /(?:^|[^\d.])\d{1,12}(?:,\d{3})*(?:\.\d+)?\s*(kwh|kw|wh|w|m³|㎥|m3|Gcal|Mcal|MJ|원)(?![a-zA-Z가-힣])/gi,
  )) {
    const key = match[1].toLowerCase();
    values.add(
      {
        kwh: "kWh",
        kw: "kW",
        wh: "Wh",
        w: "W",
        "m³": "㎥",
        m3: "㎥",
        gcal: "Gcal",
        mcal: "Mcal",
        mj: "MJ",
      }[key] || match[1],
    );
  }
  return {
    status: values.size
      ? "수치와 단위 확인"
      : labels.length
        ? "항목명만 확인"
        : "정적 화면에서 확인 불가",
    labels,
    units: [...values],
  };
}
async function diagnose(client) {
  const pages = [];
  for (const key of ["energy", "charge"]) {
    try {
      pages.push(inspectPage(await client.dashboardUsagePage(key)));
    } catch {
      pages.push({ status: "조회 실패 · 연결 또는 리디렉션 확인 필요" });
    }
  }
  return { pages, time: Date.now() };
}
module.exports = { diagnose, inspectPage };
