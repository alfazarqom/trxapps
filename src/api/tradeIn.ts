import { callEdgeFunction } from './client';

export interface TradeInDeviceOption {
  id: string;
  label: string;
  category: string;
  credit: number;
}

export interface TradeInConditionOption {
  id: 'flawless' | 'good' | 'worn';
  label: string;
  multiplier: number;
}

export interface TradeInQuoteResult {
  id?: string;
  deviceId: string;
  deviceLabel: string;
  condition: 'flawless' | 'good' | 'worn';
  estimatedCredit: number;
  appliedToAccount: boolean;
}

export async function fetchTradeInCatalog(signal?: AbortSignal): Promise<{
  devices: TradeInDeviceOption[];
  conditions: TradeInConditionOption[];
}> {
  const data = await callEdgeFunction<{
    success?: boolean;
    devices?: Array<{
      id: string;
      label: string;
      category?: string;
      base_credit_myr: number;
    }>;
    conditions?: TradeInConditionOption[];
  }>('trxapps-trade-in', {
    method: 'GET',
    signal,
  });

  const devices = Array.isArray(data.devices)
    ? data.devices.map((d) => ({
        id: d.id,
        label: d.label,
        category: d.category ?? 'Apple',
        credit: Number(d.base_credit_myr ?? 0),
      }))
    : [];

  const conditions = Array.isArray(data.conditions) ? data.conditions : [];
  return { devices, conditions };
}

export async function calculateTradeInQuote(
  deviceId: string,
  condition: 'flawless' | 'good' | 'worn'
): Promise<TradeInQuoteResult> {
  const data = await callEdgeFunction<{
    success?: boolean;
    applied_to_account?: boolean;
    quote?: {
      id?: string;
      device_id?: string;
      device_label?: string;
      condition?: 'flawless' | 'good' | 'worn';
      estimated_credit?: number | string;
    };
  }>('trxapps-trade-in', {
    method: 'POST',
    body: {
      device_id: deviceId,
      condition,
    },
  });

  if (!data.quote) {
    throw new Error('Unable to calculate trade-in quote');
  }

  return {
    id: data.quote.id,
    deviceId: data.quote.device_id ?? deviceId,
    deviceLabel: data.quote.device_label ?? deviceId,
    condition: data.quote.condition ?? condition,
    estimatedCredit: Number(data.quote.estimated_credit ?? 0),
    appliedToAccount: Boolean(data.applied_to_account),
  };
}
