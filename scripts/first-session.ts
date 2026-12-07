import { apply, createFarm } from "../src/economy";
import { catalog } from "../src/catalog";

const { start, computer } = catalog;
let farm = createFarm(0);
farm = apply(farm, { kind: "collect", cell: start.bed }, 0);
console.log("Первый урожай", farm.wallet);
farm = apply(farm, { kind: "start", cell: start.computer }, 0);
farm = apply(farm, { kind: "claim", cell: start.computer }, computer.durationMs);
console.log("Готовая партия", farm.wallet);
const plot = farm.cells.indexOf(null);
farm = apply(farm, { kind: "plant", cell: plot }, farm.time);
console.log("Вторая грядка", { cell: plot, wallet: farm.wallet });
const morning = farm.time + 12 * 60 * 60 * 1000;
for (const cell of [start.bed, plot]) farm = apply(farm, { kind: "collect", cell }, morning);
console.log("После ночного сбора", farm.wallet);
