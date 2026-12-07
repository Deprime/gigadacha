import { chromium } from "playwright-core";
import { strict as assert } from "node:assert";
import { catalog } from "../src/catalog";

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 }, hasTouch: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(process.env.GAME_URL ?? "http://127.0.0.1:3000");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Собрать урожай").waitFor();
  assert.equal(await page.locator(".plot").count(), 9);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert((await button("Собрать урожай").boundingBox())!.y < 594);
  await button("Собрать урожай").tap();
  await button("Запустить вычисление").tap();
  await page.getByRole("button", { name: /Вычисление ·/ }).waitFor();
  await page.reload();
  await button("Забрать хеш").tap({ timeout: catalog.computer.durationMs + 10000 });
  await button("Клетка 7, свободно").tap();
  await button("Посадить грядку").tap();
  await page.getByText("✓ Вторая грядка посажена").waitFor();
  await page.reload();
  await button("Клетка 7, Хеш-картофель").waitFor();
  assert.equal(await page.getByRole("button", { name: /Клетка .*Хеш-картофель/ }).count(), 2);
  assert.deepEqual(await page.locator(".wallet b").allTextContents(), ["0", "0"]);
  assert.deepEqual(errors, []);
  console.log("Chrome 360×640: две грядки, пустой кошелёк, состояние сохранено.");
} finally {
  await browser.close();
}
