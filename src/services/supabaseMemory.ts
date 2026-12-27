import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js'
import { MAX_STORED_MESSAGES } from '../constants/defaults'
import { compareMessagesChronologically } from './storage'
import type { AgentRole, ChatMessage } from '../types/ultron'

export const SUPABASE_MEMORY_TABLE = 'ultron_memory'

export interface SupabaseMemoryRow {
  id: string
  role: 'user' | 'model'
  text: string
  model: string | null
  timestamp: number | string
}

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? ''
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? ''

function isValidHttpUrl(value: string): boolean {
  if (!value) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export const isSupabaseConfigured = isValidHttpUrl(rawUrl) && rawAnonKey.length > 0

let supabaseClient: SupabaseClient | null = null

function getClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null
  if (!supabaseClient) {
    supabaseClient = createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  }
  return supabaseClient
}

const VALID_AGENT_ROLES = new Set<AgentRole>(['OPERATOR', 'CREATOR', 'RESEARCHER', 'GENERAL'])

function encodeModelWithRole(msg: ChatMessage): string | null {
  const model = msg.modelUsed?.trim() || ''
  if (msg.agentRole && VALID_AGENT_ROLES.has(msg.agentRole)) {
    return `${msg.agentRole}|${model}`
  }
  return model || null
}

function decodeModelWithRole(raw: string | null | undefined): {
  agentRole?: AgentRole
  modelUsed?: string
} {
  if (typeof raw !== 'string' || !raw.trim()) return {}
  const trimmed = raw.trim()
  const pipeIdx = trimmed.indexOf('|')
  if (pipeIdx > 0) {
    const maybeRole = trimmed.slice(0, pipeIdx).toUpperCase() as AgentRole
    if (VALID_AGENT_ROLES.has(maybeRole)) {
      const model = trimmed.slice(pipeIdx + 1).trim()
      return {
        agentRole: maybeRole,
        modelUsed: model || undefined,
      }
    }
  }
  return { modelUsed: trimmed }
}

function rowToChatMessage(row: unknown): ChatMessage | null {
  if (!row || typeof row !== 'object') return null
  const r = row as Partial<SupabaseMemoryRow>
  if (
    typeof r.id !== 'string' ||
    !r.id ||
    (r.role !== 'user' && r.role !== 'model') ||
    typeof r.text !== 'string'
  ) {
    return null
  }
  const ts = typeof r.timestamp === 'number' ? r.timestamp : Number(r.timestamp)
  if (!Number.isFinite(ts)) return null

  const { agentRole, modelUsed } = decodeModelWithRole(r.model)
  return {
    id: r.id,
    role: r.role,
    text: r.text,
    timestamp: ts,
    modelUsed,
    ...(agentRole ? { agentRole } : {}),
  }
}

function chatMessageToRow(msg: ChatMessage): SupabaseMemoryRow {
  return {
    id: msg.id,
    role: msg.role,
    text: msg.text,
    model: encodeModelWithRole(msg),
    timestamp: Math.round(msg.timestamp),
  }
}

export interface RemoteFetchResult {
  ok: boolean
  messages: ChatMessage[]
}

/**
 * Fetches the most recent memory rows ordered chronologically (oldest -> newest).
 * Returns { ok: false } when Supabase is unconfigured or the request fails so callers
 * can safely keep the localStorage cache intact.
 */
export async function fetchRemoteMessages(
  limit = MAX_STORED_MESSAGES,
): Promise<RemoteFetchResult> {
  const client = getClient()
  if (!client) return { ok: false, messages: [] }

  try {
    const { data, error } = await client
      .from(SUPABASE_MEMORY_TABLE)
      .select('id, role, text, model, timestamp')
      .order('timestamp', { ascending: false })
      .limit(limit)

    if (error) {
      console.warn('[Supabase Memory] Fetch failed:', error.message)
      return { ok: false, messages: [] }
    }

    const parsed = (data ?? [])
      .map(rowToChatMessage)
      .filter((m): m is ChatMessage => m !== null)
      .sort(compareMessagesChronologically)

    return { ok: true, messages: parsed }
  } catch (err) {
    console.warn('[Supabase Memory] Fetch error:', err)
    return { ok: false, messages: [] }
  }
}

/**
 * Inserts/upserts one or more messages into Supabase. Idempotent by message id so
 * retries or concurrent tabs never create duplicates.
 */
export async function pushMessagesToSupabase(messages: ChatMessage[]): Promise<void> {
  const client = getClient()
  if (!client || messages.length === 0) return

  try {
    const rows = messages.map(chatMessageToRow)
    const { error } = await client
      .from(SUPABASE_MEMORY_TABLE)
      .upsert(rows, { onConflict: 'id', ignoreDuplicates: true })

    if (error) {
      console.warn('[Supabase Memory] Insert failed:', error.message)
    }
  } catch (err) {
    console.warn('[Supabase Memory] Insert error:', err)
  }
}

/**
 * Deletes all rows from ultron_memory so connected Chrome & PyQt6 orb clients
 * clear their Memory history together via Realtime DELETE events.
 */
export async function clearRemoteMemory(): Promise<boolean> {
  const client = getClient()
  if (!client) return false

  try {
    const { error } = await client
      .from(SUPABASE_MEMORY_TABLE)
      .delete()
      .not('id', 'is', null)

    if (error) {
      console.warn('[Supabase Memory] Clear failed:', error.message)
      return false
    }
    return true
  } catch (err) {
    console.warn('[Supabase Memory] Clear error:', err)
    return false
  }
}

export interface MemoryRealtimeHandlers {
  onInsert: (message: ChatMessage) => void
  onDelete: (id: string) => void
  onStatus?: (status: 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR') => void
}

/**
 * Subscribes to real-time INSERT and DELETE events on public.ultron_memory.
 * Returns a cleanup function that safely unsubscribes the channel.
 */
export function subscribeToMemoryChanges(handlers: MemoryRealtimeHandlers): () => void {
  const client = getClient()
  if (!client) return () => {}

  const channel: RealtimeChannel = client
    .channel('ultron-memory-sync')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: SUPABASE_MEMORY_TABLE,
      },
      (payload) => {
        const message = rowToChatMessage(payload.new)
        if (message) handlers.onInsert(message)
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'DELETE',
        schema: 'public',
        table: SUPABASE_MEMORY_TABLE,
      },
      (payload) => {
        const deletedId = (payload.old as { id?: unknown } | null)?.id
        if (typeof deletedId === 'string' && deletedId) {
          handlers.onDelete(deletedId)
        }
      },
    )
    .subscribe((status) => {
      if (handlers.onStatus) {
        handlers.onStatus(status)
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.warn(`[Supabase Memory] Realtime channel status: ${status}`)
      }
    })

  return () => {
    void client.removeChannel(channel)
  }
}
