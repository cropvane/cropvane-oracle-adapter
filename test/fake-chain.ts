import { ArchivedError, type Chain, type PolicyView, type ProductView } from "../src/stellar/chain.js";

/** An in-memory Chain for the job tests; set `fail` to make a call throw. */
export function fakeChain() {
  const submitted: { region: string; period: number; rainfall_mm_x10: number; observed_at: number }[] = [];
  const settled: number[] = [];
  const restored: number[] = [];
  const archived = new Set<number>();
  const policies = new Map<number, PolicyView>();
  const products = new Map<string, ProductView>();
  const finals = new Map<string, number>();
  const fail: { submit?: Error; settle?: Map<number, Error>; restore?: Map<number, Error> } = {};
  let tx = 0;

  const chain: Chain = {
    oracle: "GORACLE",
    submitReading: (reading) => {
      if (fail.submit) return Promise.reject(fail.submit);
      submitted.push(reading);
      return Promise.resolve(`tx${String(++tx)}`);
    },
    finalized: (region, period) => Promise.resolve(finals.get(`${region}/${String(period)}`) ?? null),
    getPolicy: (id) => Promise.resolve(policies.get(id) ?? null),
    getProduct: (id) => Promise.resolve(products.get(id) ?? null),
    restore: (policyId) => {
      const error = fail.restore?.get(policyId);
      if (error) return Promise.reject(error);
      archived.delete(policyId);
      restored.push(policyId);
      return Promise.resolve(`tx${String(++tx)}`);
    },
    settle: (policyId) => {
      if (archived.has(policyId)) {
        return Promise.reject(new ArchivedError(`policy ${String(policyId)} is archived`));
      }
      const error = fail.settle?.get(policyId);
      if (error) return Promise.reject(error);
      settled.push(policyId);
      const policy = policies.get(policyId);
      if (policy) policy.settled = true;
      return Promise.resolve(`tx${String(++tx)}`);
    },
  };
  return { chain, submitted, settled, restored, archived, policies, products, finals, fail };
}
