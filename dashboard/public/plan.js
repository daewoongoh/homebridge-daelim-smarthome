// Sample apartment, measured in drawing units. Furniture and walls share a projection.
function plan(lights) {
  const point = (x, y, z = 0) => [
    235 + 0.93 * x - 0.55 * y,
    62 + 0.29 * x + 0.6 * y - z,
  ];
  let s =
    '<svg viewBox="0 0 800 505" aria-hidden="true"><defs><radialGradient id="sun"><stop stop-color="#ffd586" stop-opacity=".96"/><stop offset="1" stop-color="#ffac51" stop-opacity="0"/></radialGradient><filter id="shadow" x="-40%" y="-50%" width="190%" height="220%"><feGaussianBlur stdDeviation="15"/></filter></defs>';
  function poly(points, fill, extra = "") {
    s +=
      '<polygon points="' +
      points.map((p) => point(...p).join(",")).join(" ") +
      '" fill="' +
      fill +
      '" ' +
      extra +
      "/>";
  }
  function rect(x, y, w, d, z, c, extra) {
    poly(
      [
        [x, y, z],
        [x + w, y, z],
        [x + w, y + d, z],
        [x, y + d, z],
      ],
      c,
      extra,
    );
  }
  function box(x, y, w, d, z, h, c, side = "#474958", front = "#616473") {
    poly(
      [
        [x, y + d, z],
        [x + w, y + d, z],
        [x + w, y + d, z + h],
        [x, y + d, z + h],
      ],
      front,
    );
    poly(
      [
        [x + w, y, z],
        [x + w, y + d, z],
        [x + w, y + d, z + h],
        [x + w, y, z + h],
      ],
      side,
    );
    rect(x, y, w, d, z + h, c);
  }
  const wall = (x, y, w, d, h = 46) =>
    box(x, y, w, d, 0, h, "#c0c1cc", "#565865", "#858793");
  const wood = (x, y, w, d, h) =>
    box(x, y, w, d, 0, h, "#c8a98a", "#765f54", "#987c6a");
  function disk(x, y, z, r, c) {
    const [cx, cy] = point(x, y, z);
    s +=
      '<ellipse cx="' +
      cx +
      '" cy="' +
      cy +
      '" rx="' +
      r +
      '" ry="' +
      r * 0.66 +
      '" fill="' +
      c +
      '"/>';
  }
  function plant(x, y) {
    disk(x, y, 1, 15, "#0003");
    box(x - 7, y - 7, 15, 15, 1, 16, "#49392e", "#a2988c", "#dcd6cb");
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4;
      disk(
        x + Math.sin(a) * 10,
        y + Math.cos(a) * 10,
        21 + i,
        7,
        ["#55796b", "#82a58a", "#406c61"][i % 3],
      );
    }
  }
  const rooms = [
    [0, 178, 309, 212, 155, 287],
    [0, 0, 308, 178, 162, 91],
    [380, 177, 200, 213, 483, 279],
    [380, 0, 200, 177, 485, 85],
    [308, 0, 72, 390, 343, 189],
  ];
  rect(2, 5, 596, 397, -20, "#0009", 'filter="url(#shadow)"');
  box(0, 0, 580, 390, -16, 16, "#656576", "#343440", "#494958");
  rooms.forEach(([x, y, w, d, cx, cy], i) => {
    rect(x, y, w, d, 0, lights[i].on ? "#b39165" : "#656878");
    for (let j = 0; j < d; j += 12) rect(x, y + j, w, 1, 0, "#18152220");
    if (lights[i].on) rect(x, y, w, d, 0, "url(#sun)");
  });
  wall(0, 0, 580, 8);
  wall(0, 0, 8, 390);
  for (let x of [42, 440]) {
    box(x, 8, 106, 3, 12, 29, "#edf0ff", "#798fa5", "#8eabc2");
    wall(x + 51, 8, 3, 3, 41);
  }
  // Kitchen with worktop, sink, hob and dining table
  wood(9, 9, 256, 41, 29);
  box(8, 8, 259, 44, 29, 4, "#d9d6cd");
  rect(64, 14, 52, 29, 34, "#818997");
  rect(68, 17, 44, 23, 34, "#525869");
  rect(175, 12, 55, 32, 34, "#252735");
  for (const x of [188, 211]) disk(x, 29, 35, 9, "#656575");
  box(267, 10, 38, 44, 0, 62, "#d9dde3");
  for (const x of [95, 156])
    for (const y of [74, 151]) box(x, y, 32, 26, 0, 16, "#9d8777");
  wood(76, 102, 137, 52, 24);
  disk(107, 127, 26, 10, "#f2e6d7");
  disk(181, 127, 26, 10, "#f2e6d7");
  plant(29, 140);
  wall(305, 0, 7, 102);
  wall(376, 0, 7, 134);
  wall(377, 172, 203, 7);
  wood(425, 12, 125, 40, 26);
  box(458, 28, 54, 6, 26, 30, "#b4b2ac", "#393942", "#242433");
  box(469, 54, 35, 35, 0, 17, "#9f9fab");
  box(469, 85, 35, 6, 0, 36, "#797c8c");
  wood(551, 55, 25, 109, 37);
  plant(408, 35);
  // Living room
  rect(61, 215, 187, 137, 1, "#dfd4be80");
  rect(67, 221, 175, 125, 2, "#fff4dc3d");
  box(15, 216, 58, 143, 0, 13, "#aca9a5");
  for (let y of [220, 266, 312])
    box(22, y, 50, 43, 13, 9, "#ece6dd", "#aca9aa", "#b9b3af");
  box(12, 214, 13, 146, 0, 41, "#dfd8d1", "#beb8b1");
  for (const y of [212, 351]) box(15, y, 60, 10, 0, 29, "#ded9d4");
  box(73, 310, 52, 50, 0, 21, "#ddd6cd", "#9f9994", "#b4aca6");
  wood(144, 244, 50, 77, 16);
  disk(170, 267, 18, 9, "#ece8e2");
  wood(271, 219, 29, 123, 19);
  box(287, 231, 5, 99, 19, 47, "#282634", "#171721", "#1f222f");
  plant(279, 363);
  wall(375, 224, 8, 166);
  wood(313, 13, 55, 25, 32);
  for (let j = 0; j < 4; j++) rect(313, 275 + j * 20, 55, 1, 1, "#dfd4be88");
  // Bedroom
  rect(419, 224, 144, 136, 1, "#fff8e73d");
  wood(430, 203, 126, 133, 13);
  box(430, 203, 126, 130, 13, 10, "#eee7dd", "#ccc5bf", "#aea59e");
  box(431, 244, 124, 89, 23, 4, "#a5a3af");
  rect(431, 246, 124, 13, 28, "#c7c5cf");
  for (const x of [438, 498])
    box(x, 210, 48, 25, 23, 7, "#fff9ed", "#d7cbb9", "#d7cbb9");
  wood(390, 192, 31, 34, 24);
  disk(405, 208, 32, 11, "#fff0c2");
  plant(556, 365);
  wall(574, 0, 6, 390, 13);
  wall(0, 384, 304, 6, 13);
  wall(378, 384, 202, 6, 13);
  s += "</svg>";
  return (
    '<div class="plan">' +
    s +
    rooms
      .map((r, i) => {
        const [x, y] = point(r[4], r[5], 19);
        return (
          '<button class="marker ' +
          (lights[i].on ? "lit" : "") +
          '" data-id="' +
          i +
          '" style="left:' +
          x / 8 +
          "%;top:" +
          y / 5.05 +
          '%" aria-pressed="' +
          lights[i].on +
          '"><b></b>' +
          lights[i].room +
          "</button>"
        );
      })
      .join("") +
    "</div>"
  );
}
