import { GOOGLE_OAUTH_SCOPES } from '../constants/defaults'
import type { GoogleAuthSession } from '../types/ultron'

interface GisTokenResponse {
  access_token?: string
  expires_in?: number | string
  scope?: string
  error?: string
  error_description?: string
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void
}

interface GisNamespace {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string
        scope: string
        callback: (response: GisTokenResponse) => void
        error_callback?: (error: { type?: string; message?: string }) => void
      }) => GisTokenClient
      revoke: (accessToken: string, done?: () => void) => void
    }
  }
}

declare global {
  interface Window {
    google?: GisNamespace
  }
}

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

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client'
let gisLoadPromise: Promise<void> | null = null

export function ensureGisLoaded(timeoutMs = 10000): Promise<void> {
  if (typeof window !== 'undefined' && window.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve()
  }

  if (gisLoadPromise) return gisLoadPromise

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const start = Date.now()

    const checkReady = () => {
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        resolve()
        return true
      }
      if (Date.now() - start >= timeoutMs) {
        gisLoadPromise = null
        reject(
          new GoogleApiError(
            'Google Identity Services failed to load. Check your internet connection or ad blocker.',
          ),
        )
        return true
      }
      return false
    }

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`)
    if (!existing) {
      const script = document.createElement('script')
      script.src = GIS_SCRIPT_SRC
      script.async = true
      script.defer = true
      script.onerror = () => {
        gisLoadPromise = null
        reject(
          new GoogleApiError(
            'Could not load Google Sign-In script. Disable script blockers and try again.',
          ),
        )
      }
      document.head.appendChild(script)
    }

    const poll = window.setInterval(() => {
      if (checkReady()) {
        window.clearInterval(poll)
      }
    }, 150)
  })

  return gisLoadPromise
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

export async function signInWithGoogle(clientId: string): Promise<GoogleAuthSession> {
  const trimmedId = clientId.trim()
  if (!trimmedId) {
    throw new GoogleApiError(
      'Enter your Google OAuth Client ID in Settings before signing in.',
    )
  }
  if (!trimmedId.includes('.apps.googleusercontent.com')) {
    throw new GoogleApiError(
      'Invalid Google Client ID format. It should end with .apps.googleusercontent.com.',
    )
  }

  await ensureGisLoaded()

  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2?.initTokenClient) {
    throw new GoogleApiError('Google OAuth client is unavailable in this browser.')
  }

  const tokenResp = await new Promise<GisTokenResponse>((resolve, reject) => {
    let settled = false
    const done = (fn: () => void) => {
      if (settled) return
      settled = true
      fn()
    }

    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: trimmedId,
        scope: GOOGLE_OAUTH_SCOPES,
        callback: (response) => {
          if (response.error) {
            done(() =>
              reject(
                new GoogleApiError(
                  response.error === 'access_denied'
                    ? 'Google Sign-In was cancelled or denied.'
                    : response.error_description || `Google OAuth error: ${response.error}`,
                ),
              ),
            )
            return
          }
          if (!response.access_token) {
            done(() =>
              reject(new GoogleApiError('Google did not return an access token.')),
            )
            return
          }
          done(() => resolve(response))
        },
        error_callback: (err) => {
          const message =
            err?.type === 'popup_closed'
              ? 'Google Sign-In window was closed before completing.'
              : err?.type === 'popup_failed_to_open'
                ? 'Browser blocked the Google Sign-In pop-up. Allow pop-ups for this site and try again.'
                : err?.message || `Google Sign-In failed (${err?.type || 'unknown'}).`
          done(() => reject(new GoogleApiError(message)))
        },
      })

      tokenClient.requestAccessToken({ prompt: 'consent' })
    } catch (err) {
      done(() =>
        reject(
          new GoogleApiError(
            err instanceof Error
              ? `Could not launch Google Sign-In: ${err.message}`
              : 'Could not launch Google Sign-In.',
          ),
        ),
      )
    }
  })

  const expiresInSec =
    typeof tokenResp.expires_in === 'number'
      ? tokenResp.expires_in
      : typeof tokenResp.expires_in === 'string'
        ? Number.parseInt(tokenResp.expires_in, 10)
        : 3500

  const profile = await fetchGoogleUserProfile(tokenResp.access_token!)

  return {
    accessToken: tokenResp.access_token!,
    expiresAt: Date.now() + (Number.isFinite(expiresInSec) ? expiresInSec : 3500) * 1000,
    scope: tokenResp.scope,
    ...profile,
  }
}

export async function signOutFromGoogle(session: GoogleAuthSession | null): Promise<void> {
  if (!session?.accessToken) return
  try {
    if (window.google?.accounts?.oauth2?.revoke) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 1200)
        window.google!.accounts!.oauth2!.revoke(session.accessToken, () => {
          window.clearTimeout(timer)
          resolve()
        })
      })
    }
  } catch {
    // Ignore revoke errors during sign-out
  }
}

export function mapGoogleHttpError(status: number, rawMessage: string, serviceLabel: string): GoogleApiError {
  const lower = rawMessage.toLowerCase()
  if (status === 401 || lower.includes('invalid credentials') || lower.includes('unauthenticated')) {
    return new GoogleApiError(
      `Your Google session expired. Open Settings and click Sign in with Google again.`,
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
    return new GoogleApiError(`${serviceLabel} quota limit reached. Please try again later.`, status)
  }
  return new GoogleApiError(
    rawMessage || `${serviceLabel} request failed (HTTP ${status}).`,
    status,
  )
}
