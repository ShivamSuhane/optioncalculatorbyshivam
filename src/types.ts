export interface Trade {
  id: string;
  tradeId: string;
  buyPrice: number;
  buyLot: number;
  buyQty: number;
  buyTurnover: number;
  sellPrice: number;
  sellLot: number;
  sellQty: number;
  sellTurnover: number;
  totalTurnover: number;
}

export interface TradeResult extends Trade {
  grossProfit: number;
  brokerage: number;
  stt: number;
  exchangeFee: number;
  ipft: number;
  sebi: number;
  stampDuty: number;
  gst: number;
  totalCharges: number;
  netProfit: number;
}

export interface ChargeToggles {
  brokerage: boolean;
  stt: boolean;
  exchangeFee: boolean;
  sebi: boolean;
  stampDuty: boolean;
  gst: boolean;
  ipft: boolean;
}

export interface AppSettings {
  defaultQty: number;
  brokerageType: 'flat' | 'percentage';
  flatBrokerage: number;
  minPercentage: number;
  maxBrokerage: number;
  sttRate: number;
  exchangeFeeRate: number;
  ipftRate: number;
  sebiRate: number;
  sebiMinimum: number;
  stampDutyRate: number;
  stampMinimum: number;
  gstRate: number;
  chargeToggles: ChargeToggles;
}

export interface ConsolidatedResults {
  totalBuyTurnover: number;
  totalSellTurnover: number;
  totalTurnover: number;
  totalGrossProfit: number;
  totalBrokerage: number;
  totalStt: number;
  totalExchangeFee: number;
  totalIpft: number;
  totalSebi: number;
  totalStampDuty: number;
  totalGst: number;
  totalCharges: number;
  totalNetProfit: number;
  tradeResults: TradeResult[];
}
