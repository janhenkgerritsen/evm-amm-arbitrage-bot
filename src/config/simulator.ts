import { required } from './env';

export type SimulatorConfig = {
  startTokenAddress: string;
  amountIn: string;
  minAmountIn: string;
  maxAmountIn: string;
  amountStepSize: string;
};

export function getSimulatorConfig(): SimulatorConfig {
  return {
    startTokenAddress: required('SIMULATOR_START_TOKEN_ADDRESS'),
    amountIn: required('SIMULATOR_AMOUNT_IN'),
    minAmountIn: required('SIMULATOR_MIN_AMOUNT_IN'),
    maxAmountIn: required('SIMULATOR_MAX_AMOUNT_IN'),
    amountStepSize: required('SIMULATOR_AMOUNT_STEP_SIZE'),
  };
}
