export async function authenticate(version: 1 | 2 = 1) {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const data = fragment.getAll("WebAppData");
  if (data.length) {
    if (new Set(fragment.keys()).size !== fragment.size) throw new Error("Повтор параметра запуска MAX");
    const res = await fetch(version === 2 ? "/api/v2/auth/max" : "/api/auth/max", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: data[0] }) });
    if (res.status === 403) throw new Error("Этот аккаунт пока вне закрытого пилота");
    if (!res.ok) throw new Error("Не удалось подтвердить вход. Откройте игру из MAX ещё раз.");
    return await res.json() as { token: string; invite: string | null };
  }
  const storageKey = version === 2 ? "mining.workshop.token" : "gigadacha.token";
  let token = localStorage.getItem(storageKey);
  if (!token) {
    const res = await fetch(version === 2 ? "/api/v2/auth/local" : "/api/farms", { method: "POST" });
    if (!res.ok) throw new Error("Для входа откройте игру через бота в MAX");
    token = (await res.json()).token as string;
    localStorage.setItem(storageKey, token);
  }
  return { token, invite: new URLSearchParams(location.search).get("visit") };
}

export async function platformSession() {
  const session = await authenticate();
  const visit = () => fetch("/api/visit", { method: "POST", headers: { Authorization: "Bearer " + session.token } });
  const response = await visit();
  if (!response.ok) throw new Error("Не удалось открыть сессию дачи");
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void visit().catch(() => {});
  });
  return session;
}
