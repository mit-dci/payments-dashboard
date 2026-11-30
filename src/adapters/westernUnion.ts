
export interface Corridor {
  senderCountry: string;   // ISO2, e.g. "US"
  senderCurrency: string;  // ISO3, e.g. "USD"
  senderState?: string;    // e.g. "MA" — WU requires a US state for US senders
  receiverCountry: string; // ISO2, e.g. "MX"
  receiverCurrency: string;// ISO3, e.g. "MXN"
}

export interface Quote {
  provider: 'western_union';
  corridor: string;             // "US-MX"
  sendAmount: number;
  sendCurrency: string;
  receiveCurrency: string;
  fundIn: string;               // "CC" | "DC" | "AC" | "AD" | "AR" | "AP" | "GP"
  fundOut: string;              // "MM" | "DB" | "MB"
  payoutService: string;        // "Money In Minutes" | "Direct to Bank" | "Mobile Money Transfer"
  fxRate: number;
  receiveAmount: number;
  feeUSD: number;
  totalChargedUSD: number;
  speedDays: number;            // service-level max days (from services_groups.speed_days)
  speedRaw: string;             // raw indicator per pay_group, e.g. "0" or "0-4"
  fundInSpeed?: string;         // e.g. "0" (instant) or "4" (~4 business days, ACH)
  fundOutSpeed?: string;        // payout-side speed code
  speedLabel: string;           // human-readable, e.g. "Minutes" or "Minutes – 4 days"
  fetchedAt: string;            // ISO timestamp
}

// Maps WU's numeric speed codes to a human-readable bucket.
// "0" = instant/minutes, "4" = ~4 business days (typical ACH hold),
// "0-4" = range (one leg instant, the other up to 4 days).
function labelForSpeed(indicator: string | undefined, fundIn?: string, fundOut?: string): string {
  const code = indicator ?? [fundIn, fundOut].filter(Boolean).join('-');
  if (!code) return 'Unknown';
  if (code === '0') return 'Minutes';
  if (code === '4') return 'Up to 4 days';
  if (code === '0-4' || code === '4-0') return 'Minutes – 4 days';
  // generic fallback like "1-2", "2": describe in business days
  if (/^\d+$/.test(code)) return `Up to ${code} days`;
  if (/^\d+-\d+$/.test(code)) return `${code} days`;
  return code;
}

const ENDPOINT = 'https://www.westernunion.com/wuconnect/prices/catalog';

const HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
};

interface RawPayGroup {
  fund_in: string;
  fx_rate: number;
  send_amount: number;
  receive_amount: number;
  gross_amount: number;
  gross_fee: number;
  speed_indicator?: string;
  fund_in_speed?: string;
  fund_out_speed?: string;
}

interface RawServiceGroup {
  service: string;
  service_name: string;
  fund_out: string;
  fund_out_mnem: string;
  speed_days: number;
  pay_groups: RawPayGroup[];
}

interface RawResponse {
  response_status: { status: number; code: string; message: string };
  services_groups?: RawServiceGroup[];
}


function buildPayload(corridor: Corridor, sendAmount: number) {
  return {
    receiver: {
      curr_iso3: corridor.receiverCurrency,
      cty_iso2_ext: corridor.receiverCountry,
    },
    sender: {
      client: 'WUCOM',
      channel: 'WWEB',
      cty_iso2_ext: corridor.senderCountry,
      curr_iso3: corridor.senderCurrency,
      province_state: corridor.senderState ?? 'MA',
      send_amount: sendAmount,
      funds_in: '*',
    },
  };
}

export async function fetchQuotes(
  corridor: Corridor,
  sendAmount: number,
): Promise<Quote[]> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify(buildPayload(corridor, sendAmount)),
  });
  

  if (!res.ok) {
    throw new Error(`WU request failed: ${res.status} ${res.statusText}`);
  }

  const data = (await res.json()) as RawResponse;

  // WU's response_status.status:
  //   0 = success, all requested options returned.
  //   1 = warning — some options were filtered (e.g. P0039 "ABOVE MAX PAYOUT")
  //       but `services_groups` may still contain usable quotes. Proceed if so.
  //   >1 = hard error.
  const status = data.response_status?.status ?? 0;
  const hasData = (data.services_groups?.length ?? 0) > 0;
  if (status > 1 || (status !== 0 && !hasData)) {
    throw new Error(
      `WU returned non-success status: ${data.response_status?.code} ${data.response_status?.message}`,
    );
  }

  const fetchedAt = new Date().toISOString();
  const corridorKey = `${corridor.senderCountry}-${corridor.receiverCountry}`;
  const quotes: Quote[] = [];

  for (const svc of data.services_groups ?? []) {
    for (const pg of svc.pay_groups) {
      quotes.push({
        provider: 'western_union',
        corridor: corridorKey,
        sendAmount: pg.send_amount,
        sendCurrency: corridor.senderCurrency,
        receiveCurrency: corridor.receiverCurrency,
        fundIn: pg.fund_in,
        fundOut: svc.fund_out_mnem,
        payoutService: svc.service_name,
        fxRate: pg.fx_rate,
        receiveAmount: pg.receive_amount,
        feeUSD: pg.gross_fee,
        totalChargedUSD: pg.gross_amount,
        speedDays: svc.speed_days,
        speedRaw: pg.speed_indicator ?? [pg.fund_in_speed, pg.fund_out_speed].filter(Boolean).join('-'),
        fundInSpeed: pg.fund_in_speed,
        fundOutSpeed: pg.fund_out_speed,
        speedLabel: labelForSpeed(pg.speed_indicator, pg.fund_in_speed, pg.fund_out_speed),
        fetchedAt,
      });
    }
  }

  return quotes;
}

export async function fetchQuotesForAmounts(
  corridor: Corridor,
  sendAmounts: number[],
): Promise<Quote[]> {
  const all: Quote[] = [];
  for (const amt of sendAmounts) {
    const quotes = await fetchQuotes(corridor, amt);
    all.push(...quotes);
    //  small delay between requests
    await new Promise((r) => setTimeout(r, 400));
  }
  return all;
}
