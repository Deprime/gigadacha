<script lang="ts">
  import { onMount } from "svelte";
  import { catalog } from "../catalog";
  import { sprite } from "./sprites";

  let { token, invite, hashes, refreshFarm, home }: {
    token: string; invite: string | null; hashes: number; refreshFarm: () => Promise<void>; home: () => void;
  } = $props();
  type Order = { id: string; mine: boolean; installed: boolean; tuned: boolean; helped: boolean; cells: (string | null)[]; link: string };
  let order = $state.raw<Order | null>(null);
  let flag = $state(false);
  let busy = $state(true);
  let error = $state("");
  let message = $state("");
  const pictures = { bed: sprite("potato"), computer: sprite("computer") };
  async function update(method = "GET", id: string | null = invite) {
    busy = true;
    error = "";
    try {
      const res = await fetch("/api/radio" + (id ? "/" + id : ""), { method, headers: { Authorization: "Bearer " + token } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      order = data.order;
      flag = data.flag;
      if (method === "POST" && id && order?.mine) await refreshFarm();
    } catch (e) { error = (e as Error).message; }
    finally { busy = false; }
  }
  onMount(() => { void update(); });
  let link = $derived(order ? new URL(order.link, location.origin).href : "");
  async function copy() {
    try { await navigator.clipboard.writeText(link); message = "Ссылка скопирована"; }
    catch { message = link; }
  }
</script>

<section class="radio">
  <h2>Бабушкин радиоприёмник</h2>
  {#if flag}<p class="flag">⚑ Памятный флажок в коллекции</p>{/if}
  {#if invite && order}
    <div class="garden" aria-label="Участок хозяина">
      {#each order.cells as cell, index (index)}
        <div class="plot" class:empty={!cell}>
          {#if cell === "bed" || cell === "computer"}<img src={pictures[cell]} alt={cell === "bed" ? "Грядка" : "Вычислитель"}>{/if}
        </div>
      {/each}
    </div>
  {/if}
  {#if order}
    <p>{order.installed ? "✓ Хеш установлен" : "Хозяин устанавливает хеш"} · {order.tuned ? "✓ Антенна настроена" : "Сосед настраивает антенну"}</p>
    {#if order.mine}
      {#if !order.installed}<button class="action" disabled={busy || hashes < catalog.radio.cost.amount} onclick={() => update("POST", order!.id)}>Установить хеш · {catalog.radio.cost.amount}</button>{/if}
      {#if !order.tuned}<button class="action" disabled={busy} onclick={copy}>Скопировать приглашение</button>{/if}
    {:else if !order.tuned}
      <button class="action" disabled={busy} onclick={() => update("POST", order!.id)}>Настроить антенну</button>
    {:else if order.helped}<p>Вы настроили антенну.</p>{/if}
  {:else if !invite && !busy && !error}
    <p>Установите хеш и позовите соседа настроить антенну. Каждый получит флажок.</p>
    <button class="action" onclick={() => update("POST", null)}>Открыть поручение</button>
  {/if}
  {#if order || error}<button class="secondary" disabled={busy} onclick={() => update()}>Обновить поручение</button>{/if}
  {#if invite}<button class="secondary" onclick={home}>На свою дачу</button>{/if}
  {#if message}<p role="status">{message}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
</section>

<style>
  .radio {margin-top:16px;border-top:1px dashed #aaa88c;padding-top:12px;overflow-wrap:anywhere}
  .radio p {margin:8px 0}
  .flag {color:#356345;font-weight:bold}
  .secondary {padding:10px 6px;background:transparent;color:#36563a;border:0;text-decoration:underline}
</style>
