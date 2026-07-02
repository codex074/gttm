const USD_THB_ENDPOINT = 'https://api.frankfurter.dev/v2/rate/USD/THB';

interface FrankfurterRateResponse {
  date?: unknown;
  base?: unknown;
  quote?: unknown;
  rate?: unknown;
}

export interface ExchangeRateResult {
  rate: number;
  referenceDate: string;
  fetchedAt: string;
  source: 'Frankfurter';
}

export async function fetchLatestUsdThb(signal?: AbortSignal): Promise<ExchangeRateResult> {
  const response = await fetch(USD_THB_ENDPOINT, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Exchange-rate API returned ${response.status}`);
  }

  const data = await response.json() as FrankfurterRateResponse;
  if (
    data.base !== 'USD'
    || data.quote !== 'THB'
    || typeof data.date !== 'string'
    || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)
    || typeof data.rate !== 'number'
    || !Number.isFinite(data.rate)
    || data.rate <= 0
  ) {
    throw new Error('Exchange-rate API returned an invalid response');
  }

  return {
    rate: data.rate,
    referenceDate: data.date,
    fetchedAt: new Date().toISOString(),
    source: 'Frankfurter',
  };
}
