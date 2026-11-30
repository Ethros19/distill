import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import * as z from 'zod/v4'
import { eq, inArray } from 'drizzle-orm'
import { db } from '../db.js'
import { signals, inputs, accounts } from '../schema.js'
import { validEvidenceIds } from '../evidence.js'

export function registerGetSignalDetail(server: McpServer) {
  server.registerTool(
    'get_signal_detail',
    {
      title: 'Get Signal Detail',
      description:
        'Fetch a single signal by ID with its full details, the customer accounts behind it (name, ARR, tier, input count), and resolved evidence inputs',
      inputSchema: z.object({
        id: z.string().uuid().describe('Signal UUID'),
      }),
    },
    async ({ id }) => {
      try {
        // Step 1: Fetch signal
        const [signal] = await db
          .select()
          .from(signals)
          .where(eq(signals.id, id))

        if (!signal) {
          return {
            content: [
              {
                type: 'text' as const,
                text: `Signal not found with id: ${id}`,
              },
            ],
            isError: true,
          }
        }

        // Step 2: Resolve evidence inputs (two-query pattern)
        const evidenceIds = validEvidenceIds(signal.evidence)
        const evidenceInputs =
          evidenceIds.length > 0
            ? await db
                .select()
                .from(inputs)
                .where(inArray(inputs.id, evidenceIds))
            : []

        // Step 3: Accounts behind the evidence, each counted once
        const linked = evidenceInputs.filter((i) => i.accountId)
        const accountRows =
          linked.length > 0
            ? await db
                .select()
                .from(accounts)
                .where(inArray(accounts.id, [...new Set(linked.map((i) => i.accountId as string))]))
            : []
        const accountById = new Map(accountRows.map((a) => [a.id, a]))
        const behind = accountRows
          .map((a) => ({
            accountId: a.id,
            name: a.name,
            arr: a.arr,
            tier: a.tier,
            inputCount: linked.filter((i) => i.accountId === a.id).length,
          }))
          .sort((a, b) => (b.arr ?? 0) - (a.arr ?? 0) || b.inputCount - a.inputCount || a.name.localeCompare(b.name))

        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(
                {
                  ...signal,
                  accounts: behind,
                  evidenceInputs: evidenceInputs.map((i) => ({
                    ...i,
                    accountName: i.accountId ? accountById.get(i.accountId)?.name ?? null : null,
                  })),
                },
                null,
                2
              ),
            },
          ],
        }
      } catch (error) {
        return {
          content: [
            {
              type: 'text' as const,
              text: `Error fetching signal detail: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        }
      }
    }
  )
}
