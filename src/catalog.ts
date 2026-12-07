export const catalog = {
  radio: { cost: { resource: "hashes", amount: 1 } },
  version: 1,
  field: { width: 3, height: 3 },
  resources: { bits: "Битсы", hashes: "Хеши" },
  potato: {
    name: "Хеш-картофель", resource: "bits", periodMs: 300_000,
    capacity: 96, cost: { resource: "hashes", amount: 1 },
  },
  computer: {
    name: "Бабушкин вычислитель", durationMs: 30_000,
    input: { resource: "bits", amount: 4 },
    output: { resource: "hashes", amount: 1 },
  },
  start: { bed: 0, computer: 1, stock: 4, wallet: { bits: 0, hashes: 0 } },
} as const;
