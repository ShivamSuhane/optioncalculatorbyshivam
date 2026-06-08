import { useMemo, useState } from 'react';
import { Calculator, ChevronDown, ChevronUp, Eye, EyeOff, FileSpreadsheet, FileText, Heart, Info, Pencil, Plus, Settings as SettingsIcon, Table, Trash2, X } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { AppSettings, ChargeToggles, ConsolidatedResults, Trade, TradeResult } from './types';

const DEF_T: ChargeToggles = { brokerage: true, stt: true, exchangeFee: true, sebi: true, stampDuty: true, gst: true, ipft: false };
const DEF: AppSettings = { defaultQty: 65, brokerageType: 'flat', flatBrokerage: 0, minPercentage: 0, maxBrokerage: 0, sttRate: 0.15, exchangeFeeRate: 0.03553, ipftRate: 0.0005, sebiRate: 0.0001, sebiMinimum: 0.1, stampDutyRate: 0.003, stampMinimum: 1, gstRate: 18, chargeToggles: DEF_T };

const genId = (i: number) => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}${String(i+1).padStart(2,'0')}`; };
const fmt = (v: number, d = 2) => '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtN = (v: number, d = 2) => v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const round2 = (v: number) => Math.round(v * 100) / 100;
const roundToSebiMultiple = (v: number, min: number) => {
  if (v <= 0) return 0;
  if (v < min) return min;
  return Math.ceil(v / min) * min;
};
const ic = 'w-full mt-1 px-2 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none';

type ChargeInfoKey = 'brokerage' | 'stt' | 'exchangeFee' | 'ipft' | 'sebi' | 'stampDuty' | 'gst' | null;

const App = () => {
  const [settings, setSettings] = useState<AppSettings>(DEF);
  const ct = settings.chargeToggles;
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'rates' | 'charges'>('rates');
  const [isChargesOpen, setIsChargesOpen] = useState(false);
  const [isTurnoverOpen, setIsTurnoverOpen] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [showTrades, setShowTrades] = useState(false);
  const [editingTrade, setEditingTrade] = useState<Trade | null>(null);
  const [chargeInfo, setChargeInfo] = useState<ChargeInfoKey>(null);

  const [buyPrice, setBuyPrice] = useState('');
  const [buyLot, setBuyLot] = useState('1');
  const [buyQty, setBuyQty] = useState(String(DEF.defaultQty));
  const [sellPrice, setSellPrice] = useState('');
  const [sellLot, setSellLot] = useState('1');
  const [sellQty, setSellQty] = useState(String(DEF.defaultQty));
  const [trades, setTrades] = useState<Trade[]>([]);

  const bp = parseFloat(buyPrice) || 0, bl = parseFloat(buyLot) || 0, bq = parseInt(buyQty) || 0;
  const sp = parseFloat(sellPrice) || 0, sl = parseFloat(sellLot) || 0, sq = parseInt(sellQty) || 0;
  const liveBT = bp * bq, liveST = sp * sq;

  const syncBuyLot = (v: string) => { setBuyLot(v); setBuyQty(String(Math.round((parseFloat(v)||0)*settings.defaultQty))); };
  const syncBuyQty = (v: string) => { setBuyQty(v); setBuyLot(settings.defaultQty>0?String(parseFloat(((parseInt(v)||0)/settings.defaultQty).toFixed(2))):'0'); };
  const syncSellLot = (v: string) => { setSellLot(v); setSellQty(String(Math.round((parseFloat(v)||0)*settings.defaultQty))); };
  const syncSellQty = (v: string) => { setSellQty(v); setSellLot(settings.defaultQty>0?String(parseFloat(((parseInt(v)||0)/settings.defaultQty).toFixed(2))):'0'); };

  const calcRaw = (trade: Trade): TradeResult => {
    const bt=trade.buyTurnover, st=trade.sellTurnover, tt=trade.totalTurnover, gp=st-bt;
    const z: TradeResult = { ...trade, grossProfit:gp, brokerage:0, stt:0, exchangeFee:0, ipft:0, sebi:0, stampDuty:0, gst:0, totalCharges:0, netProfit:gp };
    if (bt<=0&&st<=0) return z;
    let brok=0;
    if (ct.brokerage) { if (settings.brokerageType==='flat') brok=settings.flatBrokerage*2; else { const bB=bt>0?(bt*settings.minPercentage)/100:0; const sB=st>0?(st*settings.minPercentage)/100:0; brok=(settings.maxBrokerage>0?Math.min(bB,settings.maxBrokerage):bB)+(settings.maxBrokerage>0?Math.min(sB,settings.maxBrokerage):sB); } }
    const stt=ct.stt&&st>0?(st*settings.sttRate)/100:0;
    const exchangeFee=ct.exchangeFee&&tt>0?(tt*settings.exchangeFeeRate)/100:0;
    const ipft=ct.ipft&&tt>0?(tt*settings.ipftRate)/100:0;
    const sebi=ct.sebi&&tt>0?(tt*settings.sebiRate)/100:0;
    const stampDuty=ct.stampDuty&&bt>0?(bt*settings.stampDutyRate)/100:0;
    const gstBase=brok+exchangeFee+ipft+sebi;
    const gst=ct.gst&&gstBase>0?gstBase*(settings.gstRate/100):0;
    const tc=brok+stt+exchangeFee+ipft+sebi+stampDuty+gst;
    return { ...trade, grossProfit:gp, brokerage:brok, stt, exchangeFee, ipft, sebi, stampDuty, gst, totalCharges:tc, netProfit:gp-tc };
  };

  const applyRules = (r: TradeResult): TradeResult => {
    const brokerage=round2(r.brokerage);
    const stt=ct.stt&&r.sellTurnover>0?Math.round(r.stt):0;
    const exchangeFee=ct.exchangeFee&&r.totalTurnover>0?round2(r.exchangeFee):0;
    const ipft=ct.ipft&&r.totalTurnover>0?round2(r.ipft):0;
    const sebi=ct.sebi&&r.totalTurnover>0?roundToSebiMultiple(r.sebi,settings.sebiMinimum):0;
    const stampDuty=ct.stampDuty&&r.buyTurnover>0?Math.max(settings.stampMinimum,Math.round(r.stampDuty)):0;
    const gst=ct.gst?round2((brokerage+exchangeFee+ipft+sebi)*(settings.gstRate/100)):0;
    const tc=brokerage+stt+exchangeFee+ipft+sebi+stampDuty+gst;
    return { ...r, brokerage, stt, exchangeFee, ipft, sebi, stampDuty, gst, totalCharges:tc, netProfit:r.grossProfit-tc };
  };

  const sumRaw = (list: TradeResult[]) => list.reduce((a,t) => ({ totalBuyTurnover:a.totalBuyTurnover+t.buyTurnover, totalSellTurnover:a.totalSellTurnover+t.sellTurnover, totalTurnover:a.totalTurnover+t.totalTurnover, totalGrossProfit:a.totalGrossProfit+t.grossProfit, totalBrokerage:a.totalBrokerage+t.brokerage, totalStt:a.totalStt+t.stt, totalExchangeFee:a.totalExchangeFee+t.exchangeFee, totalIpft:a.totalIpft+t.ipft, totalSebi:a.totalSebi+t.sebi, totalStampDuty:a.totalStampDuty+t.stampDuty, totalGst:a.totalGst+t.gst, totalCharges:a.totalCharges+t.totalCharges, totalNetProfit:a.totalNetProfit+t.netProfit }), { totalBuyTurnover:0, totalSellTurnover:0, totalTurnover:0, totalGrossProfit:0, totalBrokerage:0, totalStt:0, totalExchangeFee:0, totalIpft:0, totalSebi:0, totalStampDuty:0, totalGst:0, totalCharges:0, totalNetProfit:0 });

  const consolidate = (raw: ReturnType<typeof sumRaw>, tr: TradeResult[]): ConsolidatedResults => {
    const totalBrokerage=round2(raw.totalBrokerage); const totalStt=ct.stt?Math.round(raw.totalStt):0;
    const totalExchangeFee=ct.exchangeFee?round2(raw.totalExchangeFee):0;
    const totalIpft=ct.ipft?round2(raw.totalIpft):0;
    const totalSebi=ct.sebi?roundToSebiMultiple(raw.totalSebi,settings.sebiMinimum):0;
    const totalStampDuty=ct.stampDuty?(raw.totalStampDuty>0?Math.max(settings.stampMinimum,Math.round(raw.totalStampDuty)):0):0;
    const totalGst=ct.gst?round2((totalBrokerage+totalExchangeFee+totalIpft+totalSebi)*(settings.gstRate/100)):0;
    const totalCharges=totalBrokerage+totalStt+totalExchangeFee+totalIpft+totalSebi+totalStampDuty+totalGst;
    return { totalBuyTurnover:raw.totalBuyTurnover, totalSellTurnover:raw.totalSellTurnover, totalTurnover:raw.totalTurnover, totalGrossProfit:raw.totalGrossProfit, totalBrokerage, totalStt, totalExchangeFee, totalIpft, totalSebi, totalStampDuty, totalGst, totalCharges, totalNetProfit:raw.totalGrossProfit-totalCharges, tradeResults:tr };
  };

  const liveTrade: Trade|null = bp>0&&sp>0?{ id:'live', tradeId:'', buyPrice:bp, buyLot:bl, buyQty:bq, buyTurnover:liveBT, sellPrice:sp, sellLot:sl, sellQty:sq, sellTurnover:liveST, totalTurnover:liveBT+liveST }:null;

  const rawAll = useMemo(() => [...trades,...(liveTrade?[liveTrade]:[])].map((t,i)=>({...calcRaw(t),tradeId:genId(i)})), [trades,liveTrade,settings]);
  const rawSavedList = useMemo(() => trades.map((t,i)=>({...calcRaw(t),tradeId:genId(i)})), [trades,settings]);
  const rawAllSum = useMemo(()=>sumRaw(rawAll),[rawAll]);
  const rawSavedSum = useMemo(()=>sumRaw(rawSavedList),[rawSavedList]);
  const results = useMemo(()=>consolidate(rawAllSum,rawAll),[rawAllSum,rawAll,settings]);
  const saved = useMemo(()=>consolidate(rawSavedSum,rawSavedList),[rawSavedSum,rawSavedList,settings]);

  const sBQT=useMemo(()=>trades.reduce((s,t)=>s+t.buyQty,0),[trades]);
  const sSQT=useMemo(()=>trades.reduce((s,t)=>s+t.sellQty,0),[trades]);
  const sBLT=useMemo(()=>trades.reduce((s,t)=>s+t.buyLot,0),[trades]);
  const sSLT=useMemo(()=>trades.reduce((s,t)=>s+t.sellLot,0),[trades]);

  const hasAny=rawAll.length>0, hasSaved=trades.length>0;
  const isP=results.totalNetProfit>=0, isSP=saved.totalNetProfit>=0;
  const fc=isSP?'bg-green-700':'bg-red-700';

  const calcBE = (side:'buy'|'sell',fp:number,fq:number,oq:number)=>{
    const net=(p:number)=>{const bP=side==='buy'?fp:p,sP=side==='sell'?fp:p,bQ=side==='buy'?fq:oq,sQ=side==='sell'?fq:oq;return applyRules(calcRaw({id:'',tradeId:'',buyPrice:bP,buyLot:0,buyQty:bQ,buyTurnover:bP*bQ,sellPrice:sP,sellLot:0,sellQty:sQ,sellTurnover:sP*sQ,totalTurnover:bP*bQ+sP*sQ})).netProfit;};
    let lo=0,hi=fp*2+100;while(hi<1e7&&(side==='buy'?net(hi)<0:net(hi)>0))hi*=2;
    for(let i=0;i<80;i++){const m=(lo+hi)/2;if(side==='buy'?net(m)>=0:net(m)>=0){if(side==='buy')hi=m;else lo=m;}else{if(side==='buy')lo=m;else hi=m;}}
    return side==='buy'?hi:lo;
  };
  const beSell=useMemo(()=>bp>0&&sp===0&&bq>0&&sq>0?calcBE('buy',bp,bq,sq):null,[bp,sp,bq,sq,settings]);
  const beBuy=useMemo(()=>sp>0&&bp===0&&sq>0&&bq>0?calcBE('sell',sp,sq,bq):null,[bp,sp,bq,sq,settings]);

  const addTrade=()=>{setTrades(p=>[...p,{id:crypto.randomUUID(),tradeId:'',buyPrice:bp,buyLot:bl,buyQty:bq,buyTurnover:liveBT,sellPrice:sp,sellLot:sl,sellQty:sq,sellTurnover:liveST,totalTurnover:liveBT+liveST}]);setBuyPrice('');setBuyLot('1');setBuyQty(String(settings.defaultQty));setSellPrice('');setSellLot('1');setSellQty(String(settings.defaultQty));};
  const removeTrade=(id:string)=>setTrades(p=>p.filter(t=>t.id!==id));
  const updateTrade=(u:Trade)=>{setTrades(p=>p.map(t=>t.id===u.id?u:t));setEditingTrade(null);};
  const toggleCharge=(k:keyof ChargeToggles)=>setSettings(s=>({...s,chargeToggles:{...s.chargeToggles,[k]:!s.chargeToggles[k]}}));

  // Charge info content
  const getChargeInfoContent = (key: ChargeInfoKey) => {
    if (!key) return null;
    const r = results;
    const info: Record<string, { title: string; color: string; lines: string[] }> = {
      brokerage: { title: 'Brokerage', color: 'blue', lines: [
        `Type: ${settings.brokerageType === 'flat' ? 'Flat per order' : 'Percentage based'}`,
        settings.brokerageType === 'flat' ? `Rate: ₹${settings.flatBrokerage} per executed order` : `Rate: ${settings.minPercentage}% per side${settings.maxBrokerage > 0 ? ` (max ₹${settings.maxBrokerage})` : ''}`,
        `Applied on: Buy + Sell (2 orders per trade)`,
        `Calculation: ${settings.brokerageType === 'flat' ? `₹${settings.flatBrokerage} × 2 × ${rawAll.length} trade(s)` : `% × Turnover per side`}`,
        `Raw Total: ${fmt(rawAllSum.totalBrokerage)}`,
        `Final Applied: ${fmt(r.totalBrokerage)}`,
        `GST applicable: Yes`,
      ]},
      stt: { title: 'STT (Securities Transaction Tax)', color: 'amber', lines: [
        `Rate: ${settings.sttRate}%`,
        `Applied on: Sell Turnover only`,
        `Condition: Sell Turnover > 0`,
        `Sell Turnover: ${fmt(r.totalSellTurnover)}`,
        `Raw Calculated: ${fmt(rawAllSum.totalStt)}`,
        `Rounding: Nearest whole rupee (Math.round)`,
        `Final Applied: ${fmt(r.totalStt)}`,
        `GST applicable: No`,
      ]},
      exchangeFee: { title: 'Exchange Fee', color: 'violet', lines: [
        `Rate: ${settings.exchangeFeeRate}%`,
        `Applied on: Total Turnover`,
        `Condition: Total Turnover > 0`,
        `Total Turnover: ${fmt(r.totalTurnover)}`,
        `Raw Calculated: ${fmt(rawAllSum.totalExchangeFee)}`,
        `Rounding: 2 decimal places`,
        `Final Applied: ${fmt(r.totalExchangeFee)}`,
        `GST applicable: Yes`,
      ]},
      ipft: { title: 'IPFT (Separate)', color: 'emerald', lines: [
        `Rate: ${settings.ipftRate}%`,
        `Applied on: Total Turnover`,
        `Condition: Total Turnover > 0`,
        `Total Turnover: ${fmt(r.totalTurnover)}`,
        `Raw Calculated: ${fmt(rawAllSum.totalIpft, 4)}`,
        `Rounding: 2 decimal places`,
        `Final Applied: ${fmt(r.totalIpft)}`,
        `GST applicable: Yes`,
        `Status: ${ct.ipft ? 'Enabled' : 'Disabled (enable in Settings)'}`,
      ]},
      sebi: { title: 'SEBI Charges', color: 'cyan', lines: [
        `Rate: ${settings.sebiRate}%`,
        `Applied on: Total Turnover`,
        `Condition: Total Turnover > 0`,
        `Minimum: ₹${settings.sebiMinimum}`,
        `Rule: Always rounded to next ₹${settings.sebiMinimum} multiple`,
        `Example: 0.41 → 0.50, 0.46 → 0.50`,
        `Total Turnover: ${fmt(r.totalTurnover)}`,
        `Raw Calculated: ${fmt(rawAllSum.totalSebi, 4)}`,
        `Final Applied: ${fmt(r.totalSebi)}`,
        `GST applicable: Yes`,
      ]},
      stampDuty: { title: 'Stamp Duty', color: 'rose', lines: [
        `Rate: ${settings.stampDutyRate}%`,
        `Applied on: Buy Turnover only`,
        `Condition: Buy Turnover > 0`,
        `Minimum: ₹${settings.stampMinimum}`,
        `Rule: max(₹${settings.stampMinimum}, nearest whole rupee)`,
        `Buy Turnover: ${fmt(r.totalBuyTurnover)}`,
        `Raw Calculated: ${fmt(rawAllSum.totalStampDuty)}`,
        `Final Applied: ${fmt(r.totalStampDuty)}`,
        `GST applicable: No`,
      ]},
      gst: { title: 'GST (IGST)', color: 'fuchsia', lines: [
        `Rate: ${settings.gstRate}%`,
        `Applied on: Brokerage + Exchange Fee${ct.ipft ? ' + IPFT' : ''} + SEBI`,
        `NOT applied on: STT, Stamp Duty`,
        `GST Base: ${fmt(r.totalBrokerage)} + ${fmt(r.totalExchangeFee)}${ct.ipft ? ` + ${fmt(r.totalIpft)}` : ''} + ${fmt(r.totalSebi)}`,
        `Total GST Base: ${fmt(r.totalBrokerage + r.totalExchangeFee + (ct.ipft ? r.totalIpft : 0) + r.totalSebi)}`,
        `Raw Calculated: ${fmt(rawAllSum.totalGst)}`,
        `Rounding: 2 decimal places`,
        `Final Applied: ${fmt(r.totalGst)}`,
      ]},
    };
    return info[key] || null;
  };

  // Exports
  const exportXL=()=>{
    const rows=saved.tradeResults.map(t=>({'Trade ID':t.tradeId,'Buy Price':t.buyPrice,'Buy Lot':t.buyLot,'Buy Qty':t.buyQty,'Buy Turnover':t.buyTurnover,'Sell Price':t.sellPrice,'Sell Lot':t.sellLot,'Sell Qty':t.sellQty,'Sell Turnover':t.sellTurnover,'Total Turnover':t.totalTurnover,'Gross P/L':t.grossProfit,...(ct.brokerage?{'Brokerage':t.brokerage}:{}),...(ct.stt?{'STT':t.stt}:{}),...(ct.exchangeFee?{'Exchange Fee':t.exchangeFee}:{}),...(ct.ipft?{'IPFT':t.ipft}:{}),...(ct.sebi?{'SEBI':t.sebi}:{}),...(ct.stampDuty?{'Stamp Duty':t.stampDuty}:{}),...(ct.gst?{'GST':t.gst}:{}),'Total Charges':t.totalCharges,'Net P/L':t.netProfit}));
    rows.push({'Trade ID':'TOTAL','Buy Price':'' as any,'Buy Lot':sBLT,'Buy Qty':sBQT,'Buy Turnover':saved.totalBuyTurnover,'Sell Price':'' as any,'Sell Lot':sSLT,'Sell Qty':sSQT,'Sell Turnover':saved.totalSellTurnover,'Total Turnover':saved.totalTurnover,'Gross P/L':saved.totalGrossProfit,...(ct.brokerage?{'Brokerage':'' as any}:{}),...(ct.stt?{'STT':'' as any}:{}),...(ct.exchangeFee?{'Exchange Fee':'' as any}:{}),...(ct.ipft?{'IPFT':'' as any}:{}),...(ct.sebi?{'SEBI':'' as any}:{}),...(ct.stampDuty?{'Stamp Duty':'' as any}:{}),...(ct.gst?{'GST':'' as any}:{}),'Total Charges':saved.totalCharges,'Net P/L':saved.totalNetProfit} as any);
    rows.push({'Trade ID':'RAW CHARGES','Buy Price':'' as any,'Buy Lot':'' as any,'Buy Qty':'' as any,'Buy Turnover':'' as any,'Sell Price':'' as any,'Sell Lot':'' as any,'Sell Qty':'' as any,'Sell Turnover':'' as any,'Total Turnover':'' as any,'Gross P/L':'' as any,...(ct.brokerage?{'Brokerage':rawSavedSum.totalBrokerage}:{}),...(ct.stt?{'STT':rawSavedSum.totalStt}:{}),...(ct.exchangeFee?{'Exchange Fee':rawSavedSum.totalExchangeFee}:{}),...(ct.ipft?{'IPFT':rawSavedSum.totalIpft}:{}),...(ct.sebi?{'SEBI':rawSavedSum.totalSebi}:{}),...(ct.stampDuty?{'Stamp Duty':rawSavedSum.totalStampDuty}:{}),...(ct.gst?{'GST':rawSavedSum.totalGst}:{}),'Total Charges':rawSavedSum.totalCharges,'Net P/L':rawSavedSum.totalNetProfit} as any);
    rows.push({'Trade ID':'ADJUSTED CHARGES','Buy Price':'' as any,'Buy Lot':'' as any,'Buy Qty':'' as any,'Buy Turnover':'' as any,'Sell Price':'' as any,'Sell Lot':'' as any,'Sell Qty':'' as any,'Sell Turnover':'' as any,'Total Turnover':'' as any,'Gross P/L':'' as any,...(ct.brokerage?{'Brokerage':saved.totalBrokerage}:{}),...(ct.stt?{'STT':saved.totalStt}:{}),...(ct.exchangeFee?{'Exchange Fee':saved.totalExchangeFee}:{}),...(ct.ipft?{'IPFT':saved.totalIpft}:{}),...(ct.sebi?{'SEBI':saved.totalSebi}:{}),...(ct.stampDuty?{'Stamp Duty':saved.totalStampDuty}:{}),...(ct.gst?{'GST':saved.totalGst}:{}),'Total Charges':saved.totalCharges,'Net P/L':saved.totalNetProfit} as any);
    const ws=XLSX.utils.json_to_sheet(rows);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Trades');
    XLSX.writeFile(wb,`trades_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const exportPDF=()=>{
    const doc=new jsPDF('landscape','mm','a3');doc.setFontSize(16);doc.text('Options Trade Summary',10,14);doc.setFontSize(8);doc.text(new Date().toLocaleString('en-IN'),10,20);
    const hd=['ID','Buy₹','BLot','BQty','BuyT/O','Sell₹','SLot','SQty','SellT/O','TotalT/O','Gross',...(ct.brokerage?['Brok']:[]),...(ct.stt?['STT']:[]),...(ct.exchangeFee?['ExcFee']:[]),...(ct.ipft?['IPFT']:[]),...(ct.sebi?['SEBI']:[]),...(ct.stampDuty?['Stamp']:[]),...(ct.gst?['GST']:[]),'Charges','Net'];
    const body=saved.tradeResults.map(t=>[t.tradeId,fmtN(t.buyPrice,4),String(t.buyLot),String(t.buyQty),fmtN(t.buyTurnover),fmtN(t.sellPrice,4),String(t.sellLot),String(t.sellQty),fmtN(t.sellTurnover),fmtN(t.totalTurnover),fmtN(t.grossProfit),...(ct.brokerage?[fmtN(t.brokerage)]:[]),...(ct.stt?[fmtN(t.stt,2)]:[]),...(ct.exchangeFee?[fmtN(t.exchangeFee,2)]:[]),...(ct.ipft?[fmtN(t.ipft,2)]:[]),...(ct.sebi?[fmtN(t.sebi,2)]:[]),...(ct.stampDuty?[fmtN(t.stampDuty,2)]:[]),...(ct.gst?[fmtN(t.gst,2)]:[]),fmtN(t.totalCharges,2),fmtN(t.netProfit,2)]);
    body.push(['TOTAL','',String(sBLT),String(sBQT),fmtN(saved.totalBuyTurnover),'',String(sSLT),String(sSQT),fmtN(saved.totalSellTurnover),fmtN(saved.totalTurnover),fmtN(saved.totalGrossProfit),...(ct.brokerage?['']:[]),...(ct.stt?['']:[]),...(ct.exchangeFee?['']:[]),...(ct.ipft?['']:[]),...(ct.sebi?['']:[]),...(ct.stampDuty?['']:[]),...(ct.gst?['']:[]),fmtN(saved.totalCharges),fmtN(saved.totalNetProfit)]);
    body.push(['RAW CHARGES','','','','','','','','','','',...(ct.brokerage?[fmtN(rawSavedSum.totalBrokerage)]:[]),...(ct.stt?[fmtN(rawSavedSum.totalStt)]:[]),...(ct.exchangeFee?[fmtN(rawSavedSum.totalExchangeFee)]:[]),...(ct.ipft?[fmtN(rawSavedSum.totalIpft)]:[]),...(ct.sebi?[fmtN(rawSavedSum.totalSebi,2)]:[]),...(ct.stampDuty?[fmtN(rawSavedSum.totalStampDuty,2)]:[]),...(ct.gst?[fmtN(rawSavedSum.totalGst,2)]:[]),fmtN(rawSavedSum.totalCharges,2),fmtN(rawSavedSum.totalNetProfit,2)]);
    body.push(['ADJUSTED CHARGES','','','','','','','','','','',...(ct.brokerage?[fmtN(saved.totalBrokerage)]:[]),...(ct.stt?[fmtN(saved.totalStt)]:[]),...(ct.exchangeFee?[fmtN(saved.totalExchangeFee)]:[]),...(ct.ipft?[fmtN(saved.totalIpft)]:[]),...(ct.sebi?[fmtN(saved.totalSebi)]:[]),...(ct.stampDuty?[fmtN(saved.totalStampDuty)]:[]),...(ct.gst?[fmtN(saved.totalGst)]:[]),fmtN(saved.totalCharges),fmtN(saved.totalNetProfit)]);
    autoTable(doc,{head:[hd],body,startY:24,styles:{fontSize:5.5,cellPadding:1},headStyles:{fillColor:[79,70,229],fontSize:5.5},margin:{left:4,right:4},theme:'grid'});
    doc.save(`trades_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  const chargeCards: { key: ChargeInfoKey & string; label: string; border: string; bg: string; text: string; value: number; raw: number }[] = [
    ...(ct.brokerage?[{key:'brokerage' as const,label:'Brokerage',border:'border-blue-100',bg:'bg-blue-50',text:'text-blue-800',value:results.totalBrokerage,raw:rawAllSum.totalBrokerage}]:[]),
    ...(ct.stt?[{key:'stt' as const,label:'STT',border:'border-amber-100',bg:'bg-amber-50',text:'text-amber-800',value:results.totalStt,raw:rawAllSum.totalStt}]:[]),
    ...(ct.exchangeFee?[{key:'exchangeFee' as const,label:'Exchange Fee',border:'border-violet-100',bg:'bg-violet-50',text:'text-violet-800',value:results.totalExchangeFee,raw:rawAllSum.totalExchangeFee}]:[]),
    ...(ct.ipft?[{key:'ipft' as const,label:'IPFT',border:'border-emerald-100',bg:'bg-emerald-50',text:'text-emerald-800',value:results.totalIpft,raw:rawAllSum.totalIpft}]:[]),
    ...(ct.sebi?[{key:'sebi' as const,label:'SEBI',border:'border-cyan-100',bg:'bg-cyan-50',text:'text-cyan-800',value:results.totalSebi,raw:rawAllSum.totalSebi}]:[]),
    ...(ct.stampDuty?[{key:'stampDuty' as const,label:'Stamp Duty',border:'border-rose-100',bg:'bg-rose-50',text:'text-rose-800',value:results.totalStampDuty,raw:rawAllSum.totalStampDuty}]:[]),
    ...(ct.gst?[{key:'gst' as const,label:'GST',border:'border-fuchsia-100',bg:'bg-fuchsia-50',text:'text-fuchsia-800',value:results.totalGst,raw:rawAllSum.totalGst}]:[]),
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 bg-indigo-600 rounded-xl flex items-center justify-center"><Calculator className="text-white" size={18} /></div>
            <div><div className="font-bold text-slate-800 text-sm sm:text-base">Options Calculator</div><div className="text-[9px] text-slate-400 flex items-center gap-0.5">Built by Shivam <Heart size={8} className="text-red-500 fill-red-500" /></div></div>
          </div>
          <button onClick={()=>setIsSettingsOpen(true)} className="p-2 hover:bg-slate-100 rounded-lg"><SettingsIcon size={20} className="text-slate-500" /></button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-5 space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 space-y-2">
          {/* Buy inputs */}
          <div className="grid grid-cols-12 gap-1.5 sm:gap-2 items-end">
            <div className="col-span-4"><label className="text-[9px] sm:text-[10px] font-semibold text-slate-400 uppercase">Buy Price</label><input type="number" step="0.0001" placeholder="₹ 0" value={buyPrice} onChange={e=>setBuyPrice(e.target.value)} className={ic} /></div>
            <div className="col-span-4"><label className="text-[9px] sm:text-[10px] font-semibold text-slate-400 uppercase">Lot</label><input type="number" value={buyLot} onChange={e=>syncBuyLot(e.target.value)} className={ic} /></div>
            <div className="col-span-4"><label className="text-[9px] sm:text-[10px] font-semibold text-slate-400 uppercase">Quantity</label><input type="number" value={buyQty} onChange={e=>syncBuyQty(e.target.value)} className={ic} /></div>
          </div>
          {/* Buy Turnover auto row */}
          <div className="px-2 py-2 bg-slate-100 border border-slate-200 rounded-xl flex justify-between items-center">
            <span className="text-[10px] font-semibold text-slate-500 uppercase">Buy Turnover</span>
            <span className="text-sm font-bold text-slate-700">{liveBT===0?'₹ 0':fmtN(liveBT)}</span>
          </div>
          {/* Sell inputs */}
          <div className="grid grid-cols-12 gap-1.5 sm:gap-2 items-end">
            <div className="col-span-4"><label className="text-[9px] sm:text-[10px] font-semibold text-slate-400 uppercase">Sell Price</label><input type="number" step="0.0001" placeholder="₹ 0" value={sellPrice} onChange={e=>setSellPrice(e.target.value)} className={ic} /></div>
            <div className="col-span-4"><label className="text-[9px] sm:text-[10px] font-semibold text-slate-400 uppercase">Lot</label><input type="number" value={sellLot} onChange={e=>syncSellLot(e.target.value)} className={ic} /></div>
            <div className="col-span-4"><label className="text-[9px] sm:text-[10px] font-semibold text-slate-400 uppercase">Quantity</label><input type="number" value={sellQty} onChange={e=>syncSellQty(e.target.value)} className={ic} /></div>
          </div>
          {/* Sell Turnover auto row */}
          <div className="px-2 py-2 bg-slate-100 border border-slate-200 rounded-xl flex justify-between items-center">
            <span className="text-[10px] font-semibold text-slate-500 uppercase">Sell Turnover</span>
            <span className="text-sm font-bold text-slate-700">{liveST===0?'₹ 0':fmtN(liveST)}</span>
          </div>
          <button onClick={addTrade} className="w-full h-10 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl flex items-center justify-center gap-2 font-medium text-sm"><Plus size={18}/>Add Trade</button>
          {beSell!==null&&(<div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 flex items-center justify-between"><div><p className="text-xs font-semibold text-amber-700">Breakeven Sell Price</p><p className="text-[10px] text-amber-600 mt-0.5">Buy {fmt(bp,4)} × {bq} + charges</p></div><div className="text-right"><p className="text-lg font-bold text-amber-700">{fmt(beSell,4)}</p><button onClick={()=>setSellPrice(beSell.toFixed(4))} className="text-[10px] font-semibold text-indigo-600">Apply →</button></div></div>)}
          {beBuy!==null&&(<div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 flex items-center justify-between"><div><p className="text-xs font-semibold text-amber-700">Breakeven Buy Price</p><p className="text-[10px] text-amber-600 mt-0.5">Sell {fmt(sp,4)} × {sq} + charges</p></div><div className="text-right"><p className="text-lg font-bold text-amber-700">{fmt(beBuy,4)}</p><button onClick={()=>setBuyPrice(beBuy.toFixed(4))} className="text-[10px] font-semibold text-indigo-600">Apply →</button></div></div>)}
        </div>

        {hasSaved&&(<>
          {showTrades&&(<>
            <div className="bg-white rounded-none sm:rounded-2xl border-y sm:border border-slate-200 overflow-hidden -mx-4 sm:mx-0">
              <button onClick={()=>setShowTrades(false)} className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700"><EyeOff size={16}/>Hide Trades ({trades.length})</button>
              <div className="overflow-auto" style={{maxHeight:'50vh'}}>
                <table className="w-full text-xs min-w-[950px]">
                  <thead className="sticky top-0 z-10 bg-slate-100 text-slate-500 uppercase tracking-wide">
                    <tr><th className="px-2 py-2 text-left font-semibold bg-slate-100">SL</th><th className="px-2 py-2 text-left font-semibold bg-slate-100">ID</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Buy₹</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Lot</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Qty</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Buy T/O</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Sell₹</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Lot</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Qty</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Sell T/O</th><th className="px-2 py-2 bg-slate-100"></th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trades.map((t,i)=>(<tr key={t.id} className="hover:bg-slate-50">
                      <td className="px-2 py-2.5 text-slate-400">{i+1}</td><td className="px-2 py-2.5 font-mono text-indigo-600 font-semibold">{genId(i)}</td>
                      <td className="px-2 py-2.5 text-right font-medium">{fmt(t.buyPrice,4)}</td><td className="px-2 py-2.5 text-right text-slate-500">{t.buyLot}</td><td className="px-2 py-2.5 text-right text-slate-500">{t.buyQty}</td><td className="px-2 py-2.5 text-right font-medium">{fmt(t.buyTurnover)}</td>
                      <td className="px-2 py-2.5 text-right font-medium">{fmt(t.sellPrice,4)}</td><td className="px-2 py-2.5 text-right text-slate-500">{t.sellLot}</td><td className="px-2 py-2.5 text-right text-slate-500">{t.sellQty}</td><td className="px-2 py-2.5 text-right font-medium">{fmt(t.sellTurnover)}</td>
                      <td className="px-2 py-2.5"><div className="flex items-center gap-1">
                        <button onClick={()=>setEditingTrade({...t})} className="p-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg"><Pencil size={13}/></button>
                        <button onClick={()=>removeTrade(t.id)} className="p-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg"><Trash2 size={13}/></button>
                      </div></td>
                    </tr>))}
                  </tbody>
                  <tfoot className="sticky bottom-0 z-10 bg-slate-800 text-white font-semibold">
                    <tr><td className="px-2 py-2.5 bg-slate-800"></td><td className="px-2 py-2.5 bg-slate-800">TOTAL</td><td className="px-2 py-2.5 bg-slate-800"></td><td className="px-2 py-2.5 text-right bg-slate-800">{sBLT}</td><td className="px-2 py-2.5 text-right bg-slate-800">{sBQT}</td><td className="px-2 py-2.5 text-right bg-slate-800">{fmt(saved.totalBuyTurnover)}</td><td className="px-2 py-2.5 bg-slate-800"></td><td className="px-2 py-2.5 text-right bg-slate-800">{sSLT}</td><td className="px-2 py-2.5 text-right bg-slate-800">{sSQT}</td><td className="px-2 py-2.5 text-right bg-slate-800">{fmt(saved.totalSellTurnover)}</td><td className="px-2 py-2.5 bg-slate-800"></td></tr>
                  </tfoot>
                </table>
              </div>
            </div>
            <div className="-mx-4 sm:mx-0"><button onClick={()=>setShowTrades(false)} className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 rounded-none sm:rounded-xl"><EyeOff size={16}/>Hide Trades ({trades.length})</button></div>
          </>)}
          {!showTrades&&(<div className="-mx-4 sm:mx-0"><button onClick={()=>setShowTrades(true)} className="w-full flex items-center justify-center gap-2 py-2.5 text-sm font-medium text-indigo-700 bg-indigo-50 border-y sm:border border-indigo-100 hover:bg-indigo-100 rounded-none sm:rounded-xl"><Eye size={16}/>Show Trades ({trades.length})</button></div>)}
        </>)}

        <div className="space-y-3">
          <div className="bg-white rounded-2xl border border-blue-100 overflow-hidden">
            <button onClick={()=>hasAny&&setIsTurnoverOpen(!isTurnoverOpen)} className="w-full px-4 py-3 flex justify-between items-center bg-blue-50 hover:bg-blue-100 transition-colors">
              <span className="text-sm font-semibold text-blue-800 flex items-center gap-1">Total Turnover {hasAny&&(isTurnoverOpen?<ChevronUp size={14}/>:<ChevronDown size={14}/>)}</span>
              <span className="text-sm font-bold text-blue-900">{hasAny?fmt(results.totalTurnover):'—'}</span>
            </button>
            {isTurnoverOpen&&hasAny&&(<div className="px-4 py-3 bg-blue-50/50 space-y-2">
              <div className="rounded-xl border border-sky-100 bg-sky-50 px-3 py-2.5 flex justify-between"><span className="text-sm font-semibold text-sky-700">Buy Turnover</span><span className="text-sm font-bold text-sky-800">{fmt(results.totalBuyTurnover)}</span></div>
              <div className="rounded-xl border border-teal-100 bg-teal-50 px-3 py-2.5 flex justify-between"><span className="text-sm font-semibold text-teal-700">Sell Turnover</span><span className="text-sm font-bold text-teal-800">{fmt(results.totalSellTurnover)}</span></div>
            </div>)}
          </div>

          <div className={`rounded-2xl border px-4 py-3 flex justify-between items-center ${hasAny?(results.totalGrossProfit>=0?'border-emerald-100 bg-emerald-50':'border-rose-100 bg-rose-50'):'border-slate-200 bg-white'}`}>
            <span className={`text-sm font-semibold ${!hasAny?'text-slate-600':results.totalGrossProfit>=0?'text-emerald-700':'text-rose-700'}`}>Total Profit</span>
            <span className={`text-sm font-bold ${!hasAny?'text-slate-800':results.totalGrossProfit>=0?'text-emerald-800':'text-rose-800'}`}>{hasAny?`${results.totalGrossProfit>=0?'+':''}${fmt(results.totalGrossProfit)}`:'—'}</span>
          </div>

          <div className="bg-white rounded-2xl border border-amber-100 overflow-hidden">
            <button onClick={()=>hasAny&&setIsChargesOpen(!isChargesOpen)} className="w-full px-4 py-3 flex justify-between items-center bg-amber-50 hover:bg-amber-100 transition-colors">
              <span className="text-sm font-semibold text-amber-800 flex items-center gap-1">Total Charges {hasAny&&(isChargesOpen?<ChevronUp size={14}/>:<ChevronDown size={14}/>)}</span>
              <span className="text-sm font-bold text-amber-900">{hasAny?fmt(results.totalCharges):'—'}</span>
            </button>
            {isChargesOpen&&hasAny&&(<div className="px-4 py-3 bg-slate-50 space-y-2 text-sm">
              {chargeCards.map(c=>(<div key={c.key} className={`rounded-xl border ${c.border} ${c.bg} px-3 py-2.5 cursor-pointer hover:opacity-90 transition-opacity`} onClick={()=>setChargeInfo(c.key as ChargeInfoKey)}>
                <div className="flex justify-between items-center">
                  <span className={`font-semibold ${c.text} flex items-center gap-1.5`}>{c.label} <Info size={12} className="opacity-50"/></span>
                  <span className={`font-semibold ${c.text}`}>{fmt(c.value)}</span>
                </div>
                <p className="text-[10px] opacity-70 mt-0.5">Raw: {fmtN(c.raw,2)} → Final: {fmt(c.value)}</p>
              </div>))}
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><div className="flex justify-between"><span className="font-semibold text-slate-700">Total Charges</span><span className="font-bold text-slate-900">{fmt(results.totalCharges)}</span></div></div>
            </div>)}
          </div>

          <div className={`rounded-2xl border px-4 py-3 flex justify-between items-center ${hasAny?(isP?'bg-green-50 border-green-100':'bg-red-50 border-red-100'):'bg-white border-slate-200'}`}>
            <span className={`text-sm font-semibold ${!hasAny?'text-slate-600':isP?'text-green-600':'text-red-600'}`}>{!hasAny?'Net P/L':isP?'Net Profit':'Net Loss'}</span>
            <span className={`text-lg font-bold ${!hasAny?'text-slate-800':isP?'text-green-700':'text-red-700'}`}>{hasAny?`${isP?'+':''}${fmt(results.totalNetProfit)}`:'—'}</span>
          </div>
        </div>

        {hasSaved&&(<button onClick={()=>setIsSummaryOpen(true)} className={`w-full flex items-center justify-center gap-2 py-3.5 text-white rounded-xl font-semibold ${isSP?'bg-green-600 hover:bg-green-700':'bg-red-600 hover:bg-red-700'}`}><Table size={18}/>Per Trade Summary</button>)}
      </main>

      {/* Charge Info Popup */}
      {chargeInfo&&(()=>{const info=getChargeInfoContent(chargeInfo);if(!info)return null;return(
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-8 sm:pt-16"><div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={()=>setChargeInfo(null)}/><div className="relative bg-white rounded-2xl w-full sm:max-w-md max-h-[80vh] overflow-hidden mx-4 shadow-xl">
          <div className="bg-indigo-600 px-5 py-4 text-white flex items-center justify-between"><h2 className="font-bold">{info.title}</h2><button onClick={()=>setChargeInfo(null)} className="p-1 hover:bg-white/20 rounded-lg"><X size={20}/></button></div>
          <div className="p-5 overflow-y-auto max-h-[calc(80vh-80px)] space-y-2">
            {info.lines.map((l,i)=>{const[label,...rest]=l.split(': ');const val=rest.join(': ');return(<div key={i} className="flex justify-between items-start gap-2 py-2 border-b border-slate-100 last:border-0">
              <span className="text-sm text-slate-600 font-medium">{label}</span>
              <span className="text-sm font-semibold text-slate-800 text-right">{val}</span>
            </div>);})}
          </div>
        </div></div>);})()}

      {/* Settings */}
      {isSettingsOpen&&(<div className="fixed inset-0 z-50 flex items-start justify-center pt-4 sm:pt-10"><div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={()=>setIsSettingsOpen(false)}/><div className="relative bg-white rounded-2xl w-full sm:max-w-md max-h-[90vh] overflow-hidden mx-4">
        <div className="bg-indigo-600 px-5 py-4 text-white flex items-center justify-between"><h2 className="text-lg font-bold">Settings</h2><button onClick={()=>setIsSettingsOpen(false)} className="p-1 hover:bg-white/20 rounded-lg"><X size={20}/></button></div>
        <div className="flex border-b border-slate-200">
          <button onClick={()=>setSettingsTab('rates')} className={`flex-1 py-3 text-sm font-semibold text-center ${settingsTab==='rates'?'text-indigo-600 border-b-2 border-indigo-600':'text-slate-500'}`}>Rates & Values</button>
          <button onClick={()=>setSettingsTab('charges')} className={`flex-1 py-3 text-sm font-semibold text-center ${settingsTab==='charges'?'text-indigo-600 border-b-2 border-indigo-600':'text-slate-500'}`}>Enable Charges</button>
        </div>
        <div className="p-5 overflow-y-auto max-h-[calc(90vh-170px)] space-y-5">
          {settingsTab==='rates'&&(<>
            <div><label className="block text-sm font-medium text-slate-700 mb-1.5">Default Qty Per Lot</label><input type="number" value={settings.defaultQty} onChange={e=>setSettings(s=>({...s,defaultQty:parseInt(e.target.value)||0}))} className="w-full px-4 py-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"/></div>
            <div className="bg-slate-50 rounded-xl p-4 space-y-4"><h3 className="font-semibold text-slate-800">Brokerage</h3>
              <div className="flex gap-2"><button onClick={()=>setSettings(s=>({...s,brokerageType:'flat'}))} className={`flex-1 py-2.5 rounded-lg text-sm font-medium ${settings.brokerageType==='flat'?'bg-indigo-600 text-white':'bg-white border border-slate-200 text-slate-600'}`}>Flat</button><button onClick={()=>setSettings(s=>({...s,brokerageType:'percentage'}))} className={`flex-1 py-2.5 rounded-lg text-sm font-medium ${settings.brokerageType==='percentage'?'bg-indigo-600 text-white':'bg-white border border-slate-200 text-slate-600'}`}>Percentage</button></div>
              {settings.brokerageType==='flat'?(<div><label className="block text-xs text-slate-500 mb-1">Flat (₹/order)</label><input type="number" value={settings.flatBrokerage} onChange={e=>setSettings(s=>({...s,flatBrokerage:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm"/></div>):(<div className="space-y-3"><div><label className="block text-xs text-slate-500 mb-1">Min %</label><input type="number" value={settings.minPercentage} step="0.01" onChange={e=>setSettings(s=>({...s,minPercentage:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm"/></div><div><label className="block text-xs text-slate-500 mb-1">Max Cap (₹)</label><input type="number" value={settings.maxBrokerage} onChange={e=>setSettings(s=>({...s,maxBrokerage:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm"/></div></div>)}
            </div>
            <div className="bg-amber-50 rounded-xl p-4 space-y-3"><h3 className="font-semibold text-slate-800">Charge Rates</h3>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block text-xs text-slate-500 mb-1">STT (%)</label><input type="number" value={settings.sttRate} step="0.01" onChange={e=>setSettings(s=>({...s,sttRate:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm bg-white"/></div>
                <div><label className="block text-xs text-slate-500 mb-1">Exchange Fee (%)</label><input type="number" value={settings.exchangeFeeRate} step="0.00001" onChange={e=>setSettings(s=>({...s,exchangeFeeRate:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm bg-white"/></div>
                <div><label className="block text-xs text-slate-500 mb-1">IPFT (%)</label><input type="number" value={settings.ipftRate} step="0.0001" onChange={e=>setSettings(s=>({...s,ipftRate:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm bg-white"/></div>
                <div><label className="block text-xs text-slate-500 mb-1">SEBI (%)</label><input type="number" value={settings.sebiRate} step="0.0001" onChange={e=>setSettings(s=>({...s,sebiRate:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm bg-white"/></div>
                <div><label className="block text-xs text-slate-500 mb-1">SEBI Min (₹)</label><input type="number" value={settings.sebiMinimum} step="0.01" onChange={e=>setSettings(s=>({...s,sebiMinimum:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm bg-white"/></div>
                <div><label className="block text-xs text-slate-500 mb-1">Stamp Duty (%)</label><input type="number" value={settings.stampDutyRate} step="0.001" onChange={e=>setSettings(s=>({...s,stampDutyRate:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm bg-white"/></div>
                <div><label className="block text-xs text-slate-500 mb-1">Stamp Min (₹)</label><input type="number" value={settings.stampMinimum} step="1" onChange={e=>setSettings(s=>({...s,stampMinimum:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm bg-white"/></div>
                <div><label className="block text-xs text-slate-500 mb-1">GST (%)</label><input type="number" value={settings.gstRate} step="1" onChange={e=>setSettings(s=>({...s,gstRate:parseFloat(e.target.value)||0}))} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm bg-white"/></div>
              </div>
            </div>
          </>)}
          {settingsTab==='charges'&&(<div className="space-y-3"><p className="text-xs text-slate-500">Toggle charges on/off. IPFT is disabled by default.</p>
            {([['brokerage','Brokerage'],['stt','STT'],['exchangeFee','Exchange Fee'],['ipft','IPFT (Separate)'],['sebi','SEBI Charges'],['stampDuty','Stamp Duty'],['gst','GST']] as [keyof ChargeToggles,string][]).map(([k,l])=>(
              <div key={k} className={`flex items-center justify-between px-4 py-3 rounded-xl border ${ct[k]?'border-green-200 bg-green-50':'border-slate-200 bg-white'}`}>
                <span className={`text-sm font-medium ${ct[k]?'text-green-800':'text-slate-500'}`}>{l}</span>
                <button onClick={()=>toggleCharge(k)} className={`w-12 h-7 rounded-full relative ${ct[k]?'bg-green-500':'bg-slate-300'}`}><div className={`w-5 h-5 bg-white rounded-full absolute top-1 transition-transform ${ct[k]?'translate-x-6':'translate-x-1'}`}/></button>
              </div>
            ))}
          </div>)}
        </div>
        <div className="px-5 py-4 bg-slate-50 border-t"><button onClick={()=>setIsSettingsOpen(false)} className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-semibold">Done</button></div>
      </div></div>)}

      {/* Edit Trade */}
      {editingTrade&&(<div className="fixed inset-0 z-50 flex items-start justify-center pt-4 sm:pt-10"><div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={()=>setEditingTrade(null)}/><div className="relative bg-white rounded-2xl w-full sm:max-w-md max-h-[90vh] overflow-hidden mx-4">
        <div className="bg-indigo-600 px-5 py-4 text-white flex items-center justify-between"><h2 className="text-lg font-bold">Edit Trade</h2><button onClick={()=>setEditingTrade(null)} className="p-1 hover:bg-white/20 rounded-lg"><X size={20}/></button></div>
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div><label className="block text-xs text-slate-500 mb-1">Buy Price</label><input type="number" step="0.0001" value={editingTrade.buyPrice||''} onChange={e=>{const v=parseFloat(e.target.value)||0;setEditingTrade(t=>t?{...t,buyPrice:v,buyTurnover:v*t.buyQty,totalTurnover:v*t.buyQty+t.sellTurnover}:null);}} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm"/></div>
            <div><label className="block text-xs text-slate-500 mb-1">Buy Lot</label><input type="number" value={editingTrade.buyLot||''} onChange={e=>{const v=parseFloat(e.target.value)||0;const q=Math.round(v*settings.defaultQty);setEditingTrade(t=>t?{...t,buyLot:v,buyQty:q,buyTurnover:t.buyPrice*q,totalTurnover:t.buyPrice*q+t.sellTurnover}:null);}} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm"/></div>
            <div><label className="block text-xs text-slate-500 mb-1">Buy Qty</label><input type="number" value={editingTrade.buyQty||''} onChange={e=>{const v=parseInt(e.target.value)||0;setEditingTrade(t=>t?{...t,buyQty:v,buyLot:settings.defaultQty>0?parseFloat((v/settings.defaultQty).toFixed(2)):0,buyTurnover:t.buyPrice*v,totalTurnover:t.buyPrice*v+t.sellTurnover}:null);}} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm"/></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="block text-xs text-slate-500 mb-1">Sell Price</label><input type="number" step="0.0001" value={editingTrade.sellPrice||''} onChange={e=>{const v=parseFloat(e.target.value)||0;setEditingTrade(t=>t?{...t,sellPrice:v,sellTurnover:v*t.sellQty,totalTurnover:t.buyTurnover+v*t.sellQty}:null);}} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm"/></div>
            <div><label className="block text-xs text-slate-500 mb-1">Sell Lot</label><input type="number" value={editingTrade.sellLot||''} onChange={e=>{const v=parseFloat(e.target.value)||0;const q=Math.round(v*settings.defaultQty);setEditingTrade(t=>t?{...t,sellLot:v,sellQty:q,sellTurnover:t.sellPrice*q,totalTurnover:t.buyTurnover+t.sellPrice*q}:null);}} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm"/></div>
            <div><label className="block text-xs text-slate-500 mb-1">Sell Qty</label><input type="number" value={editingTrade.sellQty||''} onChange={e=>{const v=parseInt(e.target.value)||0;setEditingTrade(t=>t?{...t,sellQty:v,sellLot:settings.defaultQty>0?parseFloat((v/settings.defaultQty).toFixed(2)):0,sellTurnover:t.sellPrice*v,totalTurnover:t.buyTurnover+t.sellPrice*v}:null);}} className="w-full px-3 py-2.5 border border-slate-200 rounded-lg outline-none text-sm"/></div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs text-slate-500">
            <div>Buy T/O: <span className="font-semibold text-slate-700">{fmt(editingTrade.buyTurnover)}</span></div>
            <div>Sell T/O: <span className="font-semibold text-slate-700">{fmt(editingTrade.sellTurnover)}</span></div>
          </div>
        </div>
        <div className="px-5 py-4 bg-slate-50 border-t flex gap-3">
          <button onClick={()=>setEditingTrade(null)} className="flex-1 py-3 border border-slate-200 rounded-xl font-semibold text-slate-600">Cancel</button>
          <button onClick={()=>editingTrade&&updateTrade(editingTrade)} className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-semibold">Save</button>
        </div>
      </div></div>)}

      {/* Per Trade Summary - clean table only, no raw/adjusted cards */}
      {isSummaryOpen&&(<div className="fixed inset-0 z-50 flex items-start justify-center pt-0 sm:pt-6"><div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={()=>setIsSummaryOpen(false)}/><div className="relative bg-white rounded-none sm:rounded-2xl w-screen sm:w-full sm:max-w-[1400px] max-h-[100vh] sm:max-h-[92vh] overflow-hidden flex flex-col mx-0 sm:mx-4">
        <div className={`${isSP?'bg-green-600':'bg-red-600'} px-4 py-3 text-white flex items-center justify-between flex-shrink-0`}>
          <h2 className="font-bold text-sm">Per Trade Summary</h2>
          <div className="flex items-center gap-1.5">
            <button onClick={exportXL} className="flex items-center gap-1 px-2.5 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-xs font-medium"><FileSpreadsheet size={13}/>Excel</button>
            <button onClick={exportPDF} className="flex items-center gap-1 px-2.5 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-xs font-medium"><FileText size={13}/>PDF</button>
            <button onClick={()=>setIsSummaryOpen(false)} className="p-1 hover:bg-white/20 rounded-lg"><X size={18}/></button>
          </div>
        </div>
        <div className="flex-1 overflow-auto min-h-0">
          <table className="w-full text-xs min-w-[1200px] table-fixed">
            <thead className="sticky top-0 z-10 bg-slate-100 text-slate-600 uppercase tracking-wide">
              <tr><th className="px-2 py-2 text-left font-semibold bg-slate-100">ID</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Buy₹</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Lot</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Qty</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">BuyT/O</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Sell₹</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Lot</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Qty</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">SellT/O</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">TotalT/O</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Gross</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Charges</th><th className="px-2 py-2 text-right font-semibold bg-slate-100">Net</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {saved.tradeResults.map(t=>(<tr key={t.id} className="hover:bg-slate-50">
                <td className="px-2 py-2 font-mono text-indigo-600 font-semibold">{t.tradeId}</td><td className="px-2 py-2 text-right">{fmt(t.buyPrice,4)}</td><td className="px-2 py-2 text-right">{t.buyLot}</td><td className="px-2 py-2 text-right">{t.buyQty}</td><td className="px-2 py-2 text-right">{fmt(t.buyTurnover)}</td>
                <td className="px-2 py-2 text-right">{fmt(t.sellPrice,4)}</td><td className="px-2 py-2 text-right">{t.sellLot}</td><td className="px-2 py-2 text-right">{t.sellQty}</td><td className="px-2 py-2 text-right">{fmt(t.sellTurnover)}</td><td className="px-2 py-2 text-right">{fmt(t.totalTurnover)}</td>
                <td className={`px-2 py-2 text-right font-semibold ${t.grossProfit>=0?'text-green-600':'text-red-600'}`}>{t.grossProfit>=0?'+':''}{fmt(t.grossProfit)}</td>
                <td className="px-2 py-2 text-right text-amber-600">{fmt(t.totalCharges)}</td>
                <td className={`px-2 py-2 text-right font-bold ${t.netProfit>=0?'text-green-600':'text-red-600'}`}>{t.netProfit>=0?'+':''}{fmt(t.netProfit)}</td>
              </tr>))}
            </tbody>
            <tfoot className={`sticky bottom-0 z-10 ${fc} text-white font-semibold`}>
              <tr><td className={`px-2 py-2.5 ${fc}`}>TOTAL</td><td className={`px-2 py-2.5 ${fc}`}></td><td className={`px-2 py-2.5 text-right ${fc}`}>{sBLT}</td><td className={`px-2 py-2.5 text-right ${fc}`}>{sBQT}</td><td className={`px-2 py-2.5 text-right ${fc}`}>{fmt(saved.totalBuyTurnover)}</td><td className={`px-2 py-2.5 ${fc}`}></td><td className={`px-2 py-2.5 text-right ${fc}`}>{sSLT}</td><td className={`px-2 py-2.5 text-right ${fc}`}>{sSQT}</td><td className={`px-2 py-2.5 text-right ${fc}`}>{fmt(saved.totalSellTurnover)}</td><td className={`px-2 py-2.5 text-right ${fc}`}>{fmt(saved.totalTurnover)}</td><td className={`px-2 py-2.5 text-right ${fc}`}>{saved.totalGrossProfit>=0?'+':''}{fmt(saved.totalGrossProfit)}</td><td className={`px-2 py-2.5 text-right ${fc}`}>{fmt(saved.totalCharges)}</td><td className={`px-2 py-2.5 text-right ${fc}`}>{saved.totalNetProfit>=0?'+':''}{fmt(saved.totalNetProfit)}</td></tr>
            </tfoot>
          </table>
        </div>
        <div className="px-4 py-2.5 bg-slate-50 border-t text-[10px] text-slate-400 flex-shrink-0">Export Excel/PDF includes RAW TOTAL + ADJUSTED TOTAL rows with all charge breakdowns.</div>
      </div></div>)}
    </div>
  );
};

export default App;
