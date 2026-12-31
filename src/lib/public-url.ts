import { lookup } from 'node:dns/promises'
import { BlockList } from 'node:net'
import { parse } from 'tldts'

/** For addresses from the AI or the web, so one can never point the server inward */
export function isPublicUrl(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false
  const { isIp, isIcann, domain } = parse(url)
  return !isIp && Boolean(isIcann && domain)
}

/** Networks that are never on the open web */
const INSIDE = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) INSIDE.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) INSIDE.addSubnet(net, bits, 'ipv6')

/** The same, and its name leads to the open web too: anyone can give a public name to a private address. For right before a fetch. */
export async function isOutside(url: string): Promise<boolean> {
  if (!isPublicUrl(url)) return false
  try {
    const found = await lookup(new URL(url).hostname, { all: true })
    return found.length > 0 && found.every(({ address, family }) => {
      const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1]
      return !(v4 ? INSIDE.check(v4, 'ipv4') : INSIDE.check(address, family === 6 ? 'ipv6' : 'ipv4'))
    })
  } catch {
    return false
  }
}
