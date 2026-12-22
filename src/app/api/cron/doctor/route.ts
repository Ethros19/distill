import { NextRequest, NextResponse } from 'next/server'
import { runDoctor } from '@/lib/source-doctor/run'

export const maxDuration = 300

/** Daily: diagnose every source and apply the fixes that only retry work. */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const report = await runDoctor({ trigger: 'cron', autoFix: true })
    return NextResponse.json({
      errors: report.findings.filter((f) => f.severity === 'error').length,
      warnings: report.findings.filter((f) => f.severity === 'warning').length,
      autoFixed: report.findings.filter((f) => f.resolved?.by === 'auto').length,
    })
  } catch (error) {
    console.error('Doctor cron failed:', error)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
