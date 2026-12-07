import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";
import { startApi } from "../src/server";
import { connect } from "../src/db/connection";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { players, workshops } from "../src/db/schema";
import { expandRoom } from "../src/v2/layout";
import { eq } from "drizzle-orm";
import { createHash } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw Error("Укажите отдельную тестовую базу в TEST_DATABASE_URL");
const db = connect(url);
await migrate(db.db, { migrationsFolder:"drizzle" });
const api = startApi(url,0);
const owners: string[] = [];
const browser = await chromium.launch({ channel:"chrome",args:["--enable-unsafe-swiftshader"] });
const folder = "docs/screenshots/workshop";
await mkdir(folder,{recursive:true});
try {
  for (const [width,height] of [[360,640],[390,844],[430,932]]) {
    const ctx = await browser.newContext({ viewport:{width,height}, hasTouch:true,isMobile:true, deviceScaleFactor:1 });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", e=>errors.push(e.message));
    const keys: string[] = [];
    page.on("request", r=>{if(r.url().endsWith("/v2/commands")) keys.push(r.headers()["idempotency-key"]);});
    await page.goto(new URL("workshop",api.url).href);
    const collect = page.getByRole("button",{name:"Собрать кредиты"});
    await collect.waitFor();
    const token = await page.evaluate(()=>localStorage.getItem("mining.workshop.token")!);
    owners.push(createHash("sha256").update(token).digest("hex"));
    const shot = (phase:string)=>page.screenshot({path:folder+"/"+width+"-"+phase+".png"});
    assert.equal(await page.getByTestId("power").textContent(),"2/4");
    await shot("start");
    if (width===390) {
      await page.route("**/api/v2/commands",async route=>{
        assert((await route.fetch()).ok());
        await route.abort();
      },{times:1});
      await collect.tap();
      await page.getByRole("button",{name:"Повторить запрос"}).tap();
    } else await collect.tap();
    await page.getByText("Выберите место для монтажа").waitFor();
    assert.equal(await page.getByTestId("credits").textContent(),"12");
    if (width===390) assert.equal(keys[0],keys[1]);
    if (width===390) {
      await page.getByRole("button",{name:"Строительство",exact:true}).tap();
      await shot("menu");
      await page.getByRole("dialog").getByRole("button",{name:/Осевой кулер/}).tap();
    }
    const cellSize=Math.min(width*.32,height*.137);
    const centerY=height*.76-1.5*cellSize;
    await page.touchscreen.tap(width/2,centerY);
    const install=page.getByRole("button",{name:"Установить кулер"});
    await install.waitFor();
    if (width===390) await shot("preview");
    await install.tap();
    await page.getByText("Риг стабилизирован").waitFor();
    assert.equal(await page.getByTestId("power").textContent(),"3/4");
    assert.equal(await page.getByTestId("credits").textContent(),"0");
    await page.waitForTimeout(700);
    await shot("stable");
    const cdp=await ctx.newCDPSession(page);
    const touch=(type:"touchStart"|"touchMove"|"touchEnd",points:{x:number;y:number}[])=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:points});
    await touch("touchStart",[{x:width/2-20,y:centerY},{x:width/2+20,y:centerY}]);
    await touch("touchMove",[{x:width/2-35,y:centerY},{x:width/2+35,y:centerY}]);
    await touch("touchEnd",[]);
    assert(Number(await page.locator("canvas").getAttribute("data-zoom"))>1);
    await touch("touchStart",[{x:width/2,y:centerY}]);
    await touch("touchMove",[{x:width/2+25,y:centerY+20}]);
    await touch("touchEnd",[]);
    assert.equal(await page.getByLabel("Выбрать клетку").inputValue(),"4");
    await page.touchscreen.tap(width/2+25,centerY+20);
    assert.equal(await page.getByLabel("Выбрать клетку").inputValue(),"4");
    const resume=page.waitForRequest(r=>r.url().endsWith("/v2/workshop"));
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await resume;
    await page.reload();
    await page.getByText("Риг стабилизирован").waitFor();
    await page.getByLabel("Выбрать клетку").selectOption("4");
    await page.getByRole("button",{name:"Выключить"}).waitFor();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.documentElement.scrollHeight<=innerHeight));
    assert.deepEqual(errors,[]);
    if (width===390) {
      const owner=owners.at(-1)!;
      const [row]=await db.db.select().from(workshops).where(eq(workshops.owner,owner));
      const expanded=expandRoom(row.state,{width:5,height:4});
      await db.db.update(workshops).set({state:expanded}).where(eq(workshops.owner,owner));
      await page.reload();
      await page.getByLabel("Поле мастерской, 5 на 4").waitFor();
      assert.equal(await page.getByLabel("Выбрать клетку").locator("option").count(),20);
      const side=Math.min(width*.96/5,height*.411/4);
      await page.touchscreen.tap(width/2+2*side,height*.76-side/2);
      assert.equal(await page.getByLabel("Выбрать клетку").inputValue(),"19");
      await shot("rectangular");
      assert.deepEqual(errors,[]);
    }
    console.log(width+"×"+height+" — сбор, монтаж, стабилизация, жесты и восстановление прошли.");
    await ctx.close();
  }
} finally {
  await browser.close(); await api.stop();
  for (const owner of owners) await db.db.delete(players).where(eq(players.owner,owner));
  await db.close();
}
