# Arbitrage Bot (Circular AMM Arbitrage)

This repository contains a TypeScript-based arbitrage bot that detects and optionally executes circular arbitrage opportunities across multiple AMM-style protocols.

The project was built primarily as a learning exercise around AMM mechanics, off-chain swap simulation, routing, and orchestration, and has grown into a modular and extensible codebase.

## Scope

- Focused on circular arbitrage (tokenIn = tokenOut)
- Designed for EVM-compatible chains (tested on Avalanche)
- Modular architecture that can be extended to:
  - additional protocols
  - other EVM chains
  - other arbitrage shapes (with development effort)

## High-Level Architecture

At a high level, the bot operates as follows:

1. Block monitoring via a configurable RPC provider setup
2. Pool state tracking and periodic validation
3. Route generation (configurable start/end token, max length)
4. Simulation of candidate routes using protocol adapters
5. Opportunity filtering based on profitability thresholds
6. Optional execution via an external smart contract

While a single RPC provider can be used, the architecture supports multiple providers and benefits from doing so for performance and reliability.

## Supported Protocols & Chain

### Chain

- EVM-compatible (tested on Avalanche)

### Protocol adapters

- Blackhole V2
- Blackhole V3
- Pharaoh V2
- Pharaoh V3
- Pangolin V3

Some adapters (e.g. Algebra-based implementations) act as shared AMM primitives rather than standalone protocols. In those cases, pool discovery is handled by the concrete protocol adapter.

## Execution

Arbitrage execution is performed via a dedicated executor smart contract.

This repository contains the off-chain execution logic, including:

- construction of execution plans/routes
- broadcasting transactions via one or more RPC providers
- tracking execution success or failure

The Solidity source code for the executor contract is maintained in a separate repository:

- https://github.com/janhenkgerritsen/arbitrage-executor

Keeping the smart contract separate avoids mixing TypeScript infrastructure code with on-chain Solidity logic, while still allowing tight integration between detection and execution.

## Project Structure (Overview)

```
src/
├─ bootstrap/ Application startup and orchestration logic
├─ protocols/ Protocol and AMM adapters
├─ utils/ Shared utilities (logging, tokens, helpers, etc)
│
├─ route.ts Route construction and validation
├─ simulate.ts Trade simulation and pricing
├─ execute.ts Execution orchestration (off-chain side)
├─ state.ts Pool and system state tracking
└─ index.ts Entry point
```

The codebase is structured so that protocol-specific logic is isolated inside protocol adapters, while routing, simulation, and execution orchestration remain protocol-agnostic.

## Non-Goals

This project does not aim to be:

- a production-ready trading bot
- a fully generalized multi-chain arbitrage framework
- a turnkey solution for automated trading

## License

This project is licensed under the MIT License.

If you use this code as a basis for other projects, attribution is appreciated.
