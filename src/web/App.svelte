<script lang="ts">
  import { onMount } from "svelte";
  import { catalog } from "../catalog";
  import type { Farm, Command } from "../economy";
  import { sprite } from "./sprites";
  import { platformSession } from "./platform";
  import Radio from "./Radio.svelte";

  const art = { potato: sprite("potato"), sprout: sprite("sprout"), computer: sprite("computer") };
  const { potato, computer, start } = catalog;
  let farm = $state.raw<Farm | null>(null);
  let selected = $state<number>(start.bed);
  let now = $state(0);
  let busy = $state(true);
  let error = $state("");
  let token = $state("");
  let invite = $state<string | null>(null);
  let clockOffset = 0;
  let pending = $state.raw<{ key: string; command: Command } | null>(null);
  let cell = $derived(farm?.cells[selected]);
  let beds = $derived(farm?.cells.filter(c => c?.kind === "bed").length ?? 0);
  function stock(c: Extract<Farm["cells"][number], { kind: "bed" }>) {
    return Math.min(potato.capacity, c.stock + Math.max(0, Math.floor((now - c.since) / potato.periodMs)));
  }
  function time(ms: number) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  }
  function sync(stamp: number) { now = stamp; clockOffset = stamp - performance.now(); }
  async function load() {
    busy = true;
    error = "";
    try {
      if (!token) {
        const session = await platformSession();
        token = session.token;
        invite = session.invite && /^[a-f0-9-]{36}$/.test(session.invite) ? session.invite : null;
      }
      const res = await fetch("/api/farm", { headers: { Authorization: "Bearer " + token } });
      if (!res.ok) throw new Error("Не удалось загрузить участок");
      const data: Farm = await res.json();
      sync(Number(res.headers.get("X-Server-Time")) || data.time);
      farm = data;
      const machine = data.cells[start.computer];
      if (machine?.kind === "computer" && machine.batch) selected = start.computer;
      else if (data.wallet.hashes >= potato.cost.amount && data.cells.includes(null)) selected = data.cells.indexOf(null);
      else if (data.wallet.bits >= computer.input.amount) selected = start.computer;
    } catch (e) { error = (e as Error).message; }
    finally { busy = false; }
  }
  onMount(() => {
    void load();
    const timer = setInterval(() => { now = performance.now() + clockOffset; }, 250);
    return () => clearInterval(timer);
  });

  let action = $derived<Command["kind"]>(cell?.kind === "bed" ? "collect" : cell?.kind === "computer" ? (cell.batch ? "claim" : "start") : "plant");
  let enabled = $derived(farm && (cell?.kind === "bed" ? stock(cell) > 0 : cell?.kind === "computer"
    ? (cell.batch ? now >= cell.batch.readyAt : farm.wallet.bits >= computer.input.amount)
    : farm.wallet.hashes >= potato.cost.amount));
  let label = $derived(cell?.kind === "bed" ? (stock(cell) ? "Собрать урожай" : "Рост до " + time(potato.periodMs - (now - cell.since) % potato.periodMs))
    : cell?.kind === "computer" ? (cell.batch ? (now >= cell.batch.readyAt ? "Забрать хеш" : "Вычисление · " + time(cell.batch.readyAt - now)) : "Запустить вычисление")
    : "Посадить грядку");
  async function act() {
    if (!farm || busy) return;
    busy = true;
    error = "";
    pending ??= { key: crypto.randomUUID(), command: { kind: action, cell: selected } };
    try {
      const res = await fetch("/api/commands", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", "Idempotency-Key": pending.key },
        body: JSON.stringify(pending.command),
      });
      const result = await res.json();
      if (!res.ok) {
        if (res.status < 500) { pending = null; await load(); }
        throw new Error(result.error);
      }
      const done = pending.command.kind;
      pending = null;
      farm = result.farm;
      sync(result.farm.time);
      if (done === "collect" && result.farm.wallet.bits >= computer.input.amount) selected = start.computer;
      if (done === "claim") {
        const empty = result.farm.cells.indexOf(null);
        if (empty >= 0) selected = empty;
      }
    } catch (e) { error = (e as Error).message; }
    finally { busy = false; }
  }
</script>

<main>
  <header><span class="mark" aria-hidden="true">✿</span><strong>ГигаДача</strong></header>
  <section class="sheet">
    <div class="top"><h1>{invite ? "В гостях на даче" : "Мой участок"}</h1><span class="size">3 × 3</span></div>
    {#if farm}
      {#if !invite}
      <div class="wallet">
        <span><i class="coin">Б</i> Битсы <b>{farm.wallet.bits}</b></span>
        <span><i class="hash">#</i> Хеши <b>{farm.wallet.hashes}</b></span>
      </div>
      <div class="garden" aria-label="Поле 3 на 3">
        {#each farm.cells as plot, i (i)}
          <button class="plot" class:empty={!plot} class:chosen={selected === i} disabled={busy || !!pending}
            aria-label={'Клетка ' + (i + 1) + ', ' + (plot?.kind === "bed" ? potato.name : plot ? computer.name : "свободно")}
            aria-pressed={selected === i} onclick={() => { selected = i; error = ""; }}>
            {#if plot?.kind === "bed"}
              <img src={stock(plot) ? art.potato : art.sprout} alt="">
              {#if stock(plot)}<span class="badge">+{stock(plot)}</span>{/if}
            {:else if plot?.kind === "computer"}
              <img src={art.computer} alt="">
              {#if plot.batch}<span class="badge">{now >= plot.batch.readyAt ? "✓" : "···"}</span>{/if}
            {:else}<span class="plus">+</span>{/if}
          </button>
        {/each}
      </div>
      <div class="detail">
        <div class="location">Клетка {selected + 1}</div>
        <h2>{cell?.kind === "bed" ? potato.name : cell ? computer.name : "Свободная земля"}</h2>
        <p>{cell?.kind === "bed" ? "Урожай в битсах · " + stock(cell) + " / " + potato.capacity
          : cell ? computer.input.amount + " битса → " + computer.output.amount + " хеш · " + computer.durationMs / 1000 + " сек"
          : "Новая грядка · " + potato.cost.amount + " хеш"}</p>
        <button class="action" disabled={busy || (!enabled && !pending)} onclick={act}>{busy ? "Подождите…" : pending ? "Повторить запрос" : label}</button>
      </div>
      <div class="goal" role="status"><b>{beds >= 2 ? "✓ Вторая грядка посажена" : "Посадите вторую грядку"}</b><span>{Math.min(2,beds)} / 2</span></div>
      {/if}
      {#key invite}
        <Radio {token} {invite} hashes={farm.wallet.hashes} refreshFarm={load} home={() => { invite = null; }} />
      {/key}
    {:else if busy}<p>Открываем калитку…</p>{/if}
    {#if error}<p role="alert">{error}</p>{#if !farm}<button class="action" onclick={load}>Повторить</button>{/if}{/if}
  </section>
</main>
