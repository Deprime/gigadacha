import { mount } from "svelte";
async function openGame() {
  const target = document.getElementById("app")!;
  if (/^\/workshop\/?$/.test(location.pathname)) {
    document.title = "Первая мастерская · Mining Farm Tycoon";
    const { default: Workshop } = await import("./workshop/Workshop.svelte");
    mount(Workshop, { target });
  } else {
    await import("./game.css");
    const { default: Farm } = await import("./App.svelte");
    mount(Farm, { target });
  }
}
void openGame();
