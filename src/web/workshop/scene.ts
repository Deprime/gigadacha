import { Application, Assets, Container, Graphics, Sprite, Texture } from "pixi.js";
import type { Workshop } from "../../v2/workshop";
import benchUrl from "./art/workbench.webp";
import tileUrl from "./art/tile.webp";
import gpuUrl from "./art/gpu.webp";
import generatorUrl from "./art/generator.webp";
import coolerUrl from "./art/cooler.webp";
import rotorUrl from "./art/rotor.webp";
import creditUrl from "./art/credit.webp";

type Point = { x: number; y: number };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const midpoint = (a: Point, b: Point) => ({ x: (a.x+b.x)/2, y: (a.y+b.y)/2 });
const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.y-b.y);

export async function createScene(host: HTMLElement, select: (cell: number) => void) {
  const app = new Application();
  const low = matchMedia("(prefers-reduced-motion: reduce)").matches || navigator.hardwareConcurrency <= 4;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  await app.init({ preference: "webgl", autoDensity: true, antialias: true,
    resolution: Math.min(devicePixelRatio, low ? 1 : 2), background: 0xffc19b });
  let textures: Texture[];
  try {
    textures = await Promise.all([benchUrl,tileUrl,gpuUrl,generatorUrl,coolerUrl,rotorUrl,creditUrl].map(url => Assets.load<Texture>(url)));
  } catch (error) {
    app.destroy(true, { children: true });
    throw error;
  }
  const [bench,tile,gpu,generator,cooler,rotor,credit] = textures;
  const devices = { bench_generator: generator, desktop_gpu: gpu, axial_fan: cooler };
  host.appendChild(app.canvas);
  app.canvas.style.cssText = "display:block;touch-action:none;width:100%;height:100%";
  app.canvas.setAttribute("aria-label","Поле мастерской, 3 на 3");
  app.ticker.maxFPS = low ? 30 : 60;
  const wall = app.stage.addChild(new Sprite(bench));
  const desk = app.stage.addChild(new Graphics());
  const world = app.stage.addChild(new Container());
  const floor = world.addChild(new Container());
  const markings = world.addChild(new Graphics());
  const entities = world.addChild(new Container());
  const effects = app.stage.addChild(new Container());
  const tiles = Array.from({ length: 9 }, (_, i) => {
    const tileSprite = floor.addChild(new Sprite(tile));
    tileSprite.position.set(i % 3, Math.floor(i / 3));
    tileSprite.width = tileSprite.height = 1;
    const group = entities.addChild(new Container());
    group.position.set(i % 3 + .5, Math.floor(i / 3) + .89);
    const shadow = group.addChild(new Graphics().ellipse(0,-.02,.42,.065).fill({ color:0x133758,alpha:.36 }));
    const machine = group.addChild(new Sprite(gpu));
    machine.anchor.set(.5,1);
    const fan = group.addChild(new Sprite(rotor));
    fan.anchor.set(.5);
    return { group, machine, fan, shadow };
  });
  let state: Workshop | undefined, selected = 1, preview = false, pressed = -1;
  let zoom = 1, dx = 0, dy = 0, side = 0, top = 0;
  function camera() {
    const { width, height } = app.screen;
    const reach = 3 * side * (zoom - 1) / 2;
    dx = clamp(dx, -reach - side*.4, reach + side*.4);
    dy = clamp(dy, -reach - side*.4, reach + side*.4);
    world.scale.set(side*zoom);
    world.position.set((width-3*side*zoom)/2+dx, top-1.5*side*(zoom-1)+dy);
    app.canvas.dataset.zoom = zoom.toFixed(2);
  }
  function resize() {
    const w = Math.max(1,host.clientWidth), h = Math.max(1,host.clientHeight);
    app.renderer.resize(w,h);
    side = Math.min(w*.32,h*.137);
    top = h*.76-3*side;
    wall.position.set(0,h*.125);
    wall.width = w;
    wall.height = top-wall.y;
    desk.clear().rect(0,top,w,h-top).fill(0x74ade4)
      .rect(0,top,w,4).fill(0x457dae);
    for (let y=top+3*side+5;y<h;y+=12) {
      for (let x=2;x<w;x+=12) desk.ellipse(x,y,1.3,1).fill({color:0x3569ab,alpha:.32});
    }
    camera();
  }
  function draw() {
    if (!state) return;
    markings.clear();
    tiles.forEach(({group,machine,fan,shadow}, i) => {
      const cell = state!.cells[i];
      const ghost = preview && selected === i && !cell;
      const x = i%3, y = Math.floor(i/3);
      if (preview && !cell || selected === i) {
        const color = selected === i ? 0xffe994 : 0xb9fad7;
        markings.roundRect(x+.033,y+.033,.934,.934,.06)
          .fill({color,alpha:selected===i?.17:.09}).stroke({width:selected===i?.035:.018,color,alpha:.95});
      }
      group.visible = !!cell || ghost;
      if (!group.visible) return;
      const id = cell?.id ?? "axial_fan";
      machine.texture = devices[id];
      machine.height = .86;
      machine.width = .86 * machine.texture.width / machine.texture.height;
      machine.tint = cell && !cell.enabled ? 0xa2aec0 : 0xffffff;
      group.alpha = ghost ? .52 : 1;
      group.scale.set(i === pressed ? .95 : 1);
      fan.visible = id === "axial_fan";
      if (fan.visible) {
        fan.position.set(.007,-.42);
        fan.width = fan.height = .49;
        fan.tint = machine.tint;
      }
      shadow.visible = !ghost;
    });
  }
  const pointers = new Map<number,Point>();
  const controller = new AbortController();
  const options = {signal:controller.signal};
  const local = (e: PointerEvent | WheelEvent) => {
    const r = app.canvas.getBoundingClientRect();
    return { x:e.clientX-r.left,y:e.clientY-r.top };
  };
  function cellAt(p: Point) {
    const x = Math.floor((p.x-world.x)/world.scale.x), y = Math.floor((p.y-world.y)/world.scale.y);
    return x>=0 && x<3 && y>=0 && y<3 ? y*3+x : -1;
  }
  function magnify(from: Point,to: Point,factor: number) {
    const x = (from.x-world.x)/world.scale.x, y = (from.y-world.y)/world.scale.y;
    zoom = clamp(zoom*factor,1,1.8);
    dx = to.x - x*side*zoom - (app.screen.width-3*side*zoom)/2;
    dy = to.y - y*side*zoom - top + 1.5*side*(zoom-1);
    camera();
  }
  let origin: Point = {x:0,y:0}, dragged = false;
  app.canvas.addEventListener("pointerdown", (e: PointerEvent) => {
    const p = local(e);
    app.canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,p);
    dragged = pointers.size>1;
    if (!dragged) origin = p;
    pressed = dragged ? -1 : cellAt(p);
    draw();
  },options);
  app.canvas.addEventListener("pointermove",(e: PointerEvent) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const next = local(e);
    const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    if (other) magnify(midpoint(prev,other),midpoint(next,other),distance(next,other)/Math.max(1,distance(prev,other)));
    else if (dragged || distance(next,origin)>5) {
      dragged=true; dx+=next.x-prev.x; dy+=next.y-prev.y; camera();
    }
    pointers.set(e.pointerId,next);
    if (dragged && pressed!==-1) { pressed=-1; draw(); }
  },options);
  function end(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    const hit = cellAt(local(e));
    if (!dragged && e.type==="pointerup" && pressed===hit && hit>=0) select(hit);
    pressed=-1; draw();
  }
  app.canvas.addEventListener("pointerup",end,options);
  app.canvas.addEventListener("pointercancel",end,options);
  app.canvas.addEventListener("wheel",(e:WheelEvent) => {
    e.preventDefault(); const p=local(e); magnify(p,p,Math.exp(-e.deltaY*.001));
  },{...options,passive:false});
  const particles = Array.from({length:12}, () => {
    const sprite=effects.addChild(new Sprite(credit)); sprite.anchor.set(.5); sprite.visible=false;
    return {sprite,start:{x:0,y:0},life:0,index:0,coins:false};
  });
  function burst(cell:number,coins:boolean) {
    if (reduced.matches) return;
    const p=world.toGlobal({x:cell%3+.5,y:Math.floor(cell/3)+.45});
    particles.forEach((v,i)=>{
      v.start={x:p.x,y:p.y}; v.life=-i*.025; v.index=i; v.coins=coins;
      v.sprite.texture=coins?credit:Texture.WHITE;
      v.sprite.tint=coins?0xffffff:0xffe8b6;
      v.sprite.visible=i<(coins?5:12);
      v.sprite.width=v.sprite.height=coins?22:5;
    });
  }
  app.ticker.add(t=>{
    if (!reduced.matches) tiles.forEach(({fan},i)=>{
      if (fan.visible && state?.cells[i]?.enabled) fan.rotation+=t.deltaMS*.004;
    });
    for (const p of particles) {
      if (!p.sprite.visible) continue;
      p.life+=t.deltaMS/650;
      if (p.life>=1) {p.sprite.visible=false; continue;}
      const u=Math.max(0,p.life);
      if (p.coins) {
        const rect=host.parentElement?.querySelector("[data-wallet]")?.getBoundingClientRect();
        const box=host.getBoundingClientRect();
        const x=rect?rect.left-box.left+rect.width/2:app.screen.width*.15;
        const y=rect?rect.top-box.top+rect.height/2:30;
        p.sprite.position.set(p.start.x+(x-p.start.x)*u,p.start.y+(y-p.start.y)*u-28*Math.sin(Math.PI*u));
      } else {
        const angle=p.index*Math.PI/6;
        p.sprite.position.set(p.start.x+40*u*Math.cos(angle),p.start.y+32*u*Math.sin(angle)-10*u);
      }
      p.sprite.alpha=p.life<0?0:1-u*.8;
    }
  });
  const visibility=()=>document.hidden?app.stop():app.start();
  document.addEventListener("visibilitychange",visibility,options);
  const observer=new ResizeObserver(resize); observer.observe(host);
  resize(); visibility();
  return {
    update(snapshot: Workshop, cell: number, placing: boolean) {
      state=snapshot; selected=cell; preview=placing; draw();
    },
    reward:(cell:number)=>burst(cell,true), placed:(cell:number)=>burst(cell,false),
    destroy() { observer.disconnect(); controller.abort(); app.destroy(true,{children:true}); },
  };
}
