import crypto from 'crypto'
import type { SignalStatus } from './schema'
import { getLinearConfig } from './integration-config'

const LINEAR_API_URL = 'https://api.linear.app/graphql'

export async function isLinearConfigured(): Promise<boolean> {
  return (await getLinearConfig()).configured
}

/**
 * Verify Linear webhook signature (HMAC-SHA256).
 * Linear sends the signature in the `linear-signature` header.
 */
export function verifyLinearWebhook(body: string, signature: string, secret: string | null): boolean {
  if (!secret) return false
  const hmac = crypto.createHmac('sha256', secret).update(body).digest('hex')
  const expected = Buffer.from(hmac)
  const received = Buffer.from(signature)
  return expected.length === received.length && crypto.timingSafeEqual(expected, received)
}

/**
 * Map Linear workflow state type to Distill signal status.
 * Linear states: backlog, unstarted, started, completed, cancelled
 */
export function mapLinearStateToSignalStatus(
  stateType: string,
): SignalStatus | null {
  switch (stateType) {
    case 'backlog':
    case 'unstarted':
      return 'acknowledged'
    case 'started':
      return 'in_progress'
    case 'completed':
    case 'cancelled':
      return 'resolved'
    default:
      return null
  }
}

interface CreateIssueParams {
  title: string
  description: string
  teamId?: string
}

interface CreateIssueResult {
  success: boolean
  issueId?: string
  issueUrl?: string
  identifier?: string
  error?: string
}

const CREATE_ISSUE_MUTATION = `
  mutation IssueCreate($input: IssueCreateInput!) {
    issueCreate(input: $input) {
      success
      issue {
        id
        identifier
        url
        title
      }
    }
  }
`

export async function createLinearIssue(
  params: CreateIssueParams,
): Promise<CreateIssueResult> {
  const config = await getLinearConfig()
  const apiKey = config.apiKey
  if (!apiKey) {
    return { success: false, error: 'No Linear API key is set. Add one on the Integrations page' }
  }

  const teamId = params.teamId?.trim() || config.teamId
  if (!teamId) {
    return { success: false, error: 'No Linear team is set. Add one on the Integrations page' }
  }

  try {
    const response = await fetch(LINEAR_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: apiKey,
      },
      body: JSON.stringify({
        query: CREATE_ISSUE_MUTATION,
        variables: {
          input: {
            title: params.title,
            description: params.description,
            teamId,
          },
        },
      }),
    })

    const data = await response.json()

    if (!response.ok) {
      console.error('Linear API error:', response.status, JSON.stringify(data))
      return {
        success: false,
        error: `Linear API returned ${response.status}: ${JSON.stringify(data.errors ?? data)}`,
      }
    }

    if (data.errors?.length) {
      console.error('Linear GraphQL errors:', JSON.stringify(data.errors))
      return {
        success: false,
        error: data.errors.map((e: { message: string }) => e.message).join(', '),
      }
    }

    const result = data.data?.issueCreate
    if (!result?.success || !result?.issue) {
      return { success: false, error: 'Linear issue creation failed' }
    }

    return {
      success: true,
      issueId: result.issue.id,
      issueUrl: result.issue.url,
      identifier: result.issue.identifier,
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error creating Linear issue',
    }
  }
}
