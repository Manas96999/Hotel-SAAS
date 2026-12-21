import { NextResponse } from 'next/server';
import {
  isOwnerAuthorized,
  fetchDynamicStationCredentials,
  saveDynamicStationCredentials,
} from '@/lib/ownerAuth';

export async function GET(req: Request) {
  try {
    if (!(await isOwnerAuthorized(req))) {
      return NextResponse.json({ success: false, message: 'Unauthorized owner access' }, { status: 401 });
    }

    const creds = await fetchDynamicStationCredentials(true);
    return NextResponse.json({
      success: true,
      posEmail: creds?.posEmail || '',
      hasPosPassword: Boolean(creds?.posPassword),
      hasCaptainPassword: Boolean(creds?.captainPassword),
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message || 'Failed to load station credentials' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    if (!(await isOwnerAuthorized(req))) {
      return NextResponse.json({ success: false, message: 'Unauthorized owner access' }, { status: 401 });
    }

    const body = await req.json();
    const posEmail = body.posEmail !== undefined ? String(body.posEmail).trim() : undefined;
    const posPassword = body.posPassword !== undefined ? String(body.posPassword).trim() : undefined;
    const captainPassword = body.captainPassword !== undefined ? String(body.captainPassword).trim() : undefined;

    if (posPassword && posPassword.length < 4) {
      return NextResponse.json({ success: false, message: 'POS password must be at least 4 characters.' }, { status: 400 });
    }
    if (captainPassword && captainPassword.length < 4) {
      return NextResponse.json({ success: false, message: 'Captain PIN/password must be at least 4 characters.' }, { status: 400 });
    }

    await saveDynamicStationCredentials({
      posEmail,
      posPassword: posPassword || undefined,
      captainPassword: captainPassword || undefined,
    });

    const updated = await fetchDynamicStationCredentials(true);
    return NextResponse.json({
      success: true,
      message: 'POS & Captain credentials updated.',
      posEmail: updated?.posEmail || '',
      hasPosPassword: Boolean(updated?.posPassword),
      hasCaptainPassword: Boolean(updated?.captainPassword),
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message || 'Failed to save station credentials' }, { status: 500 });
  }
}
