import { GOOGLE_OAUTH_SCOPES } from '../constants/defaults'
import type { GoogleAuthSession } from '../types/ultron'

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke'
const OAUTH_STATE_STORAGE_KEY = 'ultron.googleOAuthState.v1'

export class GoogleApiError extends Error {
  public readonly status: number
  public readonly userMessage: string
  public readonly needsReauth: boolean

  constructor(userMessage: string, status = 0, needsReauth = false) {
    super(userMessage)
    this.name = 'GoogleApiError'
    this.status = status
    this.userMessage = userMessage
    this.needsReauth = needsReauth
  }
}

export type GoogleRedirectResult =
  | { status: 'none' }
  | { status: 'success'; session: GoogleAuthSession }
  | { status: 'error'; message: string }

function generateOAuthState(): string {
  try {
    const bytes = new Uint8Array(16)
    window.crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
  }
}

export function isSessionValid(session: GoogleAuthSession | null): session is GoogleAuthSession {
  if (!session || !session.accessToken) return false
  return Date.now() < session.expiresAt - 30000
}

export function hasGoogleScope(session: GoogleAuthSession | null, requiredScope: string): boolean {
  if (!isSessionValid(session)) return false
  if (!session.scope) return true // Fall back to server-side check if scope string was omitted
  return session.scope.split(/\s+/).includes(requiredScope)
}

async function fetchGoogleUserProfile(accessToken: string): Promise<{
  email?: string
  name?: string
  picture?: string
}> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
    if (!res.ok) return {}
    const data = (await res.json()) as {
      email?: string
      name?: string
      picture?: string
    }
    return {
      email: typeof data.email === 'string' ? data.email : undefined,
      name: typeof data.name === 'string' ? data.name : undefined,
      picture: typeof data.picture === 'string' ? data.picture : undefined,
    }
  } catch {
    return {}
  }
}

export function buildGoogleOAuthRedirectUrl(
  clientId: string,
  redirectUri: string,
  state: string,
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: GOOGLE_OAUTH_SCOPES,
    include_granted_scopes: 'true',
    prompt: 'consent',
    state,
  })
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`
}

/**
 * Initiates a standard same-tab OAuth 2.0 implicit redirect flow (response_type=token).
 * Redirects back to window.location.origin with the access token in the URL hash.
 */
export function startGoogleRedirectSignIn(clientId: string): void {
  const trimmedId = clientId.trim()
  if (!trimmedId) {
    throw new GoogleApiError('Enter your Google OAuth Client ID in Settings before signing in.')
  }
  if (!trimmedId.includes('.apps.googleusercontent.com')) {
    throw new GoogleApiError(
      'Invalid Google Client ID format. It should end with .apps.googleusercontent.com.',
    )
  }

  const state = generateOAuthState()
  try {
    window.sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, state)
  } catch {
    // Ignore storage restriction; hash validation still handles tokens cleanly
  }

  const authUrl = buildGoogleOAuthRedirectUrl(trimmedId, window.location.origin, state)
  window.location.assign(authUrl)
}

/**
 * Reads an OAuth 2.0 access_token (or error) from window.location.hash on load
 * and immediately clears the URL hash cleanly so tokens never linger in the address bar.
 */
export async function consumeGoogleOAuthRedirect(): Promise<GoogleRedirectResult> {
  if (typeof window === 'undefined') return { status: 'none' }
  const rawHash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash
  if (!rawHash) return { status: 'none' }

  const params = new URLSearchParams(rawHash)
  const accessToken = params.get('access_token')
  const error = params.get('error')
  if (!accessToken && !error) {
    return { status: 'none' }
  }

  // Always clear the hash immediately so tokens never remain in URL bar or history
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  } catch {
    window.location.hash = ''
  }

  let expectedState: string | null = null
  try {
    expectedState = window.sessionStorage.getItem(OAUTH_STATE_STORAGE_KEY)
    window.sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY)
  } catch {
    expectedState = null
  }

  const returnedState = params.get('state')
  if (expectedState && returnedState !== expectedState) {
    return {
      status: 'error',
      message: 'Google Sign-In state verification failed. Please try signing in again.',
    }
  }

  if (error) {
    const desc = params.get('error_description')
    return {
      status: 'error',
      message:
        error === 'access_denied'
          ? 'Google Sign-In was cancelled or denied.'
          : desc || `Google OAuth error: ${error}`,
    }
  }

  if (!accessToken) {
    return { status: 'error', message: 'Google did not return an access token.' }
  }

  const expiresInRaw = params.get('expires_in')
  const expiresInSec = expiresInRaw ? Number.parseInt(expiresInRaw, 10) : 3500
  const scope = params.get('scope') || undefined
  const profile = await fetchGoogleUserProfile(accessToken)

  return {
    status: 'success',
    session: {
      accessToken,
      expiresAt: Date.now() + (Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec : 3500) * 1000,
      scope,
      ...profile,
    },
  }
}

export async function signOutFromGoogle(session: GoogleAuthSession | null): Promise<void> {
  if (!session?.accessToken) return
  try {
    await fetch(GOOGLE_REVOKE_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ token: session.accessToken }),
    })
  } catch {
    // Ignore revoke errors during sign-out
  }
}

export function mapGoogleHttpError(
  status: number,
  rawMessage: string,
  serviceLabel: string,
): GoogleApiError {
  const lower = rawMessage.toLowerCase()
  if (
    status === 401 ||
    lower.includes('invalid credentials') ||
    lower.includes('unauthenticated')
  ) {
    return new GoogleApiError(
      'Your Google Workspace session expired (HTTP 401). Open Settings → Integrations → Google Workspace and click Sign in with Google again.',
      status,
      true,
    )
  }
  if (status === 403) {
    if (lower.includes('has not been used') || lower.includes('disabled')) {
      return new GoogleApiError(
        `${serviceLabel} is not enabled for your Google Cloud project. Enable it in Google Cloud Console.`,
        status,
      )
    }
    if (lower.includes('insufficient') || lower.includes('scope')) {
      return new GoogleApiError(
        `Missing permission for ${serviceLabel}. Sign out and sign in again to grant access.`,
        status,
        true,
      )
    }
    return new GoogleApiError(`${serviceLabel} access denied: ${rawMessage || 'HTTP 403'}`, status)
  }
  if (status === 429) {
    return new GoogleApiError(
      `${serviceLabel} quota limit reached. Please try again later.`,
      status,
    )
  }
  return new GoogleApiError(
    rawMessage || `${serviceLabel} request failed (HTTP ${status}).`,
    status,
  )
}
