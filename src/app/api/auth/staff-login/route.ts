import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getStaffSessionToken, isValidStaffPasscode, STAFF_SESSION_SECONDS, getCashierPin, getCashierSessionToken, getExpectedCredentials } from '@/lib/staffAuth';
import {
  timingSafeEqualStr,
  fetchDynamicStationCredentials,
  verifyPassword,
  getExpectedOwnerCredentials,
  checkRateLimit,
  recordFailedAttempt,
  resetLoginAttempts,
} from '@/lib/ownerAuth';
import { getClientIp } from '@/lib/env';

export async function POST(req: NextRequest) {
  // Brute-force protection (same 5 attempts / 15-minute lockout as the owner portal)
  const limiterKey = `staff:${getClientIp(req)}`;
  const limit = await checkRateLimit(limiterKey);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many failed attempts. Please wait a few minutes before trying again.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds || 900) } }
    );
  }

  try {
    const body = await req.json();
    const { pin, password, station } = body;
    const input = String(pin || password || '').trim();
    const stationMode = String(station || 'staff').toLowerCase().trim();

    if (!input) {
      return NextResponse.json({ error: 'Staff PIN or password is required.' }, { status: 400 });
    }

    const stationAuth = await fetchDynamicStationCredentials();
    const { allowedPasswords } = getExpectedOwnerCredentials();
    const cashierPin = getCashierPin();

    let authorized = false;
    if (stationMode === 'pos' && stationAuth?.posPassword) {
      // Strictly validate POS Lock Screen against custom POS password only
      authorized = await verifyPassword(input, stationAuth.posPassword);
    } else if ((stationMode === 'captain' || stationMode === 'staff') && stationAuth?.captainPassword) {
      // Strictly validate Captain/Staff against custom Captain password only
      authorized = await verifyPassword(input, stationAuth.captainPassword);
    } else {
      authorized = isValidStaffPasscode(input, [...allowedPasswords, ...(cashierPin ? [cashierPin] : [])]);
    }

    if (!authorized) {
      await recordFailedAttempt(limiterKey);
      return NextResponse.json({ error: 'Incorrect Staff PIN or Password. Access Denied.' }, { status: 401 });
    }

    await resetLoginAttempts(limiterKey);
    const token = await getStaffSessionToken();
    const response = NextResponse.json({ success: true, message: 'Staff access granted.' });

    const isSecure = process.env.NODE_ENV === 'production' && !req.url.includes('localhost') && !req.url.includes('127.0.0.1');
    const maxAgeSeconds = STAFF_SESSION_SECONDS;

    response.cookies.set('staff_session', token, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      maxAge: maxAgeSeconds,
      path: '/',
    });

    // Cashier PIN (or a master/POS password) also unlocks bill settlement on this device
    const { pwd } = getExpectedCredentials();
    const isPosMatch = stationMode === 'pos' && stationAuth?.posPassword && (await verifyPassword(input, stationAuth.posPassword));
    const isCashier = Boolean(
      isPosMatch ||
      (cashierPin && (timingSafeEqualStr(input, cashierPin) || timingSafeEqualStr(input, pwd) || allowedPasswords.some((p: string) => timingSafeEqualStr(input, p))))
    );
    if (isCashier) {
      response.cookies.set('cashier_session', await getCashierSessionToken(), {
        httpOnly: true, secure: isSecure, sameSite: 'lax', maxAge: maxAgeSeconds, path: '/',
      });
    }

    return response;
  } catch (error) {
    console.error('staff-login error:', error);
    return NextResponse.json({ error: 'Server error processing staff login.' }, { status: 500 });
  }
}
