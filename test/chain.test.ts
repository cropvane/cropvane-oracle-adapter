import { AssembledTransaction } from "@stellar/stellar-sdk/contract";
import { describe, expect, it } from "vitest";
import { ArchivedError, asContractError, ContractError, IndexErrorCode } from "../src/stellar/chain.js";

describe("asContractError", () => {
  it("reads the contract's error code out of a simulation failure", () => {
    const sdkError = new Error(
      'HostError: Error(Contract, #9)\n\nEvent log (newest first):\n   0: [Diagnostic Event] ...',
    );
    const converted = asContractError(sdkError);

    expect(converted).toBeInstanceOf(ContractError);
    expect((converted as ContractError).code).toBe(IndexErrorCode.DuplicateReading);
    expect((converted as ContractError).message).toBe(sdkError.message);
  });

  it("maps ExpiredState simulation errors to ArchivedError", () => {
    const expired = new AssembledTransaction.Errors.ExpiredState("You need to restore some contract state");
    const converted = asContractError(expired);

    expect(converted).toBeInstanceOf(ArchivedError);
    expect((converted as ArchivedError).message).toBe(expired.message);
  });

  it("passes other errors through unchanged", () => {
    const network = new Error("socket hang up");
    expect(asContractError(network)).toBe(network);
    expect(asContractError("Error(WasmVm, InvalidAction)")).toBe("Error(WasmVm, InvalidAction)");
  });
});
