/** Search text as an ILIKE pattern, with % and _ meaning themselves */
export const contains = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`
