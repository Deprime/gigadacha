import { Application, Assets, Container, Graphics, Sprite, Texture } from "pixi.js";
import type { Workshop } from "../../v2/workshop";
import benchUrl from "./art/workbench.webp";
import tileUrl from "./art/tile.webp";
import { equipment, type EquipmentId } from "../../v2/catalog";
import { canPlace, occupancy, roomSize } from "../../v2/layout";
import { equipmentVisuals } from "./visuals";
import { createEffects } from "./effects";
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
  const urls = new Set([benchUrl,tileUrl,creditUrl]);
  for (const visual of Object.values(equipmentVisuals)) {
    urls.add(visual.url);
    if (visual.rotor) urls.add(visual.rotor.url);
  }
  const textures = new Map<string,Texture>();
  try {
    await Promise.all([...urls].map(async url => textures.set(url,await Assets.load<Texture>(url))));
  } catch (error) {
    app.destroy(true, { children: true });
    throw error;
  }
  const texture = (url:string) => textures.get(url)!;
  host.appendChild(app.canvas);
  app.canvas.style.cssText = "display:block;touch-action:none;width:100%;height:100%";

  app.ticker.maxFPS = low ? 30 : 60;
  const wall = app.stage.addChild(new Sprite(texture(benchUrl)));
  const desk = app.stage.addChild(new Graphics());
  const world = app.stage.addChild(new Container());
  const floor = world.addChild(new Container());
  const markings = world.addChild(new Graphics());
  const entities = world.addChild(new Container());
  entities.sortableChildren = true;
  const effects = app.stage.addChild(new Container());
  let columns = 0, rows = 0;
  function makeTile(i:number) {
    const tileSprite = floor.addChild(new Sprite(texture(tileUrl)));
    tileSprite.position.set(i % columns, Math.floor(i / columns));
    tileSprite.width = tileSprite.height = 1;
    const group = entities.addChild(new Container());
    group.position.set(i % columns + .5, Math.floor(i / columns) + .89);
    const shadow = group.addChild(new Graphics().ellipse(0,-.02,.42,.065).fill({ color:0x133758,alpha:.36 }));
    const machine = group.addChild(new Sprite());
    machine.anchor.set(.5,1);
    const fan = group.addChild(new Sprite());
    fan.anchor.set(.5);
    return { group, machine, fan, shadow };
  }
  let tiles: ReturnType<typeof makeTile>[] = [];
  let state: Workshop | undefined, selected = -1, preview:EquipmentId|null = null, pressed = -1;
  let zoom = 1, dx = 0, dy = 0, side = 0, top = 0;
  function camera() {
    const { width, height } = app.screen;
    const reachX = columns * side * (zoom - 1) / 2;
    const reachY = rows * side * (zoom - 1) / 2;
    dx = clamp(dx, -reachX - side*.4, reachX + side*.4);
    dy = clamp(dy, -reachY - side*.4, reachY + side*.4);
    world.scale.set(side*zoom);
    world.position.set((width-columns*side*zoom)/2+dx, top-rows*side*(zoom-1)/2+dy);
    app.canvas.dataset.zoom = zoom.toFixed(2);
  }
  function resize() {
    const w = Math.max(1,host.clientWidth), h = Math.max(1,host.clientHeight);
    app.renderer.resize(w,h);
    if (!columns || !rows) return;
    side = Math.min(w*.96/columns,h*.411/rows);
    top = h*.76-rows*side;
    wall.position.set(0,h*.125);
    wall.width = w;
    wall.height = top-wall.y;
    desk.clear().rect(0,top,w,h-top).fill(0x74ade4)
      .rect(0,top,w,4).fill(0x457dae);
    for (let y=top+rows*side+5;y<h;y+=12) {
      for (let x=2;x<w;x+=12) desk.ellipse(x,y,1.3,1).fill({color:0x3569ab,alpha:.32});
    }
    camera();
  }
  function draw() {
    if (!state) return;
    markings.clear();
    const occupied = occupancy(state);
    tiles.forEach(({group,machine,fan,shadow}, i) => {
      const cell = state!.cells[i];
      const valid = preview && canPlace(state!,i,preview,undefined,occupied);
      const ghost = preview && selected === i && !occupied.has(i);
      const x = i%columns, y = Math.floor(i/columns);
      if (valid || selected === i) {
        const selectedSpec = cell?.id ?? preview;
        const [width,height] = selected === i && selectedSpec ? equipment[selectedSpec].footprint : [1,1];
        const color = ghost && !valid ? 0xff8570 : selected === i ? 0xffe994 : 0xb9fad7;
        markings.roundRect(x+.033,y+.033,width-.066,height-.066,.06)
          .fill({color,alpha:selected===i?.17:.09}).stroke({width:selected===i?.035:.018,color,alpha:.95});
      }
      const id = cell?.id ?? (ghost ? preview : null);
      group.visible = !!id;
      if (!id) return;
      const spec = equipment[id];
      const visual = equipmentVisuals[spec.visual];
      const [w,h] = spec.footprint;
      group.position.set(x+w/2,y+h-.11);
      group.zIndex = (y+h)*columns+x;
      machine.texture = texture(visual.url);
      const scale = Math.min(w*.93/machine.texture.width,h*.86/machine.texture.height);
      machine.scale.set(scale);
      machine.tint = cell && !cell.enabled ? 0xa2aec0 : 0xffffff;
      group.alpha = ghost ? .52 : 1;
      group.scale.set(i === pressed ? .95 : 1);
      fan.visible = !!visual.rotor;
      if (visual.rotor) {
        fan.texture = texture(visual.rotor.url);
        fan.position.set(visual.rotor.x*w,visual.rotor.y*h);
        fan.width = fan.height = visual.rotor.size * Math.min(w,h);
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
    return x>=0 && x<columns && y>=0 && y<rows ? y*columns+x : -1;
  }
  function magnify(from: Point,to: Point,factor: number) {
    const x = (from.x-world.x)/world.scale.x, y = (from.y-world.y)/world.scale.y;
    zoom = clamp(zoom*factor,1,1.8);
    dx = to.x - x*side*zoom - (app.screen.width-columns*side*zoom)/2;
    dy = to.y - y*side*zoom - top + rows*side*(zoom-1)/2;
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
  const fx = createEffects(effects,texture(creditUrl),reduced,()=>{
    const rect=host.parentElement?.querySelector("[data-wallet]")?.getBoundingClientRect();
    const box=host.getBoundingClientRect();
    return {x:rect?rect.left-box.left+rect.width/2:app.screen.width*.15,y:rect?rect.top-box.top+rect.height/2:30};
  });
  const burst=(cell:number,coins:boolean)=>fx.burst(world.toGlobal({x:cell%columns+.5,y:Math.floor(cell/columns)+.45}),coins);
  app.ticker.add(t=>{
    if (!reduced.matches) tiles.forEach(({fan},i)=>{
      if (fan.visible && state?.cells[i]?.enabled) fan.rotation+=t.deltaMS*.004;
    });
    fx.update(t.deltaMS);
  });
  const visibility=()=>document.hidden?app.stop():app.start();
  document.addEventListener("visibilitychange",visibility,options);
  const observer=new ResizeObserver(resize); observer.observe(host);
  resize(); visibility();
  return {
    update(snapshot: Workshop, cell: number, placing: EquipmentId|null) {
      const size=roomSize(snapshot);
      if (columns!==size.width || rows!==size.height) {
        for (const layer of [floor,entities]) for (const child of layer.removeChildren()) child.destroy({children:true});
        columns=size.width; rows=size.height;
        tiles=Array.from({length:columns*rows},(_,i)=>makeTile(i));
        app.canvas.setAttribute("aria-label",`Поле мастерской, ${columns} на ${rows}`);
        resize();
      }
      state=snapshot; selected=cell; preview=placing; draw();
    },
    reward:(cell:number)=>burst(cell,true), placed:(cell:number)=>burst(cell,false),
    destroy() { observer.disconnect(); controller.abort(); app.destroy(true,{children:true}); },
  };
}
