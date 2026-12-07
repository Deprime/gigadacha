<script lang="ts">
  import { onMount } from "svelte";
  import { authenticate } from "../platform";
  import { advance, creditUnits, operatingPoint, isStableRig, type Workshop, type Action } from "../../v2/workshop";
  import catalog from "../../../design/mining/catalog.v2.json";
  import { createScene } from "./scene";
  import creditIcon from "./art/credit.webp";
  import powerIcon from "./art/power.webp";
  import heatIcon from "./art/heat.webp";

  const cost = catalog.equipment.axial_fan.buildCost.credits;
  const names = { desktop_gpu: "GPU-риг", bench_generator: "Генератор", axial_fan: "Осевой кулер" };
  let host: HTMLDivElement;
  let renderer = $state.raw<Awaited<ReturnType<typeof createScene>>>();
  let snapshot = $state.raw<Workshop>();
  let shown = $state.raw<Workshop>();
  let selected = $state(1), busy = $state(false), message = $state(""), pulse = $state(0);
  let token = "", received = 0, epoch = 0, disposed = false;
  let pending = $state.raw<{key:string; command:Action}>();
  let device = $derived(shown?.cells[selected]);
  let stable = $derived(shown && isStableRig(shown));
  let point = $derived(shown && operatingPoint(shown));
  let stock = $derived(Math.floor((device?.work ?? 0) / creditUnits));
  let preview = $derived(!!snapshot && !device && snapshot.credits >= cost);
  let title = $derived(device ? names[device.id] : "Место для кулера");
  let suggestPlace = $derived(device?.id === "desktop_gpu" && !!shown && shown.credits >= cost && !shown.cells.some(c=>c?.id==="axial_fan"));
  let action = $derived(pending ? "Повторить запрос" : suggestPlace ? "Выбрать место" : !device ? "Установить кулер" : device.id === "desktop_gpu" && stock > 0 ? "Собрать кредиты" : device.enabled ? "Выключить" : "Включить");
  let hint = $derived(!device ? "Стоимость монтажа · " + cost + " кредитов" :
    device.id === "desktop_gpu" ? "В накопителе · " + stock + " кр." :
    device.id === "bench_generator" ? "Мощность · " + catalog.equipment.bench_generator.powerOutput + " ед." : "Охлаждение · " + catalog.equipment.axial_fan.coolingCPerMinute + " °C/мин");
  $effect(() => { if (snapshot && renderer) renderer.update(snapshot, selected, preview); });

  function select(cell:number) { if (!busy && !pending) { selected = cell; message = ""; } }
  function accept(state:Workshop) { snapshot = shown = state; received = performance.now(); }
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
    if (!pending && suggestPlace) { select(snapshot.cells.findIndex(cell=>cell===null)); return; }
    const command:Action = !device ? {kind:"install",id:"axial_fan",cell:selected} :
      action === "Собрать кредиты" ? {kind:"collect",cell:selected} : {kind:"switch",cell:selected,enabled:!device.enabled};
    const request = pending ?? {key:crypto.randomUUID(),command};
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
    <div class="goal" class:done={stable} data-testid="goal">{stable ? "Риг стабилизирован" : shown && shown.credits >= cost ? "Выберите место для кулера" : "Цель · стабилизировать риг"}</div>
  </div>
  <div class="dock">
    {#if message}<p role="alert">{message}</p>{/if}
    {#if shown && renderer}
      <label class="picker"><span>{title}</span>
        <select aria-label="Выбрать клетку" value={selected} disabled={busy || !!pending} onchange={e=>select(Number(e.currentTarget.value))}>
          {#each shown.cells as tile,i (i)}<option value={i}>Клетка {i+1} · {tile ? names[tile.id] : "Свободно"}</option>{/each}
        </select>
      </label>
      <small>{hint}</small>
      <button onclick={perform} disabled={busy || (!pending && (!device ? !preview : action === "Собрать кредиты" && stock===0))}>{busy ? "Подождите…" : action}</button>
    {:else if message}<button onclick={()=>location.reload()}>Попробовать снова</button>
    {:else}<p>Открываем мастерскую…</p>{/if}
  </div>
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
