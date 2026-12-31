import { vi } from 'vitest'

/** Tests use made-up names, and must not ask the real network for them */
vi.mock('node:dns/promises', () => ({ lookup: vi.fn(async () => [{ address: '93.184.215.14', family: 4 }]) }))
