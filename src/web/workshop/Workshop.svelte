<script lang="ts">
  import { onMount } from "svelte";
  import { authenticate } from "../platform";
  import { advance, creditUnits, operatingPoint, isStableRig, type Workshop, type Action } from "../../v2/workshop";
  import { equipment, buildableIds, type EquipmentId } from "../../v2/catalog";
  import { canPlace, occupancy, ownerCell } from "../../v2/layout";
  import { equipmentVisuals } from "./visuals";
  import { createScene } from "./scene";
  import creditIcon from "./art/credit.webp";
  import powerIcon from "./art/power.webp";
  import heatIcon from "./art/heat.webp";

  let blueprint = $state<EquipmentId | undefined>(buildableIds[0]);
  let menu: HTMLDialogElement;
  let host: HTMLDivElement;
  let renderer = $state.raw<Awaited<ReturnType<typeof createScene>>>();
  let snapshot = $state.raw<Workshop>();
  let shown = $state.raw<Workshop>();
  let selected = $state(0), busy = $state(false), message = $state(""), pulse = $state(0);
  let token = "", received = 0, epoch = 0, disposed = false;
  let pending = $state.raw<{key:string; command:Action}>();
  let device = $derived(shown?.cells[selected]);
  let stable = $derived(shown && isStableRig(shown));
  let point = $derived(shown && operatingPoint(shown));
  let stock = $derived(Math.floor((device?.work ?? 0) / creditUnits));
  let spec = $derived(device && equipment[device.id]);
  let plan = $derived(blueprint && equipment[blueprint]);
  let occupied = $derived(snapshot ? occupancy(snapshot) : new Map<number,number>());
  let title = $derived(spec?.name ?? plan?.name ?? "Свободная клетка");
  function budgetRestriction(state:Workshop, id:EquipmentId) {
    const item = equipment[id];
    if (state.credits < item.buildCost!.credits) return "Не хватает кредитов";
    const network = operatingPoint(state);
    if (network.demand + item.powerDraw > network.supply + (item.powerOutput ?? 0)) return "Не хватает мощности";
    return "";
  }
  function availableCell(state:Workshop,id:EquipmentId) {
    if (budgetRestriction(state,id)) return -1;
    return state.cells.findIndex((_,i)=>canPlace(state,i,id,undefined,occupied));
  }
  let blocked = $derived(!device && snapshot && blueprint ?
    canPlace(snapshot,selected,blueprint,undefined,occupied) ? budgetRestriction(snapshot,blueprint) : "Недостаточно места" : "");
  let nextSite = $derived(snapshot && blueprint ? availableCell(snapshot,blueprint) : -1);
  let guidance = $derived(!stable && nextSite >= 0);
  let suggestPlace = $derived(spec?.output && guidance && stock === 0);
  let collecting = $derived(spec?.output && stock > 0);
  let action = $derived(pending ? "Повторить запрос" : suggestPlace ? "Выбрать место" : !device ? plan?.installLabel ?? "Строительство" : collecting ? "Собрать кредиты" : device.enabled ? "Выключить" : "Включить");
  let hint = $derived(!device ? blocked || ("Стоимость монтажа · " + (plan?.buildCost?.credits ?? 0) + " кр.") :
    spec?.output ? "В накопителе · " + stock + " кр." : spec?.powerOutput ? "Мощность · " + spec.powerOutput + " ед." :
    spec?.coolingCPerMinute ? "Охлаждение · " + spec.coolingCPerMinute + " °C/мин" : spec?.name);
  $effect(() => { if (snapshot && renderer) renderer.update(snapshot, selected, !device ? blueprint ?? null : null); });

  function select(cell:number) { if (!busy && !pending && snapshot) { selected = ownerCell(snapshot,cell); message = ""; } }
  function choose(id:EquipmentId) {
    if (!snapshot) return;
    blueprint = id;
    if (device || !canPlace(snapshot,selected,id,undefined,occupied)) {
      const first = snapshot.cells.findIndex((_,i)=>canPlace(snapshot!,i,id,undefined,occupied));
      if (first >= 0) select(first);
    }
    menu.close();
  }
  function accept(state:Workshop) {
    if (!snapshot) selected = Math.max(0,state.cells.findIndex(cell=>cell && equipment[cell.id].output));
    selected = ownerCell(state,selected);
    snapshot = shown = state; received = performance.now();
  }
  async function refresh() {
    if (!token || busy || disposed) return;
    const request = ++epoch;
    try {
      const response = await fetch("/api/v2/workshop", {headers:{Authorization:"Bearer " + token}});
      const body = await response.json();
      if (request !== epoch || disposed) return;
      if (!response.ok) throw Error(body.error);
      accept(body.workshop);
    } catch (e) { if (request === epoch && !disposed) message = (e as Error).message; }
  }
  async function perform() {
    if (busy || !snapshot) return;
    if (!pending && suggestPlace) {
      if (buildableIds.length === 1) select(nextSite); else menu.showModal();
      return;
    }
    let request = pending;
    if (!request) {
      if (!device && (!blueprint || blocked)) return;
      const command:Action = !device ? {kind:"install",id:blueprint!,cell:selected} :
        collecting ? {kind:"collect",cell:selected} : {kind:"switch",cell:selected,enabled:!device.enabled};
      request = {key:crypto.randomUUID(),command};
    }
    pending = request; busy = true; ++epoch; message = "";
    try {
      const response = await fetch("/api/v2/commands",{method:"POST",headers:{Authorization:"Bearer "+token,
        "Content-Type":"application/json","Idempotency-Key":request.key},body:JSON.stringify(request.command)});
      const body = await response.json();
      if (disposed) return;
      if (!response.ok) { if (response.status < 500) pending = undefined; throw Error(body.error); }
      const gained = body.workshop.credits - snapshot.credits;
      accept(body.workshop); pending = undefined;
      if (request.command.kind === "collect" && gained > 0) { renderer?.reward(request.command.cell); pulse++; }
      if (request.command.kind === "install") renderer?.placed(request.command.cell);
    } catch (e) { message = pending ? "Связь прервалась. Повторите запрос." : (e as Error).message; }
    finally { busy = false; if (!disposed && !pending) await refresh(); }
  }
  onMount(() => {
    async function init() {
      const session = await authenticate(2);
      if (disposed) return;
      token = session.token;
      await refresh();
      const scene = await createScene(host, select);
      if (disposed) scene.destroy(); else renderer = scene;
    }
    void init().catch(e => { message = e.message; });
    const foreground = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", foreground);
    const timer = setInterval(() => {
      if (snapshot && !document.hidden) shown = advance(snapshot,snapshot.time + Math.floor(performance.now()-received));
    },1000);
    return () => { disposed = true; clearInterval(timer); document.removeEventListener("visibilitychange", foreground); renderer?.destroy(); };
  });
