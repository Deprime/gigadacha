// Pixel drawings use a shared palette so the leaves, soil and machinery belong to the same garden.
const palette: Record<string, string> = {
  x:"#344635", g:"#568637", l:"#9cbd54", L:"#c8d77d", d:"#87623a",
  b:"#ca904f", h:"#f3cb78", s:"#726f57", t:"#b2af84", e:"#e3deb0",
  c:"#47a29c", C:"#a6f2c8", r:"#dc7956",
};
const shapes = {
  potato: [
    "    xx      xxx   ", "   xlgx    xLlgx  ", "   xllgx  xllggx  ",
    "    xggx  xgggx   ", " xxx xggx xgxx    ", "xLllgxxgxggx xxx  ",
    " xllggxxggxxgllgx ", "  xxggggxgggggxx  ", "    xxxxgxxxxxx   ",
    "   xxhhbxxhhbxx   ", "  xhhbhbbxhbhbbx  ", "  xhbCbbdxbbCbdx  ",
    "   xbbbddxdbddx   ", "    xdddx xxddx   ", "     xxx    xx    ",
  ],
  sprout: ["       xxx     ","      xllgx    ","  xxx xlgx     "," xllgxxgx      ","  xxggxgx      ","    xxxgx      ","       gx      ","    xddbdx     "],
  computer: [
    "         xx       ","     xxxxrx       ","     x    x       ","   xxxxxxxxxxx    ",
    "   xeeeeeeettxx   ","   xtxxxxxxxxsx   ","   xtxccccccxsx   ","   xtxcCCcCcxsx   ",
    "   xtxccCcccxsx   ","   xtxxxxxxxxsx   ","   xttttrtggtsx   ","    xxxxxxxxxx    ",
    "  xxeetetetettxx  "," xetettetetettsxx "," xssssssssssssssx ","  xxxxxxxxxxxxxx  ",
  ],
};
export function sprite(name: keyof typeof shapes) {
  const canvas = document.createElement("canvas");
  canvas.width = 20;
  canvas.height = 18;
  const context = canvas.getContext("2d")!;
  const rows = shapes[name];
  rows.forEach((row, y) => [...row].forEach((pixel, x) => {
    if (palette[pixel]) {
      context.fillStyle = palette[pixel];
      context.fillRect(x + 1, y + 17 - rows.length, 1, 1);
    }
  }));
  return canvas.toDataURL();
}
