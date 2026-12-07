import { Container, Sprite, Texture } from "pixi.js";
type Point = { x:number; y:number };
export function createEffects(effects:Container,credit:Texture,reduced:MediaQueryList,target:()=>Point) {
  const particles = Array.from({length:12}, () => {
    const sprite=effects.addChild(new Sprite(credit)); sprite.anchor.set(.5); sprite.visible=false;
    return {sprite,start:{x:0,y:0},life:0,index:0,coins:false};
  });
  function burst(p:Point,coins:boolean) {
    if (reduced.matches) return;
    particles.forEach((v,i)=>{
      v.start={x:p.x,y:p.y}; v.life=-i*.025; v.index=i; v.coins=coins;
      v.sprite.texture=coins?credit:Texture.WHITE;
      v.sprite.tint=coins?0xffffff:0xffe8b6;
      v.sprite.visible=i<(coins?5:12);
      v.sprite.width=v.sprite.height=coins?22:5;
    });
  }
  function update(deltaMS:number) {
    for (const p of particles) {
      if (!p.sprite.visible) continue;
      p.life+=deltaMS/650;
      if (p.life>=1) {p.sprite.visible=false; continue;}
      const u=Math.max(0,p.life);
      if (p.coins) {
        const {x,y}=target();
        p.sprite.position.set(p.start.x+(x-p.start.x)*u,p.start.y+(y-p.start.y)*u-28*Math.sin(Math.PI*u));
      } else {
        const angle=p.index*Math.PI/6;
        p.sprite.position.set(p.start.x+40*u*Math.cos(angle),p.start.y+32*u*Math.sin(angle)-10*u);
      }
      p.sprite.alpha=p.life<0?0:1-u*.8;
    }
  }
  return {burst,update};
}
