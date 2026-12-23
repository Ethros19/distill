/**
 * The chat conversation for this browser session. It lives outside React so it
 * survives moving between pages (an answer keeps streaming while you're away),
 * and in sessionStorage so it survives a reload. It ends when the tab is
 * closed, on sign out, or with "New chat".
 */

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  tools?: string[]
  streaming?: boolean
  interrupted?: boolean
}

export interface ChatState {
  messages: ChatMessage[]
  /** Unsent text in the composer */
  draft: string
  streaming: boolean
  error: string | null
}

const STORAGE_KEY = 'distill-chat'
/** Recent messages sent as context; the API accepts at most 50 */
const MAX_HISTORY = 40

const EMPTY: ChatState = { messages: [], draft: '', streaming: false, error: null }

let state: ChatState = EMPTY
let loaded = false
let request: AbortController | null = null
const listeners = new Set<() => void>()

function save() {
  try {
    if (state.messages.length === 0 && !state.draft) sessionStorage.removeItem(STORAGE_KEY)
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ messages: state.messages, draft: state.draft }))
  } catch {
    // storage full or blocked: the chat still survives moving between pages
  }
}

function load() {
  loaded = true
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null')
    if (Array.isArray(saved?.messages)) {
      const messages = (saved.messages as ChatMessage[])
        // A reload cuts off an answer that was still streaming
        .map((m) => (m.streaming ? { ...m, streaming: false, interrupted: true } : m))
        .filter((m) => m.role === 'user' || m.content)
      state = { ...EMPTY, messages, draft: typeof saved.draft === 'string' ? saved.draft : '' }
    }
  } catch {
    // unreadable: start fresh
  }
  window.addEventListener('pagehide', save)
}

function set(patch: Partial<ChatState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

function updateLast(update: (m: ChatMessage) => ChatMessage) {
  const last = state.messages[state.messages.length - 1]
  if (last?.role === 'assistant') set({ messages: [...state.messages.slice(0, -1), update(last)] })
}

export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getSnapshot(): ChatState {
  if (!loaded) load()
  return state
}

export const getServerSnapshot = (): ChatState => EMPTY

export function setDraft(draft: string) {
  // Another page can set it before chat has opened, and loading later would undo it
  if (!loaded) load()
  set({ draft })
}

export function clearChat() {
  request?.abort()
  request = null
  set(EMPTY)
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // nothing stored
  }
}

/** The recent conversation in the shape the API accepts: no empty turns, starting with the user */
export function toApiMessages(messages: ChatMessage[]): { role: string; content: string }[] {
  const recent = messages.filter((m) => m.content.trim()).slice(-MAX_HISTORY)
  const start = recent.findIndex((m) => m.role === 'user')
  return recent.slice(Math.max(start, 0)).map((m) => ({ role: m.role, content: m.content }))
}

export async function sendMessage(text: string): Promise<void> {
  const content = text.trim()
  if (!content || state.streaming) return

  const controller = new AbortController()
  request = controller
  const conversation: ChatMessage[] = [...state.messages, { role: 'user', content }]
  set({
    messages: [...conversation, { role: 'assistant', content: '', tools: [], streaming: true }],
    draft: '',
    streaming: true,
    error: null,
  })
  save()

  let error: string | null = null
  let interrupted = false
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: toApiMessages(conversation) }),
      signal: controller.signal,
    })
    if (!res.ok || !res.body) {
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      error = data.error ?? 'Request failed. Please try again.'
    } else {
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done || request !== controller) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.trim()) continue
          let event: { type: string; value?: string; name?: string; message?: string }
          try {
            event = JSON.parse(line)
          } catch {
            continue
          }
          if (event.type === 'text' && event.value) {
            updateLast((m) => ({ ...m, content: m.content + event.value }))
          } else if (event.type === 'tool' && event.name) {
            updateLast((m) => ({ ...m, tools: [...(m.tools ?? []), event.name!] }))
          } else if (event.type === 'error') {
            error = event.message ?? 'Something went wrong.'
          }
        }
      }
    }
  } catch {
    interrupted = true
  }

  // "New chat" or sign out replaced this conversation
  if (request !== controller) return
  request = null

  const answered = Boolean(state.messages[state.messages.length - 1]?.content)
  if (answered) {
    updateLast((m) => ({ ...m, streaming: false, interrupted: interrupted || undefined }))
  } else {
    // Keep the question, drop the empty answer
    set({ messages: state.messages.slice(0, -1) })
    error ??= interrupted ? 'Connection lost. Please try again.' : 'No answer came back. Please try again.'
  }
  set({ streaming: false, error })
  save()
}
