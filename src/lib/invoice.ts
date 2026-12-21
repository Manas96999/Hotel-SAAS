// Daily sequential bill serial numbers (1, 2, 3...), resetting each new business day or manual Day-End shift.
// Allocation is idempotent per bill: the same set of order ids always gets the same number,
// so printing a receipt twice (or printing then settling) never burns a new number.
import { updateState } from '@/lib/appState';
import { businessDate } from '@/lib/businessDay';
import { loadBilling } from '@/lib/billingServer';
import { readShiftState } from '@/lib/shiftState';

const KEY = 'invoice_counter';
type State = { dayKey?: string; fy?: string; seq: number; map: Record<string, string> };

export async function allocateInvoiceNo(orderIds: number[]): Promise<string> {
  const ids = Array.from(new Set(orderIds)).sort((a, b) => a - b);
  const key = ids.join(',');
  const [billingCfg, shiftState] = await Promise.all([loadBilling(), readShiftState()]);
  const dayKey = `${businessDate(new Date(), billingCfg.dayStartHour)}|${shiftState.active_shift_start || ''}`;

  return updateState<State, string>(KEY, () => ({ dayKey, seq: 0, map: {} }), (st) => {
    if (st.dayKey !== dayKey) {
      st.dayKey = dayKey;
      st.seq = 0;
      st.map = {};
    }
    if (st.map[key]) return st.map[key];
    st.seq += 1;
    const no = String(st.seq);
    st.map[key] = no;
    const keys = Object.keys(st.map);
    if (keys.length > 800) for (const k of keys.slice(0, keys.length - 800)) delete st.map[k];
    return no;
  });
}
