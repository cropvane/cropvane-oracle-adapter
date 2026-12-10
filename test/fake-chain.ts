import type { Chain, OracleReading, PolicyView, ProductView } from "../src/stellar/chain.js";

/** An in-memory Chain for the job tests; set `fail` to make a call throw. */
export function fakeChain() {
  const submitted: { region: string; period: number; rainfall_mm_x10: number; observed_at: number }[] = [];
  const settled: number[] = [];
  const policies = new Map<number, PolicyView>();
  const products = new Map<string, ProductView>();
  const finals = new Map<string, number>();
  const readingsMap = new Map<string, OracleReading[]>();
  const fail: { submit?: Error; settle?: Map<number, Error> } = {};
  let tx = 0;

  const chain: Chain = {
    oracle: "GORACLE",
    submitReading: (reading) => {
      if (fail.submit) return Promise.reject(fail.submit);
      submitted.push(reading);
      return Promise.resolve(`tx${String(++tx)}`);
    },
    finalized: (region, period) => Promise.resolve(finals.get(`${region}/${String(period)}`) ?? null),
    readings: (region, period) => Promise.resolve(readingsMap.get(`${region}/${String(period)}`) ?? []),
    getPolicy: (id) => Promise.resolve(policies.get(id) ?? null),
    getProduct: (id) => Promise.resolve(products.get(id) ?? null),
    settle: (policyId) => {
      const error = fail.settle?.get(policyId);
      if (error) return Promise.reject(error);
      settled.push(policyId);
      const policy = policies.get(policyId);
      if (policy) policy.settled = true;
      return Promise.resolve(`tx${String(++tx)}`);
    },
  };
  return { chain, submitted, settled, policies, products, finals, readingsMap, fail };
}
