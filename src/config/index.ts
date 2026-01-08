import { required } from './env';

export * from './abi';
export * from './executor';
export * from './logging';
export * from './mail';
export * from './rpc';
export * from './simulator';

export function getPrivateKey(): string {
  return required('WALLET_PRIVATE_KEY');
}

export function getMulticallAddress(_chain: string): string {
  return '0xcA11bde05977b3631167028862bE2a173976CA11';
}
