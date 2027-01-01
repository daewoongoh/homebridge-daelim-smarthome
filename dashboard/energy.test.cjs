const { test } = require("node:test");
const assert = require("node:assert/strict");
const { inspectPage, diagnose } = require("./energy.cjs");
test("diagnostics exclude inactive content, private values and login screens", () => {
  const inspect = (html) => inspectPage({ status: 200, html });
  assert.equal(
    inspect(
      '<script>전기 20 kWh</script><div hidden>난방</div><p style="display:none">150원</p>',
    ).status,
    "정적 화면에서 확인 불가",
  );
  assert.equal(inspect('<input type="password">').status, "로그인 필요");
  assert.deepEqual(
    inspect("<p>수도 12.3 m&sup3;</p><p>관리비 100,000원</p>").units,
    ["㎥", "원"],
  );
  assert.deepEqual(inspect("<p>전기 사용량 0 kWh</p>").units, ["kWh"]);
});
test("failures on one page do not affect the other or reveal raw errors", async () => {
  const result = await diagnose({
    dashboardUsagePage: async (key) => {
      if (key === "energy") throw Error("secret");
      return { status: 403, html: "private" };
    },
  });
  assert.match(result.pages[0].status, /실패/);
  assert.match(result.pages[1].status, /권한/);
  assert.doesNotMatch(JSON.stringify(result), /secret|private/);
});
