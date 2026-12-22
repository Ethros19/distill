import { NextResponse } from 'next/server'
import { getLastReport, runDoctor } from '@/lib/source-doctor/run'

export const maxDuration = 120

/** Latest source doctor report (from the daily run or the last manual run). */
export async function GET() {
  return NextResponse.json({ report: await getLastReport() })
}

/** Run every check now. Diagnoses only; fixes are applied one at a time via /fix. */
export async function POST() {
  try {
    return NextResponse.json({ report: await runDoctor({ trigger: 'manual', autoFix: false }) })
  } catch (error) {
    console.error('Source doctor failed:', error)
    return NextResponse.json({ error: 'The source doctor could not run' }, { status: 500 })
  }
}
