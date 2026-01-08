import { Token } from '@uniswap/sdk-core';
import { ethers } from 'ethers';

import { erc20Interface, getMulticallAddress, MULTICALL_ABI } from '../config';

const tokens = new Map<string, Map<string, Token>>();

export async function getToken(address: string, provider: ethers.Provider): Promise<Token> {
  const network = await provider.getNetwork();

  let chainTokens = tokens.get(network.name)!;
  if (chainTokens && chainTokens.has(address)) {
    return chainTokens.get(address)!;
  }

  if (!chainTokens) {
    chainTokens = new Map();
    tokens.set(network.name, chainTokens);
  }

  const calls = [
    {
      target: address,
      allowFailure: false,
      callData: erc20Interface.encodeFunctionData('decimals'),
    },
    {
      target: address,
      allowFailure: false,
      callData: erc20Interface.encodeFunctionData('symbol'),
    },
    {
      target: address,
      allowFailure: false,
      callData: erc20Interface.encodeFunctionData('name'),
    },
  ];

  const multicallContract = new ethers.Contract(
    getMulticallAddress(network.name),
    MULTICALL_ABI,
    provider,
  );

  const results = await multicallContract.aggregate3.staticCall(calls);

  const [decimals, symbol, name]: [bigint, string, string] = results.map(
    (result: [boolean, string], index: number) => {
      const selector = calls[index].callData.slice(0, 10);
      return erc20Interface.decodeFunctionResult(selector, result[1]);
    },
  );

  const token = new Token(
    Number(network.chainId),
    address.toLowerCase(),
    Number(decimals),
    symbol,
    name,
  );

  chainTokens.set(address, token);

  return token;
}
