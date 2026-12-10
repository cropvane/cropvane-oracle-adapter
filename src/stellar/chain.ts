import { Keypair } from "@stellar/stellar-sdk";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import type { Config } from "../config.js";
import { Client as IndexClient } from "./bindings/index.js";
import { Client as PolicyClient } from "./bindings/policy.js";

/**
 * The contract calls this service makes (docs/API.md, "Contract calls"),
 * behind an interface so the jobs can be tested without a network.
 */

/** Index contract error codes the jobs react to (cropvane-contracts SPEC.md). */
export const IndexErrorCode = { DuplicateReading: 9, AlreadyFinalized: 10 } as const;
/** Policy contract error codes the keeper reacts to. */
export const PolicyErrorCode = { SeasonNotEnded: 8, IndexNotFinal: 9, AlreadySettled: 10 } as const;

/** A contract call rejected with the contract's own error code. */
export class ContractError extends Error {
  readonly code: number;

  constructor(code: number, message: string) {
    super(message);
    this.name = "ContractError";
    this.code = code;
  }
}

/** Turns an SDK error into a ContractError when it carries `Error(Contract, #N)`. */
export function asContractError(error: unknown): unknown {
  const message = error instanceof Error ? error.message : String(error);
  const match = /Error\(Contract, #(\d+)\)/.exec(message);
  return match ? new ContractError(Number(match[1]), message) : error;
}

export interface OracleReading {
  oracle: string;
  rainfall_mm_x10: number;
  observed_at: number;
}

export interface PolicyView {
  id: number;
  product: string;
  settled: boolean;
}

export interface ProductView {
  region: string;
  period: number;
  /** Unix seconds. */
  season_end: number;
}

export interface Chain {
  /** The oracle account that signs this instance's transactions. */
  readonly oracle: string;
  /** Submits a reading and returns the transaction hash. */
  submitReading(reading: {
    region: string;
    period: number;
    rainfall_mm_x10: number;
    observed_at: number;
  }): Promise<string>;
  finalized(region: string, period: number): Promise<number | null>;
  readings(region: string, period: number): Promise<OracleReading[]>;
  getPolicy(id: number): Promise<PolicyView | null>;
  getProduct(id: string): Promise<ProductView | null>;
  /** Settles a policy and returns the transaction hash. */
  settle(policyId: number): Promise<string>;
}

async function call<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw asContractError(error);
  }
}

function hashOf(sent: { sendTransactionResponse?: { hash: string } }): string {
  const hash = sent.sendTransactionResponse?.hash;
  if (!hash) throw new Error("the RPC returned no transaction hash");
  return hash;
}

/** The real chain: the generated bindings, signing with the oracle key. */
export function stellarChain(config: Config): Chain {
  const keypair = Keypair.fromSecret(config.ORACLE_SECRET_KEY);
  const { signTransaction } = basicNodeSigner(keypair, config.STELLAR_NETWORK_PASSPHRASE);
  const common = {
    networkPassphrase: config.STELLAR_NETWORK_PASSPHRASE,
    rpcUrl: config.STELLAR_RPC_URL,
    publicKey: keypair.publicKey(),
    signTransaction,
  };
  const index = new IndexClient({ ...common, contractId: config.INDEX_CONTRACT_ID });
  const policy = new PolicyClient({ ...common, contractId: config.POLICY_CONTRACT_ID });

  return {
    oracle: keypair.publicKey(),

    submitReading: (reading) =>
      call(async () => {
        const tx = await index.submit_reading({
          oracle: keypair.publicKey(),
          region: reading.region,
          period: reading.period,
          rainfall_mm_x10: reading.rainfall_mm_x10,
          observed_at: BigInt(reading.observed_at),
        });
        return hashOf(await tx.signAndSend());
      }),

    finalized: (region, period) =>
      call(async () => (await index.finalized({ region, period })).result ?? null),

    readings: (region, period) =>
      call(async () =>
        (await index.readings({ region, period })).result.map((r) => ({
          oracle: r.oracle,
          rainfall_mm_x10: r.rainfall_mm_x10,
          observed_at: Number(r.observed_at),
        })),
      ),

    getPolicy: (id) =>
      call(async () => {
        const found = (await policy.get_policy({ id: BigInt(id) })).result;
        return found ? { id: Number(found.id), product: found.product, settled: found.settled } : null;
      }),

    getProduct: (id) =>
      call(async () => {
        const found = (await policy.get_product({ id })).result;
        return found
          ? { region: found.region, period: found.period, season_end: Number(found.season_end) }
          : null;
      }),

    settle: (policyId) =>
      call(async () => {
        const tx = await policy.settle({ policy_id: BigInt(policyId) });
        return hashOf(await tx.signAndSend());
      }),
  };
}
