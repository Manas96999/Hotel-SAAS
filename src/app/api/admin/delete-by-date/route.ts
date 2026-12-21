import { NextResponse } from 'next/server';
import { isOwnerAuthorized } from '@/lib/ownerAuth';
import { getSupabaseAdmin } from '@/lib/serverSupabase';
import { loadBilling } from '@/lib/billingServer';
import { businessDayRange } from '@/lib/businessDay';
import { readState, updateState } from '@/lib/appState';
import { fetchAllRows } from '@/lib/paged';

const ACTIVE_ORDER_STATUSES = new Set(['received', 'preparing', 'billing', 'awaiting_approval']);

export async function POST(req: Request) {
  try {
    if (!(await isOwnerAuthorized(req))) {
      return NextResponse.json({ success: false, message: 'Unauthorized owner access' }, { status: 401 });
    }

    const body = await req.json();
    const startDate = String(body?.startDate || '').trim();
    const endDate = String(body?.endDate || '').trim();
    const confirm = String(body?.confirm || '').trim();

    if (confirm !== 'DELETE_BY_DATE') {
      return NextResponse.json({ success: false, message: 'Explicit confirmation is required.' }, { status: 400 });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      return NextResponse.json({ success: false, message: 'Valid Start Date and End Date (YYYY-MM-DD) are required.' }, { status: 400 });
    }

    if (startDate > endDate) {
      return NextResponse.json({ success: false, message: 'Start Date cannot be after End Date.' }, { status: 400 });
    }

    const billingCfg = await loadBilling();
    const dayStartHour = billingCfg.dayStartHour;
    const startObj = businessDayRange(startDate, dayStartHour).start;
    const endObj = businessDayRange(endDate, dayStartHour).end;
    const startIso = startObj.toISOString();
    const endIso = endObj.toISOString();
    const startMs = startObj.getTime();
    const endMs = endObj.getTime();

    const sb = getSupabaseAdmin();

    // 1. Delete non-active orders in the business-day window (never delete active tables or reset invoice_counter)
    const windowOrders = await fetchAllRows(() =>
      sb
        .from('orders')
        .select('id, status, created_at')
        .gte('created_at', startIso)
        .lte('created_at', endIso)
        .neq('status', 'daily_collection')
        .order('id', { ascending: true }),
    );

    const orderIdsToDelete = windowOrders
      .filter((o: any) => !ACTIVE_ORDER_STATUSES.has(String(o.status || '').toLowerCase()))
      .map((o: any) => Number(o.id))
      .filter((id: number) => Number.isFinite(id));

    for (let i = 0; i < orderIdsToDelete.length; i += 200) {
      const chunk = orderIdsToDelete.slice(i, i + 200);
      const { error } = await sb.from('orders').delete().in('id', chunk);
      if (error) throw error;
    }

    // 2. Delete matching daily_collection Z-reports stored in orders & app_state
    const dailyCollectionRows = await fetchAllRows(() =>
      sb
        .from('orders')
        .select('id, items')
        .eq('status', 'daily_collection')
        .order('id', { ascending: true }),
    );

    const reportRowIdsToDelete: number[] = [];
    for (const row of dailyCollectionRows) {
      try {
        const items = typeof row.items === 'string' ? JSON.parse(row.items) : row.items;
        const report = Array.isArray(items)
          ? items.find((i: any) => i?.id === 'DAY_CLOSE_REPORT')?.report
          : null;
        const rDate = String(report?.date || '');
        if (rDate >= startDate && rDate <= endDate) {
          reportRowIdsToDelete.push(Number(row.id));
        }
      } catch {}
    }

    for (let i = 0; i < reportRowIdsToDelete.length; i += 200) {
      const chunk = reportRowIdsToDelete.slice(i, i + 200);
      const { error } = await sb.from('orders').delete().in('id', chunk);
      if (error) throw error;
    }

    let deletedReportsState = 0;
    try {
      const existingReports = await readState<{ list: any[] }>('day_close_reports');
      if (existingReports?.value && Array.isArray(existingReports.value.list)) {
        deletedReportsState = await updateState<{ list: any[] }, number>(
          'day_close_reports',
          () => ({ list: [] }),
          (val) => {
            const list = Array.isArray(val.list) ? val.list : [];
            const before = list.length;
            val.list = list.filter((r: any) => !(String(r?.date || '') >= startDate && String(r?.date || '') <= endDate));
            return before - val.list.length;
          },
        );
      }
    } catch {}

    // 3. Delete matching daily_expenses in [startDate, endDate]
    let deletedExpenses = 0;
    try {
      const existingExpenses = await readState<{ list: any[] }>('daily_expenses');
      if (existingExpenses?.value && Array.isArray(existingExpenses.value.list)) {
        deletedExpenses = await updateState<{ list: any[] }, number>(
          'daily_expenses',
          () => ({ list: [] }),
          (val) => {
            const list = Array.isArray(val.list) ? val.list : [];
            const before = list.length;
            val.list = list.filter((e: any) => !(String(e?.date || '') >= startDate && String(e?.date || '') <= endDate));
            return before - val.list.length;
          },
        );
      }
    } catch {}

    // 4. Clean any existing audit_log entries inside the deleted business-date window (and do NOT write a new audit entry)
    try {
      const existingAudit = await readState<{ list: any[] }>('audit_log');
      if (existingAudit?.value && Array.isArray(existingAudit.value.list)) {
        await updateState<{ list: any[] }, void>(
          'audit_log',
          () => ({ list: [] }),
          (val) => {
            const list = Array.isArray(val.list) ? val.list : [];
            val.list = list.filter((entry: any) => {
              const atMs = Date.parse(String(entry?.at || ''));
              if (!Number.isFinite(atMs)) return true;
              return !(atMs >= startMs && atMs <= endMs);
            });
          },
        );
      }
    } catch {}

    return NextResponse.json({
      success: true,
      message: `Deleted ${orderIdsToDelete.length} orders, ${deletedExpenses} expenses, and ${reportRowIdsToDelete.length + deletedReportsState} day-close report records from ${startDate} to ${endDate}.`,
      deleted: {
        orders: orderIdsToDelete.length,
        expenses: deletedExpenses,
        reports: reportRowIdsToDelete.length + deletedReportsState,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message || 'Failed to delete data by date' }, { status: 500 });
  }
}