</script>

<svelte:head><title>Первая мастерская · Mining Farm Tycoon</title></svelte:head>
<div class="workshop">
  <div class="world" bind:this={host}></div>
  <div class="hud">
    <div class="meters">
      {#key pulse}<div data-wallet class:earned={pulse>0} aria-label="Кредиты"><img src={creditIcon} alt="Кредиты"><b data-testid="credits">{shown?.credits ?? "–"}</b></div>{/key}
      <div aria-label="Питание"><img src={powerIcon} alt="Питание"><b data-testid="power">{point ? point.demand+"/"+point.supply : "–"}</b></div>
      <div aria-label="Температура"><img src={heatIcon} alt="Температура"><b>{point ? Math.floor(point.temperatureC)+"°" : "–"}</b></div>
    </div>
    <div class="controls"><div class="goal" class:done={stable} data-testid="goal">{stable ? "Риг стабилизирован" : guidance ? "Выберите место для монтажа" : "Цель · стабилизировать риг"}</div>
      <button class="build-menu" disabled={!shown || busy || !!pending} onclick={()=>menu.showModal()}>Строительство</button></div>
  </div>
  <div class="dock">
    {#if message}<p role="alert">{message}</p>{/if}
    {#if shown && renderer}
      <label class="picker"><span>{title}</span>
        <select aria-label="Выбрать клетку" value={selected} disabled={busy || !!pending} onchange={e=>select(Number(e.currentTarget.value))}>
          {#each shown.cells as _,i (i)}
            {@const anchor = occupied.get(i) ?? i}
            {@const tile = shown.cells[anchor]}
            <option value={i}>Клетка {i+1} · {tile ? equipment[tile.id].name : "Свободно"}</option>
          {/each}
        </select>
      </label>
      <small>{hint}</small>
      <button onclick={perform} disabled={busy || (!pending && !device && (!blueprint || !!blocked))}>{busy ? "Подождите…" : action}</button>
    {:else if message}<button onclick={()=>location.reload()}>Попробовать снова</button>
    {:else}<p>Открываем мастерскую…</p>{/if}
  </div>
  <dialog bind:this={menu} aria-labelledby="build-title">
    <div class="heading"><h2 id="build-title">Строительство</h2><button aria-label="Закрыть" onclick={()=>menu.close()}>×</button></div>
    {#each buildableIds as id (id)}
      {@const item = equipment[id]}
      <button class="plan" onclick={()=>choose(id)}>
        <img src={equipmentVisuals[item.visual].url} alt="">
        <span><strong>{item.name}</strong><small>{item.footprint.join("×")} · {item.powerDraw} ед. питания</small></span>
        <b>{item.buildCost?.credits} кр.</b>
      </button>
    {/each}
  </dialog>
</div>

<style>
  :global(body:has(.workshop)){margin:0;background:#162d40}
  .workshop{box-sizing:border-box;position:relative;overflow:hidden;isolation:isolate;width:min(100%,520px);height:100dvh;margin:auto;background:#517da2;color:#fff4dc;font-family:"Trebuchet MS",system-ui,sans-serif}
  .world{position:absolute;inset:0;touch-action:none}
  .hud,.dock{position:absolute;left:0;right:0;text-align:center;pointer-events:none}
  .hud{top:0;padding:calc(10px + env(safe-area-inset-top)) 12px 0}
  .meters{display:flex;gap:6px;justify-content:center}
  .meters>div{display:flex;align-items:center;justify-content:center;gap:6px;min-width:0;flex:1;background:linear-gradient(#6f422e,#553124);border:2px solid #ffdbad;border-radius:20px;box-shadow:0 3px #8f593e,inset 0 2px #ac7c58;height:clamp(39px,6dvh,54px);font-size:clamp(19px,5vw,25px);text-shadow:0 2px #422416;font-variant-numeric:tabular-nums}
  .meters img{width:30px;height:30px;object-fit:contain}
  .goal{display:inline-block;margin-top:8px;padding:5px 13px;border-radius:20px;background:#603a29ed;color:#fff2cf;font-size:13px;font-weight:800}.goal.done{background:#246946}
  .controls{display:flex;align-items:center;justify-content:center;gap:6px;margin-top:5px}.controls .goal{margin:0}
  .build-menu,.heading button,.plan{font:inherit;color:#402919;cursor:pointer}.build-menu{pointer-events:auto;font-weight:bold;font-size:12px;border:1px solid #aa7348;border-radius:18px;background:#ffddaa;padding:0 10px;min-height:44px}
  dialog{width:min(90vw,360px);max-height:70dvh;border:3px solid #b58156;border-radius:22px;background:#ffebc8;color:#402919;padding:14px;box-shadow:0 8px 26px #14243455}
  dialog::backdrop{background:#15283899}.heading,.plan{display:flex;align-items:center;justify-content:space-between;gap:8px}.heading h2{font-size:20px}.heading button{border:0;background:transparent;font-size:24px;width:44px;height:44px}.plan{width:100%;margin-top:5px;border:1px solid #cd955f;border-radius:13px;background:#fff2d6;padding:6px;text-align:left}.plan img{width:48px;height:48px;object-fit:contain}.plan span{flex:1}.plan small{display:block;color:#624a35;background:none;padding:0}
  .dock{bottom:0;padding:0 16px calc(13px + env(safe-area-inset-bottom));display:grid;justify-items:center;gap:5px}
  .picker,.dock button{pointer-events:auto;position:relative;display:grid;place-items:center;font-weight:900}
  .picker{min-height:44px;width:75%;border-radius:24px;color:#402919;font-size:20px;background:linear-gradient(#fff0cc,#eac49b);box-shadow:inset 0 2px #fff5dd,0 3px #82583f}
  .picker:after{content:"▾";position:absolute;right:15px;color:#826044}.picker:focus-within{outline:3px solid white}
  .picker select{cursor:pointer;opacity:0;position:absolute;inset:0;width:100%;height:100%;z-index:1}
  small,.dock p{background:#213e55ed;border-radius:12px;padding:3px 10px;color:white;font-size:13px}
  .dock p{margin:0;max-width:100%}
  .dock button{width:100%;min-height:clamp(46px,7dvh,64px);border:2px solid #ac4a15;border-radius:23px;background:linear-gradient(#ffbd43,#ff8518 60%,#f86a07);box-shadow:inset 0 3px #ffe393,0 4px #a84c19,0 7px 8px #18394c55;color:#fffaf0;font:900 clamp(19px,5vw,25px) system-ui;text-shadow:0 2px #ad4d18;cursor:pointer}
  .dock button:active{transform:translateY(2px)}.dock button:disabled{filter:saturate(.4);cursor:default}
  @media(prefers-reduced-motion:no-preference){.earned{animation:pulse .4s ease-out}@keyframes pulse{35%{transform:scale(1.09)}}}
</style>
