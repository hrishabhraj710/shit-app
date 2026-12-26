import { NextResponse } from 'next/server';
import {
  type AuthContext,
  getAuthErrorMessage,
  getAuthErrorStatus,
  logAuthDiagnostic,
} from './auth-errors';

/** Redacted server-side diagnostic log plus safe JSON error response. */
export function authErrorResponse(raw: unknown, context: AuthContext): NextResponse {
  const code = logAuthDiagnostic(raw, context);
  return NextResponse.json(
    { error: getAuthErrorMessage(raw, context), ...(code ? { code } : {}) },
    { status: getAuthErrorStatus(code, context) }
  );
}
