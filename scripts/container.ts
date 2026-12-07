import { startApi } from "../src/server";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Укажите DATABASE_URL в настройках PIER");
if (!process.env.PILOT_MAX_IDS?.trim()) throw new Error("Укажите участников закрытого пилота в PILOT_MAX_IDS");
await import("./migrate");
const api = startApi(url, Number(process.env.PORT ?? 8080), "0.0.0.0");
console.log("ГигаДача запущена на порту", api.url.port);
