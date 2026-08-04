export type AssetClass = 'stock' | 'fund' | 'gold' | 'cash';
export type AppId = 'dime' | 'finnomena' | 'streaming' | 'bank' | 'goldshop';
export type Currency = 'USD' | 'THB';
export type TxType = 'ซื้อ' | 'ขาย' | 'ปันผล' | 'ภาษี' | 'ฝาก' | 'ถอน' | 'อื่นๆ';
export type TabId = 'dashboard' | 'holdings' | 'add' | 'log' | 'prices';
export type ToastKind = 'ok' | 'error';

export interface Holding {
  cls: AssetClass;
  app: AppId;
  ccy: Currency;
  sym: string;
  shares: number;
  avg: number;
  div: number;
}

export interface CashAccount {
  app: AppId;
  ccy: Currency;
  name: string;
  amount: number;
}

export interface Transaction {
  id: string;
  no: number;
  dt: string;
  dtISO: string;
  time: string;
  cls: AssetClass;
  type: TxType;
  sym: string;
  amount: number;
  price: number;
  shares: number;
  fee: number;
  cash: number;
  ccy: Currency;
  note: string;
}

export interface TxForm {
  date: string;
  time: string;
  cls: AssetClass;
  ccy: Currency;
  type: TxType;
  sym: string;
  amount: string;
  price: string;
  shares: string;
  fee: string;
  note: string;
}

export interface ConfettiPiece {
  left: number;
  delay: number;
  dur: number;
  color: string;
  w: number;
  h: number;
  round: boolean;
}

export interface PortfolioState {
  tab: TabId;
  fx: number;
  prices: Record<string, number>;
  priceHistory: Record<string, Record<string, number>>;
  holdings: Holding[];
  cash: CashAccount[];
  closed: string[];
  txs: Transaction[];
  filter: string;
  yearFilter: string;
  quarterFilter: string;
  form: TxForm;
  realized: number;
  divClosed: number;
  investedAll: number;
}

export interface AuthUser {
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export interface AppMeta {
  name: string;
  img: string;
}

export interface ClassMeta {
  label: string;
  icon: string;
  color: string;
}
