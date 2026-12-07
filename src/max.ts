import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyLaunch(raw: unknown, secret: string, now = Date.now()) {
  if (typeof raw !== "string") return null;
  const params = new URLSearchParams(raw);
  if (new Set(params.keys()).size !== params.size) return null;
  const hash = params.get("hash") ?? "";
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  params.delete("hash");
  params.sort();
  const message = [...params].map(([key, value]) => key + "=" + value).join("\n");
  const key = createHmac("sha256", "WebAppData").update(secret).digest();
  const expected = createHmac("sha256", key).update(message).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;
  const date = Number(params.get("auth_date"));
  const age = Math.floor(now / 1000) - date;
  if (!Number.isSafeInteger(date) || age < -30 || age > 3600) return null;
  try {
    const user = JSON.parse(params.get("user") ?? "null");
    if (!Number.isSafeInteger(user?.id) || user.id <= 0) return null;
    return { owner: "max:" + user.id, invite: params.get("start_param") };
  } catch { return null; }
}
